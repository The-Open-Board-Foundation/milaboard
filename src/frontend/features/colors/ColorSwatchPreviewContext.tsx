import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';

const ColorSwatchPreviewContext = createContext<any>(null);

const createPreviewStore: any = () => {
  let value: any = null;
  const listeners = new Set<any>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: any) => { listeners.add(listener); return () => listeners.delete(listener); },
    set: (next: any) => { value = next; listeners.forEach(listener => listener()); },
    clear: () => { if (value) { value = null; listeners.forEach(listener => listener()); } }
  };
};

export function ColorSwatchPreviewProvider({ children, scopeKey }: any) {
  const [store] = useState(createPreviewStore);
  const preview: any = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useLayoutEffect(() => { store.clear(); }, [scopeKey, store]);
  const setPreviewHex = useCallback((hex: any) => {
    store.set(hex ? { hex, scopeKey } : null);
  }, [scopeKey, store]);
  const previewHex = preview?.scopeKey === scopeKey ? preview.hex : null;
  const value = useMemo(() => ({ previewHex, setPreviewHex, scopeKey }), [previewHex, scopeKey, setPreviewHex]);
  return <ColorSwatchPreviewContext.Provider value={value}>{children}</ColorSwatchPreviewContext.Provider>;
}

export function useColorSwatchPreview() {
  return useContext(ColorSwatchPreviewContext) || { previewHex: null, setPreviewHex: () => {}, scopeKey: '' };
}
