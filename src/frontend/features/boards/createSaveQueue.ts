
export const createSaveQueue: any = ({ save, canSave = () => true, onStatus = () => {}, retryMs = 2_000 }: {
  save: (key: string, value: unknown) => Promise<unknown>,
  canSave?: () => boolean,
  onStatus?: (status: 'saving'|'saved'|'error', error?: unknown) => void,
  retryMs?: number
}) => {
  const pending = new Map<any, any>();
  let drainPromise: any = null;
  let retryTimer: any = null;
  let disposed = false;

  const drain: any = () => {
    if (drainPromise || disposed) return drainPromise;
    drainPromise = (async () => {
      while (pending.size && !disposed) {
        if (!canSave()) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          continue;
        }
        const [key, value] = pending.entries().next().value!;
        pending.delete(key);
        onStatus('saving');
        try {
          await save(key, value);
        } catch (error: any) {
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
    enqueue(key: any, value: any) { pending.set(key, value); },
    drain,
    entries: () => [...pending.entries()],
    dispose() { disposed = true; clearTimeout(retryTimer); pending.clear(); }
  };
};
