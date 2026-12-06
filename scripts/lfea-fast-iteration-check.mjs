#!/usr/bin/env node
/**
 * Fast contact and friction iterations (step 1 of docs/NEXT-5-STEPS-2026-12-06.md).
 * The speed-up changes no result: every check here is an exact equality.
 *
 * FAST-01  Sparse Cholesky (src/core/shared-linear-solve/sparse-cholesky.js)
 *          gives the same factor, pivots, solutions and errors, bit for bit, as
 *          the original row-by-row algorithm (kept below as the reference), on
 *          banded, random, dense, arrow and explicit-zero matrices, and on an
 *          indefinite one.
 * FAST-02  A trial solver (inputxml-linear-trial-solve.js) gives, for the same
 *          active-set record, the execution the governed solve gives: same
 *          execution, semantic and evidence hashes. Records with released
 *          supports and gap offsets (BM4), with friction springs (BM1), and with
 *          a support force added.
 * FAST-03  A whole run with trial solves equals one without: same batch hash,
 *          batch id and active-set record (solve counts, histories, friction).
 *          BM1 with friction; BM4 contact only.
 * FAST-04  Trial solvers are created only through the governed gateway: a stale
 *          authorization is refused, a trial solver serves one case, and a
 *          trial solver that cannot be created leaves the case NOT_EVALUATED
 *          (never blocks), as a failed governed solve does.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sparseCholeskyFactorize, sparseCholeskySolve } from '../src/core/shared-linear-solve/sparse-cholesky.js';
import { createLinearPipingInputXmlIntake } from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight,
  prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeExecutionAuthority } from '../src/lfea/native-execution-authority.js';
import { solveWithLfeaUnilateralActiveSet } from '../src/lfea/unilateral-active-set.js';
import { solveInputXmlLinearAnalysis } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-governed-solve.js';
import { executeInputXmlAuthorizedRawCases } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-production-executor.js';
import { createInputXmlTrialCaseSolver } from '../src/core/linear-piping-analysis-consumer/inputxml-linear-trial-solve.js';

// FAST-01 --------------------------------------------------------------------
let seed = 20261206;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const sameBits = (left, right, what) => {
  assert.equal(left.length, right.length, `${what}: length`);
  left.forEach((value, index) => assert.ok(Object.is(value, right[index]), `${what}[${index}]: ${value} against ${right[index]}`));
};
const cholesky = [];
for (const [label, matrix] of [
  ['banded 240', testMatrix(240, (i, j) => i - j <= 14 && random() < 0.8)],
  ['random 160', testMatrix(160, () => random() < 0.05)],
  ['dense 50', testMatrix(50, () => random() < 0.7)],
  ['arrow 120', testMatrix(120, (i, j) => i === 119 || i - j === 1)],
  ['explicit zeros 120', testMatrix(120, () => random() < 0.1, 0.15)],
  ['diagonal 40', testMatrix(40, () => false)],
  ['1 x 1', testMatrix(1, () => false)],
  ['indefinite 90', testMatrix(90, () => random() < 0.08, 0, 45)],
]) {
  let expected; let actual; let expectedError; let actualError;
  try { expected = referenceFactorize(matrix, 1e-12); } catch (error) { expectedError = error; }
  try { actual = sparseCholeskyFactorize(matrix, 1e-12); } catch (error) { actualError = error; }
  if (expectedError || actualError) {
    assert.ok(expectedError && actualError, `${label}: both or neither must refuse`);
    assert.deepEqual([actualError.code, actualError.message, actualError.evidence], [expectedError.code, expectedError.message, expectedError.evidence], label);
    cholesky.push(`${label}: same refusal`);
    continue;
  }
  sameBits(actual.pivots, expected.pivots, `${label} pivots`);
  for (let row = 0; row < matrix.size; row += 1) {
    sameBits([...actual.L[row].keys()], [...expected.L[row].keys()], `${label} L[${row}] columns`);
    sameBits([...actual.L[row].values()], [...expected.L[row].values()], `${label} L[${row}] values`);
  }
  for (let trial = 0; trial < 3; trial += 1) {
    const rhs = Array.from({ length: matrix.size }, () => random() - 0.5);
    sameBits(sparseCholeskySolve(actual, rhs), referenceSolve(expected, rhs), `${label} solve`);
  }
  cholesky.push(`${label}: same factor and solves`);
}
assert.ok(cholesky.includes('indefinite 90: same refusal'));
console.log('FAST-01 PASS sparse Cholesky matches the row-by-row reference bit for bit');

// FAST-02 --------------------------------------------------------------------
const bm4 = authorized('benchmarks/LFEA/BM4/InputXML_BM4.xml', ['IXP-W', 'IXP-WP', 'IXP-WPT']);
const bm1 = authorized('benchmarks/LFEA/BM1/BM1_InputXML.xml', ['IXP-WP', 'IXP-WPT'], { bourdonMode: 'NONE' });
const timed = (run) => { const started = performance.now(); const value = run(); return { value, ms: Math.round(performance.now() - started) }; };
const bm4On = timed(() => createLfeaNativeExecutionAuthority({ supportFriction: false }).run(bm4, { requestedCaseIds: ['IXP-WPT'] }).execution);
const bm1On = timed(() => createLfeaNativeExecutionAuthority().run(bm1, { requestedCaseIds: ['IXP-WP', 'IXP-WPT'] }).execution);
const contactRecord = bm4On.value.unilateralActiveSet;
const frictionRecord = bm1On.value.unilateralActiveSet;
const contactRow = contactRecord.cases.find((row) => row.caseId === 'IXP-WPT');
assert.ok(contactRow.releasedConstraintIds.length > 0 && contactRow.constraintOffsets.length > 0, 'BM4 IXP-WPT releases supports and holds closed gaps');
assert.ok(frictionRecord.cases.every((row) => row.supportSprings.length > 0), 'BM1 carries friction springs in both cases');
// The secant iteration passes springs only; a support force is added here so the trial path carries one too.
const spring = frictionRecord.cases[0].supportSprings[0];
const withForce = { ...frictionRecord, cases: frictionRecord.cases.map((row, index) => (index > 0 ? row : {
  ...row,
  supportForces: [{ supportId: 'FAST-02-FORCE', nodeId: spring.nodeId, dof: ['UX', 'UY', 'UZ'][spring.direction.findIndex((value) => value !== 0)], value: -123.456 }],
})) };
for (const [preFlight, record, caseId] of [[bm4, contactRecord, 'IXP-WPT'], [bm1, frictionRecord, 'IXP-WP'], [bm1, frictionRecord, 'IXP-WPT'], [bm1, withForce, 'IXP-WP']]) {
  const governed = solveInputXmlLinearAnalysis(preFlight.preparation, preFlight.authorization, {
    requestedCaseIds: [caseId],
    executeAuthorizedCases: (input) => executeInputXmlAuthorizedRawCases({ ...input, unilateralActiveSet: { ...record, provisional: true } }),
  }).caseExecutions[0];
  const trial = trialSolver(preFlight, caseId).solve({ ...record, provisional: true });
  assert.equal(trial.executionStatus, governed.executionStatus, `${caseId} status`);
  assert.equal(trial.execution.executionHash, governed.executionHash, `${caseId} execution hash`);
  assert.equal(trial.execution.semanticHash, governed.executionSemanticHash, `${caseId} semantic hash`);
  assert.equal(trial.execution.evidenceHash, governed.executionEvidenceHash, `${caseId} evidence hash`);
}
console.log('FAST-02 PASS a trial solve gives the governed execution, hash for hash (releases, gap offsets, friction springs and forces)');

// FAST-03 --------------------------------------------------------------------
const bm4Off = timed(() => createLfeaNativeExecutionAuthority({ supportFriction: false, trialSolves: false }).run(bm4, { requestedCaseIds: ['IXP-WPT'] }).execution);
const bm1Off = timed(() => createLfeaNativeExecutionAuthority({ trialSolves: false }).run(bm1, { requestedCaseIds: ['IXP-WP', 'IXP-WPT'] }).execution);
for (const [label, on, off] of [['BM4 contact', bm4On.value, bm4Off.value], ['BM1 friction', bm1On.value, bm1Off.value]]) {
  assert.equal(on.semanticHash, off.semanticHash, `${label}: batch hash`);
  assert.equal(on.executionBatchId, off.executionBatchId, `${label}: batch id`);
  assert.equal(JSON.stringify(on.unilateralActiveSet), JSON.stringify(off.unilateralActiveSet), `${label}: active-set record`);
}
const bm1Solves = frictionRecord.cases.reduce((sum, row) => sum + row.solveCount + row.friction.solveCount, 0);
assert.ok(bm1Solves > 4, 'BM1 iterates');
console.log(`FAST-03 PASS a run with trial solves equals one without (BM4 ${bm4On.ms} ms against ${bm4Off.ms} ms; BM1 ${bm1On.ms} ms against ${bm1Off.ms} ms)`);

// FAST-04 --------------------------------------------------------------------
assert.throws(() => solveInputXmlLinearAnalysis(bm4.preparation, bm1.authorization, {
  requestedCaseIds: ['IXP-WP'], executeAuthorizedCases: createInputXmlTrialCaseSolver,
}), (error) => typeof error.code === 'string' && error.code !== 'INPUTXML_TRIAL_SOLVER_ONE_CASE', 'another model\'s authorization is refused by the gateway');
assert.throws(() => solveInputXmlLinearAnalysis(bm4.preparation, bm4.authorization, {
  requestedCaseIds: ['IXP-WP', 'IXP-WPT'], executeAuthorizedCases: createInputXmlTrialCaseSolver,
}), { code: 'INPUTXML_TRIAL_SOLVER_ONE_CASE' });
const governedSolve = (caseIds, record) => solveInputXmlLinearAnalysis(bm4.preparation, bm4.authorization, {
  requestedCaseIds: caseIds, executeAuthorizedCases: (input) => executeInputXmlAuthorizedRawCases({ ...input, unilateralActiveSet: record }),
});
const unavailable = solveWithLfeaUnilateralActiveSet(bm4.preparation, ['IXP-WP'], governedSolve, {
  supportFriction: false,
  trialCase: () => { throw new Error('trial solver unavailable'); },
});
assert.equal(unavailable.unilateralActiveSet.cases[0].status, 'NOT_EVALUATED');
console.log('FAST-04 PASS trial solvers come only through the gateway, serve one case, and never block');

console.log(JSON.stringify({
  check: 'lfea-fast-iteration',
  status: 'PASS',
  cholesky,
  ms: { bm4ContactTrial: bm4On.ms, bm4ContactGoverned: bm4Off.ms, bm1FrictionTrial: bm1On.ms, bm1FrictionGoverned: bm1Off.ms },
}));

function authorized(file, requestedCaseIds, options) {
  let preFlight = prepareLinearPipingInputXmlPreFlight(createLinearPipingInputXmlIntake({ fileName: file, content: readFileSync(file, 'utf8') }, { requestedCaseIds }), options);
  assert.notEqual(preFlight.status, 'BLOCK', `${file} must not block`);
  if (!preFlight.solveAuthorized) {
    preFlight = authorizeLinearPipingInputXmlPreFlight(preFlight, { approverIdentity: 'NOT ENGINEER-REVIEWED (LFEA auto-accept)', reason: 'Fast iteration check.' });
  }
  return preFlight;
}

function trialSolver(preFlight, caseId) {
  return solveInputXmlLinearAnalysis(preFlight.preparation, preFlight.authorization, {
    requestedCaseIds: [caseId], executeAuthorizedCases: createInputXmlTrialCaseSolver,
  });
}

/** A symmetric positive definite matrix (diagonally dominant), lower triangle by rows; `negativeAt` flips one pivot. */
function testMatrix(size, offDiagonal, zeroShare = 0, negativeAt = -1) {
  const rows = Array.from({ length: size }, () => new Map());
  const weight = new Array(size).fill(0);
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (!offDiagonal(i, j)) continue;
      const value = random() < zeroShare ? 0 : random() - 0.5;
      rows[i].set(j, value);
      weight[i] += Math.abs(value);
      weight[j] += Math.abs(value);
    }
  }
  rows.forEach((row, i) => row.set(i, i === negativeAt ? -1 : weight[i] + 1 + random()));
  return { size, rows: rows.map((row) => new Map([...row].sort((left, right) => left[0] - right[0]))) };
}

// The original algorithm (src/core/shared-linear-solve/sparse-cholesky.js before 2026-12-06), verbatim.
function referenceFactorize(matrix, pivotTolerance) {
  const { size, rows } = matrix;
  const factorRows = Array.from({ length: size }, () => new Map());
  const pivots = [];
  for (let i = 0; i < size; i += 1) {
    const li = factorRows[i];
    for (let j = 0; j <= i; j += 1) {
      let value = rows[i].get(j) ?? 0;
      const lj = factorRows[j];
      for (const [k, likValue] of li) {
        if (k >= j) continue;
        const ljk = lj.get(k);
        if (ljk !== undefined) value -= likValue * ljk;
      }
      if (i === j) {
        if (!(value > pivotTolerance)) {
          const error = new Error(`Cholesky pivot ${value} at row ${i} does not exceed tolerance ${pivotTolerance}`);
          Object.assign(error, { code: 'NON_POSITIVE_PIVOT', evidence: { row: i, value, pivotTolerance } });
          throw error;
        }
        li.set(i, Math.sqrt(value));
        pivots.push(value);
      } else if (value !== 0) {
        li.set(j, value / lj.get(j));
      }
    }
  }
  return { size, L: factorRows, pivots };
}

function referenceSolve(factor, rightHandSide) {
  const { size, L } = factor;
  const y = new Array(size).fill(0);
  for (let i = 0; i < size; i += 1) {
    let value = rightHandSide[i];
    for (const [k, lik] of L[i]) if (k < i) value -= lik * y[k];
    y[i] = value / L[i].get(i);
  }
  const x = new Array(size).fill(0);
  for (let i = size - 1; i >= 0; i -= 1) {
    let value = y[i];
    for (let row = i + 1; row < size; row += 1) {
      const lri = L[row].get(i);
      if (lri !== undefined) value -= lri * x[row];
    }
    x[i] = value / L[i].get(i);
  }
  return x;
}
