/**
 * 译文缓存：IndexedDB，键 = 引擎指纹 + 语言对 + 原文标记。
 * 按访问时间做近似 LRU，超过上限时删除最旧的一批。
 */
const DB_NAME = "yiyu-cache";
const STORE = "translations";
const MAX_ENTRIES = 20000;
const TTL_MS = 30 * 24 * 3600 * 1000;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "k" });
      store.createIndex("t", "t");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function cacheKey(namespace, from, to, text) {
  return `${namespace}${from || "auto"}${to}${text}`;
}

export function createCache({ indexedDB: idb = globalThis.indexedDB, now = Date.now } = {}) {
  if (!idb) {
    const memory = new Map();
    return {
      async getMany(keys) {
        return keys.map((key) => memory.get(key) ?? null);
      },
      async setMany(entries) {
        for (const [key, value] of entries) memory.set(key, value);
      },
      async clear() {
        memory.clear();
      },
      async count() {
        return memory.size;
      },
    };
  }

  let writes = 0;

  async function prune(db) {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const total = await done(store.count());
    if (total <= MAX_ENTRIES) return;
    let remove = total - Math.floor(MAX_ENTRIES * 0.8);
    const cursorRequest = store.index("t").openCursor();
    await new Promise((resolve, reject) => {
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor || remove <= 0) return resolve();
        cursor.delete();
        remove -= 1;
        cursor.continue();
      };
      cursorRequest.onerror = () => reject(cursorRequest.error);
    });
  }

  return {
    async getMany(keys) {
      if (!keys.length) return [];
      const db = await open();
      const store = db.transaction(STORE, "readonly").objectStore(STORE);
      const rows = await Promise.all(keys.map((key) => done(store.get(key))));
      const fresh = now() - TTL_MS;
      return rows.map((row) => (row && row.t >= fresh ? row.v : null));
    },
    async setMany(entries) {
      if (!entries.length) return;
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const t = now();
      for (const [k, v] of entries) store.put({ k, v, t });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      writes += entries.length;
      if (writes > 500) {
        writes = 0;
        prune(db).catch(() => {});
      }
    },
    async clear() {
      const db = await open();
      await done(db.transaction(STORE, "readwrite").objectStore(STORE).clear());
    },
    async count() {
      const db = await open();
      return done(db.transaction(STORE, "readonly").objectStore(STORE).count());
    },
  };
}
