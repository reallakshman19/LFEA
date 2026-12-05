import { fail as solverFail } from './solver-contract.js';

/**
 * Per-solve support inputs beyond the compiled model's own restraints, for a
 * contact iteration that changes how a support acts between solves (support
 * friction, src/lfea/support-friction.js):
 *
 *   supportForces          [{ supportId, nodeId, dof, value }]
 *     A force in N that a support applies to the pipe (a slipping support's
 *     friction). It is added to the load and also reported as a reaction row
 *     at that node and DOF, so the support's reported action includes it.
 *   supportSprings         [{ constraintId, nodeId, direction, stiffness }]
 *     A grounded spring in N/m along a unit translation direction (a
 *     sticking support's friction stiffness, or the linearised friction across
 *     a slipping support's slide). It is assembled and reported like any
 *     grounded directional spring.
 *
 * Both are validated against the model as released for this solve, and
 * neither may act on a DOF another restraint holds: the hold would absorb it
 * and it would be reported twice. Their reactions are reported as one row per
 * node and DOF they act on (supportInputReactions), so a reader that keeps one
 * row per node and DOF still reads the support's whole action.
 */
const TRANSLATIONS = new Set(['UX', 'UY', 'UZ']);
const AXES = Object.freeze(['UX', 'UY', 'UZ']);

function heldDofs(model) {
  return new Set(model.constraints
    .filter((constraint) => constraint.behavior === 'FIXED' || constraint.behavior === 'PRESCRIBED_SLOT')
    .map((constraint) => `${constraint.nodeId}:${constraint.dof}`));
}
const CODE = 'SOLVER_SUPPORT_INPUT_INVALID';

export function requireSupportSprings(model, rows) {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows)) fail('supportSprings must be an array of { constraintId, nodeId, direction, stiffness }.');
  const nodes = new Set(model.nodes.map((node) => node.nodeId));
  const ids = new Set(model.constraints.map((constraint) => constraint.constraintId));
  const held = heldDofs(model);
  return rows.map((row) => {
    const constraintId = text(row?.constraintId, 'supportSprings[].constraintId');
    if (ids.has(constraintId)) fail(`Support spring ${constraintId} repeats a constraint identity.`);
    ids.add(constraintId);
    const nodeId = text(row.nodeId, 'supportSprings[].nodeId');
    if (!nodes.has(nodeId)) fail(`supportSprings names node ${nodeId}, which the model does not have.`);
    const direction = row.direction;
    if (!Array.isArray(direction) || direction.length !== 3 || !direction.every((value) => typeof value === 'number' && Number.isFinite(value))
      || Math.abs(Math.hypot(...direction) - 1) > 1e-9) {
      fail(`Support spring ${constraintId} must have a unit translation direction [x, y, z].`);
    }
    if (typeof row.stiffness !== 'number' || !Number.isFinite(row.stiffness) || !(row.stiffness > 0)) {
      fail(`Support spring ${constraintId} must have a positive finite stiffness.`);
    }
    const blocked = AXES.find((dof, index) => direction[index] !== 0 && held.has(`${nodeId}:${dof}`));
    if (blocked) fail(`Support spring ${constraintId} acts on ${nodeId}:${blocked}, which another restraint holds.`);
    return Object.freeze({
      constraintId, nodeId, dof: null, direction: Object.freeze([...direction]), behavior: 'LINEAR_SPRING', stiffness: row.stiffness,
    });
  });
}

export function requireSupportForces(model, rows) {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows)) fail('supportForces must be an array of { supportId, nodeId, dof, value }.');
  const nodes = new Set(model.nodes.map((node) => node.nodeId));
  const held = heldDofs(model);
  return rows.map((row) => {
    const supportId = text(row?.supportId, 'supportForces[].supportId');
    const { nodeId, dof } = target(row, nodes, 'supportForces');
    if (held.has(`${nodeId}:${dof}`)) fail(`Support force ${supportId} acts on ${nodeId}:${dof}, which another restraint holds.`);
    if (typeof row.value !== 'number' || !Number.isFinite(row.value)) fail(`Support force ${supportId} must be a finite number.`);
    return Object.freeze({ supportId, nodeId, dof, value: row.value });
  });
}

/** One reaction row per node and DOF the support springs and forces act on, summed. */
export function supportInputReactions(springs, forces, displacementAt) {
  const sums = new Map();
  const add = (nodeId, dof, value) => {
    const key = `${nodeId}:${dof}`;
    const row = sums.get(key) ?? { nodeId, dof, value: 0 };
    row.value += value;
    sums.set(key, row);
  };
  for (const spring of springs) {
    const extension = AXES.reduce((sum, dof, index) => sum + spring.direction[index] * displacementAt(spring.nodeId, dof), 0);
    AXES.forEach((dof, index) => {
      if (spring.direction[index] !== 0) add(spring.nodeId, dof, -spring.stiffness * extension * spring.direction[index]);
    });
  }
  for (const force of forces) add(force.nodeId, force.dof, force.value);
  return [...sums.values()];
}

function target(row, nodes, field) {
  const nodeId = text(row.nodeId, `${field}[].nodeId`);
  if (!nodes.has(nodeId)) fail(`${field} names node ${nodeId}, which the model does not have.`);
  if (!TRANSLATIONS.has(row.dof)) fail(`${field} must act on a translation (UX, UY or UZ), not ${String(row.dof)}.`);
  return { nodeId, dof: row.dof };
}

function text(value, name) {
  if (typeof value !== 'string' || value.length === 0) fail(`${name} must be a nonempty string.`);
  return value;
}

function fail(message) {
  solverFail(message, CODE);
}
