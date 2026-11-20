import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

interface PreviewValue {
  hex: string;
  scopeKey: string;
}

interface ColorSwatchPreview {
  previewHex: string | null;
  setPreviewHex: (hex: string | null) => void;
  scopeKey: string;
}

const ColorSwatchPreviewContext = createContext<ColorSwatchPreview | null>(null);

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
  const setPreviewHex = useCallback((hex: string | null) => {
    store.set(hex ? { hex, scopeKey } : null);
  }, [scopeKey, store]);
  const previewHex = preview?.scopeKey === scopeKey ? preview.hex : null;
  const value = useMemo(() => ({ previewHex, setPreviewHex, scopeKey }), [previewHex, scopeKey, setPreviewHex]);
  return <ColorSwatchPreviewContext.Provider value={value}>{children}</ColorSwatchPreviewContext.Provider>;
}

export function useColorSwatchPreview(): ColorSwatchPreview {
  return useContext(ColorSwatchPreviewContext) || { previewHex: null, setPreviewHex: () => {}, scopeKey: '' };
}
