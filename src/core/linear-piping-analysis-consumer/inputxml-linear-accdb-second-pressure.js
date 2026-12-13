import { caseRecord, loadLedgerRow, pressurePrimitive, safePhysicalId } from './inputxml-linear-physical-case-builders.js';

/** P2 is separate from P1; never substitute P1 for a missing P2 declaration. */
export function collectAccdbSecondPressure({ segmentBinding, sourceLoad, prepared, secondPressure }) {
  if (sourceLoad.pressure2 === undefined) return;
  const authority = sourceLoad.pressure2;
  const primitive = authority.active ? pressurePrimitive(segmentBinding, authority, prepared, 'P2') : null;
  secondPressure.push({ primitive, authority, segmentBinding, sourceFeatureId: sourceLoad.sourceFeatureId });
}

export function appendAccdbSecondPressureCases({
  cases, ledger, structural, loadCaseProfile, modelReference, primitives, secondPressure, thermalComplete,
}) {
  const available = secondPressure.length === structural.segmentBindings.length
    && secondPressure.some((row) => row.primitive !== null) && thermalComplete;
  for (const { primitive, authority, segmentBinding, sourceFeatureId } of secondPressure) {
    ledger.push(loadLedgerRow({
      ledgerId: `IXLOAD:PRESSURE-P2:${safePhysicalId(segmentBinding.segmentId)}`,
      sourceKind: 'PRESSURE', sourceFeatureId,
      segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
      disposition: !primitive ? 'INACTIVE' : available ? 'COMPILED_WITH_DECLARED_LIMITATION' : 'BLOCKED',
      primitiveIds: primitive && available ? [primitive.primitiveId] : [],
      limitationCode: !primitive ? null : available ? 'GENERIC_APPROX_PRESSURE_CODE_ONLY' : 'P2_T1_CASE_NOT_BUILT_INCOMPLETE_COVERAGE',
      evidence: { pressure: authority.pressure, pressureSlot: 'P2', authoritySemanticHash: authority.semanticHash },
    }));
  }
  if (!available) return;
  const pressure = secondPressure.map((row) => row.primitive).filter(Boolean);
  for (const withHangers of primitives.hanger.length > 0 ? [false, true] : [false]) {
    cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: withHangers ? 'WP2TH' : 'WP2T',
      caseRole: withHangers ? 'WEIGHT_PRESSURE_2_TEMPERATURE_HANGER_PRELOAD' : 'WEIGHT_PRESSURE_2_TEMPERATURE',
      primitives: [...primitives.gravity, ...pressure, ...primitives.thermal,
        ...(withHangers ? primitives.hanger : [])],
      loadCaseClass: 'MIXED_PHYSICAL', label: withHangers ? 'W+P2+T1+H' : 'W+P2+T1',
      description: 'Operating at T1 with separately declared P2. Bend flexibility retains the model-level P1 stiffness basis.',
    }));
  }
}

