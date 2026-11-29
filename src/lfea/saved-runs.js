import { semanticHash } from '../core/shared-piping-model/canonical-json.js';
import { deepFreeze } from '../core/shared-piping-model/immutable.js';
import { LFEA_SAVED_RUN_LIMIT, LFEA_SAVED_RUN_SCHEMA } from './run-store.js';

export const LFEA_NATIVE_RUN_STORAGE_STATUS = Object.freeze({
  NOT_KEPT: 'NOT_KEPT',
  LOADING: 'LOADING',
  SAVED_IN_BROWSER: 'SAVED_IN_BROWSER',
  FAILED: 'FAILED',
});

/**
 * History's link to the run store (run-store.js): saves each archived run
 * with its attachments, keeps the last LFEA_SAVED_RUN_LIMIT, and on load
 * hands back only runs that pass verifySavedRun. Without a store it keeps
 * nothing and says so.
 */
export function createLfeaSavedRunKeeper(store) {
  const savedAt = new Map(); // runId -> savedAt, oldest first
  let status = state(store ? LFEA_NATIVE_RUN_STORAGE_STATUS.LOADING : LFEA_NATIVE_RUN_STORAGE_STATUS.NOT_KEPT);

  function save(record, attachments) {
    if (!store) return;
    const row = {
      schema: LFEA_SAVED_RUN_SCHEMA, runId: record.runId, savedAt: new Date().toISOString(),
      record, attachments: [...attachments],
    };
    savedAt.delete(record.runId);
    savedAt.set(record.runId, row.savedAt);
    const overflow = [...savedAt.keys()].slice(0, Math.max(0, savedAt.size - LFEA_SAVED_RUN_LIMIT));
    for (const runId of overflow) savedAt.delete(runId);
    store.put(row)
      .then(() => (overflow.length ? store.remove(overflow) : null))
      .then(() => { status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.SAVED_IN_BROWSER, null, status.rejectedCount); })
      .catch((error) => {
        savedAt.delete(record.runId);
        status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.FAILED, messageOf(error));
      });
  }

  /** Oldest first; admit(record, attachments) throws to reject a run. */
  async function load(admit) {
    if (!store) return;
    let rows;
    try {
      rows = await store.loadAll();
    } catch (error) {
      status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.FAILED, messageOf(error));
      return;
    }
    let rejected = 0;
    for (const row of [...rows].sort((a, b) => String(a?.savedAt).localeCompare(String(b?.savedAt)))) {
      try {
        if (admit(verifySavedRun(row), row.attachments ?? [])) savedAt.set(row.runId, String(row.savedAt));
      } catch {
        rejected += 1;
      }
    }
    status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.SAVED_IN_BROWSER, null, rejected);
  }

  function clear() {
    savedAt.clear();
    if (!store) return Promise.resolve();
    return store.clear()
      .then(() => { status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.SAVED_IN_BROWSER); })
      .catch((error) => { status = state(LFEA_NATIVE_RUN_STORAGE_STATUS.FAILED, messageOf(error)); });
  }

  return Object.freeze({
    save,
    load,
    clear,
    isSaved: (runId) => savedAt.has(runId),
    snapshot: () => ({ ...status, savedCount: savedAt.size, limit: LFEA_SAVED_RUN_LIMIT }),
  });
}

/**
 * A saved run comes back only if it is still the run it claims to be: its
 * run ID re-derives from its identity, and its retained raw and recovery
 * batches are the ones that identity names.
 */
export function verifySavedRun(row) {
  const record = row?.record;
  if (!row || row.schema !== LFEA_SAVED_RUN_SCHEMA || record?.schema !== 'lfea-native-run-record/v1'
    || row.runId !== record.runId || !record.identity) {
    throw savedRunError('Saved run is not an LFEA native run record.');
  }
  const expectedHash = semanticHash(record.identity);
  const expectedRunId = `LFEA-RUN-${expectedHash.slice('fnv1a64:'.length).toUpperCase()}`;
  const raw = record.evidence?.rawExecutionBatch;
  const recovery = record.evidence?.recoveryBatch;
  if (record.semanticHash !== expectedHash || record.runId !== expectedRunId
    || raw?.schema !== 'fea-inputxml-linear-raw-execution-batch/v1'
    || raw.executionBatchId !== record.identity.rawExecution?.executionBatchId
    || raw.semanticHash !== record.identity.rawExecution?.semanticHash
    || recovery?.schema !== 'fea-inputxml-linear-recovery-batch/v1'
    || recovery.recoveryBatchId !== record.identity.recovery?.recoveryBatchId
    || recovery.semanticHash !== record.identity.recovery?.semanticHash
    || recovery.rawExecutionBatchId !== raw.executionBatchId
    || recovery.rawExecutionBatchSemanticHash !== raw.semanticHash) {
    throw savedRunError('Saved run no longer matches its identity.');
  }
  return deepFreeze(record);
}

function state(status, message = null, rejectedCount = 0) {
  return Object.freeze({ status, message, rejectedCount });
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error ?? 'UNKNOWN_ERROR');
}

function savedRunError(message) {
  const error = new TypeError(message);
  error.code = 'LFEA_HISTORY_SAVED_RUN_REJECTED';
  error.analysisStage = 'LFEA_NATIVE_RUN_HISTORY';
  return error;
}
