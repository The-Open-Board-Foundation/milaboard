import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ColorSwatchPreviewContext } from './ColorSwatchPreviewContext';

interface PreviewValue {
  hex: string;
  owner: symbol;
  scopeKey: string;
}

const createPreviewStore = () => {
  let value: PreviewValue | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    set: (next: PreviewValue | null) => { value = next; listeners.forEach(listener => listener()); },
    clear: () => { if (value) { value = null; listeners.forEach(listener => listener()); } }
  };
};

export function ColorSwatchPreviewProvider({ children, scopeKey }: { children: ReactNode; scopeKey: string }) {
  const [store] = useState(createPreviewStore);
  const preview = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useLayoutEffect(() => { store.clear(); }, [scopeKey, store]);
  const setPreviewHex = useCallback((owner: symbol, hex: string | null) => {
    if (hex) store.set({ hex, owner, scopeKey });
    else if (store.getSnapshot()?.owner === owner) store.clear();
  }, [scopeKey, store]);
  const previewHex = preview?.scopeKey === scopeKey ? preview.hex : null;
  const value = useMemo(() => ({ previewHex, setPreviewHex, scopeKey }), [previewHex, scopeKey, setPreviewHex]);
  return <ColorSwatchPreviewContext.Provider value={value}>{children}</ColorSwatchPreviewContext.Provider>;
}
