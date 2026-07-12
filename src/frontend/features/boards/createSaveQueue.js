/**
 * @param {{
 *   save: (key: string, value: unknown) => Promise<unknown>,
 *   canSave?: () => boolean,
 *   onStatus?: (status: 'saving'|'saved'|'error', error?: unknown) => void,
 *   retryMs?: number
 * }} options
 */
export const createSaveQueue = ({ save, canSave = () => true, onStatus = (_status, _error) => {}, retryMs = 2_000 }) => {
  const pending = new Map();
  let drainPromise = null;
  let retryTimer = null;
  let disposed = false;

  const drain = () => {
    if (drainPromise || disposed) return drainPromise;
    drainPromise = (async () => {
      while (pending.size && !disposed) {
        if (!canSave()) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          continue;
        }
        const [key, value] = pending.entries().next().value;
        pending.delete(key);
        onStatus('saving');
        try {
          await save(key, value);
        } catch (error) {
          if (!pending.has(key)) pending.set(key, value);
          onStatus('error', error);
          retryTimer = setTimeout(drain, retryMs);
          break;
        }
      }
      if (!pending.size) onStatus('saved');
    })().finally(() => { drainPromise = null; });
    return drainPromise;
  };

  return {
    enqueue(key, value) { pending.set(key, value); },
    drain,
    entries: () => [...pending.entries()],
    dispose() { disposed = true; clearTimeout(retryTimer); pending.clear(); }
  };
};
