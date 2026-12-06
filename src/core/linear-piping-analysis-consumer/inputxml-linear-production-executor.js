import {
  compileSolverExecution,
  requireSolverExecution,
} from '../linear-fea-solver/index.js';
import { semanticHash } from '../shared-piping-model/canonical-json.js';
import { deepFreeze } from '../shared-piping-model/immutable.js';
import { compileInputXmlExecutionElementAuthorities } from './inputxml-linear-execution-elements.js';
import { requireInputXmlLinearPreFeaPreparation } from './inputxml-linear-prefea-preparation.js';
import {
  inputXmlStiffnessFrameElementProfile,
  inputXmlStiffnessSolverProfile,
} from './inputxml-linear-stiffness-profile.js';
import { productionCapabilityProfileForHash } from './production-capability-profile.js';

export const INPUTXML_LINEAR_RAW_EXECUTION_BATCH_SCHEMA =
  'fea-inputxml-linear-raw-execution-batch/v1';

export function executeInputXmlAuthorizedRawCases({
  preparation,
  authorization,
  requestedCaseIds,
  selectedCases,
  unilateralActiveSet,
}) {
  const accepted = requireInputXmlLinearPreFeaPreparation(preparation);
  const activeSet = requireActiveSetRecord(unilateralActiveSet);
  const runtime = authorizedExecutionRuntime(accepted, selectedCases);
  const { frameProfile, solverProfile } = runtime;
  const cases = [];

  for (const caseId of requestedCaseIds) {
    const { physical, elements } = authorizedCaseElements(runtime, caseId);
    const execution = solveAuthorizedCase(runtime, physical, elements, activeSetCase(activeSet, caseId));

    cases.push({
      caseId,
      caseRole: physical.caseRole,
      loadCaseSemanticHash: physical.loadCase.semanticHash,
      physicalLoadCaseHash: physical.loadCase.physicalLoadCaseHash,
      frameElementProfileSemanticHash: frameProfile.semanticHash,
      solverProfileSemanticHash: solverProfile.semanticHash,
      elementLedger: elements.elementLedger,
      execution,
      executionHash: execution.executionHash,
      executionSemanticHash: execution.semanticHash,
      executionEvidenceHash: execution.evidenceHash,
      executionStatus: execution.status,
    });
  }

  const status = aggregateStatus(cases.map((row) => row.executionStatus));
  const identity = {
    schema: INPUTXML_LINEAR_RAW_EXECUTION_BATCH_SCHEMA,
    preparationSemanticHash: accepted.semanticHash,
    preparationEvidenceHash: accepted.evidenceHash,
    authorizationSemanticHash: authorization.semanticHash,
    authorizationEvidenceHash: authorization.evidenceHash,
    sourceBundleSemanticHash: accepted.sourceBundleSemanticHash,
    sourceBundleEvidenceHash: accepted.sourceBundleEvidenceHash,
    modelSemanticHash: accepted.modelSemanticHash,
    stiffnessStateHash: accepted.stiffnessStateHash,
    loadStateHash: accepted.loadStateHash,
    requestedProfileId: accepted.requestedProfileId,
    requestedCaseIds: [...requestedCaseIds],
    frameElementProfileSemanticHash: frameProfile.semanticHash,
    solverProfileSemanticHash: solverProfile.semanticHash,
    caseExecutions: cases.map(caseIdentity),
    status,
    // Present only when an active-set iteration supplied it, so batches
    // solved without one keep exactly their previous identity.
    ...(activeSet === null ? {} : { unilateralActiveSet: activeSet }),
  };
  const executionBatchId = `IXRUN-${semanticHash(identity).slice('fnv1a64:'.length).toUpperCase()}`;
  const draft = {
    ...identity,
    executionBatchId,
    caseExecutions: cases,
    semanticHash: '',
  };
  draft.semanticHash = semanticHash(rawExecutionSemanticProjection(draft));
  return deepFreeze(draft);
}

/** Profile and capability custody, shared with the iteration trial solves (inputxml-linear-trial-solve.js). */
export function authorizedExecutionRuntime(accepted, selectedCases) {
  const frameProfile = inputXmlStiffnessFrameElementProfile();
  const solverProfile = inputXmlStiffnessSolverProfile();
  const preflight = accepted.stiffnessPreflight;
  requireQualifiedProfileCustody(preflight, frameProfile, solverProfile);
  const capabilityProfile = requireCurrentCapabilityCustody(preflight);
  return {
    accepted, frameProfile, solverProfile, preflight, capabilityProfile,
    physicalCases: new Map((accepted.physicalPreparation?.physicalCases ?? []).map((row) => [row.caseId, row])),
    selectedById: new Map((selectedCases ?? []).map((row) => [row.caseId, row])),
  };
}

/** One authorized case's element authorities, with its identity and stiffness custody checked. */
export function authorizedCaseElements(runtime, caseId) {
  const { accepted, frameProfile, preflight, capabilityProfile } = runtime;
  const physical = runtime.physicalCases.get(caseId) ?? null;
  const selected = runtime.selectedById.get(caseId) ?? null;
  if (physical === null || selected === null) {
    throw executionError('INPUTXML_EXECUTION_CASE_AUTHORITY_MISSING',
      `Authorized physical case ${caseId} is missing from retained preparation.`);
  }
  requireCaseIdentity(selected, physical);
  const elements = compileInputXmlExecutionElementAuthorities(accepted.structuralPreparation, frameProfile, physical.loadCase, {
    sourcePreparation: accepted.sourcePreparation,
    bendFactorAuthority: preflight.bendFactorAuthority,
    branchFactorAuthority: preflight.branchFactorAuthority,
    capabilityProfile,
  });
  requireEffectiveStiffnessCustody(accepted, preflight, elements);
  return { physical, elements };
}

/** Solve one case with its active-set solver inputs (activeSetSolverInputs). */
export function solveAuthorizedCase(runtime, physical, elements, solverInputs) {
  const runtimeExecution = compileSolverExecution({
    compilation: runtime.accepted.structuralPreparation.compilation,
    elementContributions: elements.elementContributions,
    loadCase: physical.loadCase,
    solverProfile: runtime.solverProfile,
    ...Object.fromEntries(Object.entries(solverInputs).filter(([, rows]) => rows.length > 0)),
  });
  return retainedSolverExecution(runtimeExecution);
}

/** A case's solver inputs from an active-set record, normalized exactly as the executor normalizes them. */
export function activeSetSolverInputs(record, caseId) {
  return activeSetCase(requireActiveSetRecord(record), caseId);
}

export function rawExecutionSemanticProjection(record) {
  return {
    schema: record.schema,
    executionBatchId: record.executionBatchId,
    preparationSemanticHash: record.preparationSemanticHash,
    preparationEvidenceHash: record.preparationEvidenceHash,
    authorizationSemanticHash: record.authorizationSemanticHash,
    authorizationEvidenceHash: record.authorizationEvidenceHash,
    sourceBundleSemanticHash: record.sourceBundleSemanticHash,
    sourceBundleEvidenceHash: record.sourceBundleEvidenceHash,
    modelSemanticHash: record.modelSemanticHash,
    stiffnessStateHash: record.stiffnessStateHash,
    loadStateHash: record.loadStateHash,
    requestedProfileId: record.requestedProfileId,
    requestedCaseIds: record.requestedCaseIds,
    frameElementProfileSemanticHash: record.frameElementProfileSemanticHash,
    solverProfileSemanticHash: record.solverProfileSemanticHash,
    caseExecutions: record.caseExecutions.map(caseIdentity),
    status: record.status,
    unilateralActiveSet: record.unilateralActiveSet,
  };
}

/**
 * The contact active set (LFEA_UNILATERAL_ACTIVE_SET_ITERATION) names, per
 * case: the FIXED constraints whose supports are open (lifted off, or a gap
 * not yet closed) and the closed gaps held at their gap distance. The solver
 * validates every entry against the sealed compilation.
 */
// Per-case solver inputs a contact iteration may set: releases and gap offsets (one-way and
// gapped supports), support forces and springs (support friction, support-inputs.js).
const ACTIVE_SET_SOLVER_INPUTS = Object.freeze([
  'releasedConstraintIds', 'constraintOffsets', 'supportForces', 'supportSprings',
]);

function requireActiveSetRecord(record) {
  if (record === undefined || record === null) return null;
  if (typeof record !== 'object' || !Array.isArray(record.cases)
    || record.cases.some((row) => typeof row?.caseId !== 'string' || !Array.isArray(row.releasedConstraintIds)
      || ACTIVE_SET_SOLVER_INPUTS.some((field) => row[field] !== undefined && !Array.isArray(row[field])))) {
    throw executionError('INPUTXML_EXECUTION_UNILATERAL_ACTIVE_SET_INVALID',
      'A unilateral active-set record must list each case with its released constraints and any gap offsets.');
  }
  return deepFreeze(JSON.parse(JSON.stringify(record)));
}

function activeSetCase(activeSet, caseId) {
  const row = activeSet?.cases.find((candidate) => candidate.caseId === caseId);
  return Object.fromEntries(ACTIVE_SET_SOLVER_INPUTS.map((field) => [
    field, (row?.[field] ?? []).map((entry) => (typeof entry === 'object' ? { ...entry } : entry)),
  ]));
}

function retainedSolverExecution(runtimeExecution) {
  const {
    factorizationHandle: ignoredFactorizationHandle,
    prescribedValueDiagnostics: ignoredPrescribedDiagnostics,
    nodalForceDiagnostics: ignoredNodalDiagnostics,
    ...record
  } = runtimeExecution;
  void ignoredFactorizationHandle;
  void ignoredPrescribedDiagnostics;
  void ignoredNodalDiagnostics;
  return requireSolverExecution(record);
}

function requireQualifiedProfileCustody(preflight, frameProfile, solverProfile) {
  if (!preflight || preflight.frameElementProfileSemanticHash !== frameProfile.semanticHash) {
    throw executionError('INPUTXML_EXECUTION_FRAME_PROFILE_STALE',
      'Runtime frame-element profile is not the profile qualified by stiffness pre-flight.');
  }
  if (preflight.solverProfileSemanticHash !== solverProfile.semanticHash) {
    throw executionError('INPUTXML_EXECUTION_SOLVER_PROFILE_STALE',
      'Runtime solver profile is not the profile qualified by stiffness pre-flight.');
  }
}

/** The profile the pre-flight sealed (its Bourdon setting), or stale. */
function requireCurrentCapabilityCustody(preflight) {
  const profile = productionCapabilityProfileForHash(preflight.productionCapabilityProfileHash);
  if (profile === null) {
    throw executionError('INPUTXML_EXECUTION_CAPABILITY_PROFILE_STALE',
      'Production component capability changed after stiffness pre-flight; create a new pre-flight.');
  }
  return profile;
}

function requireEffectiveStiffnessCustody(preparation, preflight, elements) {
  const runtimeHash = elements.effectiveStiffnessStateHash;
  if (runtimeHash !== preflight.effectiveStiffnessStateHash
    || runtimeHash !== preparation.stiffnessStateHash) {
    throw executionError('INPUTXML_EXECUTION_EFFECTIVE_STIFFNESS_STALE',
      'Runtime effective stiffness does not match the stiffness authorized by pre-flight.');
  }
  const qualified = semanticHash(preflight.elementLedger.map(stiffnessLedgerProjection));
  const current = semanticHash(elements.elementLedger.map(stiffnessLedgerProjection));
  if (qualified !== current) {
    throw executionError('INPUTXML_EXECUTION_ELEMENT_STIFFNESS_LEDGER_STALE',
      'Runtime span/component stiffness ownership differs from stiffness pre-flight.');
  }
}

function stiffnessLedgerProjection(row) {
  return {
    elementId: row.elementId,
    authorityKind: row.authorityKind,
    globalStiffnessHash: row.globalStiffnessHash,
    pipingComponentProfileSemanticHash: row.pipingComponentProfileSemanticHash,
    flexibilityFactorSetId: row.flexibilityFactorSetId,
    flexibilityFactor: row.flexibilityFactor,
    flexibilityGeometryBasis: row.flexibilityGeometryBasis,
    flexibilityDoubleCountGuardAccepted: row.flexibilityDoubleCountGuardAccepted,
    branchModifierApplied: row.branchModifierApplied,
    branchJunctionNodeId: row.branchJunctionNodeId,
    branchRole: row.branchRole,
    branchFactorResultSemanticHash: row.branchFactorResultSemanticHash,
    branchSpringRule: row.branchSpringRule,
    branchRotationalSpringCount: row.branchRotationalSpringCount,
    branchRigidOffset: row.branchRigidOffset,
  };
}

function requireCaseIdentity(selected, physical) {
  const expectedLoadCase = physical.loadCase?.semanticHash ?? null;
  const expectedPhysical = physical.loadCase?.physicalLoadCaseHash ?? null;
  if (selected.loadCaseSemanticHash !== expectedLoadCase
    || selected.physicalLoadCaseHash !== expectedPhysical) {
    throw executionError('INPUTXML_EXECUTION_CASE_IDENTITY_STALE',
      `Physical case ${physical.caseId} no longer matches the authorized case candidate.`);
  }
}

function caseIdentity(row) {
  return {
    caseId: row.caseId,
    caseRole: row.caseRole,
    loadCaseSemanticHash: row.loadCaseSemanticHash,
    physicalLoadCaseHash: row.physicalLoadCaseHash,
    frameElementProfileSemanticHash: row.frameElementProfileSemanticHash,
    solverProfileSemanticHash: row.solverProfileSemanticHash,
    elementLedgerHash: semanticHash(row.elementLedger),
    executionHash: row.executionHash,
    executionSemanticHash: row.executionSemanticHash,
    executionEvidenceHash: row.executionEvidenceHash,
    executionStatus: row.executionStatus,
  };
}

function aggregateStatus(statuses) {
  if (statuses.some((status) => status === 'BLOCKED')) return 'BLOCKED';
  if (statuses.some((status) => status === 'CONDITIONAL')) return 'CONDITIONAL';
  return 'QUALIFIED';
}

function executionError(code, message) {
  const error = new TypeError(message);
  error.code = code;
  error.analysisStage = 'INPUTXML_AUTHORIZED_EXECUTION';
  return error;
}
