export const createDurableDatabase = (name: string, version: number, storeName: string, errors: { open: string, blocked: string }) => {
  let databasePromise: Promise<IDBDatabase> | null = null;
  return () => {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('IndexedDB is unavailable.'));
        return;
      }
      let request;
      let blocked = false;
      try { request = indexedDB.open(name, version); }
      catch (error: any) { reject(error); return; }
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(storeName)) {
          const store = database.createObjectStore(storeName, { keyPath: 'id' });
          store.createIndex('actorId', 'actorId', { unique: false });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) { database.close(); return; }
        database.onversionchange = () => { databasePromise = null; database.close(); };
        database.onclose = () => { databasePromise = null; };
        resolve(database);
      };
      request.onerror = () => reject(request.error || new Error(errors.open));
      request.onblocked = () => {
        blocked = true;
        reject(new Error(errors.blocked));
      };
    }).catch(error => {
      databasePromise = null;
      throw error;
    });
    return databasePromise;
  };
};

export const actorStoragePrefix = (prefix: string, actor: any) => `${prefix}${encodeURIComponent(actor)}:`;

export const matchesActorPrefix = (key: any, prefix: string, actor: any) =>
  typeof key === 'string' && key.startsWith(actorStoragePrefix(prefix, actor));

export const parseActorScopedKey = (key: any, prefix: string, actor: any) => {
  if (!matchesActorPrefix(key, prefix, actor)) return null;
  try { return decodeURIComponent(key.slice(actorStoragePrefix(prefix, actor).length)); }
  catch { return null; }
};

export const readSessionStorage = (key: string) => {
  try { return globalThis.sessionStorage?.getItem(key) ?? null; }
  catch { return null; }
};

export const writeSessionStorage = (key: string, value: string) => {
  try { globalThis.sessionStorage?.setItem(key, value); return true; }
  catch { return false; }
};

export const removeSessionStorage = (key: string) => {
  try { globalThis.sessionStorage?.removeItem(key); return true; }
  catch { return false; }
};

export function createStorageSync(eventName: string) {
  let channel: BroadcastChannel | null = null;
  let subscribers = 0;
  return {
    subscribe(listener: EventListener) {
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
      window.addEventListener(eventName, listener);
      subscribers += 1;
      if (!channel && typeof globalThis.BroadcastChannel === 'function') {
        try {
          channel = new BroadcastChannel(eventName);
          channel.onmessage = event => window.dispatchEvent(new CustomEvent(eventName, { detail: event.data }));
        } catch { channel = null; }
      }
      return () => {
        window.removeEventListener(eventName, listener);
        subscribers = Math.max(0, subscribers - 1);
        if (!subscribers && channel) { channel.close(); channel = null; }
      };
    },
    dispatch(detail: any) {
      if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
      window.dispatchEvent(new CustomEvent(eventName, { detail }));
      try {
        if (typeof globalThis.BroadcastChannel === 'function') {
          const sender = new BroadcastChannel(eventName);
          sender.postMessage(detail);
          sender.close();
        }
      } catch { /* IndexedDB remains authoritative. */ }
    }
  };
}
