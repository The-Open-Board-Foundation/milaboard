import { deleteRecoveryArchive, writeRecoveryArchive } from './recoveryArchive';
import { parseRecoveryEnvelope, RECOVERY_VERSION } from './recovery';

export function readCoordinatorRecovery(actor: any) {
  const storageKey = `milaboard.operations.v${RECOVERY_VERSION}:${actor}`;
  const recoveryRuntimeId = globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const legacyStorageKeys = actor ? [
    { version: 2, key: `milaboard.operations.v2:${actor}` },
    { version: 3, key: `milaboard.operations.v3:${actor}` }
  ] : [];
  const legacyRecoveryRecords: any[] = [];
  let legacyStorageReadError = '';
  try {
    for (const entry of legacyStorageKeys) {
      const raw = sessionStorage.getItem(entry.key);
      if (raw !== null) legacyRecoveryRecords.push({ ...entry, raw });
    }
  } catch { legacyStorageReadError = 'Browser storage is unavailable. Legacy recovery data cannot be checked safely.'; }
  let rawSaved = null;
  let storageReadError = '';
  try { rawSaved = actor ? sessionStorage.getItem(storageKey) : null; }
  catch { storageReadError = 'Browser storage is unavailable. Unsaved changes cannot be kept for recovery.'; }
  const parsedSaved = storageReadError || legacyStorageReadError
    ? { envelope: null, error: storageReadError || legacyStorageReadError }
    : parseRecoveryEnvelope(rawSaved);
  const saved = parsedSaved.envelope;
  const invalidRecoveryRaw = parsedSaved.error ? rawSaved : null;
  const recoveryInvalid = Boolean(parsedSaved.error && rawSaved !== null) || legacyRecoveryRecords.length > 0;
  const storageReadable = !storageReadError && !legacyStorageReadError;
  return { storageKey, recoveryRuntimeId, legacyRecoveryRecords, legacyStorageReadError, parsedSaved, saved, invalidRecoveryRaw, recoveryInvalid, storageReadable };
}

interface RecoveryArchiveRecord {
  actorId: string;
  runtimeId: string;
  generation: number;
  updatedAt: string;
  raw: string;
}

export function createCoordinatorRecoveryWriter({
  actor, storageKey, runtimeId, emit
}: { actor: string; storageKey: string; runtimeId: string; emit: () => void }) {
  let storageWriteWarning = '';
  let recoveryArchiveError = '';
  let recoveryArchiveRevision = 0;
  let recoveryArchiveGeneration = 0;
  let recoveryArchiveRecord: RecoveryArchiveRecord | null = null;
  let recoveryArchiveWrite: Promise<unknown> = Promise.resolve();
  const queueRecoveryArchiveWork = <T,>(work: () => T | Promise<T>): Promise<T> => {
    const next = recoveryArchiveWrite.catch(() => {}).then(work);
    recoveryArchiveWrite = next;
    return next;
  };
  const saveRecoveryArchive = (record: RecoveryArchiveRecord, sessionSaved: boolean) => {
    const pending = queueRecoveryArchiveWork(async () => {
      await writeRecoveryArchive(record);
      recoveryArchiveRecord = record;
    });
    pending.then(() => {
      if (record.generation === recoveryArchiveGeneration) {
        recoveryArchiveError = '';
        if (!sessionSaved) {
          storageWriteWarning = 'Session storage could not keep the latest recovery state. A browser recovery copy is available, but it may include a save that already reached the server.';
        }
      }
      recoveryArchiveRevision += 1;
      emit();
    }, cause => {
      if (record.generation === recoveryArchiveGeneration) {
        recoveryArchiveError = cause?.message || 'The browser recovery archive could not be saved.';
        if (!sessionSaved) {
          storageWriteWarning = 'Session storage could not keep the latest recovery state, and the browser archive could not be saved. Download a manual recovery copy before you leave.';
        }
      }
      recoveryArchiveRevision += 1;
      emit();
    });
  };
  const removeRecoveryArchiveAfterCleanState = (raw: string) => {
    const pending = queueRecoveryArchiveWork(async () => {
      const record = recoveryArchiveRecord;
      if (!record || !parseRecoveryEnvelope(raw).envelope || !parseRecoveryEnvelope(record.raw).envelope) return false;
      if (await deleteRecoveryArchive(record)) {
        recoveryArchiveRecord = null;
        return true;
      }
      return false;
    });
    pending.then(deleted => {
      if (!deleted) return;
      recoveryArchiveError = '';
      recoveryArchiveRevision += 1;
      emit();
    }, cause => {
      recoveryArchiveError = cause?.message || 'The old recovery archive could not be removed.';
      recoveryArchiveRevision += 1;
      emit();
    });
  };
  const waitForRecoveryArchive = async () => {
    const deadline = Date.now() + 500;
    while (storageWriteWarning) {
      const pending = recoveryArchiveWrite;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        pending.catch(() => {}),
        new Promise(resolve => { timeout = setTimeout(resolve, remaining); })
      ]);
      clearTimeout(timeout);
      if (pending === recoveryArchiveWrite) return;
    }
  };
  const write = (raw: string, unresolved: boolean) => {
    const generation = ++recoveryArchiveGeneration;
    let sessionSaved = false;
    try {
      sessionStorage.setItem(storageKey, raw);
      sessionSaved = true;
      storageWriteWarning = '';
    } catch {
      storageWriteWarning = 'Session storage could not keep the latest recovery state. Pending edits may be lost if you close or reload this tab. Download is manual, and the file may include a save already sent to the server.';
    }
    if (!sessionSaved || unresolved) {
      saveRecoveryArchive({ actorId: actor, runtimeId, generation, updatedAt: new Date().toISOString(), raw }, sessionSaved);
    } else removeRecoveryArchiveAfterCleanState(raw);
  };
  return {
    write,
    waitForRecoveryArchive,
    get storageWriteWarning() { return storageWriteWarning; },
    get recoveryArchiveError() { return recoveryArchiveError; },
    get recoveryArchiveRevision() { return recoveryArchiveRevision; }
  };
}
