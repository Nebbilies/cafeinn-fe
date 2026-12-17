// Each mounted workspace writes only its own key. Restoring copies the record;
// cleanup of the source is conditional so another reader cannot lose its edits.
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cafeinn-event-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Draft storage blocked'));
  });
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, result: (value: T) => void) => void) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', mode);
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      run(tx.objectStore('drafts'), next => { value = next; });
    });
  } finally { db.close(); }
}

export function readRecoveries(prefix: string) {
  return transaction<{ key: string; value: unknown }[]>('readonly', (store, result) => {
    const rows: { key: string; value: unknown }[] = [];
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { result(rows); return; }
      const key = String(cursor.key);
      if (key === prefix || key.startsWith(prefix + ':')) rows.push({ key, value: cursor.value });
      cursor.continue();
    };
  });
}

export function writeRecovery(key: string, value: unknown) {
  return transaction<void>('readwrite', store => { store.put(value, key); });
}

export function copyRecovery(source: { key: string; stamp?: string }, key: string, value: unknown) {
  // Check and copy atomically so a stale listing cannot resurrect a discarded draft.
  return transaction<boolean>('readwrite', (store, result) => {
    const request = store.get(source.key);
    request.onsuccess = () => {
      const current = request.result;
      if (!current || current.stamp !== source.stamp) {
        result(false);
        return;
      }
      store.put(value, key);
      result(true);
    };
  });
}

export function removeRecovery(key: string, stamp: string | undefined) {
  return transaction<boolean>('readwrite', (store, result) => {
    const request = store.get(key);
    request.onsuccess = () => {
      const current = request.result;
      if (current && current.stamp !== stamp) {
        result(false);
        return;
      }
      if (current) store.delete(key);
      result(true);
    };
  });
}

export function holdRecovery(key: string) {
  const controller = new AbortController();
  let release: (() => void) | undefined;
  if (navigator.locks) {
    void navigator.locks.request('cafeinn-draft:' + key, { signal: controller.signal }, () =>
      new Promise<void>(resolve => { release = resolve; })).catch(() => undefined);
  }
  return () => { controller.abort(); release?.(); };
}

export async function removeInactiveRecovery(key: string, stamp: string | undefined) {
  // Keep a second copy if this browser cannot establish that the source is idle.
  if (!navigator.locks) return false;
  return navigator.locks.request('cafeinn-draft:' + key, { ifAvailable: true }, async lock => {
    if (!lock) return false;
    return removeRecovery(key, stamp);
  });
}
