export const CATALOG_IDB_NAME = 'ctn_catalog_db_v1';
export const CATALOG_IDB_VERSION = 1;
export const CATALOG_IDB_STORE = 'snapshots';
export const CATALOG_IDB_KEY = 'latest';
export const DEFAULT_IDB_TIMEOUT_MS = 450;

export interface CachedCatalogSnapshot {
  cacheVersion: string;
  updatedAt: string;
  rawJson: string;
  savedAtMs: number;
}

function resolveDefaultIdb(): IDBFactory | null {
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      return window.indexedDB;
    }
  } catch {
    /* Ignore sandboxed iframe SecurityError */
  }
  return null;
}

function isValidSnapshot(val: unknown): val is CachedCatalogSnapshot {
  if (!val || typeof val !== 'object') {
    return false;
  }
  const candidate = val as Partial<CachedCatalogSnapshot>;
  return (
    typeof candidate.cacheVersion === 'string' &&
    typeof candidate.updatedAt === 'string' &&
    typeof candidate.rawJson === 'string' &&
    candidate.rawJson.length > 2 &&
    candidate.rawJson.charCodeAt(0) === 123
  );
}

function openSnapshotDb(idb: IDBFactory): Promise<IDBDatabase | null> {
  return new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };

    try {
      const req = idb.open(CATALOG_IDB_NAME, CATALOG_IDB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(CATALOG_IDB_STORE)) {
            db.createObjectStore(CATALOG_IDB_STORE);
          }
        } catch {
          /* Ignore upgrade error */
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

/**
 * Reads the cached catalog snapshot from IndexedDB with a strict timeout guard
 * so blocked/unavailable IndexedDB never delays page startup.
 */
export function readCatalogSnapshot(
  customIdb?: IDBFactory | null,
  timeoutMs: number = DEFAULT_IDB_TIMEOUT_MS,
): Promise<CachedCatalogSnapshot | null> {
  const idb = customIdb === undefined ? resolveDefaultIdb() : customIdb;
  if (!idb) {
    return Promise.resolve(null);
  }

  return new Promise<CachedCatalogSnapshot | null>((resolve) => {
    let done = false;
    let openedDb: IDBDatabase | null = null;

    const finish = (res: CachedCatalogSnapshot | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (openedDb) {
        try {
          openedDb.close();
        } catch {
          /* Ignore close error */
        }
      }
      resolve(res);
    };

    const timer = window.setTimeout(() => finish(null), Math.max(50, timeoutMs));

    openSnapshotDb(idb)
      .then((db) => {
        if (!db || done) {
          if (db) {
            try {
              db.close();
            } catch {
              /* Ignore */
            }
          }
          finish(null);
          return;
        }
        openedDb = db;
        try {
          const tx = db.transaction(CATALOG_IDB_STORE, 'readonly');
          const store = tx.objectStore(CATALOG_IDB_STORE);
          const getReq = store.get(CATALOG_IDB_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result as unknown;
            finish(isValidSnapshot(val) ? val : null);
          };
          getReq.onerror = () => finish(null);
          tx.onabort = () => finish(null);
        } catch {
          finish(null);
        }
      })
      .catch(() => finish(null));
  });
}

/**
 * Persists the latest catalog JSON snapshot into IndexedDB asynchronously.
 * Safe no-op on private browsing or quota errors.
 */
export function writeCatalogSnapshot(
  snapshot: CachedCatalogSnapshot,
  customIdb?: IDBFactory | null,
): Promise<boolean> {
  const idb = customIdb === undefined ? resolveDefaultIdb() : customIdb;
  if (!idb || !isValidSnapshot(snapshot)) {
    return Promise.resolve(false);
  }

  return openSnapshotDb(idb).then((db) => {
    if (!db) {
      return false;
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        try {
          db.close();
        } catch {
          /* Ignore */
        }
        resolve(ok);
      };

      try {
        const tx = db.transaction(CATALOG_IDB_STORE, 'readwrite');
        const store = tx.objectStore(CATALOG_IDB_STORE);
        store.put(snapshot, CATALOG_IDB_KEY);
        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false);
        tx.onabort = () => finish(false);
      } catch {
        finish(false);
      }
    });
  });
}
