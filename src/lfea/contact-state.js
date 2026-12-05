import { TRANSLATIONS, compareAscii } from './unilateral-candidates.js';
import { groundedSpringActions, maxAbs, sumByKey } from './contact-reactions.js';

/**
 * The contact state of one case's one-way and gapped supports, and the rules
 * that change it (unilateral-active-set.js). The friction iteration
 * (support-friction.js) applies the same rules after each of its solves, so a
 * gap friction holds back stays open.
 *
 * Each contact is LINEAR (a gap before its first solve), OPEN (lifted off, or
 * a gap not reached) or CLOSED+ / CLOSED- (touching the stop on that side).
 */
/** Relative tolerances: a force or movement smaller than this share of the case's largest is treated as zero. */
export const RELATIVE_FORCE_TOLERANCE = 1e-9;
export const RELATIVE_GAP_TOLERANCE = 1e-9;
export const OPEN = 'OPEN';
const LINEAR = 'LINEAR';
const closedOn = (side) => (side > 0 ? 'CLOSED+' : 'CLOSED-');
const sideOf = (state) => (state === 'CLOSED+' ? 1 : state === 'CLOSED-' ? -1 : 0);

export function initialContactState(context) {
  return new Map(context.candidates.map((row) => [row.constraintId, row.gap > 0 ? LINEAR : closedOn(row.sides[0])]));
}

/** Every contact change a solve calls for, most severe first. */
export function contactChanges(execution, context, state) {
  const reactions = sumByKey(execution.reactions);
  const displacements = sumByKey(execution.displacement);
  const springActions = groundedSpringActions(context.constraints, displacements);
  const forceScale = Math.max(maxAbs(execution.reactions.filter((row) => TRANSLATIONS.includes(row.dof))), Number.MIN_VALUE);
  const gapScale = Math.max(
    maxAbs(execution.displacement.filter((row) => TRANSLATIONS.includes(row.dof))),
    ...context.candidates.map((row) => row.gap),
    Number.MIN_VALUE,
  );
  const changes = [];
  for (const candidate of context.candidates) {
    const key = `${candidate.nodeId}:${candidate.dof}`;
    const contact = state.get(candidate.constraintId);
    if (contact === LINEAR) {
      changes.push({ id: candidate.constraintId, to: OPEN, severity: Number.POSITIVE_INFINITY });
      continue;
    }
    if (contact === OPEN) {
      const movement = displacements.get(key) ?? 0;
      const side = candidate.sides.find((value) => movement * value > candidate.gap + RELATIVE_GAP_TOLERANCE * gapScale);
      if (side !== undefined) {
        changes.push({ id: candidate.constraintId, to: closedOn(side), severity: (movement * side - candidate.gap) / gapScale });
      }
      continue;
    }
    // Closed on side s: the stop must push the pipe back toward -s. Its own
    // reaction is the node's total less any grounded spring sharing the DOF.
    const own = (reactions.get(key) ?? 0) - (springActions.get(key) ?? 0);
    const pull = own * sideOf(contact);
    if (pull > RELATIVE_FORCE_TOLERANCE * forceScale) {
      changes.push({ id: candidate.constraintId, to: OPEN, severity: pull / forceScale });
    }
  }
  changes.sort((left, right) => right.severity - left.severity || compareAscii(left.id, right.id));
  return changes;
}

/**
 * The state with every closed gap open again. Friction holds the pipe back, so
 * the friction iteration starts from gaps not yet reached and lets the contact
 * rules close the ones the pipe still moves past.
 */
export function withGapsOpen(context, state) {
  const next = new Map(state);
  for (const candidate of context.candidates) {
    if (candidate.gap > 0 && sideOf(state.get(candidate.constraintId)) !== 0) next.set(candidate.constraintId, OPEN);
  }
  return next;
}

export function applyContactChanges(state, changes) {
  const next = new Map(state);
  for (const change of changes) next.set(change.id, change.to);
  return next;
}

/** The solver inputs of a contact state: open contacts released, closed gaps held at the gap distance. */
export function contactSolverInputs(context, state) {
  const releasedConstraintIds = [];
  const constraintOffsets = [];
  for (const candidate of context.candidates) {
    const contact = state.get(candidate.constraintId);
    if (contact === OPEN) releasedConstraintIds.push(candidate.constraintId);
    else if (sideOf(contact) !== 0 && candidate.gap > 0) {
      constraintOffsets.push({ constraintId: candidate.constraintId, value: sideOf(contact) * candidate.gap });
    }
  }
  return { releasedConstraintIds, constraintOffsets };
}

export function contactHistoryEntry(solve, before, after) {
  const changes = [];
  for (const [id, to] of after) {
    if (before.get(id) !== to) changes.push(Object.freeze({ constraintId: id, from: before.get(id), to }));
  }
  return Object.freeze({ solve, changes: Object.freeze(changes) });
}

export function contactSignature(state) {
  return [...state].sort(([left], [right]) => compareAscii(left, right)).map(([id, value]) => `${id}=${value}`).join('|');
}

/** A solve's case row, or null when it failed, threw or was blocked. */
export function trySolve(solveCase, input) {
  try {
    const row = solveCase(input);
    return row?.execution && row.executionStatus !== 'BLOCKED' ? row : null;
  } catch {
    return null;
  }
}
