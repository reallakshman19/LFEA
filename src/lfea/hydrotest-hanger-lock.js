import {
  LFEA_HYDROTEST_CASE_ROLE,
  LFEA_HYDROTEST_HANGER_LOCK_REVIEWER,
  LFEA_HYDROTEST_HANGER_LOCK_SOURCE,
  lfeaHydrotestLockedHangers,
} from '../core/linear-piping-analysis-consumer/inputxml-linear-hydrotest-case.js';

/**
 * Spring hangers locked in the hydrotest (LFEA_HYDROTEST_HANGERS_LOCKED,
 * inputxml-linear-hydrotest-case.js): CAESAR's hydrotest case holds them
 * locked. Locked means rigid along the hanger's line of action, so in each
 * hydrotest case every locked hanger's node gets a grounded support spring of
 * CAESAR's rigid stiffness, 1e12 lb/in (how CAESAR itself models a rigid
 * restraint), as a per-case solver input in every solve of that case (the
 * contact and friction iterations' and the final one). The hydrotest case
 * applies no constant-effort load at a locked hanger, so the lock carries the
 * hanger's whole load. Other cases are untouched.
 */
export { LFEA_HYDROTEST_HANGER_LOCK_REVIEWER, LFEA_HYDROTEST_HANGER_LOCK_SOURCE };
/** CAESAR's default rigid restraint stiffness, 1e12 lb/in, in N/m. */
export const LFEA_RIGID_STIFFNESS = 1e12 * 4.4482216152605 / 0.0254;

/** The hydrotest cases and the lock springs they carry (one per hanger node). */
export function lfeaHydrotestHangerLocks(preparation) {
  const caseIds = new Set((preparation?.physicalPreparation?.physicalCases ?? [])
    .filter((row) => row.caseRole === LFEA_HYDROTEST_CASE_ROLE)
    .map((row) => row.caseId));
  const hangers = caseIds.size === 0 || !preparation?.structuralPreparation
    ? []
    : lfeaHydrotestLockedHangers(preparation.structuralPreparation);
  const byNode = new Map();
  for (const hanger of hangers) {
    if (byNode.has(hanger.nodeId)) continue;
    byNode.set(hanger.nodeId, Object.freeze({
      constraintId: `LFEA-HANGER-LOCK-${hanger.nodeId}-UY`,
      nodeId: hanger.nodeId,
      direction: hanger.direction,
      stiffness: LFEA_RIGID_STIFFNESS,
    }));
  }
  return Object.freeze({
    caseIds,
    hangers: Object.freeze(hangers),
    springs: Object.freeze([...byNode.values()]),
  });
}

/** The case's lock springs: none unless it is a hydrotest case. */
export function hangerLockSpringsFor(locks, caseId) {
  return locks.caseIds.has(caseId) ? locks.springs : [];
}

/** Solver inputs with the lock springs added. */
export function withHangerLocks(inputs, springs) {
  if (springs.length === 0) return inputs;
  return { ...inputs, supportSprings: [...springs, ...(inputs.supportSprings ?? [])] };
}

/** The record's block, present only where some hydrotest case locks a hanger. */
export function hangerLockRecord(locks) {
  if (locks.springs.length === 0) return null;
  return {
    sourceId: LFEA_HYDROTEST_HANGER_LOCK_SOURCE,
    reviewerIdentity: LFEA_HYDROTEST_HANGER_LOCK_REVIEWER,
    stiffness: LFEA_RIGID_STIFFNESS,
    caseIds: [...locks.caseIds].sort(),
    hangers: locks.hangers.map((row) => ({
      inventoryId: row.inventoryId, sourceNodeId: row.sourceNodeId, nodeId: row.nodeId, hangerDesignMode: row.hangerDesignMode,
    })),
  };
}
