#!/usr/bin/env node
/**
 * Every raw ACCDB value reaches the solver in SI, whatever units the file is
 * written in (docs/NEXT-5-STEPS.md, step 3).
 *
 * An ACCDB bundle declares lengthUnit 'm' because its node coordinates are
 * converted, while its child features' raw attributes (GAP, DIAMETER2,
 * STIFFNESS) stay in the file's own units. Reading GAP against 'm' made a 3 mm
 * gap 3 m (2026-12-04). The audit found the same trap on spring rates, twice:
 *   - an ACCDB restraint STIFFNESS had no factor at all, so any declared rate
 *     stopped the model as unresolved;
 *   - CAESAR states stiffness in its own unit (ACCDB TRANS, InputXML
 *     <TRANS_STIFF>), not force over length. BM1, BM4 and BM4_L write lengths
 *     in mm and stiffness in N/cm, so the InputXML reading (N/mm) made a
 *     declared rate ten times too stiff.
 *
 * Checked here:
 *   1. the stiffness labels and factors, for both formats;
 *   2. BM4_L with one support given a 175 N/mm spring (TRANS "N./mm.") compiles
 *      it at 175,000 N/m, and with BM4_L's own TRANS "N./cm." at 17,500 N/m;
 *   3. BM4_L, with a 3 mm gap and that spring added, restated in inches,
 *      pounds, psi, lb/cu.in and F (every coordinate, size, gap, stiffness,
 *      rigid weight, force, pressure, modulus, density and temperature
 *      converted, INPUT_UNITS changed to match), solves IXP-WPT to the same
 *      displacements and reactions as the millimetre model, to 1e-6 of the
 *      largest value of each kind.
 *
 *   node scripts/lfea-accdb-raw-units-check.mjs [--deliberate-break]
 * --deliberate-break leaves one restated RIGID_WGT in newtons, and must fail.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { resolveAccdbUnitScale } from '../src/core/geometry/adapters/accdb-unit-system.js';
import { parseInputXmlUnitSystem } from '../src/core/geometry/adapters/inputxml-unit-system.js';
import { inputXmlToCanonicalGeometry } from '../src/core/geometry/adapters/inputXmlToCanonicalGeometry.js';
import {
  LBF_PER_INCH_IN_N_PER_M, sourceRawForceToSiFactor, sourceRawLengthToSiFactor, sourceRawStiffnessToSiFactor,
  stiffnessLabelToSiFactor, stiffnessUnitDefaultDiagnostics, LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT,
} from '../src/core/linear-piping-analysis-consumer/source-raw-units.js';

const deliberateBreak = process.argv.includes('--deliberate-break');
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.abs(expected), `${label}: ${actual} vs ${expected}`);

// --- 1. Labels and factors ---------------------------------------------------
near(stiffnessLabelToSiFactor('N./mm.'), 1000, 'N./mm.');
near(stiffnessLabelToSiFactor('N./cm.'), 100, 'N./cm.');
near(stiffnessLabelToSiFactor('N. / cm.'), 100, 'InputXML "N. / cm."');
near(stiffnessLabelToSiFactor('lb./in.'), LBF_PER_INCH_IN_N_PER_M, 'lb./in.');
near(stiffnessLabelToSiFactor('kN/m'), 1000, 'kN/m');
assert.equal(stiffnessLabelToSiFactor('N.'), null, 'A force is not a stiffness.');
assert.equal(stiffnessLabelToSiFactor('furlong/fortnight'), null);

const bytes = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const bm4lUnits = (await readAccdbNamedTables(bytes, ['INPUT_UNITS'], [])).INPUT_UNITS.rows[0];
const trans = resolveAccdbUnitScale(bm4lUnits, 'translationalStiffness');
assert.equal(bm4lUnits.TRANS, 'N./cm.', 'BM4_L states stiffness in N/cm while its lengths are mm.');
assert.equal(trans.basis, 'LABEL');
near(trans.factor, 100, 'BM4_L TRANS');
const fromFactor = resolveAccdbUnitScale({ ...bm4lUnits, TRANS: 'newtons per centimetre' }, 'translationalStiffness');
assert.equal(fromFactor.basis, 'FILE_CONVERSION_FACTOR', 'An unknown TRANS label falls back to CTRANS, labelled.');
assert.ok(Math.abs(fromFactor.factor / 100 - 1) < 1e-5);
assert.equal(fromFactor.diagnostic.code, 'ACCDB_UNIT_FACTOR_FROM_FILE');
assert.equal(resolveAccdbUnitScale({ ...bm4lUnits, TRANS: 'N./mm.' }, 'translationalStiffness').factor, null,
  'A TRANS label that disagrees with CTRANS converts nothing.');

const bm4Xml = readFileSync('benchmarks/LFEA/BM4/InputXML_BM4.xml', 'utf8');
const bm4Units = parseInputXmlUnitSystem(bm4Xml, 'mm', []);
assert.equal(bm4Units.lengthUnit, 'mm');
near(bm4Units.translationalStiffness.scale, 100, 'BM4 InputXML <TRANS_STIFF> "N. / cm."');
const bm4Geometry = inputXmlToCanonicalGeometry(bm4Xml, { unit: 'mm' });
near(sourceRawStiffnessToSiFactor({ unitSystem: bm4Units, geometry: bm4Geometry }), 100,
  'BM4 InputXML spring rates are N/cm, not N/mm');
near(sourceRawForceToSiFactor({ unitSystem: bm4Units, geometry: bm4Geometry }), 1, 'BM4 InputXML forces are N');
const bare = { rawToSi: { length: 0.0254, force: 4.4482216152605, translationalStiffness: null } };
near(sourceRawLengthToSiFactor({ unitSystem: bare }), 0.0254, 'ACCDB rawToSi.length');
assert.equal(sourceRawStiffnessToSiFactor({ unitSystem: bare }), null, 'An unresolved stiffness is null, never 1.');
// The InputXML fallback (no <TRANS_STIFF>) is labelled where a rate uses it, and nowhere else.
const sprung = [{ childFeatures: [{ kind: 'RESTRAINT', sourceFeatureId: 'PIPINGELEMENT[1]/RESTRAINT[0]', rawAttributes: { STIFFNESS: '400.000000' } },
  { kind: 'RESTRAINT', sourceFeatureId: 'PIPINGELEMENT[1]/RESTRAINT[1]', rawAttributes: { STIFFNESS: '-1.010100' } }] }];
const labelled = stiffnessUnitDefaultDiagnostics({ unitSystem: { declared: true, translationalStiffness: null }, elementRecords: sprung });
assert.deepEqual(labelled.map((row) => [row.code, row.disposition, row.sourceFeatureIds]),
  [[LFEA_STIFFNESS_UNIT_FORCE_PER_LENGTH_DEFAULT, 'ADVISORY', ['PIPINGELEMENT[1]/RESTRAINT[0]']]]);
assert.equal(stiffnessUnitDefaultDiagnostics({ unitSystem: bm4Units, elementRecords: sprung }).length, 0, 'A file with <TRANS_STIFF> needs no label.');
assert.equal(stiffnessUnitDefaultDiagnostics({ unitSystem: bare, elementRecords: sprung }).length, 0, 'Nor does an ACCDB.');

// --- Shared: BM4_L through the app's own ACCDB path, tables changed in memory --
const Y_TWO_WAY = 3; // CAESAR RES_TYPEID 3: Y
const GUIDE = 8;
async function preFlightOf(mutate, caseIds) {
  const source = await readLfeaAccdbSource(
    { name: 'RAW-UNITS.ACCDB', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
    { readTables: async (b, names, log) => { const read = structuredClone(await readAccdbNamedTables(b, names, log)); mutate(read); return read; } },
  );
  const preFlight = prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds: caseIds }));
  assert.notEqual(preFlight.status, 'BLOCK', `The model must prepare: ${JSON.stringify(preFlight.preparation?.findings?.filter((row) => row.disposition === 'BLOCK').map((row) => row.code))}`);
  return preFlight.solveAuthorized ? preFlight : authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Deterministic raw-unit verification.',
  });
}
const sprungRow = (tables) => tables.INPUT_RESTRAINTS.rows.find((row) => row.RES_TYPEID === Y_TWO_WAY && !(row.CNODE > 0));
const nodeOf = (row) => String(Math.round(row.NODE_NUM));

// --- 2. A declared spring rate reaches the solver in N/m ---------------------
async function compiledSpring(stiffness, transLabel, transFactor) {
  let node = null;
  const preFlight = await preFlightOf((tables) => {
    const row = sprungRow(tables);
    assert.ok(row, 'BM4_L has a two-way Y support to give a spring.');
    row.STIFFNESS = stiffness;
    node = nodeOf(row);
    Object.assign(tables.INPUT_UNITS.rows[0], { TRANS: transLabel, CTRANS: transFactor });
  }, ['IXP-W']);
  const structural = preFlight.preparation.structuralPreparation;
  const binding = structural.constraintBindings.find((row) => row.sourceNodeId === node && row.targetDofs?.includes('UY'));
  assert.ok(binding, `The spring at node ${node} is bound.`);
  const constraint = structural.compilation.model.constraints.find((row) => row.constraintId === binding.declarationIds[0]);
  assert.equal(constraint?.behavior, 'LINEAR_SPRING', 'A declared rate compiles as a spring, not as rigid.');
  return { node, stiffness: constraint.stiffness };
}
const perMm = await compiledSpring(175, 'N./mm.', LBF_PER_INCH_IN_N_PER_M / 1000);
near(perMm.stiffness, 175000, '175 N/mm reaches the solver as 175,000 N/m');
const perCm = await compiledSpring(175, 'N./cm.', bm4lUnits.CTRANS);
near(perCm.stiffness, 17500, 'Under BM4_L\'s own TRANS "N./cm.", 175 is 17,500 N/m');

// --- 3. The same model in inches and pounds ----------------------------------
const MM = 1e-3; const IN = 0.0254;
const N = 1; const LBF = 4.4482216152605;
const NM = 1; const INLB = 0.1129848290276167;
const KPA = 1e3; const PSI = 6894.757293168;
const KG_CUCM = 1e6; const LB_CUIN = 27679.9047102;
const N_CM = 100;
const length = MM / IN; const force = N / LBF; const moment = NM / INLB;
const stress = KPA / PSI; const density = KG_CUCM / LB_CUIN; const stiffness = N_CM / LBF_PER_INCH_IN_N_PER_M;
const fahrenheit = (celsius) => celsius * 9 / 5 + 32;
const RESTATED = Object.freeze({
  INPUT_BASIC_ELEMENT_DATA: {
    DELTA_X: length, DELTA_Y: length, DELTA_Z: length, DIAMETER: length, WALL_THICK: length,
    INSUL_THICK: length, CORR_ALLOW: length, REFRACT_THK: length, CLAD_THK: length,
    ...Object.fromEntries(['PRESSURE1', 'PRESSURE2', 'PRESSURE3', 'PRESSURE4', 'PRESSURE5', 'PRESSURE6', 'PRESSURE7',
      'PRESSURE8', 'PRESSURE9', 'HYDRO_PRESSURE'].map((name) => [name, stress])),
    ...Object.fromEntries(['MODULUS', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `HOT_MOD${i}`)].map((name) => [name, stress])),
    PIPE_DENSITY: density, INSUL_DENSITY: density, FLUID_DENSITY: density, REFRACT_DENSITY: density, CLAD_DENSITY: density,
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [`TEMP_EXP_C${i}`, fahrenheit])),
  },
  INPUT_NODAL_COORDINATES: Object.fromEntries(['FROM_NODE_X', 'FROM_NODE_Y', 'FROM_NODE_Z', 'TO_NODE_X', 'TO_NODE_Y', 'TO_NODE_Z'].map((name) => [name, length])),
  INPUT_USER_NODAL_COORDINATES: { NODE_X: length, NODE_Y: length, NODE_Z: length },
  INPUT_BENDS: { RADIUS: length },
  INPUT_REDUCERS: { DIAMETER2: length, THICKNESS2: length, R1: length, R2: length, L2: length },
  INPUT_RIGIDS: { RIGID_WGT: force },
  INPUT_RESTRAINTS: { GAP: length, STIFFNESS: stiffness },
  INPUT_FORCMNT: { FX: force, FY: force, FZ: force, MX: moment, MY: moment, MZ: moment },
});
const ENGLISH_UNITS = Object.freeze({
  LENGTH: 'in.', CLENGTH: 1, FORCE: 'lb.', CFORCE: 1, MOMENT_IN: 'in.lb.', CMOMENT_IN: 1,
  STRESS: 'lb./sq.in.', CSTRESS: 1, PRESSURE: 'lb./sq.in.', CPRESSURE: 1, EMODULUS: 'lb./sq.in.', CEMOD: 1,
  PIPE_DENSITY: 'lb./cu.in.', CPDENS: 1, INSUL_DENSITY: 'lb./cu.in.', CIDENS: 1, FLUID_DENSITY: 'lb./cu.in.', CFDENS: 1,
  TEMP: 'F', CTEMP: 1, TRANS: 'lb./in.', CTRANS: 1, COMP_LEN: 'in.', CCOMPLEN: 1, DIAMETER: 'in.', CDIAMETER: 1,
  THICKNESS: 'in.', CTHICKNESS: 1,
});
const isSet = (value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value + 1.0101) > 0.001
  && Math.abs(value + 2.0202) > 0.001;
let gappedNode = null;
const addGapAndSpring = (tables) => {
  const guide = tables.INPUT_RESTRAINTS.rows.find((row) => row.RES_TYPEID === GUIDE && !(row.CNODE > 0));
  guide.GAP = 3; // mm
  gappedNode = nodeOf(guide);
  sprungRow(tables).STIFFNESS = 1750; // N/cm (BM4_L's TRANS) = 175 N/mm
};
const restate = (tables) => {
  addGapAndSpring(tables);
  let restated = 0;
  for (const [table, fields] of Object.entries(RESTATED)) {
    for (const row of tables[table]?.rows ?? []) {
      for (const [field, convert] of Object.entries(fields)) {
        if (!isSet(row[field]) || row[field] === 0) continue;
        row[field] = typeof convert === 'function' ? convert(row[field]) : row[field] * convert;
        restated += 1;
      }
    }
  }
  if (deliberateBreak) tables.INPUT_RIGIDS.rows[0].RIGID_WGT /= force;
  Object.assign(tables.INPUT_UNITS.rows[0], ENGLISH_UNITS);
  assert.ok(restated > 1000, `The restatement touches every dimensioned value (${restated}).`);
};

const started = Date.now();
const solve = async (mutate) => {
  const state = createLfeaNativeExecutionAuthority().run(await preFlightOf(mutate, ['IXP-WPT']));
  assert.equal(state.currentness, 'CURRENT', `IXP-WPT must solve: ${state.error ?? state.reason ?? ''}`);
  return state.execution.caseExecutions.find((row) => row.caseId === 'IXP-WPT').execution;
};
const metric = await solve(addGapAndSpring);
const english = await solve(restate);

const local = (id) => String(id).slice(String(id).indexOf('.N') + 1);
const keyed = (rows) => new Map(rows.map((row) => [`${local(row.nodeId)} ${row.dof}`, row.value]));
const KINDS = Object.freeze({ translation: ['UX', 'UY', 'UZ'], rotation: ['RX', 'RY', 'RZ'] });
const worstOf = (label, ours, theirs) => {
  const a = keyed(ours); const b = keyed(theirs);
  assert.deepEqual([...b.keys()].sort(), [...a.keys()].sort(), `${label}: the same nodes and DOFs.`);
  const result = {};
  for (const [kind, dofs] of Object.entries(KINDS)) {
    const keys = [...a.keys()].filter((key) => dofs.includes(key.split(' ')[1]));
    const scale = Math.max(...keys.map((key) => Math.abs(a.get(key))));
    const worst = Math.max(...keys.map((key) => Math.abs(a.get(key) - b.get(key))));
    assert.ok(scale > 0, `${label} ${kind}: nonzero.`);
    assert.ok(worst <= 1e-6 * scale, `${label} ${kind}: inches and pounds differ by ${worst} (scale ${scale}).`);
    result[kind] = { values: keys.length, scale, worstRelative: worst / scale };
  }
  return result;
};
const displacements = worstOf('Displacements', metric.displacement, english.displacement);
const reactions = worstOf('Reactions', metric.reactions, english.reactions);
const gap = metric.reactions.filter((row) => local(row.nodeId) === `N${gappedNode}`);
assert.ok(gap.length > 0, `The gapped guide at ${gappedNode} reports a reaction row.`);

console.log(JSON.stringify({
  check: 'lfea-accdb-raw-units',
  status: 'PASS',
  springNmm: { node: perMm.node, nPerM: perMm.stiffness },
  springNcm: { nPerM: perCm.stiffness },
  inchesAndPounds: { gappedNode, displacements, reactions, seconds: Math.round((Date.now() - started) / 1000) },
}, null, 2));
