import {
  activeSetSolverInputs,
  authorizedCaseElements,
  authorizedExecutionRuntime,
  solveAuthorizedCase,
} from './inputxml-linear-production-executor.js';
import { requireInputXmlLinearPreFeaPreparation } from './inputxml-linear-prefea-preparation.js';

/**
 * Trial solves for the contact and friction iterations (src/lfea/unilateral-active-set.js).
 *
 * An iteration solves one case many times, changing only which supports are
 * released, closed-gap offsets, and support springs and forces. Every solve
 * used to pass the whole governed gateway and build a sealed raw batch,
 * re-checking the preparation and authorization and recompiling every
 * element authority each time, although none of that changes between solves.
 *
 * This executor is passed to the same gateway (solveInputXmlLinearAnalysis)
 * instead of the production executor. The gateway checks the full sealed
 * parent chain once, and this runs the production executor's own custody
 * checks and element compilation once per case. It returns a trial solver
 * whose `solve(activeSetRecord)` runs only the production executor's
 * per-case solve (solveAuthorizedCase), with the record's solver inputs
 * normalized exactly as the executor normalizes them. Each trial execution is
 * therefore the execution the governed solve would produce for that record,
 * bit for bit, and the iteration takes the same path.
 *
 * Trial executions are never published. The iteration's final record is
 * solved by the full governed solve as before, so the published batch and its
 * hashes are unchanged (scripts/lfea-fast-iteration-check.mjs).
 */
export const INPUTXML_LINEAR_TRIAL_SOLVER_SCHEMA = 'lfea-inputxml-linear-trial-solver/v1';

export function createInputXmlTrialCaseSolver({ preparation, requestedCaseIds, selectedCases }) {
  if (!Array.isArray(requestedCaseIds) || requestedCaseIds.length !== 1) {
    throw trialError('INPUTXML_TRIAL_SOLVER_ONE_CASE', 'A trial solver serves exactly one authorized case.');
  }
  const [caseId] = requestedCaseIds;
  const runtime = authorizedExecutionRuntime(requireInputXmlLinearPreFeaPreparation(preparation), selectedCases);
  const { physical, elements } = authorizedCaseElements(runtime, caseId);
  return Object.freeze({
    schema: INPUTXML_LINEAR_TRIAL_SOLVER_SCHEMA,
    caseId,
    /** The case's execution row for this active-set record, as the governed batch would carry it. */
    solve(activeSetRecord) {
      const execution = solveAuthorizedCase(runtime, physical, elements, activeSetSolverInputs(activeSetRecord, caseId));
      return Object.freeze({ caseId, execution, executionStatus: execution.status });
    },
  });
}

function trialError(code, message) {
  const error = new TypeError(message);
  error.code = code;
  error.analysisStage = 'INPUTXML_AUTHORIZED_EXECUTION';
  return error;
}
