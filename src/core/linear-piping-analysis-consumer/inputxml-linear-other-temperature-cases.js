import {
  caseRecord,
  loadLedgerRow,
  safePhysicalId,
  sourceEvidence,
} from './inputxml-linear-physical-case-builders.js';
import { OTHER_OPERATING_TEMPERATURES } from './inputxml-linear-preparation-load-authorities.js';
import { collectDisplacementMovements, DISPLACEMENT_VECTOR_CASE_NOT_BUILT_CODE } from './inputxml-linear-displacement-loads.js';

/**
 * CAESAR's second and third operating temperatures as cases of their own:
 * W+P1+T2 and W+P1+T3 (W+T2 and W+T3 without pressure). Each temperature
 * load carries the mean expansion coefficient at its own temperature
 * (`meanExpansionCoefficient`), so the element strains as CAESAR's would at
 * T2 or T3, not with the coefficient its material state was evaluated at
 * (T1). A case is built only where every segment declares the temperature
 * and its coefficient resolves, as T1's is. Specified displacements move by
 * D2 in the T2 case and D3 in the T3 case, as CAESAR pairs them
 * (W+D2+T2+P1, W+D3+T3+P1). Separate +H cases are available when
 * predefined hanger preload is present.
 */
export const OTHER_TEMPERATURE_CASE_ROLES = Object.freeze({
  T2: Object.freeze({ withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_2', withoutPressure: 'WEIGHT_TEMPERATURE_2' }),
  T3: Object.freeze({ withPressure: 'WEIGHT_PRESSURE_TEMPERATURE_3', withoutPressure: 'WEIGHT_TEMPERATURE_3' }),
});

export const OTHER_TEMPERATURE_INCOMPLETE_CODE = 'THERMAL_CASE_NOT_BUILT_INCOMPLETE_COVERAGE';

/** D2 and D3 of the specified displacements, as `thermal2Movements` and `thermal3Movements`. */
export function collectOtherTemperatureMovements(structural, ledger, primitives) {
  for (const { key, token } of OTHER_OPERATING_TEMPERATURES) {
    primitives[`${key}Movements`] = collectDisplacementMovements(structural, ledger, Number(token.slice(1)));
  }
}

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

/** Which of T2 and T3 build a case: every segment has its primitive. */
export function otherTemperaturesBuilt(primitives, structural) {
  const built = new Set();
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
      primitives: [
        ...primitives.gravity, ...(withPressure ? primitives.pressure : []), ...primitives[key],
        ...(primitives[`${key}Movements`] ?? []),
      ],
      loadCaseClass: 'MIXED_PHYSICAL',
      label: withPressure ? `W+P1+${token}` : `W+${token}`,
      description: `InputXML self-weight${withPressure ? ', pressure,' : ''} and uniform temperature at ${token} `
        + `(CAESAR TEMP_EXP_C${token.slice(1)}), with the expansion coefficient at that temperature`
        + ` and any specified displacement moved by D${token.slice(1)}.`,
    }));
    if (primitives.hanger.length > 0) cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: withPressure ? `WP${token}H` : `W${token}H`,
      caseRole: withPressure ? `WEIGHT_PRESSURE_TEMPERATURE_${token.slice(1)}_HANGER_PRELOAD`
        : `WEIGHT_TEMPERATURE_${token.slice(1)}_HANGER_PRELOAD`,
      primitives: [
        ...primitives.gravity, ...(withPressure ? primitives.pressure : []), ...primitives[key],
        ...(primitives[`${key}Movements`] ?? []), ...primitives.hanger,
      ],
      loadCaseClass: 'MIXED_PHYSICAL',
      label: withPressure ? `W+P1+${token}+H` : `W+${token}+H`,
      description: `Operating at ${token} with the predefined hanger installation preload.`,
    }));
  }
}

/**
 * A T2/T3 temperature or D2/D3 movement row whose temperature built no case is
 * blocked, as T1's are when T1 builds none, saying why.
 */
export function withoutUnbuiltOtherTemperature(row, built) {
  const match = /^IXLOAD:(?:THERMAL-(T[23])|DISPLACEMENT-D([23])):/u.exec(row.ledgerId);
  if (match === null || built.has(match[1] ?? `T${match[2]}`) || row.primitiveIds.length === 0) return row;
  return {
    ...row,
    disposition: 'BLOCKED',
    primitiveIds: [],
    limitationCode: match[1] ? OTHER_TEMPERATURE_INCOMPLETE_CODE : DISPLACEMENT_VECTOR_CASE_NOT_BUILT_CODE,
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
