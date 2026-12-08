#!/usr/bin/env node
/**
 * ACCDB specified displacements (step 1 of docs/NEXT-5-STEPS-2026-12-08.md).
 *
 * The source binding reads INPUT_DISPLMNT into the same DISPLACEMENTS records
 * InputXML gives (accdb-source-child-features.js), so the inventory, the
 * prescribed slots and the movements are the InputXML path's. A DOF given in
 * any vector is held in every case and moved by D1 with T1, D2 with T2 and D3
 * with T3, as CAESAR pairs them (inputxml-specified-displacement.js).
 *
 * DISP-01  BM4_L with one of its anchors written as a zero displacement on all
 *          six DOFs gives the anchored model's displacements and reactions in
 *          every case, to 1e-9; T2 and T3 are now built with displacements.
 * DISP-02  D1 = 5 mm UY, D2 = 7 mm UY, D3 = -3 mm UY and 0.2 deg RZ on that
 *          node: each moves it by exactly its own value in its own case
 *          (WPT, WPT2, WPT3), and W, W+P1 and the hydrotest hold it at zero.
 *          The values are in the file's mm, not the metres its coordinates
 *          were converted to (the raw-unit audit's open finding 3).
 * DISP-03  The ACCDB record and the same displacement written as InputXML
 *          classify to the same held DOFs and the same D1, D2 and D3 values.
 * DISP-04  Identity and findings: an empty INPUT_DISPLMNT changes nothing and
 *          is not sealed; read displacements drop ACCDB_DISPLACEMENT_NOT_APPLIED,
 *          a pointer with no rows keeps it; a non-zero D4 is named
 *          (ACCDB_DISPLACEMENT_VECTORS_NOT_RUN) and changes no case.
 * DISP-05  A displacement on a node a coincident CNODE anchor joins moves with
 *          the joined node (accdb-connected-anchors.js).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { joinAccdbConnectedAnchors } from '../src/core/geometry/adapters/accdb-connected-anchors.js';
import { parseInputXmlModelHealthSource } from '../src/core/geometry/adapters/inputxml-model-health-source.js';
import { parseAccdbModelHealthSource } from '../src/core/linear-piping-analysis-consumer/accdb-source-binding.js';
import { classifySpecifiedDisplacement } from '../src/core/linear-piping-analysis-consumer/inputxml-specified-displacement.js';
import { sourceRawLengthToSiFactor, declaredLengthToSiFactor } from '../src/core/linear-piping-analysis-consumer/source-raw-units.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';

const started = Date.now();
const BM4L = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS', 'INPUT_DISPLMNT',
];
const original = await readAccdbNamedTables(BM4L, TABLES, []);
const UNSET = -1.01010000705719;
const CASES = ['IXP-W', 'IXP-WP', 'IXP-WPT', 'IXP-WPT2', 'IXP-WPT3', 'IXP-HYD'];

assert.equal(original.INPUT_DISPLMNT.rows.length, 0, 'BM4_L has no specified displacements of its own');
const isUnset = (value) => value === null || value === undefined || Math.abs(Number(value) - UNSET) < 1e-3;
const anchor = original.INPUT_RESTRAINTS.rows.find((row) => Number(row.RES_TYPEID) === 1 && isUnset(row.CNODE)
  && isUnset(row.STIFFNESS));
assert.ok(anchor, 'BM4_L has a plain anchor');
const NODE = Math.round(Number(anchor.NODE_NUM));
const owner = original.INPUT_BASIC_ELEMENT_DATA.rows
  .filter((row) => Number(row.FROM_NODE) === NODE || Number(row.TO_NODE) === NODE)
  .sort((left, right) => Number(left.ELEMENTID) - Number(right.ELEMENTID))[0];

/** One displacement set on the anchor's node, in place of the anchor. Each vector: [DX, DY, DZ, RX, RY, RZ], null = blank. */
function withDisplacement(vectors, { pointerOnElement = 1, keepTable = true } = {}) {
  const rows = vectors.map(([number, values]) => ({
    JOBNAME: 'CHECK', ISSUE_NO: '', UPDATE_TIME: '', DISP_PTR: 1, DISP_NUM: 1, NODE_NUM: NODE, VECTOR_NUM: number,
    ...Object.fromEntries(['DX', 'DY', 'DZ', 'RX', 'RY', 'RZ'].map((name, index) => [name, values[index] ?? UNSET])),
  }));
  const tables = {
    ...original,
    INPUT_RESTRAINTS: { ...original.INPUT_RESTRAINTS, rows: original.INPUT_RESTRAINTS.rows.filter((row) => row !== anchor) },
    INPUT_BASIC_ELEMENT_DATA: {
      ...original.INPUT_BASIC_ELEMENT_DATA,
      rows: original.INPUT_BASIC_ELEMENT_DATA.rows.map((row) => (row === owner ? { ...row, DISP_PTR: pointerOnElement } : row)),
    },
    INPUT_CONTROL: { ...original.INPUT_CONTROL, rows: [{ ...original.INPUT_CONTROL.rows[0], NUMDISP: 1 }] },
    INPUT_DISPLMNT: { columns: original.INPUT_DISPLMNT.columns, rows },
  };
  if (!keepTable) delete tables.INPUT_DISPLMNT;
  return tables;
}

/** A pre-flight from tables, read through the app's own ACCDB source. */
async function preFlightOf(tables, caseIds, name = 'displacement.accdb') {
  const source = await readLfeaAccdbSource(
    { name, arrayBuffer: async () => BM4L.buffer.slice(0) },
    { readTables: async (_bytes, names) => Object.fromEntries(names.filter((n) => tables[n]).map((n) => [n, structuredClone(tables[n])])) },
  );
  let preFlight = prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds: caseIds }));
  assert.notEqual(preFlight.status, 'BLOCK', JSON.stringify(preFlight.preparation?.findings?.filter((f) => f.disposition === 'BLOCK')));
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Displacement check.' });
  }
  return { source, preFlight };
}
function solve(preFlight, caseIds) {
  const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight, { requestedCaseIds: caseIds });
  return new Map(state.execution.caseExecutions.map((row) => {
    assert.equal(row.executionStatus, 'QUALIFIED', `${row.caseId} qualified`);
    return [row.caseId, row.execution];
  }));
}
const caseIdsOf = (preFlight) => preFlight.preparation.physicalPreparation.physicalCases.map((row) => row.caseId);
const at = (execution, field, dof) => execution[field]
  .filter((row) => row.nodeId.endsWith(`.N${NODE}`) && row.dof === dof).reduce((sum, row) => sum + row.value, 0);
const largest = (rows) => Math.max(...rows.map((row) => Math.abs(row.value)));
/** The largest difference over every (node, DOF) of a field, summed per node and DOF. */
function largestDifference(left, right, field) {
  const sum = (rows) => rows.reduce((map, row) => map.set(`${row.nodeId}:${row.dof}`, (map.get(`${row.nodeId}:${row.dof}`) ?? 0) + row.value), new Map());
  const [a, b] = [sum(left[field]), sum(right[field])];
  assert.deepEqual([...a.keys()].sort(), [...b.keys()].sort(), `${field}: the same nodes and DOFs`);
  return Math.max(...[...a].map(([key, value]) => Math.abs(value - b.get(key))));
}

// DISP-01 --------------------------------------------------------------------
const anchored = await preFlightOf(original, CASES, 'BM4_L.ACCDB');
const zero = await preFlightOf(withDisplacement([[1, [0, 0, 0, 0, 0, 0]]]), CASES);
for (const caseId of CASES) {
  assert.ok(caseIdsOf(anchored.preFlight).includes(caseId), `${caseId} built for BM4_L`);
  assert.ok(caseIdsOf(zero.preFlight).includes(caseId), `${caseId} built with a specified displacement (T2/T3 were not before)`);
}
const anchoredRun = solve(anchored.preFlight, CASES);
const zeroRun = solve(zero.preFlight, CASES);
let worstMove = 0;
let worstReaction = 0;
for (const caseId of CASES) {
  const [base, held] = [anchoredRun.get(caseId), zeroRun.get(caseId)];
  worstMove = Math.max(worstMove, largestDifference(held, base, 'displacement') / Math.max(1e-3, largest(base.displacement)));
  worstReaction = Math.max(worstReaction, largestDifference(held, base, 'reactions') / largest(base.reactions));
}
assert.ok(worstMove < 1e-9 && worstReaction < 1e-9, `zero displacement = anchor (move ${worstMove}, reaction ${worstReaction})`);
console.log(`LFEA-DISP-01 PASS node ${NODE}'s anchor as a zero displacement: ${CASES.length} cases equal to 1e-9 (relative difference ${Math.max(worstMove, worstReaction).toExponential(1)})`);

// DISP-02 --------------------------------------------------------------------
const moved = await preFlightOf(withDisplacement([
  [1, [0, 5, 0, 0, 0, 0]],
  [2, [null, 7, null, null, null, null]],
  [3, [null, -3, null, null, null, 0.2]],
]), CASES);
const movedRun = solve(moved.preFlight, CASES);
const expected = {
  'IXP-W': [0, 0], 'IXP-WP': [0, 0], 'IXP-HYD': [0, 0],
  'IXP-WPT': [0.005, 0], 'IXP-WPT2': [0.007, 0], 'IXP-WPT3': [-0.003, 0.2 * Math.PI / 180],
};
for (const [caseId, [uy, rz]] of Object.entries(expected)) {
  const execution = movedRun.get(caseId);
  assert.ok(Math.abs(at(execution, 'displacement', 'UY') - uy) < 1e-12, `${caseId}: UY ${at(execution, 'displacement', 'UY')} vs ${uy}`);
  assert.ok(Math.abs(at(execution, 'displacement', 'RZ') - rz) < 1e-12, `${caseId}: RZ ${at(execution, 'displacement', 'RZ')} vs ${rz}`);
  for (const dof of ['UX', 'UZ', 'RX', 'RY']) assert.ok(Math.abs(at(execution, 'displacement', dof)) < 1e-12, `${caseId}: ${dof} held`);
}
const ledger = moved.preFlight.preparation.physicalPreparation.loadLedger;
assert.ok(ledger.some((row) => row.ledgerId.startsWith('IXLOAD:DISPLACEMENT-D2:') && row.caseIds.includes('IXP-WPT2')), 'D2 rides with T2');
assert.ok(ledger.some((row) => row.ledgerId.startsWith('IXLOAD:DISPLACEMENT-D3:') && row.caseIds.includes('IXP-WPT3')), 'D3 rides with T3');
console.log('LFEA-DISP-02 PASS D1, D2 and D3 move the node by exactly their own values in WPT, WPT2 and WPT3 (5, 7 and -3 mm; 0.2 deg), held in W, W+P1 and HYD');

// DISP-03 --------------------------------------------------------------------
const accdbBundle = parseAccdbModelHealthSource(withDisplacement([
  [1, [0, 5, 0, 0, 0, 0]], [2, [null, 7, null, null, null, null]], [3, [null, -3, null, null, null, 0.2]], [4, [1, null, null, null, null, null]],
]), { source: 'check', fileName: 'check.accdb' });
const accdbFeature = accdbBundle.elementRecords.flatMap((row) => row.childFeatures).find((row) => row.kind === 'DISPLACEMENTS');
assert.ok(accdbFeature, 'the ACCDB set is a DISPLACEMENTS record');
const xml = readFileSync('benchmarks/LFEA/BM4/InputXML_BM4.xml', 'utf8');
const firstElementEnd = xml.indexOf('</PIPINGELEMENT>');
const node = xml.slice(xml.lastIndexOf('<PIPINGELEMENT', firstElementEnd), firstElementEnd).match(/FROM_NODE="([^"]+)"/u)[1];
const tag = `<DISPLACEMENTS DISP_NUM="1" NODE_NUM="${node}">`
  + '<VECTOR NUMBER="1" DX="0.000000" DY="5.000000" DZ="0.000000" RX="0.000000" RY="0.000000" RZ="0.000000"/>'
  + '<VECTOR NUMBER="2" DX="-1.010100" DY="7.000000" DZ="-1.010100" RX="-1.010100" RY="-1.010100" RZ="-1.010100"/>'
  + '<VECTOR NUMBER="3" DX="-1.010100" DY="-3.000000" DZ="-1.010100" RX="-1.010100" RY="-1.010100" RZ="0.200000"/>'
  + '<VECTOR NUMBER="4" DX="1.000000" DY="-1.010100" DZ="-1.010100" RX="-1.010100" RY="-1.010100" RZ="-1.010100"/>'
  + '</DISPLACEMENTS>';
const xmlBundle = parseInputXmlModelHealthSource(`${xml.slice(0, firstElementEnd)}${tag}${xml.slice(firstElementEnd)}`);
const xmlFeature = xmlBundle.elementRecords.flatMap((row) => row.childFeatures).find((row) => row.kind === 'DISPLACEMENTS');
assert.ok(xmlFeature, 'the InputXML tag is a DISPLACEMENTS record');
const accdbFactor = sourceRawLengthToSiFactor(accdbBundle);
const xmlFactor = declaredLengthToSiFactor(xmlBundle.geometry.summary?.inputXmlLengthUnit ?? xmlBundle.geometry.unit);
assert.equal(accdbFactor, 1e-3, 'BM4_L lengths are mm');
assert.equal(xmlFactor, 1e-3, 'BM4 InputXML lengths are mm');
const [fromAccdb, fromXml] = [
  classifySpecifiedDisplacement(accdbFeature, accdbFactor, new Set([String(NODE)])),
  classifySpecifiedDisplacement(xmlFeature, xmlFactor, new Set([String(Number(node))])),
];
for (const key of ['heldDofs', 'd1Values', 'd2Values', 'd3Values', 'otherVectorsWithValues', 'unitsResolvable']) {
  assert.deepEqual(fromAccdb[key], fromXml[key], `${key} agrees between ACCDB and InputXML`);
}
assert.deepEqual(fromAccdb.heldDofs, ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ']);
assert.equal(fromAccdb.otherVectorsWithValues, 1, 'D4 counted, not applied');
console.log('LFEA-DISP-03 PASS the ACCDB record and the same InputXML tag classify alike: six held DOFs, D1-D3 in metres and radians, D4 counted');

// DISP-04 --------------------------------------------------------------------
const finding = (preFlight, code) => JSON.stringify(preFlight.diagnostics).includes(code);
const withoutTable = await preFlightOf(Object.fromEntries(Object.entries(original).filter(([name]) => name !== 'INPUT_DISPLMNT')), ['IXP-W'], 'BM4_L.ACCDB');
const withEmptyTable = await preFlightOf(original, ['IXP-W'], 'BM4_L.ACCDB');
assert.equal(withEmptyTable.preFlight.preparation.semanticHash, withoutTable.preFlight.preparation.semanticHash, 'an empty INPUT_DISPLMNT changes nothing');
assert.equal(withEmptyTable.source.tables.INPUT_DISPLMNT, undefined, 'an empty INPUT_DISPLMNT is not sealed into the identity');
assert.equal(finding(zero.preFlight, 'ACCDB_DISPLACEMENT_NOT_APPLIED'), false, 'read displacements are not listed as not applied');
assert.ok(zero.source.tables.INPUT_DISPLMNT.rows.length === 1, 'a displacement table with rows is sealed into the identity');
const noTable = await preFlightOf(withDisplacement([[1, [0, 5, 0, 0, 0, 0]]], { keepTable: false }), ['IXP-W']);
assert.equal(finding(noTable.preFlight, 'ACCDB_DISPLACEMENT_NOT_APPLIED'), true, 'a pointer with no table keeps the finding');
const otherPointer = await preFlightOf(withDisplacement([[1, [0, 5, 0, 0, 0, 0]]], { pointerOnElement: 2 }), ['IXP-W']);
assert.equal(finding(otherPointer.preFlight, 'ACCDB_DISPLACEMENT_NOT_APPLIED'), true, 'a pointer with no rows keeps the finding');
const d4 = await preFlightOf(withDisplacement([[1, [0, 5, 0, 0, 0, 0]], [4, [null, 9, null, null, null, null]]]), ['IXP-W', 'IXP-WPT']);
assert.equal(finding(d4.preFlight, 'ACCDB_DISPLACEMENT_VECTORS_NOT_RUN'), true, 'a non-zero D4 is named');
assert.equal(finding(moved.preFlight, 'ACCDB_DISPLACEMENT_VECTORS_NOT_RUN'), false, 'D1-D3 alone raise no advisory');
const d4Run = solve(d4.preFlight, ['IXP-W', 'IXP-WPT']);
assert.ok(Math.abs(at(d4Run.get('IXP-WPT'), 'displacement', 'UY') - 0.005) < 1e-12, 'D4 does not move the node in WPT');
console.log('LFEA-DISP-04 PASS identity unchanged without displacements; read ones drop the finding, unread ones keep it; D4 named, not run');

// DISP-05 --------------------------------------------------------------------
const joinTables = {
  INPUT_UNITS: original.INPUT_UNITS,
  INPUT_BASIC_ELEMENT_DATA: { rows: [{ ELEMENTID: 1, FROM_NODE: 10, TO_NODE: 20 }, { ELEMENTID: 2, FROM_NODE: 21, TO_NODE: 30 }] },
  INPUT_NODAL_COORDINATES: { rows: [
    { FROM_NODE: 10, TO_NODE: 20, FROM_NODE_X: 0, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: 1000, TO_NODE_Y: 0, TO_NODE_Z: 0 },
    { FROM_NODE: 21, TO_NODE: 30, FROM_NODE_X: 1000, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: 2000, TO_NODE_Y: 0, TO_NODE_Z: 0 },
  ] },
  INPUT_RESTRAINTS: { rows: [{ NODE_NUM: 20, CNODE: 21, RES_TYPEID: 1, STIFFNESS: UNSET }] },
  INPUT_SIFTEES: { rows: [] },
  INPUT_DISPLMNT: { rows: [{ DISP_PTR: 1, DISP_NUM: 1, NODE_NUM: 21, VECTOR_NUM: 1, DY: 5 }] },
};
const joined = joinAccdbConnectedAnchors(joinTables).tables;
assert.equal(Number(joined.INPUT_DISPLMNT.rows[0].NODE_NUM), 20, 'the displacement moves to the joined node');
assert.equal(joinAccdbConnectedAnchors({ ...joinTables, INPUT_DISPLMNT: undefined }).tables.INPUT_DISPLMNT, undefined, 'no table, none added');
console.log('LFEA-DISP-05 PASS a displacement on a node a CNODE anchor joins moves with the joined node');

console.log(JSON.stringify({
  check: 'lfea-accdb-displacement', status: 'PASS', seconds: Math.round((Date.now() - started) / 1000), node: NODE,
  zeroDisplacementVsAnchorRelative: Math.max(worstMove, worstReaction),
}));
