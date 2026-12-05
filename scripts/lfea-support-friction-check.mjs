#!/usr/bin/env node
/**
 * Support friction (LFEA_SUPPORT_FRICTION_COULOMB_ITERATION, src/lfea/support-friction.js,
 * docs/PRACTICAL_ANALYSIS_POLICY.md). One 4" line along X: anchor at 10, a
 * "+Y" support with friction coefficient 0.3 at 20 (6 m out), free end at 30.
 * Thermal growth pushes 20 along the support; the weight is its normal force.
 *
 * FRIC-01  STICK, closed form: a tiny temperature rise. The support holds the
 *          pipe with CAESAR's friction stiffness k_f in series with the pipe's
 *          axial stiffness EA/L: u = δ·(EA/L)/(EA/L + k_f), F = -k_f·u.
 * FRIC-02  SLIP, closed form: 120 °C. The support carries μN against the slide
 *          and the anchor the same force back; the weight case carries none.
 * FRIC-03  switched off (supportFriction: false): no friction force, the
 *          coefficient counted as not applied, the label says so.
 * FRIC-04  the friction record is sealed in the raw batch: recovery accepts it,
 *          and tampering with a friction force or the setting is refused.
 * FRIC-05  the solver refuses support springs and forces that are malformed or
 *          act on a held DOF.
 * FRIC-06  never blocks: a solve that fails, and a case that never settles,
 *          publish the last solved state with a status.
 * FRIC-07  the Results basis label carries the source, setting and reviewer.
 * FRIC-08  the Model-tab setting: on by default and labelled, OFF passes
 *          supportFriction: false, and a run made with the other setting is STALE.
 * FRIC-09  BM1 against CAESAR (CASE 3 OPE, 4 SUS, 5 EXP, which carry friction
 *          at 70 and 80), run with Bourdon NONE as CAESAR ran it: total
 *          displacement ratios near 1 (friction-free: SUS 3.04, EXP 0.966).
 *
 * The CAESAR comparison with friction (BM4 CASE 17 and CASE 2) is in
 * scripts/lfea-bm4-cii-output-comparison-check.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCiiDisplacements } from './lfea-bm4-cii-output-comparison.mjs';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { executeInputXmlAuthorizedRawCases } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-production-executor.js';
import { recoverInputXmlAuthorizedRawCases } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-production-recovery.js';
import { compileSolverExecution } from '../src/core/linear-fea-solver/index.js';
import { inputXmlStiffnessFrameElementProfile, inputXmlStiffnessSolverProfile } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-stiffness-profile.js';
import { compileInputXmlExecutionElementAuthorities } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-execution-elements.js';
import { PRODUCTION_CAPABILITY_PROFILE } from '../src/core/linear-piping-analysis-consumer/production-capability-profile.js';
import { lfeaSupportFrictionLabel, solveWithLfeaUnilateralActiveSet } from '../src/lfea/unilateral-active-set.js';
import {
  LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE,
  LFEA_SUPPORT_FRICTION_REVIEWER,
  LFEA_SUPPORT_FRICTION_SETTING_DEFAULT,
  LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT,
  LFEA_SUPPORT_FRICTION_SOLVE_CAP,
  LFEA_SUPPORT_FRICTION_SOURCE,
  LFEA_SUPPORT_FRICTION_STIFFNESS,
} from '../src/lfea/support-friction.js';
import {
  LFEA_SUPPORT_FRICTION_SETTING_REVIEWER,
  LFEA_SUPPORT_FRICTION_STALE_REASON,
  lfeaSupportFrictionRunOptions,
  lfeaSupportFrictionSelection,
  lfeaSupportFrictionSetting,
  setLfeaSupportFrictionSelection,
} from '../src/workspace/lfea-support-friction-setting.js';

const MU = 0.3;
const SUPPORT = 'IXP.N20';
const ANCHOR = 'IXP.N10';
const EA_OVER_L = 200e9 * (Math.PI / 4) * (0.1143 ** 2 - (0.1143 - 2 * 0.00602) ** 2) / 6;
const close = (actual, expected, relative, what) => assert.ok(Math.abs(actual - expected) <= relative * Math.abs(expected),
  `${what}: ${actual} against ${expected}`);

// FRIC-01 --------------------------------------------------------------------
const stickFlight = authorized(fixtureXml(21.03), ['IXP-WT']);
const stickFree = runCase(stickFlight, 'IXP-WT', { supportFriction: false });
const stick = runCase(stickFlight, 'IXP-WT');
const delta = value(stickFree.execution.displacement, SUPPORT, 'UX');
const uStick = value(stick.execution.displacement, SUPPORT, 'UX');
close(uStick, delta * EA_OVER_L / (EA_OVER_L + LFEA_SUPPORT_FRICTION_STIFFNESS), 1e-6, 'sticking support movement');
close(value(stick.execution.reactions, SUPPORT, 'UX'), -LFEA_SUPPORT_FRICTION_STIFFNESS * uStick, 1e-6, 'sticking friction force');
assert.equal(stick.friction.status, 'CONVERGED');
assert.equal(stick.friction.stickCount, 1);
assert.ok(Math.abs(value(stick.execution.reactions, SUPPORT, 'UX')) < MU * value(stick.execution.reactions, SUPPORT, 'UY'));
console.log('LFEA-FRIC-01 PASS a sticking support holds the pipe with k_f in series with EA/L');

// FRIC-02 --------------------------------------------------------------------
const flight = authorized(fixtureXml(120), ['IXP-W', 'IXP-WT']);
const run = createLfeaNativeExecutionAuthority().run(flight, { requestedCaseIds: ['IXP-W', 'IXP-WT'] });
const slip = caseOf(run, 'IXP-WT');
const normal = value(slip.execution.reactions, SUPPORT, 'UY');
const slide = value(slip.execution.displacement, SUPPORT, 'UX');
assert.ok(normal > 0 && slide > 1e-3, 'the support carries weight and the pipe slides over it');
// To the iteration's own tolerance: the secant springs carry μN only in the limit.
close(value(slip.execution.reactions, SUPPORT, 'UX'), -MU * normal, LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE, 'slipping friction force μN against the slide');
close(value(slip.execution.reactions, ANCHOR, 'UX'), MU * normal, 1e-6, 'anchor force');
assert.equal(slip.friction.status, 'CONVERGED');
assert.equal(slip.friction.slipCount, 1);
assert.ok(slip.friction.solveCount <= 4, `slip settles in a few solves (${slip.friction.solveCount})`);
for (const dof of ['UX', 'UY', 'UZ']) {
  assert.ok(slip.execution.reactions.filter((row) => row.nodeId === SUPPORT && row.dof === dof).length <= 1,
    `one reaction row at the support on ${dof}, so a reader keeping one row per DOF reads the whole action`);
}
const weight = caseOf(run, 'IXP-W');
assert.equal(value(weight.execution.reactions, SUPPORT, 'UX'), 0, 'no horizontal movement, no friction force');
assert.equal(weight.friction.stickCount, 1);
console.log('LFEA-FRIC-02 PASS a slipping support carries μN and the anchor takes it back');

// FRIC-03 --------------------------------------------------------------------
const off = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(flight, { requestedCaseIds: ['IXP-W', 'IXP-WT'] });
const offRecord = off.execution.unilateralActiveSet;
assert.equal(offRecord.supportFriction.enabled, false);
assert.equal(offRecord.supportFriction.settingSourceId, LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT);
assert.equal(offRecord.frictionNotAppliedCount, 1);
assert.equal(caseOf(off, 'IXP-WT').friction.status, 'SWITCHED_OFF');
assert.equal(value(caseOf(off, 'IXP-WT').execution.reactions, SUPPORT, 'UX'), 0);
assert.match(lfeaSupportFrictionLabel(offRecord), /switched off .*1 friction coefficient\(s\) not applied/u);
console.log('LFEA-FRIC-03 PASS switched off, the support slides freely and the label says so');

// FRIC-04 --------------------------------------------------------------------
const recovery = recoverInputXmlAuthorizedRawCases({ preparation: flight.preparation, rawExecutionBatch: run.execution });
assert.equal(recovery.status, 'QUALIFIED');
assert.notEqual(run.execution.semanticHash, off.execution.semanticHash);
for (const tamper of [
  (batch) => { batch.unilateralActiveSet.supportFriction.enabled = false; },
  (batch) => { batch.unilateralActiveSet.cases.find((row) => row.caseId === 'IXP-WT').supportSprings[0].stiffness *= 2; },
]) {
  const tampered = structuredClone(run.execution);
  tamper(tampered);
  assert.throws(() => recoverInputXmlAuthorizedRawCases({ preparation: flight.preparation, rawExecutionBatch: tampered }),
    (error) => error?.code === 'INPUTXML_RECOVERY_RAW_BATCH_HASH_MISMATCH');
}
console.log('LFEA-FRIC-04 PASS friction is sealed in the raw batch and recovery accepts it');

// FRIC-05 --------------------------------------------------------------------
const physical = flight.preparation.physicalPreparation.physicalCases.find((row) => row.caseId === 'IXP-W');
const elements = compileInputXmlExecutionElementAuthorities(
  flight.preparation.structuralPreparation, inputXmlStiffnessFrameElementProfile(), physical.loadCase, {
    sourcePreparation: flight.preparation.sourcePreparation,
    bendFactorAuthority: flight.preparation.stiffnessPreflight.bendFactorAuthority,
    branchFactorAuthority: flight.preparation.stiffnessPreflight.branchFactorAuthority,
    capabilityProfile: PRODUCTION_CAPABILITY_PROFILE,
  });
const solverBase = {
  compilation: flight.preparation.structuralPreparation.compilation,
  elementContributions: elements.elementContributions,
  loadCase: physical.loadCase,
  solverProfile: inputXmlStiffnessSolverProfile(),
};
const spring = { constraintId: 'S', nodeId: SUPPORT, direction: [1, 0, 0], stiffness: 1e6 };
const sprung = compileSolverExecution({ ...solverBase, supportSprings: [spring], supportForces: [{ supportId: 'F', nodeId: SUPPORT, dof: 'UZ', value: 10 }] });
close(value(sprung.reactions, SUPPORT, 'UZ'), 10, 1e-12, 'a support force is reported as the support\'s reaction');
for (const inputs of [
  { supportSprings: [{ ...spring, direction: [0, 1, 0] }] },
  { supportSprings: [{ ...spring, direction: [1, 1, 0] }] },
  { supportSprings: [{ ...spring, stiffness: 0 }] },
  { supportSprings: [spring, spring] },
  { supportSprings: [{ ...spring, nodeId: 'IXP.N99' }] },
  { supportSprings: [{ ...spring, nodeId: ANCHOR }] },
  { supportForces: [{ supportId: 'F', nodeId: SUPPORT, dof: 'UY', value: 1 }] },
  { supportForces: [{ supportId: 'F', nodeId: SUPPORT, dof: 'RX', value: 1 }] },
  { supportForces: [{ supportId: 'F', nodeId: SUPPORT, dof: 'UX', value: Number.NaN }] },
  { supportForces: { supportId: 'F', nodeId: SUPPORT, dof: 'UX', value: 1 } },
]) {
  assert.throws(() => compileSolverExecution({ ...solverBase, ...inputs }), (error) => error?.code === 'SOLVER_SUPPORT_INPUT_INVALID');
}
console.log('LFEA-FRIC-05 PASS solver refuses malformed support inputs and any on a held DOF');

// FRIC-06 --------------------------------------------------------------------
const realSolve = (caseIds, activeSet) => createLfeaNativeExecutionAuthority({
  executeAuthorizedCases: (input) => executeInputXmlAuthorizedRawCases({ ...input, unilateralActiveSet: activeSet }),
  unilateralActiveSet: false,
}).run(flight, { requestedCaseIds: caseIds }).execution;
const frictionSolve = (activeSet) => activeSet.provisional && (activeSet.cases[0].supportSprings?.length || activeSet.cases[0].supportForces?.length);
let frictionSolves = 0;
const failing = solveWithLfeaUnilateralActiveSet(flight.preparation, ['IXP-WT'], (caseIds, activeSet) => {
  if (frictionSolve(activeSet) && (frictionSolves += 1) > 1) throw new Error('SOLVER_MECHANISM_FLOATING_COMPONENT');
  return realSolve(caseIds, activeSet);
}, { sourceBundle: flight.diagnostics?.sourceBundle });
const failed = failing.unilateralActiveSet.cases[0];
assert.equal(failed.friction.status, 'STOPPED_SOLVE_FAILED');
assert.equal(failed.friction.solveCount, 2);
assert.ok(failed.supportSprings.length > 0, 'the last solved state (the first, sticking) is published');
assert.match(lfeaSupportFrictionLabel(failing.unilateralActiveSet), /Did not converge in IXP-WT/u);
let flips = 0;
const restless = solveWithLfeaUnilateralActiveSet(flight.preparation, ['IXP-WT'], (caseIds, activeSet) => {
  const batch = realSolve(caseIds, activeSet);
  if (!frictionSolve(activeSet)) return batch;
  // A pretend solve whose slide is alternately three times and a third of the
  // real one, so friction never agrees with the law.
  flips += 1;
  const row = batch.caseExecutions[0];
  const displacement = row.execution.displacement
    .map((entry) => (entry.nodeId === SUPPORT && entry.dof === 'UX' ? { ...entry, value: entry.value * (flips % 2 ? 3 : 1 / 3) } : entry));
  return { ...batch, caseExecutions: [{ ...row, execution: { ...row.execution, displacement } }] };
}, { sourceBundle: flight.diagnostics?.sourceBundle });
assert.equal(restless.unilateralActiveSet.cases[0].friction.status, 'NOT_CONVERGED_SOLVE_CAP');
assert.equal(restless.unilateralActiveSet.cases[0].friction.solveCount, LFEA_SUPPORT_FRICTION_SOLVE_CAP);
console.log('LFEA-FRIC-06 PASS a failed solve and an unsettled case publish the last state with a status');

// FRIC-07 --------------------------------------------------------------------
const label = lfeaSupportFrictionLabel(run.execution.unilateralActiveSet);
for (const part of [LFEA_SUPPORT_FRICTION_SOURCE, LFEA_SUPPORT_FRICTION_SETTING_DEFAULT, LFEA_SUPPORT_FRICTION_REVIEWER,
  '1,000,000 lb/in', 'IXP-WT: 0 stick, 1 slip', 'IXP-W: 1 stick, 0 slip']) {
  assert.ok(label.includes(part), `label names ${part}: ${label}`);
}
assert.equal(run.execution.unilateralActiveSet.supportFriction.settingSourceId, LFEA_SUPPORT_FRICTION_SETTING_DEFAULT);
console.log('LFEA-FRIC-07 PASS the Results basis names the source, the default and the reviewer');

// FRIC-08 --------------------------------------------------------------------
const key = 'friction-check-model';
assert.equal(lfeaSupportFrictionSelection(key), null);
assert.deepEqual(lfeaSupportFrictionRunOptions(null), { supportFriction: true, supportFrictionSettingSourceId: LFEA_SUPPORT_FRICTION_SETTING_DEFAULT });
assert.ok(lfeaSupportFrictionSetting(null).label.includes(LFEA_SUPPORT_FRICTION_SETTING_DEFAULT));
assert.ok(lfeaSupportFrictionSetting(null).label.includes(LFEA_SUPPORT_FRICTION_SETTING_REVIEWER));
assert.equal(setLfeaSupportFrictionSelection(key, 'OFF').enabled, false);
assert.deepEqual(lfeaSupportFrictionRunOptions(lfeaSupportFrictionSelection(key)),
  { supportFriction: false, supportFrictionSettingSourceId: LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT });
assert.equal(setLfeaSupportFrictionSelection(key, null).assumed, true);
assert.throws(() => setLfeaSupportFrictionSelection(key, 'MAYBE'), (error) => error?.code === 'LFEA_SUPPORT_FRICTION_SETTING_UNKNOWN');
const authority = createLfeaNativeExecutionAuthority();
authority.run(flight, { requestedCaseIds: ['IXP-W'], ...lfeaSupportFrictionRunOptions(null) });
assert.equal(authority.reconcile(flight, lfeaSupportFrictionRunOptions(null)).currentness, 'CURRENT');
const stale = authority.reconcile(flight, lfeaSupportFrictionRunOptions('OFF'));
assert.equal(stale.currentness, 'STALE');
assert.deepEqual(stale.staleReasonCodes, [LFEA_SUPPORT_FRICTION_STALE_REASON]);
console.log('LFEA-FRIC-08 PASS the setting is on by default, labelled, and a change makes the run STALE');

// FRIC-09 --------------------------------------------------------------------
// Measured 2026-12-04: OPE 1.0143, SUS 1.0037, EXP 1.0140 (EXP = OPE - SUS, as
// CAESAR's L5 = L3 - L4). With friction off (Bourdon NONE) SUS 3.0401 and EXP
// 0.9665: the pipe slid over 70 and 80 where CAESAR holds it.
const BM1 = 'benchmarks/LFEA/BM1/BM1_InputXML.xml';
let bm1 = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake(
  { fileName: BM1, content: readFileSync(BM1, 'utf8') }, { requestedCaseIds: ['IXP-WP', 'IXP-WPT'] }), { bourdonMode: 'NONE' });
if (!bm1.solveAuthorized) bm1 = authorizeLinearPipingInputXmlPreFlight(bm1, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'Support friction check.' });
const bm1Run = createLfeaNativeExecutionAuthority().run(bm1, { requestedCaseIds: ['IXP-WP', 'IXP-WPT'] }).execution;
const bm1Xml = readFileSync('benchmarks/LFEA/BM1/BM1_CIIOutput.xml', 'utf8');
const millimetres = (caseId) => {
  const map = new Map();
  for (const row of bm1Run.caseExecutions.find((entry) => entry.caseId === caseId).execution.displacement) {
    const node = String(row.nodeId).replace(/^.*\.N/u, '');
    map.set(node, { ...map.get(node), [row.dof]: row.value * 1000 });
  }
  return map;
};
const bm1Sus = millimetres('IXP-WP');
const bm1Ope = millimetres('IXP-WPT');
const bm1Ratio = (ours, loadCase) => {
  let lfea = 0;
  let caesar = 0;
  for (const [node, row] of parseCiiDisplacements(bm1Xml, loadCase)) {
    const own = ours(node);
    if (!own) continue;
    for (const [dof, ciiDof] of [['UX', 'DX'], ['UY', 'DY'], ['UZ', 'DZ']]) { lfea += Math.abs(own[dof]); caesar += Math.abs(row[ciiDof]); }
  }
  return lfea / caesar;
};
const bm1Ratios = {
  OPE: bm1Ratio((node) => bm1Ope.get(node), 'CASE 3 (OPE) W+T1+P1+H'),
  SUS: bm1Ratio((node) => bm1Sus.get(node), 'CASE 4 (SUS) W+P1+H'),
  EXP: bm1Ratio((node) => (bm1Ope.has(node) && bm1Sus.has(node)
    ? Object.fromEntries(['UX', 'UY', 'UZ'].map((dof) => [dof, bm1Ope.get(node)[dof] - bm1Sus.get(node)[dof]])) : null), 'CASE 5 (EXP) L5=L3-L4'),
};
assert.ok(bm1Run.unilateralActiveSet.cases.every((row) => row.friction.status === 'CONVERGED'), 'BM1 friction converges');
for (const [label, [low, high]] of Object.entries({ OPE: [1.0, 1.03], SUS: [0.99, 1.02], EXP: [0.99, 1.03] })) {
  assert.ok(bm1Ratios[label] > low && bm1Ratios[label] < high, `BM1 ${label} displacement ratio ${bm1Ratios[label].toFixed(4)} outside ${low}-${high}`);
}
console.log('LFEA-FRIC-09 PASS BM1 with friction moves as CAESAR does (OPE, SUS and EXP ratios near 1)');

console.log(JSON.stringify({
  check: 'lfea-support-friction',
  status: 'PASS',
  stickForceN: Number(value(stick.execution.reactions, SUPPORT, 'UX').toFixed(3)),
  slipForceN: Number(value(slip.execution.reactions, SUPPORT, 'UX').toFixed(3)),
  normalN: Number(normal.toFixed(3)),
  bm1DisplacementRatios: Object.fromEntries(Object.entries(bm1Ratios).map(([key, value]) => [key, Number(value.toFixed(4))])),
}));

function runCase(preFlight, caseId, options = {}) {
  const state = createLfeaNativeExecutionAuthority(options).run(preFlight, { requestedCaseIds: [caseId] });
  return caseOf(state, caseId);
}
function caseOf(state, caseId) {
  return {
    execution: state.execution.caseExecutions.find((row) => row.caseId === caseId).execution,
    friction: state.execution.unilateralActiveSet.cases.find((row) => row.caseId === caseId).friction,
  };
}
function value(rows, nodeId, dof) {
  return rows.filter((row) => row.nodeId === nodeId && row.dof === dof).reduce((sum, row) => sum + row.value, 0);
}
function authorized(content, requestedCaseIds) {
  let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName: 'support-friction.xml', content }, { requestedCaseIds }));
  if (preFlight.status === 'BLOCK') throw new Error('support-friction.xml unexpectedly BLOCKED at pre-flight.');
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, {
      approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'Support friction check.',
    });
  }
  return preFlight;
}
function fixtureXml(temperatureC) {
  const element = (from, to, dx, restraint) => `
      <PIPINGELEMENT FROM_NODE="${from}" TO_NODE="${to}" DELTA_X="${dx}" DELTA_Y="0" DELTA_Z="0"
        DIAMETER="114.3" WALL_THICK="6.02" MATERIAL_NAME="A106 Grade B" MATERIAL_NUM="106"
        MODULUS="200000" POISSONS="0.3" PIPE_DENSITY="7850" TEMP_EXP_C1="${temperatureC}">${restraint}
      </PIPINGELEMENT>`;
  return `<CAESARII xmlns="COADE" VERSION="14.00" XML_TYPE="Input">
    <UNITS>
      <LENGTH LABEL="MM" FACTOR="25.4"/><FORCE LABEL="N" FACTOR="4.4482216152605"/>
      <MOMENT-INPUT LABEL="N-M" FACTOR="0.1129848290276167"/><STRESS LABEL="MPA" FACTOR="0.006894757293168"/>
      <PRESSURE LABEL="MPA" FACTOR="0.006894757293168"/><EMOD LABEL="MPA" FACTOR="0.006894757293168"/>
      <TEMP LABEL="C" FACTOR="0.5555555555555556"/><PDENS LABEL="KG/M3" FACTOR="27679.9047102"/>
      <IDENS LABEL="KG/M3" FACTOR="27679.9047102"/><FDENS LABEL="KG/M3" FACTOR="27679.9047102"/>
    </UNITS>
    <PIPINGMODEL xmlns="" JOBNAME="LFEA-SUPPORT-FRICTION">${element(10, 20, 6000, `
        <RESTRAINT NODE="10" TYPE="0" XCOSINE="1" YCOSINE="0" ZCOSINE="0"/>
        <RESTRAINT NODE="20" TYPE="17" FRIC_COEF="${MU}" XCOSINE="0" YCOSINE="1" ZCOSINE="0"/>`)}${element(20, 30, 1000, '')}
    </PIPINGMODEL>
  </CAESARII>`;
}
