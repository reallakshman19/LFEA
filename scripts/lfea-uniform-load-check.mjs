#!/usr/bin/env node
/**
 * Uniform loads in g (CAESAR U1, U2, ...; step 4 of docs/NEXT-5-STEPS-2026-12-06.md).
 *
 * The ACCDB adapter reads INPUT_UNIFORM, carried forward by element order as
 * CAESAR does; each vector is a multiple of the element's own weight. Cases:
 * Un alone, and W+P1+T1 with each vertical vector paired with each other
 * vector, both senses (inputxml-linear-uniform-load-cases.js).
 *
 * UNIF-01  A cantilever (one straight pipe, BM4_L's section, anchored at one
 *          end) under 1 g sideways: the anchor carries -wL and -wL^2/2,
 *          closed form, to 1e-9; W gives wL and the same moment about the
 *          other axis.
 * UNIF-02  The same with a reducer (BM4_L's 20220-20230): a reducer replaces
 *          every line load with its own condensed weight, so the uniform load
 *          must reach it through the condensation. 1 g sideways carries the
 *          reducer's whole W weight sideways, to 1e-9.
 * UNIF-03  Combinations on the cantilever: W+P1+T1+U1 and W+P1+T1-U1 are
 *          W+P1+T1 plus and minus U1 alone, to 1e-9 (a cantilever is
 *          statically determinate: T1 and P1 add no reaction).
 * UNIF-04  BM4_L with U1 0.16 g X, U2 0.107 g Y, U3 0.16 g Z on its first
 *          element (carried to all 96): the case list is U1-U3 and CAESAR's
 *          eight W+T1+P1 +/- U1 +/- U2, +/- U2 +/- U3; U = 1 g downward alone
 *          reproduces W to 1e-9 on the whole model (bends, tees, rigids,
 *          reducers); U1 alone is carried by the supports, 0.16 of W, in X.
 * UNIF-05  Identity and findings: BM4_L without uniform loads keeps its
 *          identity and gets no U case; uniform loads the run cannot apply
 *          (table missing, or a vector in force per length) keep the
 *          ACCDB_UNIFORM_LOAD_NOT_APPLIED finding; read ones do not.
 * UNIF-06  Friction (owner decision 2026-12-07): with support friction on,
 *          its default, a uniform-load combination on BM4_L is solved without
 *          it, as CAESAR ran its seismic cases, and gives exactly the
 *          friction-off answer; W+P1+T1 in the same run keeps its friction.
 *          The record and the Results line say so; a run without such a
 *          case has no such block.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccdbNamedTables } from '../src/core/fea-benchmarks/caesar-accdb-reader-core.js';
import { createLfeaAccdbIntake, prepareLfeaAccdbPreFlight, readLfeaAccdbSource } from '../src/workspace/lfea-accdb-source.js';
import { authorizeLinearPipingInputXmlPreFlight } from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { lfeaSupportFrictionLabel } from '../src/lfea/unilateral-active-set.js';
import { LFEA_SUPPORT_FRICTION_STATUS } from '../src/lfea/support-friction.js';
import {
  LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT,
  LFEA_UNIFORM_LOAD_FRICTION_FREE,
  LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER,
  LFEA_UNIFORM_LOAD_SOURCE,
} from '../src/core/linear-piping-analysis-consumer/inputxml-linear-uniform-load-cases.js';

const BM4L = new Uint8Array(readFileSync('benchmarks/LFEA/BM4/BM4_L/BM4_L.ACCDB'));
const TABLES = [
  'INPUT_BASIC_ELEMENT_DATA', 'INPUT_BENDS', 'INPUT_CONTROL', 'INPUT_FORCMNT', 'INPUT_NODAL_COORDINATES',
  'INPUT_OFFSETS', 'INPUT_REDUCERS', 'INPUT_RESTRAINTS', 'INPUT_RIGIDS', 'INPUT_SIFTEES', 'INPUT_UNITS', 'INPUT_UNIFORM',
];
const original = await readAccdbNamedTables(BM4L, TABLES, []);
const UNSET = -1.01010000705719;
const close = (actual, expected, label, scale = Math.abs(expected)) => assert.ok(
  Math.abs(actual - expected) <= 1e-9 * Math.max(1, scale), `${label}: ${actual} vs ${expected}`);

/** A pre-flight from tables, read through the app's own ACCDB source. */
async function preFlightOf(tables, caseIds, name = 'uniform.accdb') {
  const source = await readLfeaAccdbSource(
    { name, arrayBuffer: async () => BM4L.buffer.slice(0) },
    { readTables: async (_bytes, names) => Object.fromEntries(names.filter((n) => tables[n]).map((n) => [n, structuredClone(tables[n])])) },
  );
  let preFlight = prepareLfeaAccdbPreFlight(source, createLfeaAccdbIntake(source, { requestedProfileId: undefined, requestedCaseIds: caseIds }));
  assert.notEqual(preFlight.status, 'BLOCK', JSON.stringify(preFlight.preparation?.findings?.filter((f) => f.disposition === 'BLOCK')));
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Uniform load check.' });
  }
  return { source, preFlight };
}
function solve(preFlight, caseIds, options = { supportFriction: false }) {
  const state = createLfeaNativeExecutionAuthority(options).run(preFlight, { requestedCaseIds: caseIds });
  const byCase = new Map(state.execution.caseExecutions.map((row) => {
    assert.equal(row.executionStatus, 'QUALIFIED', `${row.caseId} qualified`);
    return [row.caseId, row.execution];
  }));
  return Object.assign(byCase, { record: state.execution.unilateralActiveSet });
}
const reaction = (execution, node, dof) => execution.reactions
  .filter((row) => row.nodeId.endsWith(`N${node}`) && row.dof === dof).reduce((sum, row) => sum + row.value, 0);
const total = (execution, dof) => execution.reactions.filter((row) => row.dof === dof).reduce((sum, row) => sum + row.value, 0);
const uniformRows = (vectors, utype = 1) => ({
  columns: original.INPUT_UNIFORM.columns,
  rows: vectors.map(([x, y, z], index) => ({
    JOBNAME: 'CHECK', ISSUE_NO: '', UPDATE_TIME: '', UNIF_PTR: 1, VECTOR_NUM: index + 1,
    UX: x ?? UNSET, UY: y ?? UNSET, UZ: z ?? UNSET, UTYPE: utype,
  })),
});
const empty = (name) => ({ columns: original[name].columns, rows: [] });

/**
 * A one-element cantilever from 10 to 20, anchored at 10, built from a BM4_L
 * element row (its section, material and contents; fields it inherits are
 * taken from BM4_L's first element).
 */
function cantilever(elementId, delta, extra = {}) {
  const first = original.INPUT_BASIC_ELEMENT_DATA.rows[0];
  const own = original.INPUT_BASIC_ELEMENT_DATA.rows.find((row) => row.ELEMENTID === elementId);
  const merged = Object.fromEntries(Object.entries(own).map(([key, value]) => [
    key, Math.abs(Number(value) - UNSET) < 1e-3 ? first[key] : value]));
  const row = {
    ...merged, ELEMENTID: 1, FROM_NODE: 10, TO_NODE: 20, DELTA_X: delta[0], DELTA_Y: delta[1], DELTA_Z: delta[2],
    BEND_PTR: 0, RIGID_PTR: 0, REST_PTR: 1, DISP_PTR: 0, FORCMNT_PTR: 0, ULOAD_PTR: 1, SIF_PTR: 0, HGR_PTR: 0, ...extra,
  };
  const anchor = original.INPUT_RESTRAINTS.rows.find((r) => r.RES_TYPEID === 1);
  return {
    ...Object.fromEntries(['INPUT_BENDS', 'INPUT_FORCMNT', 'INPUT_OFFSETS', 'INPUT_RIGIDS', 'INPUT_SIFTEES'].map((n) => [n, empty(n)])),
    INPUT_UNITS: original.INPUT_UNITS,
    INPUT_CONTROL: { columns: original.INPUT_CONTROL.columns, rows: [{ ...original.INPUT_CONTROL.rows[0], NUMELT: 1, NUMBEND: 0, NUMRIGID: 0, NUMREST: 1, NUMFORCMNT: 0, NUMUNFLOAD: 1, NUMISECT: 0 }] },
    INPUT_BASIC_ELEMENT_DATA: { columns: original.INPUT_BASIC_ELEMENT_DATA.columns, rows: [row] },
    INPUT_NODAL_COORDINATES: { columns: original.INPUT_NODAL_COORDINATES.columns, rows: [{
      ...original.INPUT_NODAL_COORDINATES.rows[0], FROM_NODE: 10, TO_NODE: 20,
      FROM_NODE_X: 0, FROM_NODE_Y: 0, FROM_NODE_Z: 0, TO_NODE_X: delta[0], TO_NODE_Y: delta[1], TO_NODE_Z: delta[2],
    }] },
    INPUT_RESTRAINTS: { columns: original.INPUT_RESTRAINTS.columns, rows: [{ ...anchor, NODE_NUM: 10, REST_PTR: 1, FRIC_COEF: UNSET }] },
    INPUT_REDUCERS: row.REDUCER_PTR > 0
      ? { columns: original.INPUT_REDUCERS.columns, rows: original.INPUT_REDUCERS.rows.filter((r) => r.RED_PTR === row.REDUCER_PTR) }
      : empty('INPUT_REDUCERS'),
    INPUT_UNIFORM: uniformRows([[null, null, 1]]),
  };
}

// UNIF-01 --------------------------------------------------------------------
const L = 3; // m
const pipe = await preFlightOf(cantilever(4, [-L * 1000, 0, 0]), ['IXP-W', 'IXP-U1', 'IXP-WPT', 'IXP-WPT.PU1', 'IXP-WPT.MU1']);
const pipeLoad = pipe.preFlight.preparation.sourcePreparation.loadBindings[0];
const w = pipeLoad.gravity.lineForcePerLength;
assert.ok(w > 0 && pipeLoad.uniform.vectors.length === 1, 'the cantilever carries weight and one uniform vector');
const pipeSolved = solve(pipe.preFlight, ['IXP-W', 'IXP-U1', 'IXP-WPT', 'IXP-WPT.PU1', 'IXP-WPT.MU1']);
const U = pipeSolved.get('IXP-U1');
const W = pipeSolved.get('IXP-W');
close(reaction(U, 10, 'UZ'), -w * L, 'U1 (1 g in Z): anchor FZ = -wL');
close(reaction(U, 10, 'RY'), -w * L * L / 2, 'U1: anchor MY = -wL^2/2', w * L * L);
close(reaction(U, 10, 'UY'), 0, 'U1: no vertical reaction', w * L);
close(reaction(W, 10, 'UY'), w * L, 'W: anchor FY = wL');
close(reaction(W, 10, 'RZ'), -w * L * L / 2, 'W: anchor MZ = -wL^2/2', w * L * L);
console.log(`LFEA-UNIF-01 PASS cantilever ${L} m, w ${w.toFixed(2)} N/m: 1 g sideways gives FZ ${reaction(U, 10, 'UZ').toFixed(3)} N and MY ${reaction(U, 10, 'RY').toFixed(3)} N·m (closed form -wL, -wL²/2)`);

// UNIF-02 --------------------------------------------------------------------
const reducerRow = original.INPUT_BASIC_ELEMENT_DATA.rows.find((row) => row.ELEMENTID === 11);
const reducer = await preFlightOf(cantilever(11, [reducerRow.DELTA_X, reducerRow.DELTA_Y, reducerRow.DELTA_Z], { REDUCER_PTR: reducerRow.REDUCER_PTR }), ['IXP-W', 'IXP-U1']);
const reducerSolved = solve(reducer.preFlight, ['IXP-W', 'IXP-U1']);
const reducerWeight = reaction(reducerSolved.get('IXP-W'), 10, 'UY');
assert.ok(reducerWeight > 0);
close(reaction(reducerSolved.get('IXP-U1'), 10, 'UZ'), -reducerWeight, 'reducer: 1 g in Z carries its whole weight in Z');
close(reaction(reducerSolved.get('IXP-U1'), 10, 'UY'), 0, 'reducer: no vertical reaction under U1 alone', reducerWeight);
assert.notEqual(reducerWeight, w * Math.hypot(reducerRow.DELTA_Y, reducerRow.DELTA_Z) / 1000, 'the reducer weighs itself as ten cylinders, not as its From section');
console.log(`LFEA-UNIF-02 PASS reducer cantilever: W ${reducerWeight.toFixed(3)} N; 1 g sideways ${(-reaction(reducerSolved.get('IXP-U1'), 10, 'UZ')).toFixed(3)} N through the condensation`);

// UNIF-03 --------------------------------------------------------------------
const base = pipeSolved.get('IXP-WPT');
for (const [caseId, sign] of [['IXP-WPT.PU1', 1], ['IXP-WPT.MU1', -1]]) {
  for (const dof of ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ']) {
    close(reaction(pipeSolved.get(caseId), 10, dof), reaction(base, 10, dof) + sign * reaction(U, 10, dof), `${caseId} ${dof}`, w * L * L);
  }
}
const labels = pipe.preFlight.preparation.physicalPreparation.physicalCases.map((row) => row.loadCase.presentation.label).sort();
assert.deepEqual(labels.filter((label) => label.includes('U')), ['U1', 'W+P1+T1+U1', 'W+P1+T1-U1']);
console.log('LFEA-UNIF-03 PASS W+P1+T1 ± U1 on the cantilever is W+P1+T1 ± U1 alone, to 1e-9');

// UNIF-04 --------------------------------------------------------------------
const withUniform = (vectors, utype) => ({
  ...original,
  INPUT_BASIC_ELEMENT_DATA: {
    ...original.INPUT_BASIC_ELEMENT_DATA,
    rows: original.INPUT_BASIC_ELEMENT_DATA.rows.map((row, index) => (index === 0 ? { ...row, ULOAD_PTR: 1 } : row)),
  },
  INPUT_CONTROL: { ...original.INPUT_CONTROL, rows: [{ ...original.INPUT_CONTROL.rows[0], NUMUNFLOAD: 1 }] },
  INPUT_UNIFORM: uniformRows(vectors, utype),
});
const seismic = await preFlightOf(withUniform([[0.16, null, null], [null, 0.107, null], [null, null, 0.16]]), ['IXP-W']);
const cases = seismic.preFlight.preparation.physicalPreparation.physicalCases;
assert.deepEqual(cases.filter((row) => /U\d/u.test(row.caseId)).map((row) => row.loadCase.presentation.label).sort(), [
  'U1', 'U2', 'U3',
  'W+P1+T1+U1+U2', 'W+P1+T1+U1-U2', 'W+P1+T1+U2+U3', 'W+P1+T1+U2-U3',
  'W+P1+T1-U1+U2', 'W+P1+T1-U1-U2', 'W+P1+T1-U2+U3', 'W+P1+T1-U2-U3',
]);
const combination = cases.find((row) => row.caseId === 'IXP-WPT.PU1.MU2');
assert.equal(combination.caseRole, 'WEIGHT_PRESSURE_TEMPERATURE_UNIFORM');
assert.match(combination.loadCase.presentation.description, new RegExp(`${LFEA_UNIFORM_LOAD_SOURCE}[\\s\\S]*${LFEA_UNIFORM_LOAD_COMBINATIONS_DEFAULT}`, 'u'));
assert.equal(seismic.preFlight.preparation.sourcePreparation.loadBindings.filter((row) => row.uniform).length,
  seismic.preFlight.preparation.sourcePreparation.loadBindings.length, 'carried forward from the first element to every element');
const down = await preFlightOf(withUniform([[null, -1, null], [0.16, null, null]]), ['IXP-W', 'IXP-U1', 'IXP-U2']);
const downSolved = solve(down.preFlight, ['IXP-W', 'IXP-U1', 'IXP-U2']);
const weight = downSolved.get('IXP-W');
let compared = 0;
for (const row of weight.reactions) {
  const other = downSolved.get('IXP-U1').reactions.find((r) => r.nodeId === row.nodeId && r.dof === row.dof && r.constraintId === row.constraintId);
  close(other?.value ?? 0, row.value, `U = 1 g down reproduces W at ${row.nodeId} ${row.dof}`, Math.abs(total(weight, 'UY')));
  compared += 1;
}
const totalWeight = total(weight, 'UY');
close(-total(downSolved.get('IXP-U2'), 'UX'), 0.16 * totalWeight, 'U = 0.16 g in X: the supports carry 0.16 of W in X', totalWeight);
console.log(`LFEA-UNIF-04 PASS BM4_L: 11 uniform-load cases as CAESAR's; U = 1 g down reproduces W at ${compared} reaction values to 1e-9; 0.16 g in X carries ${(-total(downSolved.get('IXP-U2'), 'UX')).toFixed(1)} N (W ${totalWeight.toFixed(1)} N)`);

// UNIF-05 --------------------------------------------------------------------
const plain = await preFlightOf(original, ['IXP-W'], 'BM4_L.ACCDB');
const plainWithout = await preFlightOf(Object.fromEntries(Object.entries(original).filter(([name]) => name !== 'INPUT_UNIFORM')), ['IXP-W'], 'BM4_L.ACCDB');
assert.equal(plain.preFlight.preparation.semanticHash, plainWithout.preFlight.preparation.semanticHash, 'an empty INPUT_UNIFORM changes nothing');
assert.equal(plain.source.tables.INPUT_UNIFORM, undefined, 'an empty INPUT_UNIFORM is not sealed into the identity');
assert.ok(plain.preFlight.preparation.physicalPreparation.physicalCases.every((row) => !/U\d/u.test(row.caseId)));
const finding = (preFlight) => JSON.stringify(preFlight.diagnostics).includes('ACCDB_UNIFORM_LOAD_NOT_APPLIED');
assert.equal(finding(seismic.preFlight), false, 'uniform loads in g are read, not listed as not applied');
const noTable = withUniform([[0.16, null, null]]);
delete noTable.INPUT_UNIFORM;
assert.equal(finding((await preFlightOf(noTable, ['IXP-W'])).preFlight), true, 'a pointer with no INPUT_UNIFORM table is not applied');
const perLength = await preFlightOf(withUniform([[10, null, null]], 0), ['IXP-W']);
assert.equal(finding(perLength.preFlight), true, 'a vector in force per length is not applied');
assert.ok(perLength.preFlight.preparation.physicalPreparation.physicalCases.every((row) => !/U\d/u.test(row.caseId)));
console.log('LFEA-UNIF-05 PASS no uniform load: identity unchanged, no U case; what the run cannot apply keeps its finding');

// UNIF-06 --------------------------------------------------------------------
const FRICTION_CASES = ['IXP-WPT', 'IXP-WPT.NF', 'IXP-WPT.PU1.PU2'];
const frictionModel = await preFlightOf(withUniform([[0.16, null, null], [null, 0.107, null]]), FRICTION_CASES);
const withFriction = solve(frictionModel.preFlight, FRICTION_CASES, {});
const withoutFriction = solve(frictionModel.preFlight, FRICTION_CASES);
const statusOf = (solved, caseId) => solved.record.cases.find((row) => row.caseId === caseId).friction.status;
assert.equal(withFriction.record.supportFriction.enabled, true, 'friction on, the default');
assert.ok(withFriction.record.supportFriction.restraintCount > 0, 'BM4_L has friction supports');
assert.equal(statusOf(withFriction, 'IXP-WPT.PU1.PU2'), LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE);
assert.equal(statusOf(withFriction, 'IXP-WPT.NF'), LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE, 'the twin is friction-free too');
assert.ok(![LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE, LFEA_SUPPORT_FRICTION_STATUS.NOT_A_WEIGHT_CASE]
  .includes(statusOf(withFriction, 'IXP-WPT')), 'W+P1+T1 keeps its friction');
const frictionRows = withFriction.get('IXP-WPT.PU1.PU2').reactions;
for (const row of frictionRows) {
  const free = withoutFriction.get('IXP-WPT.PU1.PU2').reactions
    .find((r) => r.nodeId === row.nodeId && r.dof === row.dof && r.constraintId === row.constraintId);
  close(row.value, free?.value ?? 0, `friction-free combination at ${row.nodeId} ${row.dof}`, Math.abs(total(withoutFriction.get('IXP-WPT'), 'UY')));
}
const twinRows = withFriction.get('IXP-WPT.NF').reactions;
for (const row of withoutFriction.get('IXP-WPT').reactions) {
  const twin = twinRows.find((r) => r.nodeId === row.nodeId && r.dof === row.dof && r.constraintId === row.constraintId);
  close(twin?.value ?? 0, row.value, `twin = friction-free W+P1+T1 at ${row.nodeId} ${row.dof}`, Math.abs(total(withoutFriction.get('IXP-WPT'), 'UY')));
}
const twinCase = frictionModel.preFlight.preparation.physicalPreparation.physicalCases.find((row) => row.caseId === 'IXP-WPT.NF');
assert.equal(twinCase.caseRole, 'WEIGHT_PRESSURE_TEMPERATURE_NO_FRICTION');
assert.equal(twinCase.loadCase.presentation.label, 'W+P1+T1 (no friction)');
assert.match(twinCase.loadCase.presentation.description, /LFEA_OCCASIONAL_FRICTION_FREE_TWIN[\s\S]*NOT ENGINEER-REVIEWED/u);
assert.deepEqual([...twinCase.primitiveIds].sort(), [...frictionModel.preFlight.preparation.physicalPreparation.physicalCases
  .find((row) => row.caseId === 'IXP-WPT').primitiveIds].sort(), 'the twin carries W+P1+T1 exactly');
assert.equal(plain.preFlight.preparation.physicalPreparation.physicalCases.some((row) => row.caseId === 'IXP-WPT.NF'), false,
  'no uniform load, no twin');
const lateral = (solved, caseId) => total(solved.get(caseId), 'UZ');
assert.notEqual(lateral(withFriction, 'IXP-WPT'), lateral(withoutFriction, 'IXP-WPT'), 'friction does change W+P1+T1 in the same run');
assert.deepEqual({ ...withFriction.record.uniformLoadFrictionFree }, {
  sourceId: LFEA_UNIFORM_LOAD_FRICTION_FREE, reviewerIdentity: LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER, caseIds: ['IXP-WPT.NF', 'IXP-WPT.PU1.PU2'],
});
assert.ok(LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER.startsWith('NOT ENGINEER-REVIEWED'));
assert.match(lfeaSupportFrictionLabel(withFriction.record), /No friction in IXP-WPT\.NF, IXP-WPT\.PU1\.PU2 \(uniform-load cases and their W\+P1\+T1 twin, as CAESAR ran them: LFEA_UNIFORM_LOAD_CASES_FRICTION_FREE\)/u);
const combinationCase = frictionModel.preFlight.preparation.physicalPreparation.physicalCases.find((row) => row.caseId === 'IXP-WPT.PU1.PU2');
assert.match(combinationCase.loadCase.presentation.description, new RegExp(`without support friction[\\s\\S]*${LFEA_UNIFORM_LOAD_FRICTION_FREE}`, 'u'));
assert.equal(solve(frictionModel.preFlight, ['IXP-WPT'], {}).record.uniformLoadFrictionFree, undefined, 'no uniform-load case run, no block');
console.log(`LFEA-UNIF-06 PASS friction on: W+P1+T1+U1+U2 and its twin W+P1+T1 (no friction) solve without it (${frictionRows.length} reactions equal the friction-off solve), W+P1+T1 keeps it; record and Results say so`);

console.log(JSON.stringify({ check: 'lfea-uniform-load', status: 'PASS', cantileverWeightPerLength: Number(w.toFixed(3)), bm4lReactionsCompared: compared }));
