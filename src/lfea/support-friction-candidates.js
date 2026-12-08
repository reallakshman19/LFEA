import { isCaesarUnsetSentinel } from '../core/geometry/adapters/caesar-unset-sentinel.js';
import { isUniformLoadFrictionFreeRole } from '../core/linear-piping-analysis-consumer/inputxml-linear-uniform-load-cases.js';
import { TRANSLATIONS, compareAscii } from './unilateral-candidates.js';

/**
 * Which supports carry friction, read from the compiled model and the source
 * bundle (support-friction.js).
 *
 * A friction restraint is a rigid translation restraint (one FIXED
 * constraint) whose source record gives a coefficient μ > 0 (CAESAR
 * FRIC_COEF). Anything else with a coefficient (an anchor, a spring, a skewed
 * or connected restraint) is counted as not applied, with the reason.
 */
const FRICTION_IGNORED_CODE = 'GENERIC_APPROX_FRICTION_IGNORED';
const HOLDS = new Set(['FIXED', 'PRESCRIBED_SLOT']);

export function lfeaFrictionRestraints(preparation, sourceBundle, contactCandidates) {
  const structural = preparation?.structuralPreparation;
  const byId = new Map((structural?.compilation?.model?.constraints ?? []).map((row) => [row.constraintId, row]));
  const coefficients = sourceCoefficients(sourceBundle);
  const contacts = new Map(contactCandidates.map((row) => [row.constraintId, row]));
  const restraints = [];
  const notApplied = [];
  for (const binding of structural?.constraintBindings ?? []) {
    if (!(binding.limitationCodes ?? []).includes(FRICTION_IGNORED_CODE)) continue;
    const mu = coefficients.get(binding.sourceFeatureId) ?? null;
    const dof = binding.unilateralAction?.dof ?? (binding.targetDofs?.length === 1 ? binding.targetDofs[0] : null);
    const constraint = (binding.declarationIds ?? []).map((id) => byId.get(id))
      .find((row) => row?.behavior === 'FIXED' && row.dof === dof && TRANSLATIONS.includes(dof));
    const view = { sourceNodeId: String(binding.sourceNodeId), sourceFeatureId: binding.sourceFeatureId };
    if (mu === null || !constraint) {
      notApplied.push(Object.freeze({ ...view, reason: mu === null ? 'COEFFICIENT_UNREADABLE' : 'NOT_A_RIGID_TRANSLATION_RESTRAINT' }));
      continue;
    }
    const contact = contacts.get(constraint.constraintId) ?? null;
    restraints.push(Object.freeze({
      ...view,
      constraintId: constraint.constraintId,
      nodeId: constraint.nodeId,
      dof,
      mu,
      // Side the pipe touches: fixed for a one-way support, set by the closed
      // gap's offset for a gapped one, none (either way) for a two-way one.
      oneWaySide: contact && contact.gap === 0 ? contact.sides[0] : null,
      gapped: Boolean(contact && contact.gap > 0),
    }));
  }
  restraints.sort((left, right) => compareAscii(left.constraintId, right.constraintId));
  return Object.freeze({ restraints: Object.freeze(restraints), notApplied: Object.freeze(notApplied) });
}

/**
 * The friction supports of one case: the friction restraints in contact
 * (not released by the contact iteration), grouped by node. At a node, every
 * restraint in contact holds its own normal, so all of them slide in the same
 * free translations, and their capacities add.
 */
export function lfeaFrictionSupports(friction, constraints, contactInputs) {
  const released = new Set(contactInputs.releasedConstraintIds ?? []);
  const offsets = new Map((contactInputs.constraintOffsets ?? []).map((row) => [row.constraintId, row.value]));
  const held = new Set(constraints
    .filter((row) => HOLDS.has(row.behavior) && !released.has(row.constraintId))
    .map((row) => `${row.nodeId}:${row.dof}`));
  const byNode = new Map();
  for (const restraint of friction.restraints) {
    if (released.has(restraint.constraintId)) continue;
    const side = restraint.gapped ? Math.sign(offsets.get(restraint.constraintId) ?? 0) || null : restraint.oneWaySide;
    const list = byNode.get(restraint.nodeId) ?? [];
    list.push(Object.freeze({ ...restraint, side }));
    byNode.set(restraint.nodeId, list);
  }
  const supports = [];
  for (const [nodeId, restraints] of byNode) {
    const dofs = TRANSLATIONS.filter((dof) => !held.has(`${nodeId}:${dof}`));
    if (dofs.length === 0) continue;
    supports.push(Object.freeze({
      nodeId,
      sourceNodeId: restraints[0].sourceNodeId,
      dofs: Object.freeze(dofs),
      restraints: Object.freeze(restraints),
    }));
  }
  return supports.sort((left, right) => compareAscii(left.nodeId, right.nodeId));
}

/**
 * Friction acts in the cases that carry the pipe's weight (owner decision D1),
 * except the operating combinations with uniform loads and their W+P1+T1
 * twin, solved without it as CAESAR ran them (owner decision 2026-12-07,
 * LFEA_UNIFORM_LOAD_FRICTION_FREE; LFEA_OCCASIONAL_FRICTION_FREE_TWIN).
 */
export function lfeaFrictionCaseIds(preparation) {
  return new Set(physicalCases(preparation)
    .filter((row) => String(row.caseRole ?? '').startsWith('WEIGHT') && !isUniformLoadFrictionFreeRole(row.caseRole))
    .map((row) => row.caseId));
}

/** The weight cases solved without friction: the operating combinations with uniform loads and their twin. */
export function lfeaFrictionFreeUniformCaseIds(preparation) {
  return new Set(physicalCases(preparation).filter((row) => isUniformLoadFrictionFreeRole(row.caseRole)).map((row) => row.caseId));
}

function physicalCases(preparation) {
  return preparation?.physicalPreparation?.physicalCases ?? [];
}

/** μ per restraint source feature; absent where none is given. */
function sourceCoefficients(sourceBundle) {
  const coefficients = new Map();
  for (const record of sourceBundle?.elementRecords ?? []) {
    for (const feature of record.childFeatures ?? []) {
      if (feature.kind !== 'RESTRAINT') continue;
      const attributes = feature.rawAttributes ?? {};
      const raw = ['FRIC_COEF', 'FRICTION', 'MU'].map((name) => attributes[name]).find((value) => value !== undefined && value !== null);
      const mu = Number(raw);
      if (Number.isFinite(mu) && mu > 0 && !isCaesarUnsetSentinel(mu)) coefficients.set(feature.sourceFeatureId, mu);
    }
  }
  return coefficients;
}
