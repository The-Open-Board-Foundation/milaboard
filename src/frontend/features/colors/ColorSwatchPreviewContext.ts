import { createContext, useContext } from 'react';

interface ColorSwatchPreview {
  previewHex: string | null;
  setPreviewHex: (owner: symbol, hex: string | null) => void;
  scopeKey: string;
}

export const ColorSwatchPreviewContext = createContext<ColorSwatchPreview | null>(null);

export function useColorSwatchPreview(): ColorSwatchPreview {
  return useContext(ColorSwatchPreviewContext) || { previewHex: null, setPreviewHex: () => {}, scopeKey: '' };
}
