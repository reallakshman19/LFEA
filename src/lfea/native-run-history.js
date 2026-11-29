import { semanticHash } from '../core/shared-piping-model/canonical-json.js';
import { deepFreeze } from '../core/shared-piping-model/immutable.js';
import { requireLinearPipingInputXmlPreFlight } from '../workspace/linear-piping-inputxml-prefea.js';
import { createLfeaNativeRunEvidenceLedger } from './native-run-evidence-ledger.js';
import { lfeaRunIdentity } from './native-run-identity.js';
import { createLfeaSavedRunKeeper } from './saved-runs.js';

export const LFEA_NATIVE_RUN_HISTORY_SCHEMA = 'lfea-native-run-history/v1';
export const LFEA_NATIVE_RUN_RECORD_SCHEMA = 'lfea-native-run-record/v1';
export const LFEA_NATIVE_RUN_RELATION = Object.freeze({
  CURRENT: 'CURRENT',
  HISTORIC: 'HISTORIC',
  STALE: 'STALE',
});

/**
 * LFEA product history. Runs live in memory; with a run store
 * (run-store.js, via saved-runs.js) each archived run and its attachments
 * are also saved in this browser and restored after a reload. A restored
 * run is re-checked (run ID, evidence identity, attachment seals) and
 * projects against the loaded model like any other: STALE until re-run.
 */
export function createLfeaNativeRunHistory(options = {}) {
  let records = Object.freeze([]);
  let selectedRunId = null;
  const evidenceLedger = createLfeaNativeRunEvidenceLedger();
  const keeper = createLfeaSavedRunKeeper(options.store ?? null);
  const restoredRunIds = new Set();
  const ready = keeper.load(admitSaved).then(() => {
    if (typeof options.onRestored === 'function') options.onRestored();
  });

  function admitSaved(record, attachments) {
    if (records.some((existing) => existing.runId === record.runId)) return false;
    for (const attachment of attachments) evidenceLedger.restore(record, attachment);
    // Saved runs, oldest first, ahead of the runs made on this page.
    const earlier = records.filter((row) => restoredRunIds.has(row.runId));
    restoredRunIds.add(record.runId);
    records = Object.freeze([...earlier, record, ...records.filter((row) => !earlier.includes(row))]);
    return true;
  }

  function archive(input) {
    const candidate = createRunRecord(input);
    const existing = records.find((record) => record.runId === candidate.runId) ?? null;
    if (existing && !restoredRunIds.has(existing.runId)) {
      selectedRunId = existing.runId;
      return existing;
    }
    if (existing) {
      // The same run again on this page: its fresh evidence replaces the saved copy.
      restoredRunIds.delete(existing.runId);
      records = Object.freeze(records.map((record) => (record.runId === candidate.runId ? candidate : record)));
    } else {
      records = Object.freeze([...records, candidate]);
    }
    selectedRunId = candidate.runId;
    keeper.save(candidate, evidenceLedger.getForRun(candidate.runId));
    return candidate;
  }

  /** Forget every saved run. A CURRENT run stays in this page; every other run leaves History. */
  function clearSaved(context = {}) {
    const keep = records.filter((record) => relationToCurrent(record, context) === LFEA_NATIVE_RUN_RELATION.CURRENT);
    const dropped = records.filter((record) => !keep.includes(record)).map((record) => record.runId);
    records = Object.freeze(keep);
    evidenceLedger.removeForRuns(dropped);
    for (const runId of dropped) restoredRunIds.delete(runId);
    if (!keep.some((record) => record.runId === selectedRunId)) selectedRunId = null;
    return keeper.clear();
  }

  function attach(kind, runRecord, state) {
    const attachment = kind === 'SUPPORT'
      ? evidenceLedger.attachSupport(runRecord, state)
      : evidenceLedger.attachB31(runRecord, state);
    keeper.save(runRecord, evidenceLedger.getForRun(runRecord.runId));
    return attachment;
  }

  function selectRun(runId) {
    const record = requireRecord(records, runId);
    selectedRunId = record.runId;
    return record;
  }

  function clearSelection() {
    selectedRunId = null;
  }

  /** Drops this page's copy only; saved runs stay in the browser. */
  function clear() {
    records = Object.freeze([]);
    selectedRunId = null;
    evidenceLedger.clear();
    restoredRunIds.clear();
  }

  function getSnapshot(context = {}) {
    const entries = records.map((record) => deepFreeze({
      runId: record.runId,
      relation: relationToCurrent(record, context),
      record,
      evidenceAttachments: evidenceLedger.getForRun(record.runId),
      origin: restoredRunIds.has(record.runId) ? 'RESTORED' : 'THIS_PAGE',
      saved: keeper.isSaved(record.runId),
    }));
    return deepFreeze({
      schema: LFEA_NATIVE_RUN_HISTORY_SCHEMA,
      entries,
      selectedRunId,
      selectedRecord: records.find((record) => record.runId === selectedRunId) ?? null,
      storage: keeper.snapshot(),
    });
  }

  function getCurrentRecord(context = {}) {
    return records.find((record) => relationToCurrent(record, context) === LFEA_NATIVE_RUN_RELATION.CURRENT) ?? null;
  }

  return Object.freeze({
    archive,
    selectRun,
    clearSelection,
    clear,
    getSnapshot,
    getCurrentRecord,
    clearSaved,
    ready: () => ready,
    attachSupportEvidence: (runRecord, state) => attach('SUPPORT', runRecord, state),
    attachB31Evidence: (runRecord, state) => attach('B31', runRecord, state),
    getEvidenceForRun: (runId) => evidenceLedger.getForRun(runId),
    getEvidenceLedger: () => evidenceLedger.getSnapshot(),
    getRecord: (runId) => records.find((record) => record.runId === String(runId ?? '')) ?? null,
    getSelectedRecord: () => records.find((record) => record.runId === selectedRunId) ?? null,
  });
}

export function createRunRecord({
  applicationIdentity,
  sourceSnapshot,
  preFlight: preFlightRecord,
  executionState,
  resultsState,
}) {
  const preFlight = requireLinearPipingInputXmlPreFlight(preFlightRecord);
  const raw = requireCurrentRaw(executionState);
  const recovery = requireCurrentRecovery(resultsState, raw);
  requireLineage(preFlight, raw, recovery);

  const identity = deepFreeze(lfeaRunIdentity({ applicationIdentity, sourceSnapshot, preFlight, raw, recovery }));
  const runSemanticHash = semanticHash(identity);
  const runId = `LFEA-RUN-${runSemanticHash.slice('fnv1a64:'.length).toUpperCase()}`;

  return deepFreeze({
    schema: LFEA_NATIVE_RUN_RECORD_SCHEMA,
    runId,
    semanticHash: runSemanticHash,
    identity,
    evidence: {
      rawExecutionBatch: raw,
      recoveryBatch: recovery,
    },
  });
}

function relationToCurrent(record, context) {
  const preFlight = validatedPreFlight(context.preFlight);
  if (!preFlight) return LFEA_NATIVE_RUN_RELATION.STALE;
  const sameContext = sameGovernedContext(record, preFlight, context.sourceSnapshot);
  if (!sameContext) return LFEA_NATIVE_RUN_RELATION.STALE;

  const raw = context.executionState?.currentness === 'CURRENT'
    ? context.executionState.execution
    : null;
  const recovery = context.resultsState?.currentness === 'CURRENT'
    ? context.resultsState.results
    : null;
  if (raw && recovery
    && record.identity.rawExecution.executionBatchId === raw.executionBatchId
    && record.identity.rawExecution.semanticHash === raw.semanticHash
    && record.identity.recovery.recoveryBatchId === recovery.recoveryBatchId
    && record.identity.recovery.semanticHash === recovery.semanticHash) {
    return LFEA_NATIVE_RUN_RELATION.CURRENT;
  }
  return LFEA_NATIVE_RUN_RELATION.HISTORIC;
}

function sameGovernedContext(record, preFlight, sourceSnapshot) {
  const authority = record.identity.authority;
  return record.identity.source.contentSha256 === text(sourceSnapshot?.contentSha256)
    && authority.preFlightSemanticHash === preFlight.semanticHash
    && authority.authorizationSemanticHash === preFlight.authorization?.semanticHash
    && authority.sourceBundleSemanticHash === preFlight.preparation.sourceBundleSemanticHash
    && authority.modelSemanticHash === preFlight.preparation.modelSemanticHash
    && authority.stiffnessStateHash === preFlight.preparation.stiffnessStateHash
    && authority.loadStateHash === preFlight.preparation.loadStateHash
    && authority.requestedProfileId === preFlight.preparation.requestedProfileId;
}

function requireCurrentRaw(state) {
  const raw = state?.currentness === 'CURRENT' ? state.execution : null;
  if (!raw || raw.schema !== 'fea-inputxml-linear-raw-execution-batch/v1') {
    throw historyError('LFEA_HISTORY_CURRENT_RAW_REQUIRED',
      'LFEA History can archive only a CURRENT governed native raw execution.');
  }
  if (!['QUALIFIED', 'CONDITIONAL'].includes(raw.status)) {
    throw historyError('LFEA_HISTORY_RAW_UNQUALIFIED',
      `Raw execution status ${raw.status ?? 'UNKNOWN'} cannot be archived as a qualified run.`);
  }
  return raw;
}

function requireCurrentRecovery(state, raw) {
  const recovery = state?.currentness === 'CURRENT' ? state.results : null;
  if (!recovery || recovery.schema !== 'fea-inputxml-linear-recovery-batch/v1') {
    throw historyError('LFEA_HISTORY_CURRENT_RECOVERY_REQUIRED',
      'LFEA History can archive only CURRENT governed recovered Results.');
  }
  if (recovery.rawExecutionBatchId !== raw.executionBatchId
    || recovery.rawExecutionBatchSemanticHash !== raw.semanticHash) {
    throw historyError('LFEA_HISTORY_RECOVERY_RAW_MISMATCH',
      'Recovered Results do not belong to the current raw execution batch.');
  }
  return recovery;
}

function requireLineage(preFlight, raw, recovery) {
  const preparation = preFlight.preparation;
  if (raw.preparationSemanticHash !== preparation.semanticHash
    || raw.authorizationSemanticHash !== preFlight.authorization?.semanticHash
    || raw.sourceBundleSemanticHash !== preparation.sourceBundleSemanticHash
    || raw.modelSemanticHash !== preparation.modelSemanticHash
    || raw.stiffnessStateHash !== preparation.stiffnessStateHash
    || raw.loadStateHash !== preparation.loadStateHash) {
    throw historyError('LFEA_HISTORY_RAW_LINEAGE_MISMATCH',
      'Raw execution lineage does not match the current governed pre-flight authority.');
  }
  if (recovery.preparationSemanticHash !== preparation.semanticHash
    || recovery.modelSemanticHash !== preparation.modelSemanticHash
    || recovery.stiffnessStateHash !== preparation.stiffnessStateHash
    || recovery.loadStateHash !== preparation.loadStateHash) {
    throw historyError('LFEA_HISTORY_RECOVERY_LINEAGE_MISMATCH',
      'Recovered Results lineage does not match the current governed preparation.');
  }
}

function validatedPreFlight(value) {
  try { return value ? requireLinearPipingInputXmlPreFlight(value) : null; }
  catch { return null; }
}

function requireRecord(records, runId) {
  const normalized = String(runId ?? '');
  const record = records.find((candidate) => candidate.runId === normalized) ?? null;
  if (!record) throw historyError('LFEA_HISTORY_RUN_NOT_FOUND', `LFEA History run is not available: ${normalized}.`);
  return record;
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
