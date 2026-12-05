import {
  caseRecord,
  loadLedgerRow,
  safePhysicalId,
  sourceEvidence,
} from './inputxml-linear-physical-case-builders.js';
import { OTHER_OPERATING_TEMPERATURES } from './inputxml-linear-preparation-load-authorities.js';

/**
 * CAESAR's second and third operating temperatures as cases of their own:
 * W+P1+T2 and W+P1+T3 (W+T2 and W+T3 without pressure). Each temperature
 * load carries the mean expansion coefficient at its own temperature
 * (`meanExpansionCoefficient`), so the element strains as CAESAR's would at
 * T2 or T3, not with the coefficient its material state was evaluated at
 * (T1). A case is built only where every segment declares the temperature
 * and its coefficient resolves, as T1's is. Specified displacements (D1) and
 * hanger preloads are not added: CAESAR pairs D2/D3 with T2/T3, which are
 * not read, so with specified displacements in the model no T2/T3 case is
 * built at all.
 */
export const OTHER_TEMPERATURE_CASE_ROLES = Object.freeze({
  T2: Object.freeze({ withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_2', withoutPressure: 'WEIGHT_TEMPERATURE_2' }),
  T3: Object.freeze({ withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_3', withoutPressure: 'WEIGHT_TEMPERATURE_3' }),
});

export const OTHER_TEMPERATURE_INCOMPLETE_CODE = 'THERMAL_CASE_NOT_BUILT_INCOMPLETE_COVERAGE';
export const OTHER_TEMPERATURE_DISPLACEMENT_CODE = 'OTHER_TEMPERATURE_CASE_NOT_BUILT_SPECIFIED_DISPLACEMENTS';

/** The T2/T3 primitive and ledger row of one segment, for each temperature its load binding carries. */
export function collectOtherTemperaturePrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger }) {
  for (const { key, token } of OTHER_OPERATING_TEMPERATURES) {
    const authority = sourceLoad[key];
    if (authority === undefined) continue;
    const resolved = authority.status === 'RESOLVED';
    const primitive = resolved ? temperaturePrimitive(segmentBinding, authority, prepared, token) : null;
    if (primitive !== null) primitives[key].push(primitive);
    ledger.push(loadLedgerRow({
      ledgerId: `IXLOAD:THERMAL-${token}:${safePhysicalId(segmentBinding.segmentId)}`,
      sourceKind: 'UNIFORM_TEMPERATURE', sourceFeatureId: sourceLoad.sourceFeatureId,
      segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
      disposition: resolved ? 'COMPILED' : authority.status === 'UNRESOLVED' ? 'BLOCKED' : 'INACTIVE',
      primitiveIds: primitive === null ? [] : [primitive.primitiveId],
      limitationCode: authority.status === 'UNRESOLVED' ? 'THERMAL_EXPANSION_AUTHORITY_UNRESOLVED' : null,
      evidence: {
        temperature: token,
        authoritySemanticHash: authority.semanticHash,
        operatingTemperature: authority.operatingTemperature,
        installationTemperature: authority.installationTemperature,
        deltaTemperature: authority.deltaTemperature,
        coefficientPerKelvin: authority.coefficientPerKelvin,
        thermalStrain: authority.thermalStrain,
      },
    }));
  }
}

/**
 * Which of T2 and T3 build a case: every segment has its primitive, and the
 * model has no specified displacements (`displacementCount`).
 */
export function otherTemperaturesBuilt(primitives, structural, displacementCount) {
  const built = new Set();
  if (displacementCount > 0) return built;
  for (const { key, token } of OTHER_OPERATING_TEMPERATURES) {
    if (primitives[key].length === structural.segmentBindings.length) built.add(token);
  }
  return built;
}

/** Append W+P1+T2 / W+P1+T3 (or W+T2 / W+T3) for each temperature built. */
export function appendOtherTemperatureCases({ cases, structural, loadCaseProfile, modelReference, primitives, built }) {
  for (const { key, token } of OTHER_OPERATING_TEMPERATURES) {
    if (!built.has(token)) continue;
    const withPressure = primitives.pressure.length > 0;
    cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: withPressure ? `WP${token}` : `W${token}`,
      caseRole: OTHER_TEMPERATURE_CASE_ROLES[token][withPressure ? 'withPressure' : 'withoutPressure'],
      primitives: [...primitives.gravity, ...(withPressure ? primitives.pressure : []), ...primitives[key]],
      loadCaseClass: 'MIXED_PHYSICAL',
      label: withPressure ? `W+P1+${token}` : `W+${token}`,
      description: `InputXML self-weight${withPressure ? ', pressure,' : ''} and uniform temperature at ${token} `
        + `(CAESAR TEMP_EXP_C${token.slice(1)}), with the expansion coefficient at that temperature.`,
    }));
  }
}

/**
 * A T2/T3 row whose temperature built no case is blocked, as T1's are when
 * T1 builds none, saying why.
 */
export function withoutUnbuiltOtherTemperature(row, built, displacementCount) {
  const match = /^IXLOAD:THERMAL-(T[23]):/u.exec(row.ledgerId);
  if (match === null || built.has(match[1]) || row.primitiveIds.length === 0) return row;
  return {
    ...row,
    disposition: 'BLOCKED',
    primitiveIds: [],
    limitationCode: displacementCount > 0 ? OTHER_TEMPERATURE_DISPLACEMENT_CODE : OTHER_TEMPERATURE_INCOMPLETE_CODE,
  };
}

function temperaturePrimitive(binding, authority, prepared, token) {
  return Object.freeze({
    schema: 'fea-linear-load-primitive/v1',
    primitiveId: `${binding.elementId}-${token}`,
    kind: 'TEMPERATURE',
    sourceEvidence: sourceEvidence({
      sourceId: authority.sourceEvidence.sourceId,
      sourceRevision: prepared.semanticHash,
      authoritySemanticHash: authority.semanticHash,
    }),
    elementId: binding.elementId,
    operatingTemperature: authority.operatingTemperature,
    installationTemperature: authority.installationTemperature,
    stiffnessEvaluationMaterialStateId: binding.materialStateId,
    thermalStrainProfileId: 'UNIFORM_TEMPERATURE_ALPHA_DELTA_T_V1',
    meanExpansionCoefficient: authority.coefficientPerKelvin,
  });
}
