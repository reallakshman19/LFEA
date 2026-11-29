#!/usr/bin/env node
/**
 * Saved runs (src/lfea/run-store.js, saved-runs.js, native-run-history.js):
 * History's runs survive a reload, come back only if they still match their
 * identity, project STALE until re-run, keep the last 20, and clear on
 * request. Saving never touches the preferences adapter.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { semanticHash } from '../src/core/shared-piping-model/canonical-json.js';
import { LFEA_NATIVE_RUN_RELATION, createLfeaNativeRunHistory } from '../src/lfea/native-run-history.js';
import {
  LFEA_SAVED_RUN_LIMIT, createLfeaBrowserRunStore, createLfeaMemoryRunStore,
} from '../src/lfea/run-store.js';
import {
  LINEAR_PIPING_INPUTXML_DEFAULT_CASE_ID, createLinearPipingInputXmlIntake,
} from '../src/workspace/linear-piping-inputxml-intake.js';
import {
  authorizeLinearPipingInputXmlPreFlight, prepareLinearPipingInputXmlPreFlight,
} from '../src/workspace/linear-piping-inputxml-prefea.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const identity = Object.freeze({ application: 'LFEA', mode: 'STANDALONE', applicationVersion: '0.1.0-alpha.1' });
const preFlight = authorizedPreFlight();
const source = Object.freeze({
  contentSha256: 'a'.repeat(64), fileName: 'saved-runs.xml', sourceUnit: 'mm',
  preFlightSemanticHash: preFlight.semanticHash, authorizationSemanticHash: preFlight.authorization.semanticHash,
});
const runInput = (label) => ({ applicationIdentity: identity, sourceSnapshot: source, preFlight, ...runStates(label) });
const context = (label) => ({ sourceSnapshot: source, preFlight, ...runStates(label) });

// 1. A run made on this page is saved in the browser store.
const store = createLfeaMemoryRunStore();
const page1 = createLfeaNativeRunHistory({ store });
await page1.ready();
const runA = page1.archive(runInput('A'));
await settle();
assert.equal(store.size(), 1);
assert.equal(store.peek(runA.runId).record.runId, runA.runId);
let snapshot = page1.getSnapshot(context('A'));
assert.equal(snapshot.storage.status, 'SAVED_IN_BROWSER');
assert.equal(snapshot.entries[0].saved, true);
assert.equal(snapshot.entries[0].origin, 'THIS_PAGE');
console.log('LFEA-SAVED-RUNS-01 PASS an archived run is saved in this browser');

// 2. After a reload it comes back, unchanged, STALE until its model is re-run.
let restoredCalls = 0;
const page2 = createLfeaNativeRunHistory({ store, onRestored: () => { restoredCalls += 1; } });
await page2.ready();
assert.equal(restoredCalls, 1);
snapshot = page2.getSnapshot();
assert.equal(snapshot.entries.length, 1);
assert.equal(snapshot.entries[0].origin, 'RESTORED');
assert.equal(snapshot.entries[0].saved, true);
assert.equal(snapshot.entries[0].relation, LFEA_NATIVE_RUN_RELATION.STALE);
assert.deepEqual(JSON.parse(JSON.stringify(snapshot.entries[0].record)), JSON.parse(JSON.stringify(runA)));
assert.equal(Object.isFrozen(snapshot.entries[0].record.evidence.rawExecutionBatch), true);
console.log('LFEA-SAVED-RUNS-02 PASS a saved run comes back after a reload, identical and STALE');

// 3. Re-running the same model replaces the saved copy with this page's evidence.
const again = page2.archive(runInput('A'));
assert.equal(again.runId, runA.runId);
snapshot = page2.getSnapshot(context('A'));
assert.equal(snapshot.entries.length, 1);
assert.equal(snapshot.entries[0].origin, 'THIS_PAGE');
assert.equal(snapshot.entries[0].record, again);
assert.equal(snapshot.entries[0].relation, LFEA_NATIVE_RUN_RELATION.CURRENT);
console.log('LFEA-SAVED-RUNS-03 PASS the same run on this page becomes CURRENT with fresh evidence');

// 4. Saved copies that no longer match their identity or seal are left out.
const good = structuredClone(store.peek(runA.runId));
const forgedRaw = structuredClone(good);
forgedRaw.record.evidence.rawExecutionBatch.semanticHash = semanticHash({ forged: true });
const forgedId = structuredClone(good);
forgedId.record.identity.source.fileName = 'renamed.xml';
const attachmentBase = {
  schema: 'lfea-native-run-evidence-attachment/v1', runId: runA.runId, runSemanticHash: runA.semanticHash,
  kind: 'B31_CODE', parentRawExecutionSemanticHash: runA.identity.rawExecution.semanticHash,
  parentRecoveryBatchSemanticHash: runA.identity.recovery.semanticHash,
  summary: { codeResultCount: 3 }, evidence: { note: 'fixture' },
};
const sealed = { ...attachmentBase, semanticHash: semanticHash(attachmentBase) };
const withAttachment = { ...structuredClone(good), attachments: [sealed] };
const forgedAttachment = { ...structuredClone(good), attachments: [{ ...sealed, summary: { codeResultCount: 4 } }] };
const tampered = createLfeaNativeRunHistory({ store: createLfeaMemoryRunStore([forgedRaw]) });
await tampered.ready();
assert.equal(tampered.getSnapshot().entries.length, 0);
assert.equal(tampered.getSnapshot().storage.rejectedCount, 1);
const renamed = createLfeaNativeRunHistory({ store: createLfeaMemoryRunStore([forgedId]) });
await renamed.ready();
assert.equal(renamed.getSnapshot().entries.length, 0);
const resealed = createLfeaNativeRunHistory({ store: createLfeaMemoryRunStore([forgedAttachment]) });
await resealed.ready();
assert.equal(resealed.getSnapshot().entries.length, 0);
const attached = createLfeaNativeRunHistory({ store: createLfeaMemoryRunStore([withAttachment]) });
await attached.ready();
assert.equal(attached.getEvidenceForRun(runA.runId).length, 1);
assert.equal(attached.getEvidenceForRun(runA.runId)[0].semanticHash, sealed.semanticHash);
console.log('LFEA-SAVED-RUNS-04 PASS forged evidence, identity or attachment seals are rejected; sealed attachments return');

// 5. The browser keeps the last LFEA_SAVED_RUN_LIMIT runs.
const capStore = createLfeaMemoryRunStore();
const capped = createLfeaNativeRunHistory({ store: capStore });
await capped.ready();
const capRuns = [];
for (let index = 0; index < LFEA_SAVED_RUN_LIMIT + 2; index += 1) {
  capRuns.push(capped.archive(runInput(`CAP-${index}`)));
  await settle();
}
await settle();
assert.equal(capStore.size(), LFEA_SAVED_RUN_LIMIT);
assert.equal(capStore.peek(capRuns[0].runId), null);
assert.equal(capStore.peek(capRuns[1].runId), null);
assert.ok(capStore.peek(capRuns.at(-1).runId));
assert.equal(capped.getSnapshot().storage.savedCount, LFEA_SAVED_RUN_LIMIT);
console.log(`LFEA-SAVED-RUNS-05 PASS only the last ${LFEA_SAVED_RUN_LIMIT} runs are kept in the browser`);

// 6. Clear forgets every saved run; a CURRENT run stays in the page.
const clearStore = createLfeaMemoryRunStore([structuredClone(good)]);
const clearing = createLfeaNativeRunHistory({ store: clearStore });
await clearing.ready();
const runB = clearing.archive(runInput('B'));
await settle();
assert.equal(clearStore.size(), 2);
await clearing.clearSaved(context('B'));
assert.equal(clearStore.size(), 0);
snapshot = clearing.getSnapshot(context('B'));
assert.deepEqual(snapshot.entries.map((entry) => entry.runId), [runB.runId]);
assert.equal(snapshot.entries[0].saved, false);
assert.equal(snapshot.storage.savedCount, 0);
console.log('LFEA-SAVED-RUNS-06 PASS Clear empties the browser store and keeps only the CURRENT run in the page');

// 7. No store, or a failing one, keeps runs in the page and says so.
const none = createLfeaNativeRunHistory();
await none.ready();
none.archive(runInput('A'));
assert.equal(none.getSnapshot().storage.status, 'NOT_KEPT');
assert.equal(none.getSnapshot().entries[0].saved, false);
const failing = createLfeaNativeRunHistory({ store: {
  loadAll: async () => [], put: async () => { throw new Error('QuotaExceededError'); },
  remove: async () => {}, clear: async () => {},
} });
await failing.ready();
failing.archive(runInput('A'));
await settle();
assert.equal(failing.getSnapshot().storage.status, 'FAILED');
assert.match(failing.getSnapshot().storage.message, /QuotaExceeded/u);
assert.equal(failing.getSnapshot().entries[0].saved, false);
assert.equal(createLfeaBrowserRunStore(undefined), null);
console.log('LFEA-SAVED-RUNS-07 PASS without storage, or when saving fails, runs stay in the page and History says so');

// 8. Evidence lives in IndexedDB only; the preferences adapter stays preferences-only.
const persistence = fs.readFileSync('src/lfea/persistence.js', 'utf8');
const runStore = fs.readFileSync('src/lfea/run-store.js', 'utf8');
const main = fs.readFileSync('src/lfea/main.js', 'utf8');
assert.doesNotMatch(persistence, /indexedDB|lfea-runs/u);
assert.doesNotMatch(runStore, /localStorage|sessionStorage|window\./u);
assert.match(main, /createLfeaBrowserRunStore\(window\.indexedDB\)/u);
console.log('LFEA-SAVED-RUNS-08 PASS runs are saved through IndexedDB only, passed in by main.js');

function runStates(label) {
  const rawHash = semanticHash({ kind: 'raw', label, preparation: preFlight.preparation.semanticHash });
  const raw = Object.freeze({
    schema: 'fea-inputxml-linear-raw-execution-batch/v1',
    executionBatchId: `IXRUN-${label}`, semanticHash: rawHash, status: 'QUALIFIED',
    preparationSemanticHash: preFlight.preparation.semanticHash,
    authorizationSemanticHash: preFlight.authorization.semanticHash,
    sourceBundleSemanticHash: preFlight.preparation.sourceBundleSemanticHash,
    modelSemanticHash: preFlight.preparation.modelSemanticHash,
    stiffnessStateHash: preFlight.preparation.stiffnessStateHash,
    loadStateHash: preFlight.preparation.loadStateHash,
    requestedCaseIds: Object.freeze([LINEAR_PIPING_INPUTXML_DEFAULT_CASE_ID]),
    frameElementProfileSemanticHash: `fnv1a64:frame-${label}`, solverProfileSemanticHash: `fnv1a64:solver-${label}`,
  });
  const recovery = Object.freeze({
    schema: 'fea-inputxml-linear-recovery-batch/v1',
    recoveryBatchId: `IXREC-${label}`, semanticHash: semanticHash({ kind: 'recovery', label, rawHash }),
    status: 'QUALIFIED', rawExecutionBatchId: raw.executionBatchId, rawExecutionBatchSemanticHash: raw.semanticHash,
    preparationSemanticHash: preFlight.preparation.semanticHash, modelSemanticHash: preFlight.preparation.modelSemanticHash,
    stiffnessStateHash: preFlight.preparation.stiffnessStateHash, loadStateHash: preFlight.preparation.loadStateHash,
    requestedCaseIds: raw.requestedCaseIds, recoveryProfileSemanticHash: `fnv1a64:recovery-${label}`,
  });
  return {
    executionState: Object.freeze({ currentness: 'CURRENT', execution: raw }),
    resultsState: Object.freeze({ currentness: 'CURRENT', results: recovery }),
  };
}

function authorizedPreFlight() {
  const intake = createLinearPipingInputXmlIntake({
    fileName: 'saved-runs.xml',
    content: `<CAESARII xmlns="COADE" VERSION="14.00" XML_TYPE="Input">
    <UNITS>
      <LENGTH LABEL="MM" FACTOR="25.4"/><FORCE LABEL="N" FACTOR="4.4482216152605"/>
      <MOMENT-INPUT LABEL="N-M" FACTOR="0.1129848290276167"/><STRESS LABEL="MPA" FACTOR="0.006894757293168"/>
      <PRESSURE LABEL="MPA" FACTOR="0.006894757293168"/><EMOD LABEL="MPA" FACTOR="0.006894757293168"/>
      <TEMP LABEL="C" FACTOR="0.5555555555555556"/><PDENS LABEL="KG/M3" FACTOR="27679.9047102"/>
      <IDENS LABEL="KG/M3" FACTOR="27679.9047102"/><FDENS LABEL="KG/M3" FACTOR="27679.9047102"/>
    </UNITS>
    <PIPINGMODEL xmlns="" JOBNAME="LFEA-SAVED-RUNS">
      <PIPINGELEMENT FROM_NODE="10" TO_NODE="20" DELTA_X="1000" DELTA_Y="0" DELTA_Z="0"
        DIAMETER="114.3" WALL_THICK="6.02" MATERIAL_NAME="A106 Grade B" MATERIAL_NUM="106"
        MODULUS="200000" POISSONS="0.3" PIPE_DENSITY="7850" TEMP_EXP_C1="100">
        <RESTRAINT NODE="10" TYPE="0" XCOSINE="1" YCOSINE="0" ZCOSINE="0"/>
      </PIPINGELEMENT>
    </PIPINGMODEL>
  </CAESARII>`,
  }, { requestedProfileId: 'STRICT_INPUTXML_LINEAR_STATIC_V1', requestedCaseIds: [LINEAR_PIPING_INPUTXML_DEFAULT_CASE_ID] });
  let prepared = prepareLinearPipingInputXmlPreFlight(intake);
  if (!prepared.solveAuthorized) {
    prepared = authorizeLinearPipingInputXmlPreFlight(prepared, {
      approverIdentity: 'LFEA-SAVED-RUNS-TEST', reason: 'Test-only acceptance of the retained limitation set.',
    });
  }
  return prepared;
}
