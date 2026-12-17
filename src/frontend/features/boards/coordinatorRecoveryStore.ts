import { recoveryArchiveSync, runRecoveryArchiveWork, type ArchiveWork, type RecoveryArchiveRecord } from './recoveryArchive';
import { hasPendingRecoveryEdits, parseRecoveryEnvelope, RECOVERY_VERSION } from './recovery';

// Preserve unreadable edits before removing them from the active save queue.
function retireLocalCopy(key: string, raw: string, preserve: boolean) {
  try {
    if (preserve && raw.trim() && !/^\s*(?:null|\{\s*\}|\[\s*\])\s*$/.test(raw)) {
      const backup = key + '.unreadable:' + crypto.randomUUID();
      sessionStorage.setItem(backup, raw);
      if (sessionStorage.getItem(backup) !== raw) return false;
    }
    if (sessionStorage.getItem(key) !== raw) return false;
    sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}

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
      if (raw !== null && !retireLocalCopy(entry.key, raw, true)) legacyRecoveryRecords.push({ ...entry, raw });
    }
  } catch { legacyStorageReadError = 'Browser storage is unavailable. Legacy recovery data cannot be checked safely.'; }
  let rawSaved = null;
  let storageReadError = '';
  try { rawSaved = actor ? sessionStorage.getItem(storageKey) : null; }
  catch { storageReadError = 'Browser storage is unavailable. Unsaved changes cannot be kept for recovery.'; }
  let parsedSaved = storageReadError || legacyStorageReadError
    ? { envelope: null, error: storageReadError || legacyStorageReadError }
    : parseRecoveryEnvelope(rawSaved);
  if (rawSaved !== null && !legacyStorageReadError && !('incompatible' in parsedSaved)) {
    const { envelope, error } = parsedSaved;
    const stale = envelope && !hasPendingRecoveryEdits(envelope) && envelope.status !== 'saved';
    if ((!envelope || stale) && retireLocalCopy(storageKey, rawSaved, Boolean(error))) {
      rawSaved = null;
      parsedSaved = { envelope: null, error: null };
    }
  }
  const saved = parsedSaved.envelope;
  const invalidRecoveryRaw = parsedSaved.error ? rawSaved : null;
  const recoveryInvalid = Boolean(parsedSaved.error && rawSaved !== null) || legacyRecoveryRecords.length > 0;
  const storageReadable = !storageReadError && !legacyStorageReadError;
  return { storageKey, recoveryRuntimeId, legacyRecoveryRecords, legacyStorageReadError, parsedSaved, saved, invalidRecoveryRaw, recoveryInvalid, storageReadable };
}

// Archive validation can parse a complete board. Keep it off the input thread.
function createArchiveClient() {
  let worker: Worker | null | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(idleTimer);
    worker?.terminate();
    worker = undefined;
  };
  const run = async (work: ArchiveWork) => {
    if (typeof window === 'undefined') return runRecoveryArchiveWork(work);
    clearTimeout(idleTimer);
    if (worker === undefined) {
      try {
        worker = new Worker(new URL('./recoveryArchive.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        worker = null;
      }
    }
    const current = worker;
    if (!current) return runRecoveryArchiveWork(work);
    const result = await new Promise<{ ok: boolean; deletedOrWritten?: boolean; error?: string } | null>(resolve => {
      const finish = (result: { ok: boolean; deletedOrWritten?: boolean; error?: string } | null) => {
        clearTimeout(timeout);
        current.onmessage = null;
        current.onerror = null;
        current.onmessageerror = null;
        resolve(result);
      };
      const timeout = setTimeout(() => finish(null), 5000);
      current.onmessage = event => finish(event.data);
      current.onerror = () => finish(null);
      current.onmessageerror = () => finish(null);
      try { current.postMessage(work); } catch { finish(null); }
    });
    if (!result) {
      current.terminate();
      worker = null;
      // The generation check makes retry safe if the worker already wrote it.
      return runRecoveryArchiveWork(work);
    }
    idleTimer = setTimeout(close, 30_000);
    if (!result.ok) throw new Error(result.error);
    return result.deletedOrWritten === true;
  };
  return { run, close };
}

export async function pruneRecoveryArchives(actor: string, savedMutations: string[]) {
  // Use a separate worker so cleanup cannot delay a pending save.
  const client = createArchiveClient();
  try { await client.run({ pruneActor: actor, savedMutations }); }
  finally { client.close(); }
}

export function createCoordinatorRecoveryWriter({
  actor, storageKey, runtimeId, emit
}: { actor: string; storageKey: string; runtimeId: string; emit: () => void }) {
  const archive = createArchiveClient();
  let storageWriteWarning = '';
  let recoveryArchiveError = '';
  let recoveryArchiveGeneration = 0;
  let recoveryArchiveRecord: RecoveryArchiveRecord | null = null;
  let recoveryArchiveWrite: Promise<void> | null = null;
  let pendingArchive: { raw: string; generation: number; sessionSaved: boolean; unresolved: boolean } | null = null;
  let durableGeneration = 0;
  let releaseRequested = false;

  async function drainArchive() {
    while (pendingArchive) {
      const { raw, generation, sessionSaved, unresolved } = pendingArchive;
      pendingArchive = null;
      try {
        if (unresolved) {
          const record = { actorId: actor, runtimeId, generation, updatedAt: new Date().toISOString(), raw };
          const listChanged = !recoveryArchiveRecord;
          await archive.run({ record });
          recoveryArchiveRecord = record;
          recoveryArchiveSync.dispatch({ actorId: actor, runtimeId, listChanged });
          if (generation === recoveryArchiveGeneration && !sessionSaved) {
            durableGeneration = generation;
            storageWriteWarning = 'Keep this tab open until your changes are saved.';
          }
        } else if (recoveryArchiveRecord && await archive.run({ record: recoveryArchiveRecord, cleanRaw: raw })) {
          recoveryArchiveRecord = null;
          recoveryArchiveSync.dispatch({ actorId: actor, runtimeId, listChanged: true });
        }
        if (generation === recoveryArchiveGeneration) recoveryArchiveError = '';
      } catch (cause: any) {
        if (generation === recoveryArchiveGeneration) {
          recoveryArchiveError = cause?.message || (!unresolved
            ? 'The old recovery archive could not be removed.' : 'The browser recovery archive could not be saved.');
          if (!sessionSaved && unresolved) {
            storageWriteWarning = 'Keep this tab open until your changes are saved.';
          }
        }
      }
      emitIfWarningsChanged();
    }
    recoveryArchiveWrite = null;
    if (releaseRequested) {
      releaseRequested = false;
      archive.close();
    }
  }
  const waitForRecoveryArchive = async () => {
    const deadline = Date.now() + 500;
    while (durableGeneration !== recoveryArchiveGeneration && recoveryArchiveWrite) {
      const pending = recoveryArchiveWrite;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        pending.catch(() => {}),
        new Promise(resolve => { timeout = setTimeout(resolve, remaining); })
      ]);
      clearTimeout(timeout);
    }
  };
  const write = (raw: string, unresolved: boolean) => {
    const generation = ++recoveryArchiveGeneration;
    let sessionSaved = false;
    try {
      sessionStorage.setItem(storageKey, raw);
      sessionSaved = true;
      durableGeneration = generation;
      storageWriteWarning = '';
    } catch {
      if (!unresolved) {
        durableGeneration = generation;
        storageWriteWarning = '';
        try { sessionStorage.removeItem(storageKey); } catch { /* Storage is unavailable. */ }
      } else {
        storageWriteWarning = 'Keep this tab open until your changes are saved.';
      }
    }
    if (unresolved || recoveryArchiveWrite || recoveryArchiveRecord) {
      pendingArchive = { raw, generation, sessionSaved, unresolved };
      recoveryArchiveWrite ??= Promise.resolve().then(drainArchive);
    }
    emittedWarning = storageWriteWarning;
  };
  let emittedWarning = '';
  let emittedError = '';
  const emitIfWarningsChanged = () => {
    if (storageWriteWarning === emittedWarning && recoveryArchiveError === emittedError) return;
    emittedWarning = storageWriteWarning;
    emittedError = recoveryArchiveError;
    emit();
  };
  return {
    write,
    waitForRecoveryArchive,
    releaseArchiveWorker() {
      if (recoveryArchiveWrite) releaseRequested = true;
      else archive.close();
    },
    get latestIsDurable() { return durableGeneration === recoveryArchiveGeneration; },
    get storageWriteWarning() { return storageWriteWarning; },
    get recoveryArchiveError() { return recoveryArchiveError; }
  };
}
