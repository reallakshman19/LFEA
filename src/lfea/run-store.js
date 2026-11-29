/**
 * Saved runs: History's archived run records, kept in this browser so they
 * survive a reload. Engineering evidence lives here and nowhere else; the
 * preferences adapter (persistence.js) stays preferences-only.
 *
 * A saved run is a copy of evidence, not authority. History re-checks every
 * one when it loads (native-run-history.js) and lists it against the model
 * that is loaded now: STALE until the same model is re-imported and re-run,
 * and then the fresh in-memory evidence replaces the stored copy.
 */
export const LFEA_SAVED_RUN_SCHEMA = 'lfea-saved-run/v1';
export const LFEA_SAVED_RUN_LIMIT = 20;

const DATABASE = 'lfea-runs';
const OBJECT_STORE = 'runs';
const VERSION = 1;

/** IndexedDB-backed store; null when the browser offers none (runs then stay in the page). */
export function createLfeaBrowserRunStore(indexedDbFactory) {
  if (!indexedDbFactory || typeof indexedDbFactory.open !== 'function') return null;
  let opened = null;

  function database() {
    opened ??= new Promise((resolve, reject) => {
      const request = indexedDbFactory.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(OBJECT_STORE)) {
          request.result.createObjectStore(OBJECT_STORE, { keyPath: 'runId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed.'));
      request.onblocked = () => reject(new Error('IndexedDB open is blocked by another tab.'));
    });
    return opened;
  }

  async function transaction(mode, body) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OBJECT_STORE, mode);
      let result;
      body(tx.objectStore(OBJECT_STORE), (value) => { result = value; });
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    });
  }

  return Object.freeze({
    kind: 'INDEXEDDB',
    loadAll: () => transaction('readonly', (store, done) => {
      const request = store.getAll();
      request.onsuccess = () => done(request.result ?? []);
    }),
    put: (saved) => transaction('readwrite', (store) => { store.put(saved); }),
    remove: (runIds) => transaction('readwrite', (store) => { for (const runId of runIds) store.delete(runId); }),
    clear: () => transaction('readwrite', (store) => { store.clear(); }),
  });
}

/** Same contract in memory, for checks. Values are structured-cloned like IndexedDB does. */
export function createLfeaMemoryRunStore(initial = []) {
  const rows = new Map(initial.map((row) => [row.runId, structuredClone(row)]));
  return Object.freeze({
    kind: 'MEMORY',
    loadAll: async () => [...rows.values()].map((row) => structuredClone(row)),
    put: async (saved) => { rows.set(saved.runId, structuredClone(saved)); },
    remove: async (runIds) => { for (const runId of runIds) rows.delete(runId); },
    clear: async () => { rows.clear(); },
    size: () => rows.size,
    peek: (runId) => rows.get(runId) ?? null,
  });
}
