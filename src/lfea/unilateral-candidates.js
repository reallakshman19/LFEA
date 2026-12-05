import { sourceRawLengthToSiFactor } from '../core/linear-piping-analysis-consumer/source-raw-units.js';

/** Which supports act only on contact, read from the compiled model (unilateral-active-set.js). */
export const TRANSLATIONS = Object.freeze(['UX', 'UY', 'UZ']);
const GAP_CLOSED_CODE = 'GENERIC_APPROX_GAP_CLOSED';
const FRICTION_IGNORED_CODE = 'GENERIC_APPROX_FRICTION_IGNORED';

/**
 * Contact candidates. `sourceBundle` (the pre-flight's InputXML source bundle)
 * supplies GAP values.
 */
export function lfeaUnilateralCandidates(preparation, sourceBundle = null) {
  const structural = preparation?.structuralPreparation;
  const constraints = structural?.compilation?.model?.constraints ?? [];
  const byId = new Map(constraints.map((row) => [row.constraintId, row]));
  const gaps = sourceGaps(sourceBundle);
  const candidates = [];
  const linearized = { oneWaySpring: 0, gapUnresolved: 0, frictionNotApplied: 0 };
  for (const binding of structural?.constraintBindings ?? []) {
    const action = binding.unilateralAction ?? null;
    const codes = binding.limitationCodes ?? [];
    const gapped = codes.includes(GAP_CLOSED_CODE);
    if (codes.includes(FRICTION_IGNORED_CODE)) linearized.frictionNotApplied += 1;
    if (!action && !gapped) continue;
    const dof = action?.dof ?? (binding.targetDofs?.length === 1 ? binding.targetDofs[0] : null);
    const constraint = (binding.declarationIds ?? []).map((id) => byId.get(id))
      .find((row) => row?.behavior === 'FIXED' && row.dof === dof && TRANSLATIONS.includes(dof));
    if (!constraint) {
      if (action) linearized.oneWaySpring += 1;
      if (gapped) linearized.gapUnresolved += 1;
      continue;
    }
    const gap = gapped ? (gaps.get(binding.sourceFeatureId) ?? null) : 0;
    if (gap === null) {
      linearized.gapUnresolved += 1;
      if (!action) continue;
    }
    candidates.push(Object.freeze({
      constraintId: constraint.constraintId,
      nodeId: constraint.nodeId,
      dof,
      kind: action ? (gap ? 'ONE_WAY_GAPPED' : 'ONE_WAY') : 'GAPPED',
      gap: gap ?? 0,
      sides: Object.freeze(action ? [-action.resistedSign] : [1, -1]),
      resistedSign: action?.resistedSign ?? null,
      sourceNodeId: String(binding.sourceNodeId),
      sourceFeatureId: binding.sourceFeatureId,
    }));
  }
  candidates.sort((left, right) => compareAscii(left.constraintId, right.constraintId));
  return Object.freeze({ candidates: Object.freeze(candidates), linearized: Object.freeze(linearized) });
}

/** GAP in metres per restraint source feature; null where the length unit cannot be resolved. */
function sourceGaps(sourceBundle) {
  const gaps = new Map();
  const factor = sourceRawLengthToSiFactor(sourceBundle);
  for (const record of sourceBundle?.elementRecords ?? []) {
    for (const feature of record.childFeatures ?? []) {
      if (feature.kind !== 'RESTRAINT') continue;
      const gap = Number(feature.rawAttributes?.GAP);
      gaps.set(feature.sourceFeatureId, Number.isFinite(gap) && gap > 0 && typeof factor === 'number' ? gap * factor : null);
    }
  }
  return gaps;
}

export function compareAscii(left, right) { return left < right ? -1 : left > right ? 1 : 0; }
