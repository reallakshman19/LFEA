import {
  LFEA_UNILATERAL_ACTIVE_SET_ITERATION_CAP,
  LFEA_UNILATERAL_ACTIVE_SET_REVIEWER,
  LFEA_UNILATERAL_ACTIVE_SET_SCHEMA,
  LFEA_UNILATERAL_ACTIVE_SET_SOURCE,
  LFEA_UNILATERAL_ACTIVE_SET_STATUS,
} from './unilateral-active-set-contract.js';
import { lfeaUnilateralCandidates } from './unilateral-candidates.js';
import {
  OPEN,
  RELATIVE_FORCE_TOLERANCE,
  RELATIVE_GAP_TOLERANCE,
  applyContactChanges,
  contactChanges,
  contactHistoryEntry,
  contactSignature,
  contactSolverInputs,
  initialContactState,
  trySolve,
  withGapsOpen,
} from './contact-state.js';
import {
  LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE,
  LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE,
  LFEA_SUPPORT_FRICTION_REVIEWER,
  LFEA_SUPPORT_FRICTION_SCHEMA,
  LFEA_SUPPORT_FRICTION_SETTING_DEFAULT,
  LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT,
  LFEA_SUPPORT_FRICTION_SOLVE_CAP,
  LFEA_SUPPORT_FRICTION_SOURCE,
  LFEA_SUPPORT_FRICTION_STATUS,
  iterateLfeaSupportFriction,
  lfeaFrictionCaseIds,
  lfeaFrictionFreeUniformCaseIds,
  lfeaFrictionRestraints,
  lfeaSupportFrictionSkipped,
} from './support-friction.js';
import {
  LFEA_UNIFORM_LOAD_FRICTION_FREE,
  LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER,
} from '../core/linear-piping-analysis-consumer/inputxml-linear-uniform-load-cases.js';
import {
  hangerLockRecord,
  hangerLockSpringsFor,
  lfeaHydrotestHangerLocks,
  withHangerLocks,
} from './hydrotest-hanger-lock.js';

export * from './unilateral-active-set-contract.js';
export { lfeaUnilateralCandidates } from './unilateral-candidates.js';
export { lfeaUnilateralActiveSetLabel } from './unilateral-active-set-label.js';
export { lfeaSupportFrictionLabel } from './support-friction-label.js';

/**
 * One-way and gapped supports, solved by active-set iteration.
 *
 * Practical analysis (docs/PRACTICAL_ANALYSIS_POLICY.md). Two support
 * behaviours act only on contact:
 *
 * - a one-way support (CAESAR "+Y" etc.) pushes the pipe one way and lifts off
 *   if the pipe moves away;
 * - a gapped guide or limit stop (CAESAR GAP > 0) does nothing until the pipe
 *   has moved the gap distance, then holds it there; a two-way gapped
 *   restraint has a stop on each side.
 *
 * Both are the same contact: a gap g (0 for a plain one-way support) and the
 * side(s) the pipe can touch. Per load case the iteration:
 *
 *   1. solves with every restraint as the linear model has it;
 *   2. opens every contact that pulls instead of pushing, and every gap (a pipe
 *      sitting at zero cannot be touching a stop g away); closes every open
 *      contact the pipe has moved past, holding it at the gap distance;
 *   3. repeats until nothing changes, at most LFEA_UNILATERAL_ACTIVE_SET_ITERATION_CAP
 *      solves per case.
 *
 * On by default, labelled LFEA_UNILATERAL_ACTIVE_SET_ITERATION, and sealed into
 * the raw execution batch. It never blocks: if a case does not settle, or a
 * change cannot be solved (for example a mechanism), the last solved state is
 * published with a status that says so. One-way springs and gaps whose length
 * cannot be resolved stay linear and are counted.
 *
 * Support friction (CAESAR FRIC_COEF) is solved next, per weight case,
 * starting from this case's contact state with its gaps open again
 * (support-friction.js). Friction can hold the pipe back from a gap or shift
 * load off a one-way support, so the friction iteration applies the same
 * contact rules, one change at a time.
 * `supportFriction: false` switches friction off, and the coefficients are
 * then counted as not applied; `supportFrictionSettingSourceId` says where the
 * setting came from (the record seals both).
 */

/**
 * Run the iteration and return the final governed batch.
 *
 * `solve(caseIds, activeSetRecord)` must run the governed solve gateway for
 * those cases; the record carries each case's solver inputs. The final record
 * is always solved that way. `options.trialCase(caseId)`, when given, returns
 * that case's trial solver (inputxml-linear-trial-solve.js), created through
 * the same gateway: the iteration's own solves then run on it, and give the
 * same executions as `solve` would, much faster.
 */
export function solveWithLfeaUnilateralActiveSet(preparation, requestedCaseIds, solve, options = {}) {
  const found = lfeaUnilateralCandidates(preparation, options.sourceBundle ?? null);
  const context = {
    candidates: found.candidates,
    constraints: preparation.structuralPreparation.compilation.model.constraints,
    friction: lfeaFrictionRestraints(preparation, options.sourceBundle ?? null, found.candidates),
    frictionOn: options.supportFriction !== false,
    frictionSettingSourceId: options.supportFrictionSettingSourceId
      ?? (options.supportFriction === undefined ? LFEA_SUPPORT_FRICTION_SETTING_DEFAULT : LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT),
    frictionCases: lfeaFrictionCaseIds(preparation),
    // Operating combinations with uniform loads: no friction (LFEA_UNIFORM_LOAD_FRICTION_FREE).
    uniformFrictionFree: lfeaFrictionFreeUniformCaseIds(preparation),
    // Spring hangers locked in the hydrotest (hydrotest-hanger-lock.js).
    hangerLocks: lfeaHydrotestHangerLocks(preparation),
  };
  const cases = requestedCaseIds.map((caseId) => {
    const locks = hangerLockSpringsFor(context.hangerLocks, caseId);
    const unlocked = caseSolver(caseId, solve, options.trialCase);
    const solveCase = locks.length === 0 ? unlocked : (inputs) => unlocked(withHangerLocks(inputs, locks));
    const row = withFriction(found.candidates.length === 0
      ? { caseId, status: LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_APPLICABLE, state: initialContactState(context), solveCount: 0, history: [] }
      : iterateCase(caseId, context, solveCase), context, solveCase);
    return locks.length === 0 ? row : Object.freeze({ ...row, supportSprings: Object.freeze([...locks, ...(row.supportSprings ?? [])]) });
  });
  return solve(requestedCaseIds, activeSetRecord(cases, found, context));
}

/**
 * `solveCase(inputs)`: the case's execution row for those solver inputs, from
 * its trial solver (created on first use) or from the governed solve.
 */
function caseSolver(caseId, solve, trialCase) {
  if (typeof trialCase !== 'function') {
    return (inputs) => solve([caseId], provisionalRecord(caseId, inputs))?.caseExecutions?.find((row) => row.caseId === caseId) ?? null;
  }
  let trial = null;
  return (inputs) => {
    trial ??= trialCase(caseId);
    return trial.solve(provisionalRecord(caseId, inputs));
  };
}

/**
 * The case's record: its contact state, then friction (support-friction.js)
 * from there. Friction solves may change contacts, one at a time.
 */
function withFriction(contact, context, solveCase) {
  const skipped = !context.frictionOn ? LFEA_SUPPORT_FRICTION_STATUS.SWITCHED_OFF
    : context.friction.restraints.length === 0 ? LFEA_SUPPORT_FRICTION_STATUS.NOT_APPLICABLE
      : context.uniformFrictionFree.has(contact.caseId) ? LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE
        : !context.frictionCases.has(contact.caseId) ? LFEA_SUPPORT_FRICTION_STATUS.NOT_A_WEIGHT_CASE : null;
  const friction = skipped !== null ? { ...lfeaSupportFrictionSkipped(skipped), contactState: contact.state, contactChanges: [] }
    : iterateLfeaSupportFriction({
      friction: context.friction,
      constraints: context.constraints,
      contact: {
        initial: contact.state,
        start: withGapsOpen(context, contact.state),
        key: contactSignature,
        inputs: (state) => contactSolverInputs(context, state),
        next: (state, execution) => {
          const [change] = contactChanges(execution, context, state);
          return change ? applyContactChanges(state, [change]) : null;
        },
      },
      solveCase: (inputs) => trySolve(solveCase, inputs),
    });
  const { supportForces, supportSprings, contactState, contactChanges: changed, ...summary } = friction;
  const history = [...contact.history, ...changed.map((row) => contactHistoryEntry(row.solve === 0 ? 'friction start' : `friction ${row.solve}`, row.from, row.to))];
  return Object.freeze({
    ...caseRecord(contact.caseId, contact.status, contactState, context, contact.solveCount, history),
    supportForces,
    supportSprings,
    friction: Object.freeze(summary),
  });
}

function iterateCase(caseId, context, solveInputs) {
  const solveCase = (state) => solveInputs(contactSolverInputs(context, state));
  const result = (status, state, solveCount, history) => ({ caseId, status, state, solveCount, history });
  let state = initialContactState(context);
  let current = trySolve(solveCase, state);
  if (!current) return result(LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_EVALUATED, state, 1, []);
  const seen = new Set([contactSignature(state)]);
  const history = [];
  let solveCount = 1;
  for (;;) {
    const changes = contactChanges(current.execution, context, state);
    if (changes.length === 0) return result(LFEA_UNILATERAL_ACTIVE_SET_STATUS.CONVERGED, state, solveCount, history);
    if (solveCount >= LFEA_UNILATERAL_ACTIVE_SET_ITERATION_CAP) {
      return result(LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_CONVERGED_ITERATION_CAP, state, solveCount, history);
    }
    // Changing several supports at once can leave a span free to move; then
    // apply only the most severe change, the conservative single step.
    const attempts = [applyContactChanges(state, changes)];
    if (changes.length > 1) attempts.push(applyContactChanges(state, changes.slice(0, 1)));
    let accepted = null;
    for (const attempt of attempts) {
      if (seen.has(contactSignature(attempt))) continue;
      solveCount += 1;
      const solved = trySolve(solveCase, attempt);
      if (solved) { accepted = { state: attempt, solved }; break; }
    }
    if (!accepted) {
      const cycled = attempts.every((attempt) => seen.has(contactSignature(attempt)));
      return result(cycled
        ? LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_CONVERGED_CYCLE
        : LFEA_UNILATERAL_ACTIVE_SET_STATUS.STOPPED_RELEASE_UNSOLVABLE, state, solveCount, history);
    }
    history.push(contactHistoryEntry(solveCount, state, accepted.state));
    state = accepted.state;
    seen.add(contactSignature(state));
    current = accepted.solved;
  }
}

function provisionalRecord(caseId, inputs) {
  return {
    schema: LFEA_UNILATERAL_ACTIVE_SET_SCHEMA,
    sourceId: LFEA_UNILATERAL_ACTIVE_SET_SOURCE,
    provisional: true,
    cases: [{ caseId, ...inputs }],
  };
}

function caseRecord(caseId, status, state, context, solveCount, history) {
  const inputs = contactSolverInputs(context, state);
  const view = (row) => ({ constraintId: row.constraintId, nodeId: row.nodeId, sourceNodeId: row.sourceNodeId, dof: row.dof });
  return Object.freeze({
    caseId,
    status,
    solveCount,
    releasedConstraintIds: Object.freeze(inputs.releasedConstraintIds),
    constraintOffsets: Object.freeze(inputs.constraintOffsets.map((row) => Object.freeze(row))),
    liftedOff: Object.freeze(context.candidates
      .filter((row) => row.resistedSign !== null && state.get(row.constraintId) === OPEN)
      .map((row) => Object.freeze({ ...view(row), resistedSign: row.resistedSign }))),
    gaps: Object.freeze(context.candidates
      .filter((row) => row.gap > 0)
      .map((row) => Object.freeze({ ...view(row), gap: row.gap, state: state.get(row.constraintId) }))),
    history: Object.freeze([...history]),
  });
}

/** The record block naming the uniform-load combinations solved without friction, or nothing. */
function uniformFrictionFreeRecord(cases) {
  const caseIds = cases.filter((row) => row.friction?.status === LFEA_SUPPORT_FRICTION_STATUS.UNIFORM_LOAD_FRICTION_FREE)
    .map((row) => row.caseId);
  if (caseIds.length === 0) return {};
  return {
    uniformLoadFrictionFree: Object.freeze({
      sourceId: LFEA_UNIFORM_LOAD_FRICTION_FREE,
      reviewerIdentity: LFEA_UNIFORM_LOAD_FRICTION_FREE_REVIEWER,
      caseIds: Object.freeze(caseIds),
    }),
  };
}

function activeSetRecord(cases, found, context) {
  const statuses = cases.map((row) => row.status);
  const status = statuses.every((value) => value === LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_APPLICABLE)
    ? LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_APPLICABLE
    : statuses.find((value) => value !== LFEA_UNILATERAL_ACTIVE_SET_STATUS.CONVERGED
      && value !== LFEA_UNILATERAL_ACTIVE_SET_STATUS.NOT_APPLICABLE) ?? LFEA_UNILATERAL_ACTIVE_SET_STATUS.CONVERGED;
  return {
    schema: LFEA_UNILATERAL_ACTIVE_SET_SCHEMA,
    sourceId: LFEA_UNILATERAL_ACTIVE_SET_SOURCE,
    reviewerIdentity: LFEA_UNILATERAL_ACTIVE_SET_REVIEWER,
    provisional: false,
    iterationCap: LFEA_UNILATERAL_ACTIVE_SET_ITERATION_CAP,
    relativeForceTolerance: RELATIVE_FORCE_TOLERANCE,
    relativeGapTolerance: RELATIVE_GAP_TOLERANCE,
    candidateCount: found.candidates.filter((row) => row.resistedSign !== null).length,
    gapCandidateCount: found.candidates.filter((row) => row.gap > 0).length,
    linearizedSpringCount: found.linearized.oneWaySpring,
    linearizedGapCount: found.linearized.gapUnresolved,
    frictionNotAppliedCount: context.frictionOn ? context.friction.notApplied.length : found.linearized.frictionNotApplied,
    supportFriction: {
      schema: LFEA_SUPPORT_FRICTION_SCHEMA,
      sourceId: LFEA_SUPPORT_FRICTION_SOURCE,
      reviewerIdentity: LFEA_SUPPORT_FRICTION_REVIEWER,
      enabled: context.frictionOn,
      settingSourceId: context.frictionSettingSourceId,
      solveCap: LFEA_SUPPORT_FRICTION_SOLVE_CAP,
      relativeTolerance: LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE,
      contactTolerance: LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE,
      restraintCount: context.friction.restraints.length,
      notApplied: context.friction.notApplied,
    },
    // Present only where a hydrotest case locks a hanger, so other records keep their identity.
    ...(hangerLockRecord(context.hangerLocks) === null ? {} : { hydrotestHangerLock: hangerLockRecord(context.hangerLocks) }),
    // Present only where a uniform-load combination was solved without friction, so other records keep their identity.
    ...uniformFrictionFreeRecord(cases),
    status,
    cases,
  };
}
