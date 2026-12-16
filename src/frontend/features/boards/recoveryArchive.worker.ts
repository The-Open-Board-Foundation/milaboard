import { runRecoveryArchiveWork } from './recoveryArchive';

self.onmessage = async (event: MessageEvent) => {
  try {
    const deletedOrWritten = await runRecoveryArchiveWork(event.data);
    self.postMessage({ ok: true, deletedOrWritten });
  } catch (cause) {
    self.postMessage({ ok: false, error: cause instanceof Error ? cause.message : String(cause) });
  }
};
