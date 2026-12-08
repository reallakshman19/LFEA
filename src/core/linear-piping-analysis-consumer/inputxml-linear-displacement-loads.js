import { LOAD_PRIMITIVE_SCHEMA } from '../linear-fea-load-case/load-case-contract.js';
import { loadLedgerRow, safePhysicalId, sourceEvidence } from './inputxml-linear-physical-case-builders.js';
import {
  LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1,
  LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3,
} from './inputxml-specified-displacement.js';

/** A D2 or D3 movement whose temperature builds no case: listed, never applied. */
export const DISPLACEMENT_VECTOR_CASE_NOT_BUILT_CODE = 'SPECIFIED_DISPLACEMENT_VECTOR_CASE_NOT_BUILT';

/**
 * Vector `vector` of each specified displacement (inputxml-specified-displacement.js),
 * as prescribed movements. D1 travels with the T1 primitives, so it acts
 * exactly where T1 does (CAESAR's W+D1+T1+P1); D2 and D3 travel with T2 and
 * T3 (W+D2+T2+P1, W+D3+T3+P1; inputxml-linear-other-temperature-cases.js).
 * Every other case holds the slot at zero, which the solver does for a slot a
 * case leaves unset.
 *
 * D1 keeps one ledger row per displacement record, moving or not. D2 and D3
 * add a row only where the vector moves a DOF, so a model whose displacements
 * hold or move with D1 alone has exactly the rows it had before D2 and D3
 * were read.
 */
export function collectDisplacementMovements(structural, ledger, vector = 1) {
  const primitives = [];
  const bindings = structural.constraintBindings
    .filter((row) => row.sourceKind === 'DISPLACEMENTS')
    .sort((left, right) => compareAscii(left.inventoryId, right.inventoryId));
  const valueKey = `d${vector}Value`;
  const sourceId = vector === 1 ? LFEA_SPECIFIED_DISPLACEMENT_D1_WITH_T1 : LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3;
  for (const binding of bindings) {
    const nodeId = `${structural.modelId}.N${safePhysicalId(binding.targetNodeId)}`;
    const ids = [];
    for (const slot of binding.prescribedSlots) {
      const value = slot[valueKey];
      if (!(typeof value === 'number' && Number.isFinite(value)) || value === 0) continue;
      const primitiveId = `D${vector}-${safePhysicalId(binding.inventoryId)}-${slot.dof}`;
      primitives.push(Object.freeze({
        schema: LOAD_PRIMITIVE_SCHEMA,
        primitiveId,
        kind: 'PRESCRIBED_MOVEMENT',
        sourceEvidence: sourceEvidence({
          sourceId,
          sourceRevision: binding.sourceRecordSemanticHash,
          inventoryId: binding.inventoryId,
          vector,
          dof: slot.dof,
          value,
        }),
        prescribedSlotId: slot.slotId,
        nodeId,
        dof: slot.dof,
        value,
      }));
      ids.push(primitiveId);
    }
    if (vector !== 1 && ids.length === 0) continue;
    ledger.push(loadLedgerRow({
      ledgerId: vector === 1
        ? `IXLOAD:DISPLACEMENT:${safePhysicalId(binding.inventoryId)}`
        : `IXLOAD:DISPLACEMENT-D${vector}:${safePhysicalId(binding.inventoryId)}`,
      sourceKind: 'SPECIFIED_DISPLACEMENT',
      sourceFeatureId: binding.sourceFeatureId,
      segmentId: null,
      elementId: null,
      disposition: 'COMPILED_WITH_DECLARED_LIMITATION',
      primitiveIds: ids,
      limitationCode: vector === 1 ? binding.limitationCode : LFEA_SPECIFIED_DISPLACEMENT_D2_D3_WITH_T2_T3,
      evidence: vector === 1
        ? {
          nodeId,
          heldDofs: binding.targetDofs,
          d1: Object.fromEntries(binding.prescribedSlots.map((slot) => [slot.dof, slot.d1Value])),
          otherVectorsWithValues: binding.otherVectorsWithValues,
        }
        : {
          nodeId,
          heldDofs: binding.targetDofs,
          [`d${vector}`]: Object.fromEntries(binding.prescribedSlots.map((slot) => [slot.dof, slot[valueKey]])),
        },
    }));
  }
  return primitives;
}

function compareAscii(left, right) {
  const a = String(left); const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}
