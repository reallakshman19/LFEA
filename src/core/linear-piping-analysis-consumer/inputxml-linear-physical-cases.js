import { modelReferenceFromCompilation } from '../linear-fea-load-case/index.js';
import { semanticHash } from '../shared-piping-model/canonical-json.js';
import {
  INPUTXML_LINEAR_PHYSICAL_CASE_PREPARATION_SCHEMA,
  sealInputXmlLinearPhysicalCasePreparation,
} from './inputxml-linear-physical-cases-contract.js';
import {
  inputXmlLinearPhysicalLoadCaseProfile,
  resolveInputXmlGravityDirection,
} from './inputxml-linear-physical-profile.js';
import { requireInputXmlLinearSolvePreparation } from './inputxml-linear-solve-preparation-contract.js';
import { requireInputXmlLinearStructuralPreparation } from './inputxml-linear-structural-preparation-contract.js';
import {
  caseRecord,
  compareAscii,
  gravityPrimitive,
  indexPrimitiveCases,
  loadLedgerRow,
  physicalCaseError,
  safePhysicalId,
  pressurePrimitive,
  thermalPrimitive,
  uniqueAscii,
} from './inputxml-linear-physical-case-builders.js';
import { collectAppliedForceSets } from './inputxml-linear-applied-force-sets.js';
import { appendInputXmlHangerCases } from './inputxml-linear-hanger-cases.js';
import { collectConstantEffortHangerLoads, collectHangerPreloads } from './inputxml-linear-hanger-preloads.js';
import { collectDisplacementMovements } from './inputxml-linear-displacement-loads.js';
import {
  appendOtherTemperatureCases, collectOtherTemperatureMovements, collectOtherTemperaturePrimitives, otherTemperaturesBuilt, withoutUnbuiltOtherTemperature,
} from './inputxml-linear-other-temperature-cases.js';
import {
  appendHydrotestCase, collectHydrotestPrimitives, hydrotestBuilt, withoutUnbuiltHydrotest,
} from './inputxml-linear-hydrotest-case.js';
import { appendUniformLoadCases, collectUniformLoadPrimitives } from './inputxml-linear-uniform-load-cases.js';

export function compileInputXmlLinearPhysicalCases(
  sourcePreparation,
  structuralPreparation,
  options,
) {
  if (options === undefined) options = {};
  const prepared = requireInputXmlLinearSolvePreparation(sourcePreparation);
  const structural = requireInputXmlLinearStructuralPreparation(structuralPreparation, prepared);
  if (prepared.analysisProfileId !== structural.analysisProfileId) {
    throw new TypeError('InputXML authority and structural preparation profiles must match.');
  }
  const gravityDirection = resolveInputXmlGravityDirection(options.gravityDirection);
  const loadCaseProfile = inputXmlLinearPhysicalLoadCaseProfile();
  const modelReference = modelReferenceFromCompilation(structural.compilation);
  const sourceLoadBySegment = new Map(prepared.loadBindings.map((row) => [row.segmentId, row]));
  const primitives = { gravity: [], pressure: [], thermal: [], hanger: [], thermal2: [], thermal3: [], hydrotestWeight: [], hydrotestPressure: [], uniform: new Map(), uniformVectors: new Map() };
  const ledger = [];
  const secondPressure = [];

  for (const segmentBinding of [...structural.segmentBindings]
    .sort((left, right) => compareAscii(left.segmentId, right.segmentId))) {
    const sourceAuthoritySegmentId = String(
      segmentBinding.sourceSegmentId ?? segmentBinding.segmentId,
    );
    const sourceLoad = sourceLoadBySegment.get(sourceAuthoritySegmentId) ?? null;
    if (sourceLoad === null) {
      throw physicalCaseError(
        'INPUTXML_PHYSICAL_LOAD_BINDING_MISSING',
        `Segment ${segmentBinding.segmentId} has no retained load authority from source span ${sourceAuthoritySegmentId}.`,
        { segmentId: segmentBinding.segmentId, sourceAuthoritySegmentId },
      );
    }
    const gravity = gravityPrimitive(segmentBinding, sourceLoad.gravity, gravityDirection, prepared);
    primitives.gravity.push(gravity);
    ledger.push(loadLedgerRow({
      ledgerId: `IXLOAD:GRAVITY:${safePhysicalId(segmentBinding.segmentId)}`,
      sourceKind: sourceLoad.gravity.sourceAuthority === 'RIGID_ELEMENT_AUTHORITY'
        ? 'RIGID_TOTAL_WEIGHT' : 'PHYSICAL_LINE_WEIGHT',
      sourceFeatureId: sourceLoad.sourceFeatureId,
      segmentId: segmentBinding.segmentId,
      elementId: segmentBinding.elementId,
      disposition: 'COMPILED',
      primitiveIds: [gravity.primitiveId],
      limitationCode: null,
      evidence: {
        sourceAuthoritySegmentId,
        authoritySemanticHash: sourceLoad.gravity.semanticHash,
        sourceAuthority: sourceLoad.gravity.sourceAuthority,
        lineForcePerLength: sourceLoad.gravity.lineForcePerLength,
        componentWeightsPerLength: sourceLoad.gravity.componentWeightsPerLength,
        gravityDirection,
      },
    }));

    if (sourceLoad.pressure.active) {
      const pressure = pressurePrimitive(segmentBinding, sourceLoad.pressure, prepared);
      primitives.pressure.push(pressure);
      ledger.push(loadLedgerRow({
        ledgerId: `IXLOAD:PRESSURE:${safePhysicalId(segmentBinding.segmentId)}`,
        sourceKind: 'PRESSURE', sourceFeatureId: sourceLoad.sourceFeatureId,
        segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
        disposition: 'COMPILED_WITH_DECLARED_LIMITATION',
        primitiveIds: [pressure.primitiveId],
        limitationCode: 'GENERIC_APPROX_PRESSURE_CODE_ONLY',
        evidence: {
          sourceAuthoritySegmentId,
          authoritySemanticHash: sourceLoad.pressure.semanticHash,
          pressure: sourceLoad.pressure.pressure,
          pressureBasis: sourceLoad.pressure.pressureBasis,
          authorizedEffects: sourceLoad.pressure.authorizedEffects,
        },
      }));
    } else {
      ledger.push(loadLedgerRow({
        ledgerId: `IXLOAD:PRESSURE:${safePhysicalId(segmentBinding.segmentId)}`,
        sourceKind: 'PRESSURE', sourceFeatureId: sourceLoad.sourceFeatureId,
        segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
        disposition: 'INACTIVE', primitiveIds: [], limitationCode: null,
        evidence: {
          sourceAuthoritySegmentId,
          authoritySemanticHash: sourceLoad.pressure.semanticHash,
          active: false,
        },
      }));
    }

    if (sourceLoad.pressure2 !== undefined) {
      const authority = sourceLoad.pressure2;
      const primitive = authority.active ? pressurePrimitive(segmentBinding, authority, prepared, 'P2') : null;
      secondPressure.push(primitive);
      ledger.push(loadLedgerRow({
        ledgerId: `IXLOAD:PRESSURE-P2:${safePhysicalId(segmentBinding.segmentId)}`,
        sourceKind: 'PRESSURE', sourceFeatureId: sourceLoad.sourceFeatureId,
        segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
        disposition: authority.active ? 'COMPILED_WITH_DECLARED_LIMITATION' : 'INACTIVE',
        primitiveIds: primitive ? [primitive.primitiveId] : [],
        limitationCode: authority.active ? 'GENERIC_APPROX_PRESSURE_CODE_ONLY' : null,
        evidence: { pressure: authority.pressure, pressureSlot: 'P2', authoritySemanticHash: authority.semanticHash },
      }));
    }
    if (sourceLoad.thermal.status === 'RESOLVED') {
      const thermal = thermalPrimitive(segmentBinding, sourceLoad.thermal, prepared);
      primitives.thermal.push(thermal);
      ledger.push(loadLedgerRow({
        ledgerId: `IXLOAD:THERMAL:${safePhysicalId(segmentBinding.segmentId)}`,
        sourceKind: 'UNIFORM_TEMPERATURE', sourceFeatureId: sourceLoad.sourceFeatureId,
        segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
        disposition: 'COMPILED', primitiveIds: [thermal.primitiveId], limitationCode: null,
        evidence: {
          sourceAuthoritySegmentId,
          authoritySemanticHash: sourceLoad.thermal.semanticHash,
          operatingTemperature: sourceLoad.thermal.operatingTemperature,
          installationTemperature: sourceLoad.thermal.installationTemperature,
          deltaTemperature: sourceLoad.thermal.deltaTemperature,
          coefficientPerKelvin: sourceLoad.thermal.coefficientPerKelvin,
          thermalStrain: sourceLoad.thermal.thermalStrain,
        },
      }));
    } else {
      const disposition = sourceLoad.thermal.status === 'UNRESOLVED' ? 'BLOCKED' : 'INACTIVE';
      ledger.push(loadLedgerRow({
        ledgerId: `IXLOAD:THERMAL:${safePhysicalId(segmentBinding.segmentId)}`,
        sourceKind: 'UNIFORM_TEMPERATURE', sourceFeatureId: sourceLoad.sourceFeatureId,
        segmentId: segmentBinding.segmentId, elementId: segmentBinding.elementId,
        disposition,
        primitiveIds: [],
        limitationCode: disposition === 'BLOCKED' ? 'THERMAL_EXPANSION_AUTHORITY_UNRESOLVED' : null,
        evidence: {
          sourceAuthoritySegmentId,
          authoritySemanticHash: sourceLoad.thermal.semanticHash,
          status: sourceLoad.thermal.status,
          active: sourceLoad.thermal.active,
        },
      }));
    }
    collectOtherTemperaturePrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger });
    collectHydrotestPrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger, gravityDirection });
    collectUniformLoadPrimitives({ segmentBinding, sourceLoad, prepared, primitives, ledger });
  }

  primitives.hanger.push(...collectHangerPreloads(structural, gravityDirection, ledger));
  // A constant-effort hanger carries its load wherever the weight acts: it
  // rides with the gravity primitives into every weight-bearing case.
  primitives.constantEffort = collectConstantEffortHangerLoads(structural, gravityDirection, ledger);
  primitives.gravity.push(...primitives.constantEffort);
  // Specified-displacement D1 acts where T1 does, so it rides with the T1
  // primitives (counted apart from them by thermalCoverageComplete); D2 and D3 with T2 and T3.
  primitives.thermal.push(...collectDisplacementMovements(structural, ledger, 1));
  collectOtherTemperatureMovements(structural, ledger, primitives);
  const forceSets = collectAppliedForceSets(structural, ledger);
  const otherBuilt = otherTemperaturesBuilt(primitives, structural);
  const cases = buildCases(structural, loadCaseProfile, modelReference, primitives, forceSets);
  appendOtherTemperatureCases({ cases, structural, loadCaseProfile, modelReference, primitives, built: otherBuilt });
  if (secondPressure.length === structural.segmentBindings.length && secondPressure.some(Boolean)
    && thermalCoverageComplete(primitives, structural)) {
    for (const withHangers of primitives.hanger.length > 0 ? [false, true] : [false]) {
      const suffix = withHangers ? 'H' : '';
      cases.push(caseRecord({
        structural, loadCaseProfile, modelReference, caseToken: `WP2T${suffix}`,
        caseRole: withHangers ? 'WEIGHT_PRESSURE_2_TEMPERATURE_HANGER_PRELOAD' : 'WEIGHT_PRESSURE_2_TEMPERATURE',
        primitives: [...primitives.gravity, ...secondPressure.filter(Boolean), ...primitives.thermal,
          ...(withHangers ? primitives.hanger : [])],
        loadCaseClass: 'MIXED_PHYSICAL', label: `W+P2+T1${withHangers ? '+H' : ''}`,
        description: 'Operating at T1 with the separately declared P2 load. Bend flexibility retains the model-level P1 stiffness basis.',
      }));
    }
  }
  const hydroBuilt = hydrotestBuilt(primitives, structural);
  appendHydrotestCase({ cases, structural, loadCaseProfile, modelReference, primitives, built: hydroBuilt });
  appendUniformLoadCases({ cases, structural, loadCaseProfile, modelReference, primitives });
  cases.sort((left, right) => compareAscii(left.caseId, right.caseId));
  const casesByPrimitive = indexPrimitiveCases(cases);
  const thermalComplete = thermalCoverageComplete(primitives, structural);
  const finalizedLedger = ledger.map((row) => Object.freeze({
    ...withoutUnbuiltHydrotest(withoutUnbuiltOtherTemperature(
      withoutUnbuiltThermalCase(row, thermalComplete), otherBuilt), hydroBuilt),
    caseIds: Object.freeze(uniqueAscii(
      row.primitiveIds.flatMap((primitiveId) => casesByPrimitive.get(primitiveId) ?? []),
    )),
  })).sort((left, right) => compareAscii(left.ledgerId, right.ledgerId));
  const limitations = uniqueAscii([
    ...structural.limitations,
    ...finalizedLedger.map((row) => row.limitationCode),
    ...cases.flatMap((row) => row.loadCase.limitations.map((item) => item.code)),
  ]);

  return sealInputXmlLinearPhysicalCasePreparation({
    schema: INPUTXML_LINEAR_PHYSICAL_CASE_PREPARATION_SCHEMA,
    preparationId: `IXPHYS-${semanticHash({
      source: prepared.semanticHash,
      structure: structural.semanticHash,
      gravityDirection,
      cases: cases.map((row) => row.loadCase.semanticHash),
    })}`,
    analysisProfileId: prepared.analysisProfileId,
    sourcePreparationSemanticHash: prepared.semanticHash,
    sourcePreparationEvidenceHash: prepared.evidenceHash,
    structuralPreparationSemanticHash: structural.semanticHash,
    structuralPreparationEvidenceHash: structural.evidenceHash,
    loadCaseProfileSemanticHash: loadCaseProfile.semanticHash,
    sourcePreparation: prepared,
    structuralPreparation: structural,
    physicalCases: Object.freeze(cases),
    loadLedger: Object.freeze(finalizedLedger),
    limitations,
    summary: Object.freeze({
      physicalCaseCount: cases.length,
      loadLedgerCount: finalizedLedger.length,
      compiledPrimitiveCount: new Set(cases.flatMap((row) => row.primitiveIds)).size,
      pressurePrimitiveCount: primitives.pressure.length,
      thermalPrimitiveCount: temperatureCount(primitives),
      hangerPreloadPrimitiveCount: primitives.hanger.length,
      thermalCoverageComplete: thermalComplete,
      sustainedCaseAvailable: true,
      operatingCaseAvailable: thermalComplete,
      physicalLoadCaseHashes: Object.freeze(cases.map((row) => row.loadCase.physicalLoadCaseHash)),
    }),
    executionBoundary: Object.freeze({
      loadPrimitivesCompiled: true,
      physicalCasesCompiled: true,
      stiffnessAssembled: false,
      factorizationCreated: false,
      solveAuthorized: false,
      reasonCodes: Object.freeze(['STIFFNESS_PREFLIGHT_DEFERRED']),
    }),
  });
}

function temperatureCount(primitives) {
  return primitives.thermal.filter((row) => row.kind === 'TEMPERATURE').length;
}

/**
 * Without a resolved temperature on every element no T1 case is built
 * (operatingCaseAvailable false). The temperatures and movements that did
 * resolve then reach no case, and are recorded as blocked rather than as
 * compiled into a case that does not exist.
 */
function withoutUnbuiltThermalCase(row, thermalComplete) {
  if (thermalComplete || row.primitiveIds.length === 0 || !/^IXLOAD:(THERMAL|DISPLACEMENT):/u.test(row.ledgerId)) return row;
  return { ...row, disposition: 'BLOCKED', primitiveIds: [], limitationCode: 'THERMAL_CASE_NOT_BUILT_INCOMPLETE_COVERAGE' };
}

function thermalCoverageComplete(primitives, structural) {
  return temperatureCount(primitives) === structural.segmentBindings.length;
}

function buildCases(structural, loadCaseProfile, modelReference, primitives, forceSets) {
  const cases = [caseRecord({
    structural, loadCaseProfile, modelReference,
    caseToken: 'W', caseRole: 'WEIGHT_BASE', primitives: primitives.gravity,
    loadCaseClass: 'WEIGHT', label: 'W', description: 'InputXML self-weight physical case.',
  })];
  if (primitives.pressure.length > 0) cases.push(caseRecord({
    structural, loadCaseProfile, modelReference,
    caseToken: 'WP', caseRole: 'WEIGHT_PRESSURE', primitives: [...primitives.gravity, ...primitives.pressure],
    loadCaseClass: 'MIXED_PHYSICAL', label: 'W+P1', description: 'InputXML self-weight and pressure physical case.',
  }));
  const thermalComplete = thermalCoverageComplete(primitives, structural);
  if (thermalComplete) {
    cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: 'WT', caseRole: 'WEIGHT_TEMPERATURE', primitives: [...primitives.gravity, ...primitives.thermal],
      loadCaseClass: 'MIXED_PHYSICAL', label: 'W+T1', description: 'InputXML self-weight and uniform-temperature physical case.',
    }));
    if (primitives.pressure.length > 0) cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: 'WPT', caseRole: 'WEIGHT_PRESSURE_TEMPERATURE',
      primitives: [...primitives.gravity, ...primitives.pressure, ...primitives.thermal],
      loadCaseClass: 'MIXED_PHYSICAL', label: 'W+P1+T1',
      description: 'InputXML self-weight, pressure, and uniform-temperature physical case.',
    }));
  }
  appendInputXmlHangerCases({
    cases, structural, loadCaseProfile, modelReference, primitives, thermalComplete,
  });
  for (const set of forceSets ?? []) {
    cases.push(caseRecord({
      structural, loadCaseProfile, modelReference,
      caseToken: `F${safePhysicalId(set.setNumber)}`,
      caseRole: 'APPLIED_FORCE_SET',
      primitives: set.primitives,
      loadCaseClass: 'APPLIED_MECHANICAL',
      label: `F${set.setNumber}`,
      description: `InputXML applied nodal force/moment vector set ${set.setNumber}. `
        + 'Declared force sets are alternative applied-load directions and are never summed together; '
        + 'combine with a weight case by superposition rather than assuming simultaneity.',
    }));
  }
  return cases;
}
