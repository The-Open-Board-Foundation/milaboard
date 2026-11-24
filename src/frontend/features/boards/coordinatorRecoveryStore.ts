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
