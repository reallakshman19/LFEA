import {
  UNIFORM_OPERATING_CASE_ROLES,
  UNIFORM_TWIN_CASE_ROLES,
} from '../core/linear-piping-analysis-consumer/inputxml-linear-uniform-load-cases.js';
import { requireStressFactorSet } from '../core/linear-fea-b31-code-engine/index.js';
import { requirePipeSectionResolution } from '../core/linear-fea-section/index.js';
import { deepFreeze } from '../core/shared-piping-model/immutable.js';
import { lfeaNativeB31Error } from './native-b31-authority-contract.js';

/**
 * Native occasional check (CAESAR's OCC = SUS + (seismic OPE - friction-free
 * OPE), its default ABS combination): an OCCASIONAL check whose action is the
 * seismic increment, a combination W+P1+T1 +/- U minus its friction-free twin
 * W+P1+T1 (CASE 13 - CASE 10 in the large export), added to the SL of the
 * sustained case the SUSTAINED checks use. The sustained section and indices
 * apply (B31.3 para. 302.3.6(a)); the allowable is k Sh, with k declared in
 * the code profile per occasionalCategoryId.
 */
export const LFEA_NATIVE_B31_OCCASIONAL_CATEGORY = 'OCCASIONAL';
export const LFEA_NATIVE_B31_OCCASIONAL_INCREMENT = 'OCCASIONAL_INCREMENT';
export const LFEA_NATIVE_B31_SEISMIC_CASE_ROLES = Object.freeze(Object.values(UNIFORM_OPERATING_CASE_ROLES));
export const LFEA_NATIVE_B31_SEISMIC_BASE_ROLES = Object.freeze(Object.values(UNIFORM_TWIN_CASE_ROLES));
const SOURCE_KEYS = Object.freeze(['kind', 'sustainedCaseId', 'fromCaseId', 'toCaseId']);

export function canonicalLfeaNativeB31OccasionalCheck(value, field, end) {
  if (value.actionSource?.kind !== LFEA_NATIVE_B31_OCCASIONAL_INCREMENT) {
    throw lfeaNativeB31Error('LFEA_NATIVE_B31_ACTION_SOURCE_INVALID',
      'A native occasional check needs an OCCASIONAL_INCREMENT action source.');
  }
  keys(value.actionSource, SOURCE_KEYS, `${field}.actionSource`);
  const actionSource = deepFreeze({
    kind: LFEA_NATIVE_B31_OCCASIONAL_INCREMENT,
    sustainedCaseId: text(value.actionSource.sustainedCaseId, `${field}.actionSource.sustainedCaseId`),
    fromCaseId: text(value.actionSource.fromCaseId, `${field}.actionSource.fromCaseId`),
    toCaseId: text(value.actionSource.toCaseId, `${field}.actionSource.toCaseId`),
  });
  const evaluationCaseId = text(value.evaluationCaseId, `${field}.evaluationCaseId`);
  if (evaluationCaseId !== actionSource.toCaseId) {
    throw lfeaNativeB31Error('LFEA_NATIVE_B31_EVALUATION_CASE_MISMATCH',
      'A native occasional check must evaluate section/material state from its occasional case.');
  }
  if (value.coldTemperature !== null || value.sustainedStress !== null) {
    throw lfeaNativeB31Error('LFEA_NATIVE_B31_CATEGORY_FIELDS_INVALID',
      'Native occasional checks require coldTemperature and sustainedStress to be null: SL comes from the sustained case.');
  }
  const pressure = value.pressureStressContribution;
  keys(pressure, ['value', 'source'], `${field}.pressureStressContribution`);
  if (!Number.isFinite(pressure.value)) {
    throw lfeaNativeB31Error('LFEA_NATIVE_B31_PRESSURE_STRESS_INVALID', `${field}.pressureStressContribution.value must be finite.`);
  }
  return deepFreeze({
    checkId: text(value.checkId, `${field}.checkId`),
    category: LFEA_NATIVE_B31_OCCASIONAL_CATEGORY,
    elementId: text(value.elementId, `${field}.elementId`),
    end,
    combinationId: text(value.combinationId, `${field}.combinationId`),
    actionSource,
    evaluationCaseId,
    stressFactorSet: requireStressFactorSet(value.stressFactorSet),
    sectionBasisReason: text(value.sectionBasisReason, `${field}.sectionBasisReason`),
    sustainedSectionResolution: requirePipeSectionResolution(value.sustainedSectionResolution),
    pressureStressContribution: { value: pressure.value, source: text(pressure.source, `${field}.pressureStressContribution.source`) },
    coldTemperature: null,
    sustainedStress: null,
    occasionalCategoryId: text(value.occasionalCategoryId, `${field}.occasionalCategoryId`),
  });
}

function keys(value, expected, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify([...expected].sort())) {
    throw lfeaNativeB31Error('LFEA_NATIVE_B31_INPUT_INVALID', `${field} keys are invalid.`);
  }
}

function text(value, field) {
  const result = String(value ?? '').trim();
  if (!result) throw lfeaNativeB31Error('LFEA_NATIVE_B31_INPUT_INVALID', `${field} is required.`);
  return result;
}
