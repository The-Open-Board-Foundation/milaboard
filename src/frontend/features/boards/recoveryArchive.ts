import { createDurableDatabase, createStorageSync } from '../../lib/durableClientStorage';
import { parseRecoveryEnvelope } from './recovery';

const DATABASE_NAME = 'milaboard-recovery-archive';
const DATABASE_VERSION = 1;
const STORE_NAME = 'archives';


export const recoveryArchiveSync = createStorageSync('milaboard:board-recovery-archive-change');

const archiveId = (actorId: any, runtimeId: any) => JSON.stringify([actorId, runtimeId]);

const openDatabase = createDurableDatabase(DATABASE_NAME, DATABASE_VERSION, STORE_NAME, {
  open: 'IndexedDB could not be opened.', blocked: 'IndexedDB upgrade is blocked by another page.'
});

const transactionResult: any = (transaction: any, request: any, onSuccess: any) => new Promise((resolve, reject) => {
  let value: any;
  transaction.oncomplete = () => resolve(value);
  transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction was aborted.'));
  transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
  request.onsuccess = () => {
    try { value = onSuccess(request.result); }
    catch (error: any) {
      try { transaction.abort(); }
      catch { reject(error); return; }
      reject(error);
    }
  };
  request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
});

/** Store an exact serialized recovery envelope. A newer generation always wins. */
export const writeRecoveryArchive = async ({ actorId, runtimeId, generation, raw, updatedAt }: any) => {
  if (typeof actorId !== 'string' || !actorId || typeof runtimeId !== 'string' || !runtimeId
      || !Number.isSafeInteger(generation) || generation < 1 || typeof raw !== 'string') {
    throw new Error('The recovery archive record is invalid.');
  }
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(archiveId(actorId, runtimeId));
  return transactionResult(transaction, request, (current: any) => {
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
export const deleteRecoveryArchive = async (record: any) => {
  if (!record || typeof record.actorId !== 'string' || typeof record.runtimeId !== 'string'
      || !Number.isSafeInteger(record.generation) || typeof record.raw !== 'string') return false;
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  const request = store.get(archiveId(record.actorId, record.runtimeId));
  return transactionResult(transaction, request, (current: any) => {
    if (current?.actorId !== record.actorId || current?.runtimeId !== record.runtimeId
        || current?.generation !== record.generation || current?.raw !== record.raw) return false;
    store.delete(current.id);
    return true;
  });
};

export async function recoveryArchiveMatches(record: any): Promise<boolean> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).get(record.id);
  return transactionResult(transaction, request, (current: any) => current?.actorId === record.actorId
    && current?.runtimeId === record.runtimeId && current?.generation === record.generation
    && current?.raw === record.raw);
}

/** List records for one account only. Invalid records are returned for raw export. */
export const listRecoveryArchives = async (actorId: any) => {
  if (typeof actorId !== 'string' || !actorId) return [];
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).index('actorId').getAll(actorId);
  return transactionResult(transaction, request, (records: any) => (Array.isArray(records) ? records : [])
    .filter(record => record && record.actorId === actorId)
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))));
};


export interface RecoveryArchiveRecord {
  actorId: string;
  runtimeId: string;
  generation: number;
  updatedAt: string;
  raw: string;
}

export type ArchiveWork = { record: RecoveryArchiveRecord; cleanRaw?: string };

export async function runRecoveryArchiveWork({ record, cleanRaw }: ArchiveWork) {
  if (cleanRaw === undefined) {
    await writeRecoveryArchive(record);
    return true;
  }
  if (!parseRecoveryEnvelope(cleanRaw).envelope || !parseRecoveryEnvelope(record.raw).envelope) return false;
  return deleteRecoveryArchive(record);
}
