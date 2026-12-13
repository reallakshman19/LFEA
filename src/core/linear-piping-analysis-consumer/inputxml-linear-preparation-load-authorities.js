import { semanticHash } from '../shared-piping-model/canonical-json.js';
import { INPUTXML_GRAVITY_ACCELERATION } from './inputxml-linear-preparation-profile.js';
import {
  authoritySourceEvidence,
  finiteAuthorityValue,
} from './inputxml-linear-preparation-authority-support.js';
import { productionAuthorizedPressureEffects } from './production-capability-profile.js';

const ZERO_TOLERANCE = 1e-12;

/**
 * CAESAR's second and third operating temperatures. Each becomes a thermal
 * load of its own, with the expansion coefficient at that temperature, on
 * every segment that declares it (a case is built only where all do).
 */
/**
 * The hydrotest's test fluid. Neither an ACCDB nor an InputXML model stores
 * it (CAESAR keeps the hydrotest specific gravity in its configuration, 1.0
 * unless changed), so the hydrotest case fills the pipe with water at
 * 1000 kg/m3, the value the owner declared for BM4_L's benchmark. The weight
 * is pipe and water without insulation, as CAESAR's WW: on BM4_L its CASE 1
 * (HYD) supports carry 96302 N, and this basis gives 96298 N (with the
 * insulation, 112192 N). Labelled where it is used.
 */
export const LFEA_HYDROTEST_FLUID = Object.freeze({
  densityKgPerM3: 1000,
  insulationIncluded: false,
  sourceId: 'LFEA_HYDROTEST_WATER_DEFAULT',
  reviewer: 'NOT ENGINEER-REVIEWED (LFEA hydrotest: water at 1000 kg/m3, no insulation)',
});

export const OTHER_OPERATING_TEMPERATURES = Object.freeze([
  Object.freeze({ key: 'thermal2', token: 'T2', analysisKey: 'operatingTemperature2', field: 'TEMP_EXP_C2' }),
  Object.freeze({ key: 'thermal3', token: 'T3', analysisKey: 'operatingTemperature3', field: 'TEMP_EXP_C3' }),
]);

export function loadBindingFor({
  segment,
  element,
  analysis,
  materialResolution,
  physicalSection,
  rigidAuthority,
  thermalAuthority,
  installationTemperature,
  otherThermalInputs,
  modelId,
  sourceBundleSemanticHash,
  capabilityProfile,
}) {
  const others = {};
  for (const { key, analysisKey, field } of OTHER_OPERATING_TEMPERATURES) {
    const input = otherThermalInputs?.[key] ?? null;
    if (input === null) continue;
    others[key] = thermalLoadAuthority(
      segment, element, finiteAuthorityValue(analysis[analysisKey]), field,
      input.thermalAuthority, input.installationTemperature, modelId, sourceBundleSemanticHash,
    );
  }
  const gravity = gravityAuthority({
    segment, element, analysis, materialResolution, physicalSection, rigidAuthority,
    modelId, sourceBundleSemanticHash,
  });
  return Object.freeze({
    loadBindingId: `${modelId}:LOAD:${segment.id}`,
    segmentId: String(segment.id),
    sourceFeatureId: element.sourceFeatureId,
    gravity,
    pressure: pressureAuthority(segment, element, analysis, modelId, sourceBundleSemanticHash, capabilityProfile),
    ...(analysis.pressure2 === undefined ? {} : {
      pressure2: pressureAuthority(segment, element, analysis, modelId, sourceBundleSemanticHash, capabilityProfile, 'PRESSURE2'),
    }),
    thermal: thermalLoadAuthority(
      segment, element, finiteAuthorityValue(analysis.operatingTemperature), 'TEMP_EXP_C1',
      thermalAuthority, installationTemperature, modelId, sourceBundleSemanticHash,
    ),
    ...others,
    ...hydrotestAuthority({
      segment, element, analysis, gravity, physicalSection, rigidAuthority, modelId, sourceBundleSemanticHash, capabilityProfile,
    }),
    ...uniformLoadAuthority({ segment, element, analysis, gravity, modelId, sourceBundleSemanticHash }),
  });
}

/**
 * CAESAR's uniform loads in g (U1, U2, ...) on one segment: each vector is a
 * multiple of the element's own weight, the same weight the W case carries
 * (pipe, contents and insulation, or a rigid's weight), acting along the
 * vector. 0.16 g in X is a load in +X of 0.16 times the weight. Only where the
 * model declares a uniform load in g (ACCDB INPUT_UNIFORM, read by
 * accdb-to-canonical-geometry.js), so other models keep their load bindings.
 */
function uniformLoadAuthority({ segment, element, analysis, gravity, modelId, sourceBundleSemanticHash }) {
  const declared = analysis.uniformLoads ?? null;
  if (declared === null || declared.vectors.length === 0) return {};
  const payload = {
    kind: 'UNIFORM_G_LOAD_INPUT_CUSTODY',
    unit: 'G',
    vectors: declared.vectors.map((row) => ({ vector: row.vector, x: row.x, y: row.y, z: row.z })),
    weightPerLength: gravity.lineForcePerLength,
    operatingGravitySemanticHash: gravity.semanticHash,
  };
  return {
    uniform: Object.freeze({
      ...payload, semanticHash: semanticHash(payload),
      sourceEvidence: authoritySourceEvidence({
        sourceId: `${modelId}-UNIFORM-${segment.id}`,
        sourceRevision: sourceBundleSemanticHash,
        sourceFeatureId: element.sourceFeatureId,
        uniformLoadSet: declared.pointer,
        enteredOnElementId: declared.enteredOnElementId,
      }),
    }),
  };
}

/**
 * The hydrotest's loads for one segment, where the model declares a
 * hydrotest pressure: the weight with the pipe full of test water instead of
 * its contents (a rigid swaps only its fluid share, by CAESAR's rigid-fluid
 * rule at the original inside diameter), and the hydrotest pressure, with the
 * same pressure effects as P1.
 */
function hydrotestAuthority({
  segment, element, analysis, gravity, physicalSection, rigidAuthority, modelId, sourceBundleSemanticHash, capabilityProfile,
}) {
  const hydroPressure = finiteAuthorityValue(analysis.hydroPressure);
  if (hydroPressure === null) return {};
  const water = LFEA_HYDROTEST_FLUID.densityKgPerM3;
  const g = INPUTXML_GRAVITY_ACCELERATION.value;
  const waterPerLength = water * (Math.PI * physicalSection.dimensions.innerDiameter ** 2 / 4) * g;
  let lineForcePerLength;
  let componentWeightsPerLength = null;
  if (rigidAuthority !== null) {
    const rigid = rigidAuthority.gravity;
    lineForcePerLength = rigid.hasPhysicalWeight
      ? (rigid.totalWeight - rigid.fluidWeight - rigid.insulationWeight) / segment.length + waterPerLength
      : 0;
  } else {
    componentWeightsPerLength = {
      pipe: gravity.componentWeightsPerLength.pipe,
      contents: waterPerLength,
      insulation: 0,
    };
    lineForcePerLength = Object.values(componentWeightsPerLength).reduce((sum, value) => sum + value, 0);
  }
  const active = Math.abs(hydroPressure) > ZERO_TOLERANCE;
  const payload = {
    kind: 'HYDROTEST_INPUT_CUSTODY',
    testFluidDensity: water,
    testFluidSourceId: LFEA_HYDROTEST_FLUID.sourceId,
    lineForcePerLength,
    componentWeightsPerLength,
    operatingGravitySemanticHash: gravity.semanticHash,
    pressureActive: active,
    pressure: active ? hydroPressure : null,
    pressureBasis: active ? 'GAUGE' : null,
    authorizedEffects: active ? productionAuthorizedPressureEffects(capabilityProfile) : null,
  };
  return {
    hydrotest: Object.freeze({
      ...payload, semanticHash: semanticHash(payload),
      sourceEvidence: authoritySourceEvidence({
        sourceId: `${modelId}-HYDROTEST-${segment.id}`,
        sourceRevision: sourceBundleSemanticHash,
        sourceFeatureId: element.sourceFeatureId,
        fieldEvidence: element.fieldEvidence.HYDRO_PRESSURE,
        testFluid: LFEA_HYDROTEST_FLUID,
      }),
    }),
  };
}

function gravityAuthority({
  segment,
  element,
  analysis,
  materialResolution,
  physicalSection,
  rigidAuthority,
  modelId,
  sourceBundleSemanticHash,
}) {
  if (rigidAuthority !== null) {
    const payload = {
      kind: 'DISTRIBUTED_GRAVITY_LINE_LOAD',
      basis: 'GLOBAL', direction: [0, -1, 0],
      lineForcePerLength: rigidAuthority.gravity.totalLineWeight,
      componentWeightsPerLength: null,
      sourceAuthority: 'RIGID_ELEMENT_AUTHORITY',
      rigidAuthoritySemanticHash: rigidAuthority.semanticHash,
    };
    return Object.freeze({
      ...payload, semanticHash: semanticHash(payload),
      sourceEvidence: authoritySourceEvidence({
        sourceId: `${modelId}-GRAVITY-${segment.id}`,
        sourceRevision: sourceBundleSemanticHash,
        sourceFeatureId: element.sourceFeatureId,
        rigidAuthoritySemanticHash: rigidAuthority.semanticHash,
      }),
    });
  }
  const area = physicalSection.sectionState.area;
  const innerDiameter = physicalSection.dimensions.innerDiameter;
  const pipeMassPerLength = materialResolution.materialState.massDensity * area;
  const fluidDensity = finiteAuthorityValue(analysis.fluidDensity) ?? 0;
  const contentsArea = Math.PI * innerDiameter ** 2 / 4;
  const contentsMassPerLength = fluidDensity * contentsArea;
  const insulationThickness = finiteAuthorityValue(analysis.insulationThickness) ?? 0;
  const insulationDensity = finiteAuthorityValue(analysis.insulationDensity) ?? 0;
  const outsideDiameter = physicalSection.dimensions.outerDiameter;
  const insulatedDiameter = outsideDiameter + 2 * insulationThickness;
  const insulationArea = Math.PI * (insulatedDiameter ** 2 - outsideDiameter ** 2) / 4;
  const insulationMassPerLength = insulationDensity * insulationArea;
  const componentWeightsPerLength = {
    pipe: pipeMassPerLength * INPUTXML_GRAVITY_ACCELERATION.value,
    contents: contentsMassPerLength * INPUTXML_GRAVITY_ACCELERATION.value,
    insulation: insulationMassPerLength * INPUTXML_GRAVITY_ACCELERATION.value,
  };
  const lineForcePerLength = Object.values(componentWeightsPerLength).reduce((sum, value) => sum + value, 0);
  const payload = {
    kind: 'DISTRIBUTED_GRAVITY_LINE_LOAD', basis: 'GLOBAL', direction: [0, -1, 0],
    lineForcePerLength, componentWeightsPerLength,
    sourceAuthority: 'PREPARED_PHYSICAL_LINE_WEIGHT', rigidAuthoritySemanticHash: null,
  };
  return Object.freeze({
    ...payload, semanticHash: semanticHash(payload),
    sourceEvidence: authoritySourceEvidence({
      sourceId: `${modelId}-GRAVITY-${segment.id}`,
      sourceRevision: sourceBundleSemanticHash,
      sourceFeatureId: element.sourceFeatureId,
      materialResolutionSemanticHash: materialResolution.semanticHash,
      physicalSectionSemanticHash: physicalSection.semanticHash,
      fieldEvidence: {
        FLUID_DENSITY: element.fieldEvidence.FLUID_DENSITY,
        INSUL_THICK: element.fieldEvidence.INSUL_THICK,
        INSUL_DENSITY: element.fieldEvidence.INSUL_DENSITY,
      },
    }),
  });
}

// The Bourdon setting reaches the solver here: its capability profile decides
// which pressure effects every pressure load case carries.
function pressureAuthority(segment, element, analysis, modelId, sourceBundleSemanticHash, capabilityProfile, field = 'PRESSURE1') {
  const pressure = finiteAuthorityValue(field === 'PRESSURE2' ? analysis.pressure2 : analysis.pressure);
  const active = pressure !== null && Math.abs(pressure) > ZERO_TOLERANCE;
  const payload = {
    kind: 'PRESSURE_INPUT_CUSTODY', active,
    pressure: active ? pressure : null,
    pressureBasis: active ? 'GAUGE' : null,
    authorizedEffects: active ? productionAuthorizedPressureEffects(capabilityProfile) : null,
  };
  return Object.freeze({
    ...payload, semanticHash: semanticHash(payload),
    sourceEvidence: authoritySourceEvidence({
      sourceId: `${modelId}-${field === 'PRESSURE2' ? field : 'PRESSURE'}-${segment.id}`,
      sourceRevision: sourceBundleSemanticHash,
      sourceFeatureId: element.sourceFeatureId,
      fieldEvidence: element.fieldEvidence[field],
    }),
  });
}

function thermalLoadAuthority(
  segment,
  element,
  operatingTemperature,
  field,
  thermalAuthority,
  installationTemperature,
  modelId,
  sourceBundleSemanticHash,
) {
  const active = operatingTemperature !== null;
  const resolved = active && thermalAuthority.status === 'RESOLVED';
  const deltaTemperature = active ? operatingTemperature - installationTemperature : null;
  const thermalStrain = resolved ? thermalAuthority.coefficientPerKelvin * deltaTemperature : null;
  const payload = {
    kind: 'UNIFORM_TEMPERATURE_INPUT_CUSTODY', active,
    status: !active ? 'NOT_ACTIVE' : resolved ? 'RESOLVED' : 'UNRESOLVED',
    installationTemperature,
    operatingTemperature, deltaTemperature,
    coefficientPerKelvin: resolved ? thermalAuthority.coefficientPerKelvin : null,
    thermalStrain,
    thermalAuthoritySemanticHash: thermalAuthority.semanticHash,
  };
  return Object.freeze({
    ...payload, semanticHash: semanticHash(payload),
    sourceEvidence: authoritySourceEvidence({
      // T1 keeps its source id; T2 and T3 name their field.
      sourceId: field === 'TEMP_EXP_C1' ? `${modelId}-THERMAL-${segment.id}` : `${modelId}-THERMAL-${field}-${segment.id}`,
      sourceRevision: sourceBundleSemanticHash,
      sourceFeatureId: element.sourceFeatureId,
      fieldEvidence: element.fieldEvidence[field],
      materialNumber: segment.meta?.materialNumber ?? null,
      thermalAuthority,
    }),
  });
}
