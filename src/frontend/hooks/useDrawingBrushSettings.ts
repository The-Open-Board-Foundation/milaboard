import { useEffect, useState } from 'react';
import { DEFAULT_INK_COLOR } from '../lib/colors';

export const DRAWING_BRUSH_STORAGE_KEY = 'milaboard.drawing.brush';

export function normalizeDrawingBrushSettings(value: any) {
  const color = (candidate: any) => typeof candidate === 'string' && /^#[0-9a-f]{6}$/i.test(candidate)
    ? candidate.toLowerCase()
    : DEFAULT_INK_COLOR;
  const size = Number.parseInt(value?.size, 10);
  return {
    color: color(value?.color),
    previousColor: color(value?.previousColor),
    size: Number.isFinite(size) && size > 0 ? size : 8
  };
}

function readBrushSettings() {
  try {
    return normalizeDrawingBrushSettings(JSON.parse(localStorage.getItem(DRAWING_BRUSH_STORAGE_KEY) as string));
  } catch {
    return normalizeDrawingBrushSettings(null);
  }
}

export function useDrawingBrushSettings() {
  const [settings, setSettings] = useState(readBrushSettings);
  useEffect(() => {
    try {
      localStorage.setItem(DRAWING_BRUSH_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Drawing remains available when browser storage is unavailable.
    }
  }, [settings]);
  return { brushSettings: settings, setBrushSettings: setSettings };
}
