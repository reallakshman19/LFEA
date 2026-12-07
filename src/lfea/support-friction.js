import { lfeaFrictionSupports } from './support-friction-candidates.js';
import {
  LFEA_SUPPORT_FRICTION_STIFFNESS,
  andersonSlides,
  standAlonePoint,
  frictionInputs,
  law,
  measure,
  norm,
  subtract,
} from './support-friction-secant.js';

export { lfeaFrictionCaseIds, lfeaFrictionFreeUniformCaseIds, lfeaFrictionRestraints } from './support-friction-candidates.js';
export { LFEA_SUPPORT_FRICTION_STIFFNESS } from './support-friction-secant.js';

/**
 * Support friction, solved by a secant iteration on CAESAR's friction law
 * (docs/PRACTICAL_ANALYSIS_POLICY.md, docs/NEXT-PHASES.md P1.1).
 *
 * It runs per case after the contact iteration (unilateral-active-set.js) has
 * settled which supports touch the pipe. Every support in contact with a
 * friction coefficient μ > 0 slides, if at all, in the translations its node
 * leaves free (its sliding plane). Its friction force on the pipe follows
 * CAESAR's friction model, with u the pipe's movement in that plane:
 *
 *   F = -k_f u                while k_f |u| <= μN   (STICK)
 *   F = -μN u / |u|           beyond that           (SLIP)
 *
 * k_f is CAESAR's default friction stiffness, LFEA_SUPPORT_FRICTION_STIFFNESS.
 * The law is continuous, and with N fixed it is the slope of a convex energy:
 *
 *   1. Solve with every support a spring through zero, of the stiffness the
 *      law gives at its current movement z: k_f while sticking, μN/|z| once
 *      sliding, in every direction of its plane (support-friction-secant.js).
 *      The first solve has every support sticking.
 *   2. Take each support's movement and N from that solve, and repeat until
 *      a solve's friction forces agree with the law at its own movements to
 *      LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE of the largest capacity, at
 *      most LFEA_SUPPORT_FRICTION_SOLVE_CAP solves per case. Anderson's
 *      acceleration (andersonSlides) takes each next point from the last
 *      few solves together, and restarts if one makes things worse.
 *
 * With N fixed, each solve lowers the energy, so a support cannot swing from
 * side to side. Newton's method (a constant μN along the slide) did swing:
 * on a large model with 90 sliding supports, a support where the pipe is
 * laterally flexible moved tens of millimetres one way and then the other,
 * and the case never settled (2026-12-05).
 *
 * Friction holds the pipe back, so it may not reach a gap it reached without
 * friction, and it can shift load off a one-way support. The iteration
 * therefore starts from the contact iteration's state with its gaps open
 * again, and applies the contact rules (contact-state.js) once friction is
 * close (residual within LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE, 10%, of
 * the largest capacity): the most severe change, one at a time, carrying on
 * from that solve's movements. A case has converged only when a solve calls
 * for no contact change and its friction forces agree with the law. A contact
 * state met twice stops the case (NOT_CONVERGED_CONTACT_CYCLE).
 *
 * N is the support's own normal force: two-way, its size; one-way or a closed
 * gap, only the push (a pull carries no friction). Each case starts from zero:
 * nothing carries over between cases, as in CAESAR. It never blocks: at the
 * cap, or if a solve fails, the last solved state is published with a status.
 */
export const LFEA_SUPPORT_FRICTION_SOURCE = 'LFEA_SUPPORT_FRICTION_COULOMB_ITERATION';
export const LFEA_SUPPORT_FRICTION_REVIEWER = 'NOT ENGINEER-REVIEWED (LFEA support friction)';
export const LFEA_SUPPORT_FRICTION_SCHEMA = 'lfea-support-friction/v1';
/** Which setting a run used: the labelled default (on), or a choice made for the model. */
export const LFEA_SUPPORT_FRICTION_SETTING_DEFAULT = 'LFEA_SUPPORT_FRICTION_DEFAULT_ON';
export const LFEA_SUPPORT_FRICTION_SETTING_EXPLICIT = 'LFEA_EXPLICIT_SUPPORT_FRICTION_SETTING';
export const LFEA_SUPPORT_FRICTION_SOLVE_CAP = 60;
export const LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE = 1e-6;
/**
 * Contacts are rechecked once the friction residual is within this share of
 * the largest capacity. It was 1% until 2026-12-06: on the large export's
 * W+T2+P1 case the iteration reached 1% once, then a support beside gaps still
 * open crept 0.014 mm a solve and the residual stayed near 13%, so the pipe
 * ended 60 solves past three 3 mm gaps CAESAR closes. At 10% (or 5%) the gaps
 * close and the case settles in 43 solves; the other cases give the same
 * results (docs/PRACTICAL_ANALYSIS_POLICY.md, "Friction on operating cases").
 */
export const LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE = 0.1;
export const LFEA_SUPPORT_FRICTION_STATUS = Object.freeze({
  CONVERGED: 'CONVERGED',
  NOT_CONVERGED_SOLVE_CAP: 'NOT_CONVERGED_SOLVE_CAP',
  NOT_CONVERGED_CONTACT_CYCLE: 'NOT_CONVERGED_CONTACT_CYCLE',
  STOPPED_SOLVE_FAILED: 'STOPPED_SOLVE_FAILED',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  NOT_A_WEIGHT_CASE: 'NOT_A_WEIGHT_CASE',
  // An operating combination with uniform loads (LFEA_UNIFORM_LOAD_FRICTION_FREE).
  UNIFORM_LOAD_FRICTION_FREE: 'UNIFORM_LOAD_FRICTION_FREE',
  SWITCHED_OFF: 'SWITCHED_OFF',
});
const K_F = LFEA_SUPPORT_FRICTION_STIFFNESS;

/**
 * Iterate one case. `contact` holds the case's contact state: `initial` (what
 * the contact iteration settled), `start` (the same with its gaps open again,
 * where friction starts), `key(state)`, `inputs(state)` (its solver inputs)
 * and `next(state, execution)` (the state after the most severe change that
 * solve calls for, or null). `solveCase(inputs)` solves the case with those
 * solver inputs, returning its case execution row, or null when the solve
 * fails.
 */
export function iterateLfeaSupportFriction({ friction, constraints, contact, solveCase }) {
  let contactState = contact.start;
  let supports = lfeaFrictionSupports(friction, constraints, contact.inputs(contactState));
  const changes = contact.key(contact.start) === contact.key(contact.initial) ? [] : [{ solve: 0, from: contact.initial, to: contact.start }];
  const seen = new Set([contact.key(contactState)]);
  const result = (status, solveCount, solved) => ({
    ...frictionCase(status, solveCount, solved),
    contactState: solved?.contactState ?? contact.initial,
    contactChanges: solved === null ? [] : changes,
  });
  if (supports.length === 0 && changes.length === 0) return result(LFEA_SUPPORT_FRICTION_STATUS.NOT_APPLICABLE, 0, null);
  // The point each support's spring is taken at: its movement z, and its capacity.
  let point = supports.map((support) => ({ support, z: support.dofs.map(() => 0), capacityN: Number.POSITIVE_INFINITY }));
  let solved = null;
  let history = [];
  let accelerated = false;
  let previousResidual = Number.POSITIVE_INFINITY;
  let previous = null;
  for (let solveCount = 1; ; solveCount += 1) {
    const inputs = frictionInputs(point);
    const row = solveCase({ ...contact.inputs(contactState), ...inputs });
    if (!row?.execution) return result(LFEA_SUPPORT_FRICTION_STATUS.STOPPED_SOLVE_FAILED, solveCount, solved);
    const readings = measure(supports, row.execution, constraints);
    solved = { inputs, readings, contactState };
    const largest = Math.max(...readings.map((reading) => reading.capacityN), Number.MIN_VALUE);
    const residual = Math.max(0, ...readings.map((reading) => norm(subtract(reading.carried, law(reading.slide, reading.capacityN)))));
    // Contacts are checked only once friction is within 10%: checked on a
    // far-off solve, a gap beside a sliding support flips from one stop to
    // the other; checked only near 1%, gaps the pipe has passed can stay
    // open while a support beside them creeps.
    const nextContact = residual <= LFEA_SUPPORT_FRICTION_CONTACT_TOLERANCE * largest ? contact.next(contactState, row.execution) : null;
    if (nextContact === null && residual <= LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE * largest) {
      return result(LFEA_SUPPORT_FRICTION_STATUS.CONVERGED, solveCount, solved);
    }
    if (solveCount >= LFEA_SUPPORT_FRICTION_SOLVE_CAP) {
      return result(LFEA_SUPPORT_FRICTION_STATUS.NOT_CONVERGED_SOLVE_CAP, solveCount, solved);
    }
    if (nextContact !== null) {
      if (seen.has(contact.key(nextContact))) return result(LFEA_SUPPORT_FRICTION_STATUS.NOT_CONVERGED_CONTACT_CYCLE, solveCount, solved);
      seen.add(contact.key(nextContact));
      changes.push({ solve: solveCount, from: contactState, to: nextContact });
      // The structure changed: carry on from this solve's movements.
      contactState = nextContact;
      supports = lfeaFrictionSupports(friction, constraints, contact.inputs(contactState));
      point = measure(supports, row.execution, constraints)
        .map((reading) => ({ support: reading.support, z: reading.slide, capacityN: reading.capacityN }));
      history = [];
      accelerated = false;
      previous = null;
      continue;
    }
    // Anderson's acceleration, restarted whenever an accelerated point made things worse.
    if (accelerated && residual > previousResidual) history = [];
    history.push({ point: point.flatMap((row) => row.z), slides: readings.flatMap((reading) => reading.slide) });
    // Each support's spring stiffness at its new movement, min(k_f, μN/|s|).
    const weights = readings.flatMap((reading) => {
      const stiffness = reading.capacityN > 0 ? Math.min(K_F, reading.capacityN / Math.max(norm(reading.slide), Number.MIN_VALUE)) : 0;
      return reading.slide.map(() => stiffness);
    });
    const next = andersonSlides(history, weights);
    accelerated = history.length > 1;
    previousResidual = residual;
    let offset = 0;
    point = readings.map((reading, index) => {
      const z = next.slice(offset, offset + reading.slide.length);
      offset += reading.slide.length;
      // A spring depends only on how far its support has moved: carried
      // across zero, a support would take the far side's spring. It is
      // decided on its own instead (standAlonePoint), or failing that takes
      // its solved movement.
      const crossed = z.reduce((sum, value, k) => sum + value * reading.slide[k], 0) <= 0;
      const alone = crossed && previous !== null ? standAlonePoint(previous[index], reading) : null;
      return { support: reading.support, z: crossed ? alone ?? reading.slide : z, capacityN: reading.capacityN };
    });
    previous = readings;
  }
}

/** The case's friction record, from the last solved state. */
function frictionCase(status, solveCount, solved) {
  const rows = solved === null ? [] : solved.readings.map((reading) => Object.freeze({
    nodeId: reading.support.nodeId,
    sourceNodeId: reading.support.sourceNodeId,
    dofs: reading.support.dofs,
    mode: K_F * norm(reading.slide) > reading.capacityN * (1 + LFEA_SUPPORT_FRICTION_RELATIVE_TOLERANCE) ? 'SLIP' : 'STICK',
    capacityN: reading.capacityN,
    frictionN: Object.freeze([...reading.carried]),
    slideM: Object.freeze([...reading.slide]),
    restraints: Object.freeze(reading.normals.map((row) => Object.freeze({
      constraintId: row.restraint.constraintId, dof: row.restraint.dof, mu: row.restraint.mu, normalN: row.normalN,
    }))),
  }));
  const inputs = solved?.inputs ?? { supportForces: [], supportSprings: [] };
  return Object.freeze({
    status,
    solveCount,
    stickCount: rows.filter((row) => row.mode === 'STICK').length,
    slipCount: rows.filter((row) => row.mode === 'SLIP').length,
    supports: Object.freeze(rows),
    ...Object.fromEntries(Object.entries(inputs).map(([field, list]) => [field, Object.freeze(list.map((row) => Object.freeze(row)))])),
  });
}

/** The record of a case friction does not reach (switched off, or not a weight case). */
export function lfeaSupportFrictionSkipped(status) { return frictionCase(status, 0, null); }

