#!/usr/bin/env node
/**
 * Spring hangers locked in the hydrotest (step 3 of docs/NEXT-5-STEPS-2026-12-06.md;
 * LFEA_HYDROTEST_HANGERS_LOCKED, inputxml-linear-hydrotest-case.js,
 * src/lfea/hydrotest-hanger-lock.js).
 *
 * CAESAR's hydrotest case (WW+HP) holds spring hangers locked. No benchmark
 * model has a hanger, so the check builds one: BM4 with a hydrotest pressure
 * on every element, and an unsized hanger in place of the +Y support at 20300
 * (designed to a constant-effort load, lfea-hanger-design.js).
 *
 * HLOCK-01  In the hydrotest the hanger is locked: the node does not move, the
 *           lock carries the load, no constant-effort load is applied there,
 *           and the lock carries what the rigid support it replaced carries in
 *           the same case (to 1e-6). The weight case keeps its constant-effort
 *           hanger.
 * HLOCK-02  The record and the case say so (source, reviewer, CAESAR's rigid
 *           stiffness); only the hydrotest case carries the lock spring.
 * HLOCK-03  A model with no hanger: no lock, no record block, and the
 *           hydrotest case's description unchanged.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import {
  LFEA_HYDROTEST_HANGER_LOCK_REVIEWER,
  LFEA_HYDROTEST_HANGER_LOCK_SOURCE,
  LFEA_RIGID_STIFFNESS,
} from '../src/lfea/hydrotest-hanger-lock.js';
import { prepareLfeaPreFlightWithHangerDesign } from '../src/workspace/lfea-hanger-design.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

const UNSET = '-1.010100';
const NODE = 'IXP.N20300';
const CASES = ['IXP-W', 'IXP-HYD'];
// A hydrotest pressure on every element, so the hydrotest case is built.
const PRESSURISED = readFileSync('benchmarks/LFEA/BM4/InputXML_BM4.xml', 'utf8')
  .replaceAll(`HYDRO_PRESSURE="${UNSET}"`, 'HYDRO_PRESSURE="1500.000000"');
const HUNG = withHangerAt20300(PRESSURISED);

function withHangerAt20300(text) {
  const at = text.indexOf('NODE="20300.000000" TYPE="17.000000"');
  assert.ok(at >= 0, 'BM4 has a +Y support at 20300');
  const start = text.lastIndexOf('<PIPINGELEMENT', at);
  const end = text.indexOf('</PIPINGELEMENT>', at);
  const emptied = (tag) => tag.replace(/ NODE="[^"]+"/u, ` NODE="${UNSET}"`).replace(/ TYPE="[^"]+"/u, ` TYPE="${UNSET}"`);
  const body = text.slice(start, end)
    .replace(/<RESTRAINT NUM="\d" NODE="20300\.000000" TYPE="17\.000000"[^>]*\/>/u, emptied)
    .concat(`<HANGER NODE="20300.000000" CNODE="${UNSET}" CONST_EFF_LOAD="${UNSET}" LOAD_VAR="25.000000" COLD_LOAD="${UNSET}" HOT_LOAD="${UNSET}" NUM_HGR="${UNSET}" HGR_TABLE="1" SHORT_RANGE="1"/>`);
  return `${text.slice(0, start)}${body}${text.slice(end)}`;
}

const intakeOf = (content, cases) => createLinearPipingInputXmlIntake({ fileName: 'BM4-hydrotest.xml', content }, { requestedCaseIds: cases });
function prepared(content) {
  const preFlight = prepareLfeaPreFlightWithHangerDesign({
    intake: intakeOf(content, CASES),
    prepare: (intake, options) => prepareLinearPipingInputXmlPreFlight(intake, options),
    weightIntake: () => intakeOf(content, ['IXP-W']),
  });
  assert.notEqual(preFlight.status, 'BLOCK');
  return preFlight.solveAuthorized ? preFlight : authorizeLinearPipingInputXmlPreFlight(preFlight, {
    approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA check)', reason: 'Hydrotest hanger lock check.',
  });
}
// Friction off: the hanger and the support it replaced are compared like for like.
function solved(preFlight) {
  const state = createLfeaNativeExecutionAuthority({ supportFriction: false }).run(preFlight, { requestedCaseIds: CASES });
  const byCase = new Map(state.execution.caseExecutions.map((row) => {
    assert.equal(row.executionStatus, 'QUALIFIED', `${row.caseId} qualified`);
    return [row.caseId, row.execution];
  }));
  return { batch: state.execution, byCase };
}
const at = (execution, field) => execution[field]
  .filter((row) => row.nodeId === NODE && row.dof === 'UY').reduce((sum, row) => sum + row.value, 0);
const physical = (preFlight, caseId) => preFlight.preparation.physicalPreparation.physicalCases.find((row) => row.caseId === caseId);

// HLOCK-01 -------------------------------------------------------------------
const hungPreFlight = prepared(HUNG);
const hanger = hungPreFlight.preparation.structuralPreparation.constraintBindings.find((row) => row.sourceKind === 'HANGER');
assert.equal(hanger.hangerDesignMode, 'CONSTANT_EFFORT');
assert.ok(hanger.coldLoadTotal > 0, 'the hanger is designed to a load');
const hung = solved(hungPreFlight);
const hydrotest = hung.byCase.get('IXP-HYD');
const weight = hung.byCase.get('IXP-W');
const lockLoad = at(hydrotest, 'reactions');
assert.ok(Math.abs(at(hydrotest, 'displacement')) < 1e-9, `locked: 20300 does not move (${at(hydrotest, 'displacement')} m)`);
assert.ok(lockLoad > hanger.coldLoadTotal, `the lock carries the water-filled load (${lockLoad} N, design ${hanger.coldLoadTotal} N)`);
const hceIn = (caseId) => physical(hungPreFlight, caseId).loadCase.primitives.filter((row) => row.primitiveId.startsWith('HCE-')).length;
assert.equal(hceIn('IXP-HYD'), 0, 'no constant-effort load in the hydrotest');
assert.equal(hceIn('IXP-W'), 1, 'the weight case keeps it');
assert.equal(at(weight, 'reactions'), 0, 'in the weight case the hanger is constant-effort, not locked');
// The support it replaced, rigid, in the same hydrotest case.
const rigid = solved(prepared(PRESSURISED)).byCase.get('IXP-HYD');
const supportLoad = at(rigid, 'reactions');
assert.ok(Math.abs(lockLoad / supportLoad - 1) < 1e-6, `the lock carries the rigid support's load (${lockLoad} N against ${supportLoad} N)`);
console.log(`LFEA-HLOCK-01 PASS hydrotest: the hanger at 20300 is locked and carries ${lockLoad.toFixed(1)} N (the rigid support there: ${supportLoad.toFixed(1)} N; design load ${hanger.coldLoadTotal.toFixed(1)} N stays in the weight case)`);

// HLOCK-02 -------------------------------------------------------------------
const record = hung.batch.unilateralActiveSet;
assert.equal(record.hydrotestHangerLock.sourceId, LFEA_HYDROTEST_HANGER_LOCK_SOURCE);
assert.equal(record.hydrotestHangerLock.reviewerIdentity, LFEA_HYDROTEST_HANGER_LOCK_REVIEWER);
assert.ok(LFEA_HYDROTEST_HANGER_LOCK_REVIEWER.startsWith('NOT ENGINEER-REVIEWED'));
assert.equal(record.hydrotestHangerLock.stiffness, LFEA_RIGID_STIFFNESS);
assert.ok(Math.abs(LFEA_RIGID_STIFFNESS / (1e12 * 175.126835246) - 1) < 1e-9, "CAESAR's rigid stiffness, 1e12 lb/in");
assert.deepEqual(record.hydrotestHangerLock.caseIds, ['IXP-HYD']);
assert.deepEqual(record.hydrotestHangerLock.hangers.map((row) => row.nodeId), [NODE]);
const lockSprings = (caseId) => record.cases.find((row) => row.caseId === caseId).supportSprings
  .filter((row) => row.constraintId.startsWith('LFEA-HANGER-LOCK-'));
assert.equal(lockSprings('IXP-HYD').length, 1);
assert.equal(lockSprings('IXP-W').length, 0);
assert.match(physical(hungPreFlight, 'IXP-HYD').loadCase.presentation.description, /1 spring hanger\(s\) locked \(rigid\), as in CAESAR's hydrotest case/u);
assert.match(physical(hungPreFlight, 'IXP-HYD').loadCase.presentation.description, new RegExp(LFEA_HYDROTEST_HANGER_LOCK_SOURCE, 'u'));
console.log('LFEA-HLOCK-02 PASS the record and the hydrotest case name the lock, its source, reviewer and stiffness; only the hydrotest carries it');

// HLOCK-03 -------------------------------------------------------------------
const plainPreFlight = prepared(PRESSURISED);
const plain = solved(plainPreFlight);
assert.equal(plain.batch.unilateralActiveSet.hydrotestHangerLock, undefined, 'no hanger, no lock block');
assert.doesNotMatch(physical(plainPreFlight, 'IXP-HYD').loadCase.presentation.description, /locked/u);
assert.ok(plain.batch.unilateralActiveSet.cases.every((row) => (row.supportSprings ?? [])
  .every((spring) => !spring.constraintId.startsWith('LFEA-HANGER-LOCK-'))));
console.log('LFEA-HLOCK-03 PASS a model with no hanger has no lock and an unchanged hydrotest case');

console.log(JSON.stringify({
  check: 'lfea-hydrotest-hanger-lock', status: 'PASS', lockLoadN: Number(lockLoad.toFixed(3)), rigidSupportLoadN: Number(supportLoad.toFixed(3)),
}));
