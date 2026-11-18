import { useCallback, useEffect, useRef } from 'react';
import { getInkParameters } from '../../shared/domain/drawingStrokes';

export function useDrawingSelectionSettings({ mode, setMode, brushSettings, setBrushSettings, inkEffect }: any) {
  const previousSelection = useRef('');
  useEffect(() => {
    if (mode?.selectionMarquee) return;
    const ids = mode?.tool === 'select' ? mode.selectedStrokeIds || [] : [];
    const key = JSON.stringify(ids);
    const previous = previousSelection.current;
    previousSelection.current = key;
    if (key === previous || !ids.length || (previous && previous !== '[]' && ids.length !== 1)) return;
    const stroke = mode.strokes.find((stroke: any) => stroke.id === ids[0]);
    if (stroke) setBrushSettings((current: any) => ({ ...current, size: Math.round(stroke.size || 8), ...(stroke.color ? { color: stroke.color } : {}) }));
  }, [mode, setBrushSettings]);

  return useCallback((value: any, property: any) => {
    const next = typeof value === 'function' ? value(brushSettings) : value;
    setBrushSettings(next);
    if (mode?.tool !== 'select') return;
    const ids = new Set<any>(mode.selectedStrokeIds || []);
    const colorChanged = property === 'color' || next.color !== brushSettings.color;
    const sizeChanged = property === 'size' || next.size !== brushSettings.size;
    if (!ids.size || (!colorChanged && !sizeChanged)) return;
    setMode((current: any) => current?.tool === 'select' ? {
      ...current,
      strokes: current.strokes.map((stroke: any) => !ids.has(stroke.id)
        || ((!colorChanged || stroke.color === next.color) && (!sizeChanged || stroke.size === next.size)) ? stroke : {
        ...stroke,
        ...(colorChanged ? { color: next.color } : {}),
        ...(sizeChanged ? { size: next.size, ...getInkParameters({ strokeSize: next.size, hasPressure: stroke.hasPressure, inkEffect }) } : {})
      })
    } : current);
  }, [brushSettings, setBrushSettings, mode, setMode, inkEffect]);
}
