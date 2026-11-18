import { parseRecoveryEnvelope } from './recovery.js';

const DATABASE_NAME = 'milaboard-recovery-archive';
const DATABASE_VERSION = 1;
const STORE_NAME = 'archives';

let databasePromise = null;

const archiveId = (actorId, runtimeId) => JSON.stringify([actorId, runtimeId]);

const openDatabase = () => {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    let request;
    let blocked = false;
    try { request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('actorId', 'actorId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error || new Error('IndexedDB could not be opened.'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('IndexedDB upgrade is blocked by another page.'));
    };
  }).catch(error => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
};

const transactionResult = (transaction, request, onSuccess) => new Promise((resolve, reject) => {
  let value;
  transaction.oncomplete = () => resolve(value);
  transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction was aborted.'));
  transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
  request.onsuccess = () => {
    try { value = onSuccess(request.result); }
    catch (error) {
      try { transaction.abort(); }
      catch { reject(error); return; }
      reject(error);
    }
  };
  request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
});

/** Store an exact serialized recovery envelope. A newer generation always wins. */
export const writeRecoveryArchive = async ({ actorId, runtimeId, generation, raw, updatedAt }) => {
  if (typeof actorId !== 'string' || !actorId || typeof runtimeId !== 'string' || !runtimeId
      || !Number.isSafeInteger(generation) || generation < 1 || typeof raw !== 'string') {
    throw new Error('The recovery archive record is invalid.');
  }
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(archiveId(actorId, runtimeId));
  return transactionResult(transaction, request, current => {
    if (current && (current.actorId !== actorId || current.runtimeId !== runtimeId
        || !Number.isSafeInteger(current.generation) || typeof current.raw !== 'string'
        || parseRecoveryEnvelope(current.raw).error)) {
      throw new Error('An existing recovery archive is invalid and was left unchanged.');
    }
    if (!current || current.generation <= generation) {
      store.put({
        id: archiveId(actorId, runtimeId), actorId, runtimeId, generation,
        updatedAt: typeof updatedAt === 'string' ? updatedAt : new Date().toISOString(),
        raw
      });
    }
    return true;
  });
};

/** Delete only the exact record shown to the user. Corrupt or changed records stay. */
/** @returns {Promise<boolean>} */
export const deleteRecoveryArchive = async record => {
  if (!record || typeof record.actorId !== 'string' || typeof record.runtimeId !== 'string'
      || !Number.isSafeInteger(record.generation) || typeof record.raw !== 'string') return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(archiveId(record.actorId, record.runtimeId));
  return transactionResult(transaction, request, current => {
    if (current?.actorId !== record.actorId || current?.runtimeId !== record.runtimeId
        || current?.generation !== record.generation || current?.raw !== record.raw) return false;
    store.delete(current.id);
    return true;
  });
};

/** List records for one account only. Invalid records are returned for raw export. */
export const listRecoveryArchives = async actorId => {
  if (typeof actorId !== 'string' || !actorId) return [];
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).index('actorId').getAll(actorId);
  return transactionResult(transaction, request, records => (Array.isArray(records) ? records : [])
    .filter(record => record && record.actorId === actorId)
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))));
};

