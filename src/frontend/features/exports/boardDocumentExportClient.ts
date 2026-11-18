const WORKER_TIMEOUT_MS = 60_000;
const WORKER_UNAVAILABLE_MESSAGE = 'Document export needs browser worker support. Update your browser and try again.';
const WORKER_FAILED_MESSAGE = 'Could not prepare this export. Try again.';

function abortError() {
  const error = new Error('Export canceled.');
  error.name = 'AbortError';
  return error;
}


export function serializeBoardDocumentAsync(documentData: any, format: any, options: { signal?: AbortSignal } = {}): Promise<any> {
  const { signal } = options;
  if (typeof Worker !== 'function') return Promise.reject(new Error(WORKER_UNAVAILABLE_MESSAGE));
  if (signal?.aborted) return Promise.reject(abortError());

  let worker;
  try {
    worker = format === 'docx'
      ? new Worker(new URL('./boardWordExport.worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('./boardDocumentExport.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return Promise.reject(new Error(WORKER_UNAVAILABLE_MESSAGE));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const settle = (callback: any, value: any) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const onAbort = () => settle(reject, abortError());
    const timeout = setTimeout(() => {
      settle(reject, new Error('Export took too long. Try exporting fewer sub-boards.'));
    }, WORKER_TIMEOUT_MS);

    signal?.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = event => {
      const message = event.data;
      if (message?.type === 'result' && (format === 'docx' ? message.result instanceof Blob : typeof message.result === 'string')) {
        settle(resolve, message.result);
      } else if (message?.type === 'error' && typeof message.message === 'string' && message.message) {
        settle(reject, new Error(message.message));
      } else {
        settle(reject, new Error(WORKER_FAILED_MESSAGE));
      }
    };
    worker.onerror = () => settle(reject, new Error(WORKER_FAILED_MESSAGE));
    worker.onmessageerror = () => settle(reject, new Error(WORKER_FAILED_MESSAGE));

    try {
      worker.postMessage({ type: 'serialize', documentData, format });
    } catch {
      settle(reject, new Error(WORKER_FAILED_MESSAGE));
    }
  });
}
