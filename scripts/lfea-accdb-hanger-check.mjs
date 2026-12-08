#!/usr/bin/env node
/**
 * ACCDB spring hangers (step 2 of docs/NEXT-5-STEPS-2026-12-08.md).
 *
 * CAESAR's INPUT_HANGERS holds no spring rate (only OUTPUT_HANGERS does, for
 * the springs CAESAR selected), and its InputXML HANGER tag uses the same field
 * names. The source binding reads each row into the HANGER record InputXML
 * gives (accdb-source-child-features.js), so the inventory treats a hanger from
 * either format alike: one CAESAR would size, designed by the two-pass default
 * (lfea-hanger-design.js) -- held rigid in a weight-only pass, then a
 * constant-effort support of that load in every case, locked in the hydrotest.
 *
 * No benchmark model has a hanger, so the check builds one: BM4_L with a hanger
 * in CAESAR's own fields in place of its Y support at 20300 (no friction there).
 *
 * HGR-01  The hanger is designed to the load the Y support it replaced carries
 *         in W (to 1e-6), and W is then the supported model's: every
 *         displacement and every other reaction, to 1e-9.
 * HGR-02  In the hydrotest the hanger is locked and carries what the rigid
 *         support carries there (to 1e-6); W keeps its constant-effort load.
 * HGR-03  The ACCDB record and the same hanger written as CAESAR's InputXML
 *         HANGER tag on BM4 classify alike, and each is designed.
 * HGR-04  Identity and findings: an empty INPUT_HANGERS changes nothing and is
 *         not sealed; read hangers drop ACCDB_HANGER_NOT_MODELED, a pointer with
 *         no rows keeps it; a declared constant-effort, cold or hot load or
 *         connected node is named (ACCDB_HANGER_DECLARED_DATA_NOT_READ) and does
 *         not change the design.
 * HGR-05  A hanger on a node a coincident CNODE anchor joins hangs from the
 *         joined node (accdb-connected-anchors.js).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { joinAccdbConnectedAnchors } from '../src/core/geometry/adapters/accdb-connected-anchors.js';
import { accdbRestraintTypeCorrespondence } from '../src/core/geometry/adapters/accdb-restraint-type-correspondence.js';
import { parseInputXmlModelHealthSource } from '../src/core/geometry/adapters/inputxml-model-health-source.js';
import { parseAccdbModelHealthSource } from '../src/core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { classifyPredefinedHanger } from '../src/core/linear-piping-analysis-consumer/inputxml-predefined-hanger.js';
import { sourceRawForceToSiFactor, sourceRawStiffnessToSiFactor } from '../src/core/linear-piping-analysis-consumer/source-raw-units.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { prepareLfeaPreFlightWithHangerDesign } from '../src/workspace/lfea-hanger-design.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';

const started = Date.now();
const BM4L = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS', 'INPUT_HANGERS',
];
const original = await readAccdbNamedTables(BM4L, TABLES, []);
const UNSET = -1.01010000705719;
const NODE = 20300;
const CASES = ['IXP-W', 'IXP-HYD'];

assert.equal(original.INPUT_HANGERS.rows.length, 0, 'BM4_L has no hangers of its own');
const support = original.INPUT_RESTRAINTS.rows.find((row) => Math.round(Number(row.NODE_NUM)) === NODE
  && ['Y', '+Y'].includes(accdbRestraintTypeCorrespondence(Number(row.RES_TYPEID))?.typeLabel));
assert.ok(support, `BM4_L has a Y support at ${NODE}`);
const owner = original.INPUT_BASIC_ELEMENT_DATA.rows
  .filter((row) => Number(row.FROM_NODE) === NODE || Number(row.TO_NODE) === NODE)
  .sort((left, right) => Number(left.ELEMENTID) - Number(right.ELEMENTID))[0];

/** An INPUT_HANGERS row in CAESAR's own columns: nothing declared but the table and load variation. */
function hangerRow(extra) {
  return {
    JOBNAME: 'CHECK', ISSUE_NO: '', UPDATE_TIME: '', HANGER_PTR: 1, NODE, CNODE: UNSET, CONST_EFF_LOAD: UNSET,
    LOAD_VAR: 25, RIGID_SUP: UNSET, AVAIL_SPACE: UNSET, COLD_LOAD: UNSET, HOT_LOAD: UNSET, MAX_TRAVEL: UNSET,
    MULTI_LC: UNSET, FREEANCHOR1: UNSET, FREEANCHOR2: UNSET, DOFTYPE1: UNSET, DOFTYPE2: UNSET, NUM_HGR: UNSET,
    HGR_TABLE: 1, SHORT_RANGE: 1, HGR_TAG: '', HGR_GUID: '', ...extra,
  };
}

/** BM4_L with the Y support at 20300 replaced by a hanger set on its element. */
function withHanger(rows, { pointerOnElement = 1, keepTable = true } = {}) {
  const tables = {
    ...original,
    INPUT_RESTRAINTS: { ...original.INPUT_RESTRAINTS, rows: original.INPUT_RESTRAINTS.rows.filter((row) => row !== support) },
    INPUT_BASIC_ELEMENT_DATA: {
      ...original.INPUT_BASIC_ELEMENT_DATA,
      rows: original.INPUT_BASIC_ELEMENT_DATA.rows.map((row) => (row === owner ? { ...row, HGR_PTR: pointerOnElement } : row)),
    },
    INPUT_CONTROL: { ...original.INPUT_CONTROL, rows: [{ ...original.INPUT_CONTROL.rows[0], NOHGRS: 1 }] },
    INPUT_HANGERS: { columns: original.INPUT_HANGERS.columns, rows },
  };
  if (!keepTable) delete tables.INPUT_HANGERS;
  return tables;
}

/** A pre-flight from tables, read through the app's own ACCDB source, with the app's hanger design. */
async function preFlightOf(tables, caseIds, name = 'hanger.accdb') {
  const source = await readLfeaAccdbSource(
    { name, arrayBuffer: async () => BM4L.buffer.slice(0) },
    { readTables: async (_bytes, names) => Object.fromEntries(names.filter((n) => tables[n]).map((n) => [n, structuredClone(tables[n])])) },
  );
  const intakeOf = (cases) => createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds: cases });
  let preFlight = prepareLfeaPreFlightWithHangerDesign({
    intake: intakeOf(caseIds),
    prepare: (sealed, options) => prepareLfeaAccdbPreFlight(source, sealed, options),
    weightIntake: () => intakeOf(['IXP-W']),
    onNote: (text) => assert.fail(text),
  });
  assert.notEqual(preFlight.status, 'BLOCK', JSON.stringify(preFlight.preparation?.findings?.filter((f) => f.disposition === 'BLOCK')));
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Hanger check.' });
  }
  return { source, preFlight };
}
// Friction off: the hanger and the support it replaced are compared like for like.
function solve(preFlight, caseIds) {
  const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight, { requestedCaseIds: caseIds });
  return new Map(state.execution.caseExecutions.map((row) => {
    assert.equal(row.executionStatus, 'QUALIFIED', `${row.caseId} qualified`);
    return [row.caseId, row.execution];
  }));
}
const at = (execution, field) => execution[field]
  .filter((row) => row.nodeId.endsWith(`.N${NODE}`) && row.dof === 'UY').reduce((sum, row) => sum + row.value, 0);
const hangerBinding = (preFlight) => preFlight.preparation.structuralPreparation.constraintBindings.find((row) => row.sourceKind === 'HANGER');
const finding = (preFlight, code) => JSON.stringify(preFlight.diagnostics).includes(code);

// HGR-01 ---------------------------------------------------------------------
const supported = await preFlightOf(original, CASES, 'BM4_L.ACCDB');
const hung = await preFlightOf(withHanger([hangerRow()]), CASES);
assert.ok(hung.preFlight.preparation.physicalPreparation.physicalCases.some((row) => row.caseId === 'IXP-HYD'), 'BM4_L builds its hydrotest');
const binding = hangerBinding(hung.preFlight);
assert.ok(binding, 'the ACCDB hanger reaches the structural preparation');
assert.equal(binding.hangerDesignMode, 'CONSTANT_EFFORT', 'designed to a constant-effort load');
const supportedRun = solve(supported.preFlight, CASES);
const hungRun = solve(hung.preFlight, CASES);
const supportLoad = at(supportedRun.get('IXP-W'), 'reactions');
assert.ok(supportLoad > 0, 'the Y support carries weight in W');
assert.ok(Math.abs(binding.coldLoadTotal / supportLoad - 1) < 1e-6, `designed load ${binding.coldLoadTotal} N vs support ${supportLoad} N`);
const sag = at(hungRun.get('IXP-W'), 'displacement');
assert.ok(Math.abs(sag) < 1e-6, `in W the node sits where the support held it (${sag} m)`);
assert.equal(at(hungRun.get('IXP-W'), 'reactions'), 0, 'in W the hanger is a load, not a support');
// The rest of the model cannot tell the two apart in W: every displacement, and every reaction but the replaced one.
const perNodeDof = (rows, skip) => rows.filter((row) => !skip(row))
  .reduce((map, row) => map.set(`${row.nodeId}:${row.dof}`, (map.get(`${row.nodeId}:${row.dof}`) ?? 0) + row.value), new Map());
function relativeDifference(field, skip) {
  const [a, b] = [perNodeDof(supportedRun.get('IXP-W')[field], skip), perNodeDof(hungRun.get('IXP-W')[field], skip)];
  const keys = new Set([...a.keys(), ...b.keys()]);
  const scale = Math.max(...[...a.values()].map(Math.abs));
  return Math.max(...[...keys].map((key) => Math.abs((a.get(key) ?? 0) - (b.get(key) ?? 0)))) / scale;
}
const replaced = (row) => row.nodeId.endsWith(`.N${NODE}`) && row.dof === 'UY';
const wDisplacement = relativeDifference('displacement', () => false);
const wReaction = relativeDifference('reactions', replaced);
assert.ok(wDisplacement < 1e-9 && wReaction < 1e-9, `W with the hanger = W with the support (displacement ${wDisplacement}, reaction ${wReaction})`);
console.log(`LFEA-HGR-01 PASS the ACCDB hanger at ${NODE} is designed to ${binding.coldLoadTotal.toFixed(3)} N, the W load of the Y support it replaced (${supportLoad.toFixed(3)} N); W displacements and other reactions equal the supported model's (relative ${Math.max(wDisplacement, wReaction).toExponential(1)})`);

// HGR-02 ---------------------------------------------------------------------
const lockLoad = at(hungRun.get('IXP-HYD'), 'reactions');
const rigidLoad = at(supportedRun.get('IXP-HYD'), 'reactions');
assert.ok(Math.abs(at(hungRun.get('IXP-HYD'), 'displacement')) < 1e-9, 'locked: the node does not move in the hydrotest');
assert.ok(Math.abs(lockLoad / rigidLoad - 1) < 1e-6, `the lock carries the rigid support's hydrotest load (${lockLoad} N against ${rigidLoad} N)`);
const hce = (caseId) => hung.preFlight.preparation.physicalPreparation.physicalCases.find((row) => row.caseId === caseId)
  .loadCase.primitives.filter((row) => row.primitiveId.startsWith('HCE-')).length;
assert.equal(hce('IXP-HYD'), 0, 'no constant-effort load in the hydrotest');
assert.equal(hce('IXP-W'), 1, 'the weight case keeps it');
console.log(`LFEA-HGR-02 PASS hydrotest: the hanger is locked and carries ${lockLoad.toFixed(1)} N (the rigid support: ${rigidLoad.toFixed(1)} N)`);

// HGR-03 ---------------------------------------------------------------------
const accdbBundle = parseAccdbModelHealthSource(withHanger([hangerRow()]), { source: 'check', fileName: 'check.accdb' });
const accdbFeature = accdbBundle.elementRecords.flatMap((row) => row.childFeatures).find((row) => row.kind === 'HANGER');
assert.ok(accdbFeature, 'the ACCDB row is a HANGER record');
const xml = readFileSync('benchmarks/LFEA/BM4/InputXML_BM4.xml', 'utf8');
const xmlAt = xml.indexOf(`NODE="${NODE}.000000" TYPE="17.000000"`);
assert.ok(xmlAt >= 0, `BM4 InputXML has the +Y support at ${NODE}`);
const xmlEnd = xml.indexOf('</PIPINGELEMENT>', xmlAt);
const tag = `<HANGER NODE="${NODE}.000000" CNODE="-1.010100" CONST_EFF_LOAD="-1.010100" LOAD_VAR="25.000000" RIGID_SUP="-1.010100"`
  + ' AVAIL_SPACE="-1.010100" COLD_LOAD="-1.010100" HOT_LOAD="-1.010100" MAX_TRAVEL="-1.010100" MULTI_LC="-1.010100"'
  + ' NUM_HGR="-1.010100" HGR_TABLE="1" SHORT_RANGE="1"/>';
const xmlBundle = parseInputXmlModelHealthSource(`${xml.slice(0, xmlEnd)}${tag}${xml.slice(xmlEnd)}`);
const xmlFeature = xmlBundle.elementRecords.flatMap((row) => row.childFeatures).find((row) => row.kind === 'HANGER');
assert.ok(xmlFeature, 'the InputXML tag is a HANGER record');
const classify = (feature, bundle) => classifyPredefinedHanger(
  feature.rawAttributes, sourceRawStiffnessToSiFactor(bundle), sourceRawForceToSiFactor(bundle), null,
);
const [fromAccdb, fromXml] = [classify(accdbFeature, accdbBundle), classify(xmlFeature, xmlBundle)];
assert.deepEqual(fromAccdb, fromXml, 'the ACCDB record and the InputXML tag classify alike');
assert.equal(fromAccdb.designRequired, true, 'a hanger CAESAR would size');
assert.equal(fromAccdb.nodeId, String(NODE));
console.log(`LFEA-HGR-03 PASS the ACCDB record and CAESAR's InputXML HANGER tag classify alike (node ${fromAccdb.nodeId}, no spring rate: designed)`);

// HGR-04 ---------------------------------------------------------------------
const withoutTable = await preFlightOf(Object.fromEntries(Object.entries(original).filter(([name]) => name !== 'INPUT_HANGERS')), ['IXP-W'], 'BM4_L.ACCDB');
const withEmptyTable = await preFlightOf(original, ['IXP-W'], 'BM4_L.ACCDB');
assert.equal(withEmptyTable.preFlight.preparation.semanticHash, withoutTable.preFlight.preparation.semanticHash, 'an empty INPUT_HANGERS changes nothing');
assert.equal(withEmptyTable.source.tables.INPUT_HANGERS, undefined, 'an empty INPUT_HANGERS is not sealed into the identity');
assert.equal(finding(hung.preFlight, 'ACCDB_HANGER_NOT_MODELED'), false, 'read hangers are not listed as not modelled');
assert.equal(finding(hung.preFlight, 'ACCDB_HANGER_DECLARED_DATA_NOT_READ'), false, 'a hanger that declares nothing raises no advisory');
assert.equal(hung.source.tables.INPUT_HANGERS.rows.length, 1, 'a hanger table with rows is sealed into the identity');
const noTable = await preFlightOf(withHanger([hangerRow()], { keepTable: false }), ['IXP-W']);
assert.equal(finding(noTable.preFlight, 'ACCDB_HANGER_NOT_MODELED'), true, 'a pointer with no table keeps the finding');
const otherPointer = await preFlightOf(withHanger([hangerRow()], { pointerOnElement: 2 }), ['IXP-W']);
assert.equal(finding(otherPointer.preFlight, 'ACCDB_HANGER_NOT_MODELED'), true, 'a pointer with no rows keeps the finding');
const declared = await preFlightOf(withHanger([hangerRow({ CONST_EFF_LOAD: 400, COLD_LOAD: 350, HOT_LOAD: 380, CNODE: 99999 })]), ['IXP-W']);
assert.equal(finding(declared.preFlight, 'ACCDB_HANGER_DECLARED_DATA_NOT_READ'), true, 'declared loads and a connected node are named');
assert.ok(Math.abs(hangerBinding(declared.preFlight).coldLoadTotal - binding.coldLoadTotal) < 1e-9, 'and do not change the design');
console.log('LFEA-HGR-04 PASS identity unchanged without hangers; read ones drop ACCDB_HANGER_NOT_MODELED, unread ones keep it; declared loads and CNODE named, design unchanged');

// HGR-05 ---------------------------------------------------------------------
const joinTables = {
  INPUT_UNITS: original.INPUT_UNITS,
  INPUT_BASIC_ELEMENT_DATA: { rows: [{ ELEMENTID: 1, FROM_NODE: 10, TO_NODE: 20 }, { ELEMENTID: 2, FROM_NODE: 21, TO_NODE: 30 }] },
  INPUT_NODAL_COORDINATES: { rows: [
    { FROM_NODE: 10, TO_NODE: 20, FROM_NODE_X: 0, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: 1000, TO_NODE_Y: 0, TO_NODE_Z: 0 },
    { FROM_NODE: 21, TO_NODE: 30, FROM_NODE_X: 1000, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: 2000, TO_NODE_Y: 0, TO_NODE_Z: 0 },
  ] },
  INPUT_RESTRAINTS: { rows: [{ NODE_NUM: 20, CNODE: 21, RES_TYPEID: 1, STIFFNESS: UNSET }] },
  INPUT_SIFTEES: { rows: [] },
  INPUT_HANGERS: { rows: [hangerRow({ NODE: 21 })] },
};
const joined = joinAccdbConnectedAnchors(joinTables).tables;
assert.equal(Number(joined.INPUT_HANGERS.rows[0].NODE), 20, 'the hanger moves to the joined node');
assert.equal(joinAccdbConnectedAnchors({ ...joinTables, INPUT_HANGERS: undefined }).tables.INPUT_HANGERS, undefined, 'no table, none added');
console.log('LFEA-HGR-05 PASS a hanger on a node a CNODE anchor joins hangs from the joined node');

console.log(JSON.stringify({
  check: 'lfea-accdb-hanger', status: 'PASS', seconds: Math.round((Date.now() - started) / 1000), node: NODE,
  designedLoadNewtons: +binding.coldLoadTotal.toFixed(3), supportLoadNewtons: +supportLoad.toFixed(3),
  hydrotestLockNewtons: +lockLoad.toFixed(3), weightRelativeDifference: Math.max(wDisplacement, wReaction),
}));
