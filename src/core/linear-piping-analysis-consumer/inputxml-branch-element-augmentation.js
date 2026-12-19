import {
  computeFrameElementSemanticHash,
  frameOffsetMatrix,
  localDistributedLoadIntensity,
  requireFrameElement,
  transformDisplacementToLocal,
  transformLoadToGlobal,
} from '../linear-fea-frame-element/index.js';
import { elementAuthorityError } from './inputxml-linear-element-authority-support.js';

export function branchRigidOffsets(modifier) {
  if (modifier?.rigidOffset == null) return null;
  const offset = asOffsetRecord(modifier.rigidOffset);
  return modifier.junctionEnd === 'I'
    ? { I: offset, J: null }
    : { I: null, J: offset };
}

export function branchPhysicalEndpoint(point, modifier, end) {
  if (modifier?.rigidOffset == null || modifier.junctionEnd !== end) return point;
  return point.map((value, index) => value + modifier.rigidOffset[index]);
}

/**
 * Add the qualified run-surface thermal free growth after tee spring
 * condensation. This mirrors the M047 CAESAR qualification ordering.
 */
export function augmentBranchRigidThermalFreeState(frameElement, modifier, temperatureByElement) {
  const frame = requireFrameElement(frameElement);
  if (modifier?.rigidOffset == null || temperatureByElement.size === 0) return frame;
  const authority = modifier.runThermalAuthority;
  const temperatures = authority.runElementIds.map((elementId) => temperatureByElement.get(elementId) ?? null);
  if (temperatures.some((row) => row === null)) {
    fail('BRANCH_RUN_THERMAL_AUTHORITY_MISSING',
      `Tee ${modifier.junctionNodeId} thermal case lacks a temperature primitive on each run leg.`);
  }
  const first = temperatures[0];
  for (const row of temperatures) {
    if (row.operatingTemperature !== first.operatingTemperature
      || row.installationTemperature !== first.installationTemperature
      || row.meanExpansionCoefficient !== first.meanExpansionCoefficient
      || row.stiffnessEvaluationMaterialStateId !== authority.materialStateId) {
      fail('BRANCH_RUN_THERMAL_AUTHORITY_MISMATCH',
        `Tee ${modifier.junctionNodeId} run legs do not share one qualified thermal/material state.`);
    }
  }
  // A case at another operating temperature carries its own coefficient.
  const strain = (first.meanExpansionCoefficient ?? authority.thermalExpansionCoefficient)
    * (first.operatingTemperature - first.installationTemperature);
  const freeTranslationGlobal = modifier.rigidOffset.map((value) => value * strain);
  const freeDofGlobal = new Array(12).fill(0);
  const base = modifier.junctionEnd === 'I' ? 0 : 6;
  freeDofGlobal[base] = freeTranslationGlobal[0];
  freeDofGlobal[base + 1] = freeTranslationGlobal[1];
  freeDofGlobal[base + 2] = freeTranslationGlobal[2];
  const freeDofLocal = transformDisplacementToLocal(freeDofGlobal, frame.transformation.matrix);
  const freeLoadLocal = matrixVector12(frame.localStiffness, freeDofLocal);
  const addedLocal = freeLoadLocal.map((value) => -value);
  let addedGlobal = transformLoadToGlobal(addedLocal, frame.transformation.matrix);
  if (frame.rigidOffsets.I !== null || frame.rigidOffsets.J !== null) {
    addedGlobal = transformLoadToGlobal(addedGlobal, frameOffsetMatrix(frame.rigidOffsets));
  }
  const draft = {
    ...frame,
    initialStrainLoadVector: {
      local: frame.initialStrainLoadVector.local.map((value, index) => value + addedLocal[index]),
      global: frame.initialStrainLoadVector.global.map((value, index) => value + addedGlobal[index]),
    },
    semanticHash: '',
  };
  draft.semanticHash = computeFrameElementSemanticHash(draft);
  return requireFrameElement(draft);
}

/**
 * The flexible branch starts at the run surface; its load integration no
 * longer covers the centerline-to-surface offset. Recover the uniform load on
 * that rigid length once. The application point is its centroid.
 */
export function augmentBranchRigidUniformLoad(frameElement, modifier, loads, axes) {
  if (modifier?.rigidOffset == null || loads.length === 0) return frameElement;
  const frame = requireFrameElement(frameElement);
  const localOffset = ['x', 'y', 'z'].map((basis) =>
    axes[basis].reduce((sum, component, index) => sum + component * modifier.rigidOffset[index], 0));
  const length = Math.hypot(...localOffset);
  const addedLocal = new Array(12).fill(0);
  const base = modifier.junctionEnd === 'I' ? 0 : 6;
  for (const primitive of loads) {
    if (primitive.kind !== 'DISTRIBUTED_LOAD') continue;
    const { start, end } = localDistributedLoadIntensity({ primitive, axes });
    // Only uniform primitives have unambiguous coverage in the current source
    // path. Keep varying profiles unchanged until their split is represented.
    if (['fx', 'fy', 'fz'].some((key) => start[key] !== end[key])) continue;
    const force = [start.fx, start.fy, start.fz].map((value) => value * length);
    const [x, y, z] = localOffset.map((value) => -value / 2);
    const [fx, fy, fz] = force;
    const moment = [y * fz - z * fy, z * fx - x * fz, x * fy - y * fx];
    [...force, ...moment].forEach((value, index) => { addedLocal[base + index] += value; });
  }
  if (addedLocal.every((value) => value === 0)) return frame;
  const surfaceGlobal = transformLoadToGlobal(addedLocal, frame.transformation.matrix);
  const jointGlobal = transformLoadToGlobal(surfaceGlobal, frameOffsetMatrix(frame.rigidOffsets));
  const draft = {
    ...frame,
    equivalentLoadVector: {
      local: frame.equivalentLoadVector.local.map((value, index) => value + addedLocal[index]),
      global: frame.equivalentLoadVector.global.map((value, index) => value + jointGlobal[index]),
    },
    semanticHash: '',
  };
  draft.semanticHash = computeFrameElementSemanticHash(draft);
  return requireFrameElement(draft);
}

function matrixVector12(matrix, vector) {
  if (!Array.isArray(matrix) || matrix.length !== 144 || !Array.isArray(vector) || vector.length !== 12) {
    fail('BRANCH_RIGID_THERMAL_MATRIX_INVALID', 'Tee rigid thermal conversion requires a 12x12 matrix and 12-vector.');
  }
  return Array.from({ length: 12 }, (_, row) => {
    let sum = 0;
    for (let column = 0; column < 12; column += 1) sum += matrix[row * 12 + column] * vector[column];
    return Math.abs(sum) < 1e-15 ? 0 : sum;
  });
}
function asOffsetRecord(value) {
  if (!Array.isArray(value) || value.length !== 3 || value.some((entry) => !Number.isFinite(entry))) {
    fail('BRANCH_RIGID_OFFSET_INVALID', 'Tee rigid offset must be a finite three-component vector.');
  }
  return { x: value[0], y: value[1], z: value[2] };
}
function fail(code, message, data) { throw elementAuthorityError(code, message, data); }
