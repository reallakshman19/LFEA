import {
  LINEAR_PIPING_ANALYSIS_REQUEST_SCHEMA,
  composeLinearPipingAnalysisResult,
  deriveLinearPipingParentSet,
} from '../core/linear-piping-analysis-consumer/index.js';
import { compileInputXmlExecutionElementAuthorities } from '../core/linear-piping-analysis-consumer/inputxml-linear-execution-elements.js';
import { inputXmlProductionRecoveryProfile } from '../core/linear-piping-analysis-consumer/inputxml-linear-recovery-profile.js';
import {
  inputXmlStiffnessFrameElementProfile,
  inputXmlStiffnessSolverProfile,
} from '../core/linear-piping-analysis-consumer/inputxml-linear-stiffness-profile.js';
import { sealedProductionCapabilityProfile } from '../core/linear-piping-analysis-consumer/production-capability-profile.js';
import { deepFreeze } from '../core/shared-piping-model/immutable.js';
import {
  lfeaNativeSupportError,
  requireRunnableSupportPreFlight,
} from './native-support-authority-contract.js';

const TRANSLATIONS = Object.freeze(['UX', 'UY', 'UZ']);

export function buildLfeaNativeSupportCaseChains(
  preFlightRecord,
  executionState,
  resultsState,
) {
  const preFlight = requireRunnableSupportPreFlight(preFlightRecord);
  const raw = requireCurrentRaw(executionState);
  const recoveryBatch = requireCurrentRecovery(resultsState, raw);
  const preparation = preFlight.preparation;
  const physicalById = new Map(
    preparation.physicalPreparation.physicalCases.map((row) => [row.caseId, row]),
  );
  const recoveredById = new Map(
    recoveryBatch.caseRecoveries.map((row) => [row.caseId, row]),
  );
  const frameProfile = inputXmlStiffnessFrameElementProfile();
  const solverProfile = inputXmlStiffnessSolverProfile();
  const recoveryProfile = inputXmlProductionRecoveryProfile();

  return Object.freeze(raw.caseExecutions.map((rawCase) => {
    const physical = physicalById.get(rawCase.caseId);
    const recovered = recoveredById.get(rawCase.caseId);
    if (!physical || !recovered) {
      throw lfeaNativeSupportError('LFEA_NATIVE_SUPPORT_CASE_AUTHORITY_MISSING',
        `Current case ${rawCase.caseId} lacks physical or B-3.4 recovery authority.`);
    }
    const elements = compileInputXmlExecutionElementAuthorities(
      preparation.structuralPreparation,
      frameProfile,
      physical.loadCase,
      {
        sourcePreparation: preparation.sourcePreparation,
        bendFactorAuthority: preparation.stiffnessPreflight.bendFactorAuthority,
        branchFactorAuthority: preparation.stiffnessPreflight.branchFactorAuthority,
        capabilityProfile: sealedProductionCapabilityProfile(preparation.stiffnessPreflight),
      },
    );
    const requestBase = {
      schema: LINEAR_PIPING_ANALYSIS_REQUEST_SCHEMA,
      analysisIdentity: `LFEA-SUPPORT-${raw.executionBatchId}-${rawCase.caseId}`,
      analysisRevision: 1,
      compilation: preparation.structuralPreparation.compilation,
      loadCase: physical.loadCase,
      frameElements: elements.frameElements,
      pipingComponents: elements.pipingComponents,
      solverProfile,
      recoveryProfile,
      expectedParents: null,
    };
    const request = { ...requestBase, expectedParents: deriveLinearPipingParentSet(requestBase) };
    return deepFreeze({
      caseId: rawCase.caseId,
      loadCase: physical.loadCase,
      analysisResult: composeLinearPipingAnalysisResult({
        request,
        execution: rawCase.execution,
        recovery: recovered.recovery,
      }),
      supportInputSlots: supportInputSlots(raw, rawCase.caseId),
    });
  }));
}

/**
 * The reaction slots a case's support friction acts on, read from the raw
 * batch's sealed active-set record (support-friction.js): each spring's
 * direction and each force's DOF. Interface recovery adds them to the support
 * at that node, so Fa, Fl and Fv carry the friction force as the node
 * reaction does.
 */
function supportInputSlots(raw, caseId) {
  const row = raw.unilateralActiveSet?.cases.find((candidate) => candidate.caseId === caseId);
  const slots = new Map();
  const add = (nodeId, dof) => slots.set(`${nodeId}:${dof}`, { nodeId, dof });
  for (const spring of row?.supportSprings ?? []) {
    TRANSLATIONS.forEach((dof, index) => { if (spring.direction[index] !== 0) add(spring.nodeId, dof); });
  }
  for (const force of row?.supportForces ?? []) add(force.nodeId, force.dof);
  return [...slots.keys()].sort(compareAscii).map((key) => slots.get(key));
}

export function lfeaNativeSupportPublicationCurrentnessReasons(
  executionState,
  resultsState,
  expected,
) {
  if (expected === null) return Object.freeze([]);
  const reasons = [];
  const raw = executionState?.currentness === 'CURRENT' ? executionState.execution : null;
  const recovery = resultsState?.currentness === 'CURRENT' ? resultsState.results : null;
  if (!raw) reasons.push('RAW_EXECUTION_NO_LONGER_CURRENT');
  if (!recovery) reasons.push('B3_4_RECOVERY_NO_LONGER_CURRENT');
  if (raw && expected.rawExecutionSemanticHash !== raw.semanticHash) reasons.push('RAW_EXECUTION_CHANGED');
  if (recovery && expected.recoveryBatchSemanticHash !== recovery.semanticHash) reasons.push('B3_4_RECOVERY_CHANGED');
  return Object.freeze([...new Set(reasons)].sort(compareAscii));
}

export function lfeaNativeSupportPublicationParent(executionState, resultsState, authority) {
  return deepFreeze({
    rawExecutionSemanticHash: executionState.execution.semanticHash,
    recoveryBatchSemanticHash: resultsState.results.semanticHash,
    supportAuthoritySemanticHash: authority.semanticHash,
  });
}

function requireCurrentRaw(state) {
  const raw = state?.currentness === 'CURRENT' ? state.execution : null;
  if (!raw || !['QUALIFIED', 'CONDITIONAL'].includes(raw.status)) {
    throw lfeaNativeSupportError('LFEA_NATIVE_SUPPORT_CURRENT_RAW_REQUIRED',
      'Support publication requires current qualified/conditional B-3.3 execution.');
  }
  return raw;
}
function requireCurrentRecovery(state, raw) {
  const recovery = state?.currentness === 'CURRENT' ? state.results : null;
  if (!recovery || recovery.rawExecutionBatchSemanticHash !== raw.semanticHash) {
    throw lfeaNativeSupportError('LFEA_NATIVE_SUPPORT_CURRENT_RECOVERY_REQUIRED',
      'Support publication requires current B-3.4 recovery for the exact raw execution.');
  }
  return recovery;
}
function compareAscii(left, right) { return left < right ? -1 : left > right ? 1 : 0; }
