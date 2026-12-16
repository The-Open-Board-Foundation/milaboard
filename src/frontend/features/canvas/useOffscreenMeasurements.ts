import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CANVAS_OVERVIEW_THRESHOLD } from './canvasPerformanceLimits';

const MEASUREMENT_BATCH_SIZE = 12;
const MAX_CARDS_PER_SCAN = 128;

interface MeasurementItem {
  id: string;
  type: string;
  data: unknown;
}

const EMPTY_BATCH: MeasurementItem[] = [];

/** Give visible cards a paint before mounting the next offscreen group. */
export function useOffscreenMeasurements(scope: string, canMeasureOffscreen: boolean, items: MeasurementItem[],
  needsMeasurement: (item: MeasurementItem) => boolean) {
  // Large boards measure cards as they enter the padded viewport.
  const enabled = canMeasureOffscreen && items.length <= CANVAS_OVERVIEW_THRESHOLD;
  const tried = useRef({ scope, entries: new Map<string, MeasurementItem>() });
  const needsMeasurementRef = useRef(needsMeasurement);
  const [batch, setBatch] = useState<{ scope: string; items: MeasurementItem[] } | null>(null);

  useLayoutEffect(() => { needsMeasurementRef.current = needsMeasurement; }, [needsMeasurement]);
  useLayoutEffect(() => {
    if (tried.current.scope !== scope) tried.current = { scope, entries: new Map() };
    if (enabled && batch?.scope === scope) {
      for (const item of batch.items) tried.current.entries.set(item.id, item);
    }
  }, [batch, enabled, scope]);

  useEffect(() => {
    if (!enabled) return;
    const entries = tried.current.entries;
    const liveIds = new Set(items.map(item => item.id));
    for (const id of entries.keys()) {
      if (!liveIds.has(id)) entries.delete(id);
    }
    let index = 0;
    let frame = 0;
    let secondFrame = 0;
    const advance = () => {
      const next = [];
      const end = Math.min(items.length, index + MAX_CARDS_PER_SCAN);
      while (index < end && next.length < MEASUREMENT_BATCH_SIZE) {
        const item = items[index++];
        const previous = entries.get(item.id);
        if ((!previous || previous.type !== item.type || previous.data !== item.data)
            && needsMeasurementRef.current(item)) next.push(item);
      }
      setBatch(next.length ? { scope, items: next } : null);
      if (index < items.length || next.length) schedule();
    };
    const schedule = () => {
      frame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(advance); });
    };
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(secondFrame);
    };
  }, [enabled, items, scope]);

  return enabled && batch?.scope === scope ? batch.items : EMPTY_BATCH;
}
