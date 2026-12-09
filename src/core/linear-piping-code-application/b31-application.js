import { semanticHash } from '../shared-piping-model/canonical-json.js';
import { deepFreeze } from '../shared-piping-model/immutable.js';
import { exactKeys, nonEmptyString } from '../shared-analysis-contract/validation.js';
import { requirePhysicalLoadCase } from '../linear-fea-load-case/index.js';
import { requireResultRecovery } from '../linear-fea-result-recovery/index.js';
import {
  compileCodeResult,
  requireCodeProfile,
  requireCodeResult,
  requireEditionDataset,
} from '../linear-fea-b31-code-engine/index.js';
import {
  B31_APPLICATION_REQUEST_SCHEMA,
  B31_APPLICATION_SCHEMA,
  compareAscii,
  failCodeApplication,
  requireArray,
  requireHash,
} from './contracts.js';
import { createPressureStressResolver } from './pressure-stress-derivation.js';
import {
  OCCASIONAL_INCREMENT,
  RANGE_CATEGORIES,
  actionSourceCaseIds,
  canonicalActionSource,
  findCodePoint,
  codePointSectionAction,
  requireCase,
  resolveAction,
} from './action-sources.js';

export const B31_APPLICATION_INPUT_KEYS = Object.freeze([
  'schema',
  'applicationId',
  'codeProfile',
  'editionDataset',
  'cases',
  'checks',
]);
export const B31_CASE_KEYS = Object.freeze(['caseId', 'loadCase', 'recovery']);
export const B31_CHECK_KEYS = Object.freeze([
  'checkId',
  'category',
  'codePointId',
  'componentId',
  'combinationId',
  'actionSource',
  'frameElementRecord',
  'sectionResolution',
  'sustainedSectionResolution',
  'materialResolution',
  'stressFactorSet',
  'pressureStressContribution',
  'coldTemperature',
  'sustainedStress',
  'occasionalCategoryId',
]);
export const B31_APPLICATION_KEYS = Object.freeze([
  'schema',
  'applicationId',
  'codeProfileSemanticHash',
  'editionDatasetSemanticHash',
  'caseBindings',
  'results',
  'status',
  'semanticHash',
  'evidenceHash',
]);
export const B31_CASE_BINDING_KEYS = Object.freeze([
  'caseId',
  'physicalLoadCaseHash',
  'recoverySemanticHash',
  'recoveryEvidenceHash',
  'executionHash',
  'mechanicalModelSemanticHash',
  'stiffnessStateHash',
]);
export const B31_RESULT_ENTRY_KEYS = Object.freeze([
  'checkId',
  'actionSource',
  'sourceRecoveryHashes',
  'codeResult',
]);

const IMPLEMENTED_CATEGORIES = Object.freeze([
  'SUSTAINED',
  'OCCASIONAL',
  'DISPLACEMENT_STRESS_RANGE',
  'EXPANSION_RANGE_ENVELOPE',
]);

export function compileLinearPipingB31Application(input) {
  exactKeys(input, B31_APPLICATION_INPUT_KEYS, 'b31ApplicationInput');
  if (input.schema !== B31_APPLICATION_REQUEST_SCHEMA) {
    failCodeApplication(
      `b31ApplicationInput.schema must be ${B31_APPLICATION_REQUEST_SCHEMA}.`,
      'PIPING_B31_APPLICATION_INPUT_INVALID',
    );
  }
  const applicationId = nonEmptyString(input.applicationId, 'b31ApplicationInput.applicationId');
  const codeProfile = requireCodeProfile(input.codeProfile);
  const editionDataset = requireEditionDataset(input.editionDataset);
  const cases = canonicalCases(input.cases);
  const caseIndex = new Map(cases.map((entry) => [entry.caseId, entry]));
  const results = requireArray(input.checks, 'b31ApplicationInput.checks')
    .map((check, index) => compileCheck(check, index, caseIndex, codeProfile, editionDataset))
    .sort((left, right) => compareAscii(left.checkId, right.checkId));
  if (results.length === 0) {
    failCodeApplication('B31 application requires at least one code check.', 'PIPING_B31_APPLICATION_EMPTY');
  }
  requireUnique(results.map((row) => row.checkId), 'PIPING_B31_CHECK_ID_DUPLICATE');

  const draft = {
    schema: B31_APPLICATION_SCHEMA,
    applicationId,
    codeProfileSemanticHash: codeProfile.semanticHash,
    editionDatasetSemanticHash: editionDataset.semanticHash,
    caseBindings: cases.map(caseBinding),
    results,
    status: results.some((row) => row.codeResult.status === 'CONDITIONAL')
      ? 'CONDITIONAL'
      : 'QUALIFIED',
    semanticHash: '',
    evidenceHash: '',
  };
  draft.semanticHash = semanticHash(b31ApplicationSemanticProjection(draft));
  draft.evidenceHash = computeB31ApplicationEvidenceHash(draft);
  return requireLinearPipingB31Application(draft);
}

function canonicalCases(source) {
  const accepted = requireArray(source, 'b31ApplicationInput.cases').map((entry, index) => {
    const field = `b31ApplicationInput.cases[${index}]`;
    exactKeys(entry, B31_CASE_KEYS, field);
    const caseId = nonEmptyString(entry.caseId, `${field}.caseId`);
    const loadCase = requirePhysicalLoadCase(entry.loadCase);
    const recovery = requireResultRecovery(entry.recovery);
    if (recovery.physicalLoadCaseHash !== loadCase.physicalLoadCaseHash) {
      failCodeApplication(
        `${field}.recovery does not belong to the supplied physical load case.`,
        'PIPING_B31_CASE_PARENT_MISMATCH',
      );
    }
    // One pressure resolver per case: its checks share one acceptance of the case.
    return deepFreeze({ caseId, loadCase, recovery, resolvePressureStressContribution: createPressureStressResolver(loadCase) });
  }).sort((left, right) => compareAscii(left.caseId, right.caseId));
  if (accepted.length === 0) {
    failCodeApplication('B31 application requires at least one physical case.', 'PIPING_B31_CASES_EMPTY');
  }
  requireUnique(accepted.map((row) => row.caseId), 'PIPING_B31_CASE_ID_DUPLICATE');
  return accepted;
}

function compileCheck(source, index, caseIndex, codeProfile, editionDataset) {
  const field = `b31ApplicationInput.checks[${index}]`;
  const acceptedSource = {
    sustainedSectionResolution: null,
    sustainedStress: null,
    ...source,
  };
  exactKeys(acceptedSource, B31_CHECK_KEYS, field);
  const checkId = nonEmptyString(acceptedSource.checkId, `${field}.checkId`);
  const category = acceptedSource.category;
  if (!IMPLEMENTED_CATEGORIES.includes(category)) {
    failCodeApplication(`${field}.category is unsupported.`, 'PIPING_B31_CATEGORY_UNSUPPORTED');
  }
  const actionSource = canonicalActionSource(acceptedSource.actionSource, category, field);
  const resolved = resolveAction(
    actionSource,
    acceptedSource.componentId,
    acceptedSource.codePointId,
    caseIndex,
  );
  const common = {
    codeProfile,
    editionDataset,
    stressFactorSet: acceptedSource.stressFactorSet,
    codePointId: nonEmptyString(acceptedSource.codePointId, `${field}.codePointId`),
    componentId: nonEmptyString(acceptedSource.componentId, `${field}.componentId`),
    frameElementRecord: acceptedSource.frameElementRecord,
    sectionResolution: acceptedSource.sectionResolution,
    sustainedSectionResolution: acceptedSource.sustainedSectionResolution,
    materialResolution: acceptedSource.materialResolution,
  };
  // SUSTAINED and OCCASIONAL stresses use the nominal-less-allowances section when cited.
  const primarySection = acceptedSource.sustainedSectionResolution ?? acceptedSource.sectionResolution;
  let pressureStressContribution = acceptedSource.pressureStressContribution;
  let sustainedStress = acceptedSource.sustainedStress;
  if (actionSource.kind === OCCASIONAL_INCREMENT) {
    ({ pressureStressContribution, sustainedStress } = occasionalIncrementInputs({
      acceptedSource, actionSource, caseIndex, common, primarySection, field,
    }));
  } else if (!RANGE_CATEGORIES.includes(category)) {
    pressureStressContribution = requireCase(caseIndex, actionSource.caseId).resolvePressureStressContribution({
      frameElementRecord: acceptedSource.frameElementRecord,
      sectionResolution: primarySection,
      suppliedContribution: acceptedSource.pressureStressContribution,
    });
  }
  const codeResult = compileCodeResult({
    ...common,
    category,
    combinationId: nonEmptyString(acceptedSource.combinationId, `${field}.combinationId`),
    localAction: resolved.localAction,
    pressureStressContribution,
    coldTemperature: acceptedSource.coldTemperature,
    sustainedStress,
    occasionalCategoryId: acceptedSource.occasionalCategoryId,
  });
  return deepFreeze({
    checkId,
    actionSource,
    sourceRecoveryHashes: resolved.sourceRecoveryHashes,
    codeResult,
  });
}

/**
 * An occasional increment's two derived inputs. SL is the SUSTAINED stress of
 * its sustained case at this code point, compiled from the same check inputs
 * (so it equals that case's SUSTAINED check) and cited by its sealed hash.
 * Both increment cases carry the same pressure, so the increment carries none.
 */
function occasionalIncrementInputs({ acceptedSource, actionSource, caseIndex, common, primarySection, field }) {
  if (acceptedSource.sustainedStress !== null) {
    failCodeApplication(
      `${field}.sustainedStress must be null: an occasional increment takes SL from its sustained case.`,
      'PIPING_B31_OCCASIONAL_SUSTAINED_STRESS_SUPPLIED',
    );
  }
  const pressureIn = (caseId, suppliedContribution) => requireCase(caseIndex, caseId).resolvePressureStressContribution({
    frameElementRecord: acceptedSource.frameElementRecord,
    sectionResolution: primarySection,
    suppliedContribution,
  });
  const sustainedCase = requireCase(caseIndex, actionSource.sustainedCaseId);
  const sustained = compileCodeResult({
    ...common,
    category: 'SUSTAINED',
    combinationId: actionSource.sustainedCaseId,
    localAction: codePointSectionAction(findCodePoint(sustainedCase.recovery, common.componentId, common.codePointId)),
    pressureStressContribution: pressureIn(actionSource.sustainedCaseId, acceptedSource.pressureStressContribution),
    coldTemperature: null,
    sustainedStress: null,
    occasionalCategoryId: null,
  });
  const from = pressureIn(actionSource.fromCaseId, null)?.value ?? 0;
  const to = pressureIn(actionSource.toCaseId, null)?.value ?? 0;
  if (from !== to) {
    failCodeApplication(
      `Occasional increment ${actionSource.toCaseId} minus ${actionSource.fromCaseId} changes the pressure; its cases must share one pressure.`,
      'PIPING_B31_OCCASIONAL_PRESSURE_MISMATCH',
      { fromPressureStress: from, toPressureStress: to },
    );
  }
  return {
    pressureStressContribution: deepFreeze({
      value: 0,
      source: `OCCASIONAL_INCREMENT_PRESSURE_CANCELS:${actionSource.fromCaseId}:${actionSource.toCaseId}`,
    }),
    sustainedStress: deepFreeze({
      value: sustained.calculatedStress,
      source: `B31_SUSTAINED_SL:${actionSource.sustainedCaseId}:${sustained.semanticHash}`,
    }),
  };
}

function caseBinding(entry) {
  return deepFreeze({
    caseId: entry.caseId,
    physicalLoadCaseHash: entry.loadCase.physicalLoadCaseHash,
    recoverySemanticHash: entry.recovery.semanticHash,
    recoveryEvidenceHash: entry.recovery.evidenceHash,
    executionHash: entry.recovery.executionHash,
    mechanicalModelSemanticHash: entry.recovery.mechanicalModelSemanticHash,
    stiffnessStateHash: entry.recovery.stiffnessStateHash,
  });
}

function requireUnique(values, code) {
  if (new Set(values).size !== values.length) {
    failCodeApplication('Duplicate identity is not permitted.', code, { values });
  }
}

export function requireLinearPipingB31Application(record) {
  exactKeys(record, B31_APPLICATION_KEYS, 'b31Application');
  if (record.schema !== B31_APPLICATION_SCHEMA) {
    failCodeApplication('B31 application schema is invalid.', 'PIPING_B31_APPLICATION_INVALID');
  }
  nonEmptyString(record.applicationId, 'b31Application.applicationId');
  requireHash(record.codeProfileSemanticHash, 'b31Application.codeProfileSemanticHash');
  requireHash(record.editionDatasetSemanticHash, 'b31Application.editionDatasetSemanticHash');
  requireHash(record.semanticHash, 'b31Application.semanticHash');
  requireHash(record.evidenceHash, 'b31Application.evidenceHash');
  const caseBindings = requireArray(record.caseBindings, 'b31Application.caseBindings');
  const bindingByCaseId = new Map();
  for (const [index, entry] of caseBindings.entries()) {
    const field = `b31Application.caseBindings[${index}]`;
    exactKeys(entry, B31_CASE_BINDING_KEYS, field);
    nonEmptyString(entry.caseId, `${field}.caseId`);
    requireHash(entry.physicalLoadCaseHash, `${field}.physicalLoadCaseHash`);
    requireHash(entry.recoverySemanticHash, `${field}.recoverySemanticHash`);
    requireHash(entry.recoveryEvidenceHash, `${field}.recoveryEvidenceHash`);
    requireHash(entry.executionHash, `${field}.executionHash`);
    requireHash(entry.mechanicalModelSemanticHash, `${field}.mechanicalModelSemanticHash`);
    requireHash(entry.stiffnessStateHash, `${field}.stiffnessStateHash`);
    if (bindingByCaseId.has(entry.caseId)) {
      failCodeApplication('B31 case binding IDs must be unique.', 'PIPING_B31_CASE_ID_DUPLICATE');
    }
    bindingByCaseId.set(entry.caseId, entry);
  }
  const results = requireArray(record.results, 'b31Application.results');
  for (const [index, entry] of results.entries()) {
    const field = `b31Application.results[${index}]`;
    exactKeys(entry, B31_RESULT_ENTRY_KEYS, field);
    nonEmptyString(entry.checkId, `${field}.checkId`);
    const codeResult = requireCodeResult(entry.codeResult);
    const actionSource = canonicalActionSource(entry.actionSource, codeResult.category, field);
    const sourceRecoveryHashes = requireArray(entry.sourceRecoveryHashes, `${field}.sourceRecoveryHashes`);
    sourceRecoveryHashes.forEach((hash, hashIndex) => requireHash(hash, `${field}.sourceRecoveryHashes[${hashIndex}]`));
    requireOutputSourceBinding(actionSource, sourceRecoveryHashes, bindingByCaseId);
  }
  if (!['QUALIFIED', 'CONDITIONAL'].includes(record.status)) {
    failCodeApplication('B31 application status is invalid.', 'PIPING_B31_APPLICATION_INVALID');
  }
  if (record.semanticHash !== semanticHash(b31ApplicationSemanticProjection(record))) {
    failCodeApplication('B31 application semantic hash is stale.', 'PIPING_B31_APPLICATION_HASH_MISMATCH');
  }
  if (record.evidenceHash !== computeB31ApplicationEvidenceHash(record)) {
    failCodeApplication('B31 application evidence hash is stale.', 'PIPING_B31_APPLICATION_HASH_MISMATCH');
  }
  return deepFreeze({ ...record });
}

function requireOutputSourceBinding(actionSource, sourceHashes, bindingByCaseId) {
  const expected = actionSourceCaseIds(actionSource)
    .map((caseId) => bindingByCaseId.get(caseId)?.recoverySemanticHash);
  if (expected.some((value) => value === undefined)
    || JSON.stringify(sourceHashes) !== JSON.stringify(expected)) {
    failCodeApplication(
      'B31 result action source does not match the retained case bindings.',
      'PIPING_B31_RESULT_PARENT_MISMATCH',
      { actionSource, sourceHashes, expected },
    );
  }
}

export function b31ApplicationSemanticProjection(record) {
  const { semanticHash: _semanticHash, evidenceHash: _evidenceHash, ...projection } = record;
  return projection;
}

export function computeB31ApplicationEvidenceHash(record) {
  return semanticHash({
    semanticHash: record.semanticHash,
    caseEvidence: record.caseBindings.map((entry) => ({
      caseId: entry.caseId,
      recoverySemanticHash: entry.recoverySemanticHash,
      recoveryEvidenceHash: entry.recoveryEvidenceHash,
    })),
    resultEvidence: record.results.map((entry) => ({
      checkId: entry.checkId,
      sourceRecoveryHashes: entry.sourceRecoveryHashes,
      codeResultEvidenceHash: entry.codeResult.evidenceHash,
    })),
  });
}
