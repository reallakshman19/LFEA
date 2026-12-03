#!/usr/bin/env node
/*
 * A ten-cylinder reducer must never drop its pressure load.
 *
 * The prismatic frame carries pressure elongation and thermal growth in one
 * initial-strain vector. The ten-cylinder condensation replaces that vector,
 * and until 2026-12-03 it carried thermal growth only, so a pressurized
 * reducer was refused (REDUCER_TAPERED_AXIAL_PRESSURE_BASIS_UNQUALIFIED)
 * rather than silently losing its pressure. Since 2026-12-03 each cylinder
 * carries its own closed-end strain (labelled default
 * CLOSED_END_PRESSURE_AXIAL_STRAIN_TEN_CYLINDER_MIDPOINT_V1). This check holds
 * the guard's purpose: the pressure is kept, it is the sum over the cylinders,
 * a uniform reducer reproduces the prismatic element exactly, and the closed
 * form equals condensing the ten cylinder vectors one by one.
 */
import assert from 'node:assert/strict';
import { compileFrameElement } from '../src/core/linear-fea-frame-element/index.js';
import {
  REDUCER_CONDENSATION_REQUEST_SCHEMA,
  REDUCER_SAMPLING_RULE,
  REDUCER_SEGMENT_COUNT,
  sealReducerCondensationRequest,
} from '../src/core/linear-fea-reducer-condensation/index.js';
import { compileTenCylinderAxialPressureHypothesis } from '../src/core/linear-fea-reducer-condensation/reducer-condensation.js';
import {
  REDUCER_PRESSURE_STRAIN_CONVENTION_ID,
  augmentFrameElementReducer,
} from '../src/core/linear-piping-analysis-consumer/reducer-condensation-augmentation.js';
import { elementInput, timoshenkoProfile } from './lfea-b3.1-frame-element-fixtures.mjs';

const P = 6.0e6;
const base = elementInput({ profile: timoshenkoProfile() });
const material = base.material.materialState;
const fromSection = base.section.dimensions;

function frameWith(pressure, axialThrust = true) {
  return compileFrameElement({
    ...base,
    pressure: pressure === null ? null : {
      primitiveId: 'LP-PRESSURE-E120', pressure, pressureBasis: 'GAUGE',
      authorizedEffects: { codeStress: true, pressureStiffening: false, axialThrust, bourdon: false },
    },
  });
}

function augment(frame, to) {
  return augmentFrameElementReducer({
    frameElement: frame,
    reducerId: frame.elementId,
    reducer: { toOuterDiameter: to.outerDiameter, toWallThickness: to.wallThickness },
    section: base.section,
    material,
    gravity: {
      enabled: false, acceleration: 9.80665, directionLocal: [0, -1, 0],
      fluidDensity: 0, insulationThickness: 0, insulationDensity: 0,
    },
    thermal: { installationTemperature: 20, operatingTemperature: 20 },
    sourceEvidence: { sourceId: 'REDUCER:E-000120', sourceRevision: 'r1', sourceSemanticHash: 'fnv1a64:0000000000000001' },
  });
}

const near = (a, b, label, tol = 1e-9) => assert.ok(
  Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)), `${label}: ${a} vs ${b}`);
const axialForce = (frame) => frame.initialStrainLoadVector.local[6];

// 1. A uniform "reducer" is the prismatic element: same pressure load exactly.
const prismatic = frameWith(P);
assert.ok(prismatic.pressure.axialStrain > 0);
const uniform = augment(prismatic, fromSection);
near(axialForce(uniform), axialForce(prismatic), 'uniform reducer keeps the prismatic pressure force');
near(uniform.pressure.freeExtension, prismatic.pressure.freeExtension, 'uniform reducer free extension');

// 2. A tapered reducer keeps a pressure load (never the thermal-only vector),
//    and it equals condensing each cylinder's closed-end vector one by one.
const to = { outerDiameter: fromSection.outerDiameter * 0.7, wallThickness: fromSection.wallThickness * 0.7 };
const tapered = augment(prismatic, to);
const research = compileTenCylinderAxialPressureHypothesis(sealReducerCondensationRequest({
  schema: REDUCER_CONDENSATION_REQUEST_SCHEMA, reducerId: prismatic.elementId,
  length: prismatic.geometry.length,
  fromSection: { outerDiameter: fromSection.outerDiameter, wallThickness: fromSection.wallThickness },
  toSection: to, segmentCount: REDUCER_SEGMENT_COUNT, samplingRule: REDUCER_SAMPLING_RULE,
  material: {
    elasticModulus: material.elasticModulus, shearModulus: material.shearModulus,
    massDensity: material.massDensity, thermalExpansionCoefficient: material.thermalExpansionCoefficient,
  },
  gravity: {
    enabled: false, acceleration: 9.80665, directionLocal: [0, -1, 0],
    fluidDensity: 0, insulationThickness: 0, insulationDensity: 0,
  },
  thermal: { installationTemperature: 20, operatingTemperature: 20 },
  sourceEvidence: { sourceId: 'REDUCER:E-000120', sourceRevision: 'r1', sourceSemanticHash: 'fnv1a64:0000000000000001' },
  semanticHash: '',
}), { pressurePa: P, poissonRatio: material.poissonRatio });
tapered.initialStrainLoadVector.local.forEach((value, index) => near(
  value, research.condensedPressureInitialStrainLocalVector[index], `tapered pressure vector[${index}]`, 1e-7));
near(tapered.pressure.freeExtension, research.equivalentFreeAxialExtensionM, 'tapered free extension');
assert.equal(tapered.pressure.strainConvention, REDUCER_PRESSURE_STRAIN_CONVENTION_ID);
assert.ok(axialForce(tapered) > 0, 'internal pressure lengthens the reducer');
const unpressurized = augment(frameWith(null), to);
assert.ok(unpressurized.initialStrainLoadVector.local.every((value) => value === 0),
  'no pressure, no temperature change: no initial-strain load');
assert.notEqual(axialForce(tapered), axialForce(unpressurized), 'the pressure load is not deleted');

// 3. Sign and authority: negative pressure reverses it; a pressure present for
//    code stress only, or a zero pressure, moves nothing.
near(axialForce(augment(frameWith(-P), to)), -axialForce(tapered), 'negative pressure reverses the load');
assert.ok(augment(frameWith(P, false), to).initialStrainLoadVector.local.every((value) => value === 0),
  'pressure authorized for code stress only adds no axial load');
assert.ok(augment(frameWith(0), to).initialStrainLoadVector.local.every((value) => value === 0),
  'zero pressure adds no axial load');

console.log(JSON.stringify({
  check: 'lfea-reducer-pressure-custody-guard',
  status: 'PASS_PRESSURE_CARRIED_CYLINDER_BY_CYLINDER',
  strainConvention: REDUCER_PRESSURE_STRAIN_CONVENTION_ID,
  uniformMatchesPrismatic: true,
  taperedMatchesCylinderwiseCondensation: true,
  taperedAxialForceN: axialForce(tapered),
}));
