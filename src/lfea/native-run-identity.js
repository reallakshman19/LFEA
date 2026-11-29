/**
 * The identity a native run record is sealed with: source, governed authority,
 * raw execution, recovery and application. Split from native-run-history.js
 * (run ID = semantic hash of this identity).
 */

export function lfeaRunIdentity({ applicationIdentity, sourceSnapshot, preFlight, raw, recovery }) {
  return {
    source: sourceIdentity(sourceSnapshot, preFlight),
    authority: authorityIdentity(preFlight),
    rawExecution: rawIdentity(raw),
    recovery: recoveryIdentity(recovery),
    application: applicationIdentityRecord(applicationIdentity),
  };
}

function sourceIdentity(snapshot, preFlight) {
  const sha = text(snapshot?.contentSha256);
  if (!sha) throw historyError('LFEA_HISTORY_SOURCE_IDENTITY_REQUIRED',
    'LFEA History requires the retained InputXML source content SHA.');
  if (snapshot?.preFlightSemanticHash !== preFlight.semanticHash
    || snapshot?.authorizationSemanticHash !== preFlight.authorization?.semanticHash) {
    throw historyError('LFEA_HISTORY_SOURCE_PREFLIGHT_MISMATCH',
      'The retained source snapshot does not belong to the governed pre-flight being archived.');
  }
  return {
    fileName: text(snapshot?.fileName),
    contentSha256: sha,
    sourceUnit: text(snapshot?.sourceUnit),
    sourceBundleSemanticHash: preFlight.preparation.sourceBundleSemanticHash,
  };
}

function authorityIdentity(preFlight) {
  const preparation = preFlight.preparation;
  return {
    preFlightSemanticHash: preFlight.semanticHash,
    preparationSemanticHash: preparation.semanticHash,
    authorizationSemanticHash: preFlight.authorization?.semanticHash ?? null,
    authorizationEvidenceHash: preFlight.authorization?.evidenceHash ?? null,
    sourceBundleSemanticHash: preparation.sourceBundleSemanticHash,
    modelSemanticHash: preparation.modelSemanticHash,
    stiffnessStateHash: preparation.stiffnessStateHash,
    loadStateHash: preparation.loadStateHash,
    requestedProfileId: preparation.requestedProfileId,
  };
}

function rawIdentity(raw) {
  return {
    executionBatchId: raw.executionBatchId,
    semanticHash: raw.semanticHash,
    status: raw.status,
    requestedCaseIds: [...raw.requestedCaseIds],
    frameElementProfileSemanticHash: raw.frameElementProfileSemanticHash,
    solverProfileSemanticHash: raw.solverProfileSemanticHash,
  };
}

function recoveryIdentity(recovery) {
  return {
    recoveryBatchId: recovery.recoveryBatchId,
    semanticHash: recovery.semanticHash,
    status: recovery.status,
    recoveryProfileSemanticHash: recovery.recoveryProfileSemanticHash,
    requestedCaseIds: [...recovery.requestedCaseIds],
  };
}

function applicationIdentityRecord(identity = {}) {
  const application = text(identity.application);
  const mode = text(identity.mode);
  const applicationVersion = text(identity.applicationVersion);
  if (application !== 'LFEA' || mode !== 'STANDALONE' || !applicationVersion) {
    throw historyError('LFEA_HISTORY_APPLICATION_IDENTITY_INVALID',
      'LFEA History requires explicit standalone LFEA application/version identity.');
  }
  return {
    application,
    mode,
    applicationVersion,
    buildSha: text(identity.buildSha),
    buildTime: text(identity.buildTime),
  };
}

function text(value) {
  const normalized = String(value ?? '').trim();
  return normalized || null;
}

function historyError(code, message) {
  const error = new TypeError(message);
  error.code = code;
  error.analysisStage = 'LFEA_NATIVE_RUN_HISTORY';
  return error;
}
