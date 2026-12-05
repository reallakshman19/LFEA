import { TRANSLATIONS } from './unilateral-candidates.js';

/**
 * Reading one solve's support forces and movements, shared by the contact
 * iteration (unilateral-active-set.js) and the friction iteration
 * (support-friction.js), so both read a support's own force the same way.
 */

/** Sum of a solve's rows by `nodeId:dof`; a node can carry several reaction rows on one DOF. */
export function sumByKey(rows) {
  const map = new Map();
  for (const row of rows ?? []) {
    const key = `${row.nodeId}:${row.dof}`;
    map.set(key, (map.get(key) ?? 0) + row.value);
  }
  return map;
}

/**
 * Force each grounded linear spring applies at `nodeId:dof`, so a support's own
 * reaction is the node's total less any spring sharing the DOF.
 */
export function groundedSpringActions(constraints, displacements) {
  const actions = new Map();
  const add = (key, value) => actions.set(key, (actions.get(key) ?? 0) + value);
  for (const constraint of constraints) {
    if (constraint.behavior !== 'LINEAR_SPRING' || constraint.connectedNodeId) continue;
    if (!Array.isArray(constraint.direction)) {
      const key = `${constraint.nodeId}:${constraint.dof}`;
      add(key, -constraint.stiffness * (displacements.get(key) ?? 0));
      continue;
    }
    const u = TRANSLATIONS.map((dof) => displacements.get(`${constraint.nodeId}:${dof}`) ?? 0);
    const extension = constraint.direction.reduce((sum, component, index) => sum + component * u[index], 0);
    constraint.direction.forEach((component, index) => {
      add(`${constraint.nodeId}:${TRANSLATIONS[index]}`, -constraint.stiffness * extension * component);
    });
  }
  return actions;
}

/** A solve's support reactions with grounded springs taken out, and its displacements, by `nodeId:dof`. */
export function supportReadings(execution, constraints) {
  const reactions = sumByKey(execution.reactions);
  const displacements = sumByKey(execution.displacement);
  const springs = groundedSpringActions(constraints, displacements);
  const own = (key) => (reactions.get(key) ?? 0) - (springs.get(key) ?? 0);
  return { reactions, displacements, springs, own };
}

export function maxAbs(rows) { return rows.reduce((max, row) => Math.max(max, Math.abs(row.value)), 0); }

/** Largest translation reaction and displacement of a solve: the scales tolerances are relative to. */
export function translationScales(execution) {
  return {
    force: maxAbs((execution.reactions ?? []).filter((row) => TRANSLATIONS.includes(row.dof))),
    movement: maxAbs((execution.displacement ?? []).filter((row) => TRANSLATIONS.includes(row.dof))),
  };
}
