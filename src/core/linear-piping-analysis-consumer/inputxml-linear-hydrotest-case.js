import {
  caseRecord,
  loadLedgerRow,
  safePhysicalId,
  sourceEvidence,
} from './inputxml-linear-physical-case-builders.js';
import { LFEA_HYDROTEST_FLUID } from './inputxml-linear-preparation-load-authorities.js';

/**
 * CAESAR's hydrotest case (WW+HP): the pipe full of test water, without its
 * insulation (as CAESAR's WW), at the hydrotest pressure, at ambient
 * temperature. Built only where every segment
 * declares a hydrotest pressure and at least one is non-zero. The test fluid
 * is LFEA_HYDROTEST_FLUID (water, labelled). Constant-effort hanger loads
 * ride with the weight, as in every weight-bearing case; spring-hanger
 * preloads and specified displacements are not added. A reducer weighs its
 * own contents with the test water too (`hydrotestFluidDensityFor`). No B31
 * check is run on it.
 */
export const LFEA_HYDROTEST_CASE_ROLE = 'WEIGHT_HYDROTEST';
export const LFEA_HYDROTEST_WEIGHT_SUFFIX = '-WW';
export const HYDROTEST_INCOMPLETE_CODE = 'HYDROTEST_CASE_NOT_BUILT_INCOMPLETE_COVERAGE';

/** One segment's hydrotest weight and pressure primitives, and its ledger row. */
export function collectHydrotestPrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger, gravityDirection }) {
  const authority = sourceLoad.hydrotest;
  if (authority === undefined) return;
  const weight = weightPrimitive(segmentBinding, authority, gravityDirection, prepared);
  primitives.hydrotestWeight.push(weight);
  const pressure = authority.pressureActive ? pressurePrimitive(segmentBinding, authority, prepared) : null;
  if (pressure !== null) primitives.hydrotestPressure.push(pressure);
  ledger.push(loadLedgerRow({
    ledgerId: `IXLOAD:HYDROTEST:${safePhysicalId(segmentBinding.segmentId)}`,
    sourceKind: 'HYDROTEST', sourceFeatureId: sourceLoad.sourceFeatureId,
    segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
    disposition: 'COMPILED_WITH_DECLARED_LIMITATION',
    primitiveIds: [weight.primitiveId, ...(pressure === null ? [] : [pressure.primitiveId])],
    limitationCode: 'LFEA_HYDROTEST_WATER_DEFAULT',
    evidence: {
      authoritySemanticHash: authority.semanticHash,
      testFluidDensity: authority.testFluidDensity,
      testFluidSourceId: authority.testFluidSourceId,
      testFluidReviewer: LFEA_HYDROTEST_FLUID.reviewer,
      lineForcePerLength: authority.lineForcePerLength,
      pressure: authority.pressure,
    },
  }));
}

/** True where every segment has its hydrotest weight and some segment is pressurised. */
export function hydrotestBuilt(primitives, structural) {
  return primitives.hydrotestWeight.length === structural.segmentBindings.length
    && primitives.hydrotestPressure.length > 0;
}

export function appendHydrotestCase({ cases, structural, loadCaseProfile, modelReference, primitives, built }) {
  if (!built) return;
  cases.push(caseRecord({
    structural, loadCaseProfile, modelReference,
    caseToken: 'HYD', caseRole: LFEA_HYDROTEST_CASE_ROLE,
    primitives: [...primitives.hydrotestWeight, ...(primitives.constantEffort ?? []), ...primitives.hydrotestPressure],
    loadCaseClass: 'MIXED_PHYSICAL', label: 'WW+HP',
    description: 'InputXML hydrotest: weight of the pipe, without insulation, full of water at '
      + `${LFEA_HYDROTEST_FLUID.densityKgPerM3} kg/m3 (${LFEA_HYDROTEST_FLUID.sourceId}, `
      + `${LFEA_HYDROTEST_FLUID.reviewer}) and the hydrotest pressure (CAESAR HYDRO_PRESSURE), at ambient temperature; `
      + 'spring-hanger preloads are not added.',
  }));
}

/** A hydrotest row whose case was not built is blocked, saying why. */
export function withoutUnbuiltHydrotest(row, built) {
  if (built || !row.ledgerId.startsWith('IXLOAD:HYDROTEST:') || row.primitiveIds.length === 0) return row;
  return { ...row, disposition: 'BLOCKED', primitiveIds: [], limitationCode: HYDROTEST_INCOMPLETE_CODE };
}

/**
 * Where an element's distributed loads carry the hydrotest weight, the
 * contents a reducer weighs itself with: the test water and no insulation.
 * Otherwise undefined: the model's own fluid and insulation.
 */
export function hydrotestContentsFor(distributedLoads) {
  const carries = (distributedLoads ?? []).some((row) => String(row.primitiveId).endsWith(LFEA_HYDROTEST_WEIGHT_SUFFIX));
  return carries ? { fluidDensity: LFEA_HYDROTEST_FLUID.densityKgPerM3, insulationDensity: 0 } : undefined;
}

function weightPrimitive(binding, authority, direction, prepared) {
  const magnitude = authority.lineForcePerLength;
  const intensity = Object.freeze({ fx: direction.x * magnitude, fy: direction.y * magnitude, fz: direction.z * magnitude });
  return Object.freeze({
    schema: 'fea-linear-load-primitive/v1',
    primitiveId: `${binding.elementId}${LFEA_HYDROTEST_WEIGHT_SUFFIX}`,
    kind: 'DISTRIBUTED_LOAD',
    sourceEvidence: sourceEvidence({
      sourceId: authority.sourceEvidence.sourceId,
      sourceRevision: prepared.semanticHash,
      authoritySemanticHash: authority.semanticHash,
      gravityDirection: direction,
    }),
    elementId: binding.elementId,
    basis: 'GLOBAL',
    variation: 'UNIFORM',
    startIntensity: intensity,
    endIntensity: intensity,
    units: { distributedForce: 'N/m', length: 'm' },
  });
}

function pressurePrimitive(binding, authority, prepared) {
  return Object.freeze({
    schema: 'fea-linear-load-primitive/v1',
    primitiveId: `${binding.elementId}-HP`,
    kind: 'PRESSURE',
    sourceEvidence: sourceEvidence({
      sourceId: authority.sourceEvidence.sourceId,
      sourceRevision: prepared.semanticHash,
      authoritySemanticHash: authority.semanticHash,
    }),
    elementId: binding.elementId,
    pressure: authority.pressure,
    pressureBasis: authority.pressureBasis,
    authorizedEffects: authority.authorizedEffects,
  });
}
