/**
 * Production representation capability for the linear piping analysis path.
 *
 * Flags describe implementation capability, not whether a particular source
 * supplies enough geometry/authority to exercise it. Source-specific gates
 * remain fail-closed; e.g. a bend without a qualified tangent basis is not
 * promoted merely because bend mechanics exist in the compiler.
 */
import { semanticHash } from '../shared-piping-model/canonical-json.js';
import { ARC_BEARING_COMPONENT_TYPES, CORNER_INTERSECTION_TANGENT_BASES } from './bend-retopology-contract.js';

export const PRODUCTION_CAPABILITY_PROFILE_SCHEMA = 'lfea-production-capability-profile/v1';

export const PRODUCTION_CAPABILITY_PROFILE = Object.freeze({
  schema: PRODUCTION_CAPABILITY_PROFILE_SCHEMA,
  profileId: 'LFEA_PRODUCTION_CAPABILITY_R1',
  bendExactMechanics: true,
  teeExactMechanics: true,
  /*
   * On since 2026-12-03, on whole-model BM4_L parity.
   *
   * The ten-cylinder condensation (reducer-condensation-augmentation.js,
   * reducer-production-authorization.js) once cost 1.5-2.1 points of parity on
   * every case, so it stayed off. Since then the base it is measured on has
   * caught up (Timoshenko pipe, Bourdon, two-way +Y restraint, CAESAR thermal
   * strain). Measured on that base, with the pressure elongation carried
   * cylinder by cylinder rather than deleted, it is now the largest single win:
   *
   *   L2  96.76 -> 99.79   L6  95.82 -> 99.22   L5  93.00 -> 99.58
   *
   * and the median error falls to about 0.1% on all three. Still labelled
   * UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT: the midpoint stations
   * and the straight-cylinder pressure strain are qualified by that parity,
   * not by a source rule. See docs/PRACTICAL_ANALYSIS_POLICY.md.
   */
  reducerExactMechanics: true,
  pressureStiffening: true,
  pressureAxialThrust: true,
  pressureBourdon: true,
  pressureCodeStress: true,
});

/**
 * CAESAR's Bourdon setting, which says which pressure effects become
 * structural load. NONE: neither. TRANSLATION: pressure elongation of the
 * pipe, no bend opening. TRANSLATION_AND_ROTATION: both, which is
 * PRODUCTION_CAPABILITY_PROFILE itself, so its hash and every run on it are
 * unchanged. The B31 pressure stress is a code stress and stays on in all three.
 */
export const BOURDON_MODES = Object.freeze(['NONE', 'TRANSLATION', 'TRANSLATION_AND_ROTATION']);

const PROFILE_BY_BOURDON_MODE = Object.freeze({
  NONE: Object.freeze({
    ...PRODUCTION_CAPABILITY_PROFILE,
    profileId: 'LFEA_PRODUCTION_CAPABILITY_R1_BOURDON_NONE',
    pressureAxialThrust: false,
    pressureBourdon: false,
  }),
  TRANSLATION: Object.freeze({
    ...PRODUCTION_CAPABILITY_PROFILE,
    profileId: 'LFEA_PRODUCTION_CAPABILITY_R1_BOURDON_TRANSLATION',
    pressureBourdon: false,
  }),
  TRANSLATION_AND_ROTATION: PRODUCTION_CAPABILITY_PROFILE,
});

/** The production profile for a Bourdon setting; throws on an unknown one. */
export function productionCapabilityProfileFor(bourdonMode) {
  const profile = PROFILE_BY_BOURDON_MODE[bourdonMode];
  if (!profile) {
    const error = new TypeError(`Unknown Bourdon setting: ${String(bourdonMode)}.`);
    error.code = 'PRODUCTION_BOURDON_SETTING_UNKNOWN';
    throw error;
  }
  return profile;
}

let profilesByHash = null;

/**
 * The profile a stiffness pre-flight sealed, found by its hash, or null when
 * no Bourdon setting gives that hash (a stale pre-flight). The executor,
 * recovery and the publication case chains read the setting this way, so a
 * run always uses the setting its pre-flight was prepared with.
 */
export function productionCapabilityProfileForHash(hash) {
  profilesByHash ??= new Map(BOURDON_MODES.map((mode) => [semanticHash(PROFILE_BY_BOURDON_MODE[mode]), PROFILE_BY_BOURDON_MODE[mode]]));
  return profilesByHash.get(hash) ?? null;
}

/** The sealed profile of a stiffness pre-flight; throws when it is stale. */
export function sealedProductionCapabilityProfile(stiffnessPreflight) {
  const profile = productionCapabilityProfileForHash(stiffnessPreflight?.productionCapabilityProfileHash);
  if (profile === null) {
    const error = new Error('Production capability changed after stiffness pre-flight; create a new pre-flight.');
    error.code = 'PRODUCTION_CAPABILITY_PROFILE_STALE';
    throw error;
  }
  return profile;
}

export const PRODUCTION_REPRESENTABLE_COMPONENT_KINDS = Object.freeze([
  'STRAIGHT_PIPE', 'RIGID', 'BEND', 'REDUCER', 'TEE',
]);

const QUALIFIED_BEND_TANGENT_BASES = new Set([
  ...CORNER_INTERSECTION_TANGENT_BASES,
  'INPUTXML_TANGENT_TO_TANGENT_V1',
]);
const QUALIFIED_BEND_COMPONENT_TYPES = new Set([
  'BEND',
  ...ARC_BEARING_COMPONENT_TYPES,
]);

export function productionComponentIsRepresentable(componentKind) {
  return PRODUCTION_REPRESENTABLE_COMPONENT_KINDS.includes(componentKind);
}

export function productionBendSourceEligible(segment) {
  return QUALIFIED_BEND_COMPONENT_TYPES.has(String(segment?.type ?? ''))
    && QUALIFIED_BEND_TANGENT_BASES.has(String(segment.meta?.bendTangentBasis ?? ''))
    && segment.meta?.bendTangentStart != null
    && segment.meta?.bendTangentEnd != null
    && segment.meta?.bendArcCentre != null
    && typeof segment.meta?.bendComputedRadius === 'number'
    && Number.isFinite(segment.meta.bendComputedRadius)
    && segment.meta.bendComputedRadius > 0;
}

/**
 * Minimum source-level eligibility for exact tee mechanics. The production
 * junction compiler performs the stronger three-leg/topology/state checks.
 * TYPE=5 weldolets are intentionally excluded until independently qualified.
 * A TYPE=3 declaration must name an endpoint of the segment that carries it;
 * otherwise the source record does not establish custody of that junction.
 */
export function productionTeeSourceEligible(segment) {
  const endpoints = new Set([
    String(segment?.startNodeId ?? ''),
    String(segment?.endNodeId ?? ''),
  ]);
  return (segment?.meta?.analysis?.sifs ?? []).some((sif) =>
    Number(sif.typeCode) === 3
      && sif.nodeId !== null
      && sif.nodeId !== undefined
      && endpoints.has(String(sif.nodeId)));
}

export function productionAuthorizedPressureEffects(profile) {
  const resolved = profile === undefined ? PRODUCTION_CAPABILITY_PROFILE : profile;
  return Object.freeze({
    codeStress: resolved.pressureCodeStress,
    pressureStiffening: resolved.pressureStiffening,
    axialThrust: resolved.pressureAxialThrust,
    bourdon: resolved.pressureBourdon,
  });
}

/** Return the current declared approximation, preserving source-level gates. */
export function productionComponentLimitation(componentKind, profile, segment) {
  const resolved = profile === undefined ? PRODUCTION_CAPABILITY_PROFILE : profile;
  if (componentKind === 'BEND') {
    return resolved.bendExactMechanics && (segment === undefined || productionBendSourceEligible(segment))
      ? null
      : 'GENERIC_APPROX_BEND_STRAIGHT_CHORD';
  }
  if (componentKind === 'REDUCER') {
    // Promotion replaced the uniform-section stick, but did not close the S4
    // sampling-station and gravity-ownership blockers, so the disclosure changes
    // rather than disappearing: the treatment is measured, not qualified.
    return resolved.reducerExactMechanics
      ? 'UNQUALIFIED_SAMPLING_REDUCER_TEN_CYLINDER_MIDPOINT'
      : 'GENERIC_APPROX_REDUCER_UNIFORM_SECTION';
  }
  if (componentKind === 'TEE') {
    return resolved.teeExactMechanics && (segment === undefined || productionTeeSourceEligible(segment))
      ? null
      : 'GENERIC_APPROX_TEE_FRAME_BRANCH_NO_FLEXIBILITY';
  }
  return null;
}
