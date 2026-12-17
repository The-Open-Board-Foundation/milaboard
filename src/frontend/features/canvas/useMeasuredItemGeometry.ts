import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { type GeometryAttachments, getColumnCardContentWidth, getItemDimensions as getSavedItemDimensions } from '../../../shared/domain/itemGeometry';
import { getColumnContentHeight, getColumnRowGeometry } from '../../../shared/domain/columnCardGeometry';
import { getNoteContent } from '../../../shared/domain/noteContent';
import { getDocumentContent, isDocumentDetailView } from '../../../shared/domain/documentContent';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import { getTableDimensions } from '../../../shared/domain/tableContent';
import { itemSection } from '../../../shared/domain/itemSections';
import { isBoardReferenceType } from '../../tools/cardCapabilities';

const MEASURED_TYPES = new Set<any>(['board', 'column', 'color', 'comment', 'document', 'draw', 'file', 'link', 'note', 'shortcut', 'table', 'todo']);
const layoutSignatureCache = new WeakMap();

export const isMeasuredItemType = (type: any) => MEASURED_TYPES.has(typeof type === 'string' ? type : type?.type);

const todoTaskLayout = (data: any) => (
  Array.isArray(data.tasks) ? data.tasks.map((task: any) => [getTodoTaskText(task), task?.content, task?.depth, task?.completed, task?.due, task?.assigneeIds, task?.showAssignments]) : []
);
const linkLayout = (type: any, data: any) => [type, data.linkType, data.width, data.widthGU, data.height, data.minHeight, data.url, data.title, data.description, data.caption, data.showCaption, data.showMedia, data.image, data.imageSize, data.imageFrameSize, data.icon, data.siteName, data.mediaType, data.media, data.mediaOnlyDisplay, data.labels];

const SHARED_LAYOUTS: Record<string, (type: any, data: any, interfaceScale: number) => any[]> = {
  todo: (type, data) => [type, data.width, data.title, data.showTitle, data.titlePromptDismissed, todoTaskLayout(data)],
  link: linkLayout,
  draw: (type, data) => [type, data.width, data.height, data.originalWidth, data.originalHeight, data.scaleStrokes, data.sketch],
  file: (type, data) => [type, data.width, data.height, data.imageAspectRatio, data.imageFrameAspectRatio, data.caption, data.showCaption, data.title, data.attachmentId, data.name, data.filename, data.labels, data.reactions],
  color: (type, data, interfaceScale) => [type, data.width, data.media, data.color, data.caption, data.captionModified, data.showCaption, data.showColorValue, data.labels, data.reactions, interfaceScale],
  table: (type, data) => [type, getTableDimensions(data), data.rows, data.columns, data.cells, data.title, data.showTitle, data.caption, data.showCaption, data.labels, data.reactions],
  document: (type, data, interfaceScale) => [type, isDocumentDetailView(data), data.title, getDocumentContent(data), data.showCaption, data.caption, interfaceScale]
};

/** Layout fields shared by top-level and nested items. Returns null for types with their own layout. */
const sharedLayout = (type: any, data: any, interfaceScale: number) => {
  if (typeof type === 'string' && Object.hasOwn(SHARED_LAYOUTS, type)) return SHARED_LAYOUTS[type](type, data, interfaceScale);
  if (isBoardReferenceType(type)) return [type, data.width, data.height, data.label, data.title, data.targetBoardId];
  return null;
};

const nestedFallbackLayout = (type: any, data: any, interfaceScale: number) => {
  const note = type === 'note';
  return [type, data.width, note ? data.widthGU : undefined, note ? interfaceScale : undefined, data.height, note ? data.autoHeight : undefined, note ? data.minHeightGU : undefined, note ? data.maxHeightGU : undefined, note ? getNoteContent(data) : data.text];
};

const projectNestedLayout = (type: any, data: any, depth: number, ancestors: WeakSet<object>, interfaceScale: number): any[] => {
  if (type === 'column') {
    return [type, data.width, data.title, data.collapsed === true, Array.isArray(data.cards) ? data.cards.map((card: any) => projectNestedItem(card, depth + 1, ancestors, interfaceScale)) : []];
  }
  if (type === 'comment') return [type, data.width, Array.isArray(data.messages) ? data.messages : []];
  return sharedLayout(type, data, interfaceScale) || nestedFallbackLayout(type, data, interfaceScale);
};

const projectNestedItem = (item: any, depth = 0, ancestors = new WeakSet(), interfaceScale = 1): any[] => {
  if (!item || typeof item !== 'object') return ['invalid'];
  if (depth >= 6 || ancestors.has(item)) return ['nested-limit'];
  ancestors.add(item);
  const result = projectNestedLayout(item?.type || 'note', item?.data || {}, depth, ancestors, interfaceScale);
  ancestors.delete(item);
  return result;
};

const topLevelLayout = (type: any, data: any, interfaceScale: number) => {
  if (type === 'column') {
    const cards = Array.isArray(data.cards) ? data.cards.map((card: any) => projectNestedItem(card, 0, new WeakSet(), interfaceScale)) : [];
    return [type, data.width, data.title, data.collapsed === true, cards];
  }
  if (type === 'note') {
    return [type, data.width, data.widthGU, data.height, data.minHeight, data.autoHeight, data.minHeightGU, data.maxHeightGU, interfaceScale, getNoteContent(data)];
  }
  if (type === 'comment') return [type, data.width, data.collapsed === true, Array.isArray(data.messages) ? data.messages : []];
  return sharedLayout(type, data, interfaceScale) || linkLayout(type, data);
};

const layoutCacheFor = (data: any) => {
  let cache = layoutSignatureCache.get(data);
  if (!cache) {
    cache = new Map<any, any>();
    layoutSignatureCache.set(data, cache);
  }
  return cache;
};

export const getMeasuredItemLayoutSignature = (item: any, interfaceScale = 1) => {
  const type = item?.type;
  if (!isMeasuredItemType(type)) return '';
  const data = item?.data && typeof item.data === 'object' ? item.data : {};
  const cache = layoutCacheFor(data);
  const cacheKey = `${type}:${interfaceScale}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  const layout = topLevelLayout(type, data, interfaceScale);
  let signature;
  try {
    signature = JSON.stringify(layout);
  } catch {
    signature = `invalid-${type}-layout`;
  }
  cache.set(cacheKey, signature);
  return signature;
};

const getDevicePixelRatio = () => {
  const value = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  return Number.isFinite(value) && value > 0 ? value : 1;
};

const samePosition = (left: any, right: any) => left.x === right.x && left.y === right.y && left.section === right.section;
const sameMeasuredSize = (left: any, right: any) => left.type === right.type
  && left.width === right.width && left.height === right.height;

const sameLiveState = (left: any, right: any) => left.type === right.type && left.x === right.x && left.y === right.y
  && left.section === right.section && left.devicePixelRatio === right.devicePixelRatio;

/** Build a measurement record, or null when the item or size cannot be measured. */
const buildMeasurement = (item: any, size: any, interfaceScale: any) => {
  if (!item?.id || !isMeasuredItemType(item.type)) return null;
  const width = size?.width;
  const height = size?.height;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null;
  return {
    type: item.type,
    width,
    height,
    signature: getMeasuredItemLayoutSignature(item, interfaceScale),
    x: Number.isFinite(item.x) ? item.x : null,
    y: Number.isFinite(item.y) ? item.y : null,
    section: itemSection(item),
    devicePixelRatio: getDevicePixelRatio()
  };
};

const MAX_PENDING_LAYOUT_EDITS = 16;
const EDIT_MEASUREMENT_MS = 1000;

const createMeasuredGeometryStore = (scope: any, interfaceScale: any) => {
  let version = 0;
  let sequence = 0;
  const sizes = new Map<any, any>();
  const pendingTransitions: any[] = [];
  const localEdits = new Map<string, { signature: string; previous: NonNullable<ReturnType<typeof buildMeasurement>>; expires: number }>();
  const listeners = new Set<any>();
  let dimensionsSnapshot: { version: number; sizes: ReadonlyMap<string, ReturnType<typeof buildMeasurement>> } | undefined;
  const notify = () => {
    version += 1;
    listeners.forEach((listener) => listener());
  };
  const enqueueTransition = (itemId: string, previous: any, current: any, eventSequence: number) => {
    invalidateSourceTransitions(itemId);
    if (pendingTransitions.length >= MAX_PENDING_LAYOUT_EDITS) pendingTransitions.shift();
    pendingTransitions.push({ itemId, sequence: eventSequence, previous, current, createdAt: Date.now() });
  };
  const invalidateSourceTransitions = (itemId: any) => {
    for (let index = pendingTransitions.length - 1; index >= 0; index -= 1) {
      if (pendingTransitions[index].itemId === itemId) pendingTransitions.splice(index, 1);
    }
  };
  return {
    scope,
    getVersion: () => version,
    getDimensionsSnapshot: (renderVersion: number) => {
      if (dimensionsSnapshot?.version === renderVersion) return dimensionsSnapshot.sizes;
      const currentSizes = new Map<string, ReturnType<typeof buildMeasurement>>();
      for (const [id, entry] of sizes) {
        currentSizes.set(id, entry.current);
      }
      dimensionsSnapshot = { version, sizes: currentSizes };
      return currentSizes;
    },
    subscribe: (listener: any) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSize: (itemId: any) => sizes.get(itemId)?.current,
    markLocalLayoutChanges: (before: any[], after: any[]) => {
      if (before === after) return;
      let previousById: Map<string, any> | undefined;
      const expires = Date.now() + EDIT_MEASUREMENT_MS;
      for (let index = 0; index < after.length; index += 1) {
        const item = after[index];
        const atIndex = before[index];
        if (item === atIndex) continue;
        let previous = atIndex;
        if (item.id !== atIndex?.id) {
          if (!previousById) {
            previousById = new Map();
            for (const entry of before) previousById.set(entry.id, entry);
          }
          previous = previousById.get(item.id);
        }
        if (!previous || previous.data === item.data || previous.type !== item.type || item.data?.locked
            || previous.x !== item.x || previous.y !== item.y
            || itemSection(previous) !== 'canvas' || itemSection(item) !== 'canvas') continue;
        const measured = sizes.get(item.id)?.current;
        if (!measured || !samePosition(measured, { ...previous, section: 'canvas' })) continue;
        const previousSignature = getMeasuredItemLayoutSignature(previous, interfaceScale);
        const signature = getMeasuredItemLayoutSignature(item, interfaceScale);
        if (signature === previousSignature) continue;
        const lastEdit = localEdits.get(item.id);
        const baseline = pendingTransitions.find(event => event.itemId === item.id)?.previous
          ?? (lastEdit && lastEdit.signature === previousSignature && lastEdit.expires >= expires - EDIT_MEASUREMENT_MS ? lastEdit.previous : null)
          ?? (measured.signature === previousSignature ? measured : null);
        invalidateSourceTransitions(item.id);
        if (!baseline) continue;
        localEdits.delete(item.id);
        if (localEdits.size >= MAX_PENDING_LAYOUT_EDITS) {
          const oldest = localEdits.keys().next();
          if (!oldest.done) localEdits.delete(oldest.value);
        }
        localEdits.set(item.id, { signature, previous: baseline, expires });
      }
    },

    getNextPendingTransition: () => pendingTransitions[0],
    isPendingTransitionCurrent: (item: any, eventSequence: any) => {
      const event = pendingTransitions.find(candidate => candidate.sequence === eventSequence);
      const entry = item?.id ? sizes.get(item.id) : null;
      if (!event || event.itemId !== item?.id || !event.current || !entry) return false;
      const live = { type: item.type, x: item.x, y: item.y, section: itemSection(item), devicePixelRatio: getDevicePixelRatio() };
      return [event.current, entry.current].every(snapshot => sameLiveState(snapshot, live))
        && sameMeasuredSize(event.current, entry.current)
        && event.current.signature === getMeasuredItemLayoutSignature(item, interfaceScale);
    },
    consumeTransition: (eventSequence: any) => {
      const index = pendingTransitions.findIndex(event => event.sequence === eventSequence);
      if (index < 0) return false;
      localEdits.delete(pendingTransitions[index].itemId);
      pendingTransitions.splice(index, 1);
      return true;
    },
    discardPendingTransitions: () => {
      pendingTransitions.length = 0;
      localEdits.clear();
    },
    reportSize: (item: any, size: any, trackOverlap: boolean) => {
      const current = buildMeasurement(item, size, interfaceScale);
      if (!current) return;
      const entry = sizes.get(item.id);
      if (!entry) {
        const nextSequence = ++sequence;
        sizes.set(item.id, { previous: null, current, sequence: nextSequence });
        notify();
        return;
      }
      const measuredSizeChanged = !sameMeasuredSize(entry.current, current);
      const identityChanged = entry.current.type !== current.type;
      const positionOrPixelRatioChanged = !samePosition(entry.current, current)
        || entry.current.devicePixelRatio !== current.devicePixelRatio || identityChanged;
      const edit = localEdits.get(item.id);
      if (edit && (positionOrPixelRatioChanged || edit.expires < Date.now()
          || (current.signature !== edit.signature && current.signature !== entry.current.signature))) {
        localEdits.delete(item.id);
      }
      if (measuredSizeChanged) {
        if (positionOrPixelRatioChanged) invalidateSourceTransitions(item.id);
        const nextSequence = ++sequence;
        sizes.set(item.id, {
          previous: positionOrPixelRatioChanged ? null : entry.current,
          current,
          sequence: nextSequence
        });
        const pendingEdit = trackOverlap && localEdits.get(item.id);
        if (pendingEdit && current.signature === pendingEdit.signature
            && sameLiveState(pendingEdit.previous, current)) {
          enqueueTransition(item.id, pendingEdit.previous, current, nextSequence);
        }
        notify();
        return;
      }
      if (positionOrPixelRatioChanged) {
        invalidateSourceTransitions(item.id);
        // A move or pixel-ratio change invalidates any unconsumed transition.
        // A simultaneous signature refresh still needs to reach geometry readers.
        sizes.set(item.id, { previous: null, current, sequence: entry.sequence });
        if (entry.current.signature !== current.signature) notify();
        return;
      }
      if (entry.current.signature !== current.signature) {
        // Metadata can change after a size transition. Keep its original
        // before/after sizes and sequence until the overlap consumer reads it.
        sizes.set(item.id, { previous: entry.previous, current, sequence: entry.sequence });
        notify();
      }
    },
    retainItems: (items: any) => {
      const retainedIds = new Set<any>(items.filter((item: any) => item && typeof item.id === 'string').map((item: any) => item.id));
      let changed = false;
      for (const itemId of sizes.keys()) {
        if (!retainedIds.has(itemId)) {
          sizes.delete(itemId);
          changed = true;
        }
      }
      for (let index = pendingTransitions.length - 1; index >= 0; index -= 1) {
        if (!retainedIds.has(pendingTransitions[index].itemId)) {
          pendingTransitions.splice(index, 1);
          changed = true;
        }
      }
      if (changed) notify();
    }
  };
};

function createUnmeasuredDimensionResolver(interfaceScale: number, attachments?: GeometryAttachments) {
  const columnSizes = new WeakMap<object, ReturnType<typeof getSavedItemDimensions>>();
  return (item: any, fallbackSize: number) => {
    const size = getSavedItemDimensions(item, fallbackSize, interfaceScale, attachments);
    const data = item?.data;
    if (item?.type !== 'column' || data?.collapsed || !Array.isArray(data?.cards) || !data.cards.length) return size;

    const cached = columnSizes.get(data);
    if (cached) return cached;
    const rowWidth = getColumnCardContentWidth(size.width);
    const rowsHeight = data.cards.reduce((sum: number, card: any) => sum + getColumnRowGeometry(card, rowWidth, interfaceScale, attachments).height, 0);
    const height = Math.max(size.height, getColumnContentHeight(rowsHeight, data.cards.length));
    const estimate = { ...size, height };
    columnSizes.set(data, estimate);
    return estimate;
  };
}

/**
 * Keep observed content bounds in a store scoped to one board identity.
 * Coordinates and non-layout data do not invalidate a measurement.
 */
export const useMeasuredItemGeometry = (boardKey: any, items: any[] = [], interfaceScale = 1, trackOverlap = true, attachments?: GeometryAttachments) => {
  const store = useMemo(() => createMeasuredGeometryStore(boardKey, interfaceScale), [boardKey, interfaceScale]);
  const geometryVersion = useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  const sizes = useMemo(() => store.getDimensionsSnapshot(geometryVersion), [store, geometryVersion]);

  useEffect(() => {
    store.retainItems(items);
  }, [items, store]);

  const getUnmeasuredDimensions = useMemo(() => createUnmeasuredDimensionResolver(interfaceScale, attachments), [interfaceScale, attachments]);
  const resolveDimensions = useMemo(() => (item: any, measured: ReturnType<typeof buildMeasurement> | undefined, fallbackSize = 120) => {
    if (!measured || measured.type !== item?.type || measured.signature !== getMeasuredItemLayoutSignature(item, interfaceScale)) {
      return getUnmeasuredDimensions(item, fallbackSize);
    }
    return item.type === 'table'
      ? { width: getSavedItemDimensions(item, fallbackSize, interfaceScale).width, height: measured.height }
      : { width: measured.width, height: measured.height };
  }, [getUnmeasuredDimensions, interfaceScale]);

  const getItemDimensions = useMemo(() => (item: any, fallbackSize?: number) =>
    resolveDimensions(item, item?.id ? store.getSize(item.id) : null, fallbackSize), [resolveDimensions, store]);
  const getSnapshotItemDimensions = useMemo(() => (item: any, fallbackSize?: number) =>
    resolveDimensions(item, item?.id ? sizes.get(item.id) : null, fallbackSize), [resolveDimensions, sizes]);

  const reportItemSize = useMemo(() => (item: any, size: any) => {
    // Columns and notes have saved widths. Their content wrappers may report
    // rounded intrinsic widths (for example 338 for a saved width of 337.5).
    // Keep the saved width canonical while using the observed height.
    const hasSavedNoteWidth = item?.type === 'note'
      && (Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0
        || Number.isFinite(item.data?.width) && item.data.width > 0);
    const reportedSize = item?.type === 'column' || item?.type === 'document' || hasSavedNoteWidth
      ? { ...size, width: getSavedItemDimensions(item, 120, interfaceScale).width }
      : size;
    store.reportSize(item, reportedSize, trackOverlap);
  }, [interfaceScale, store, trackOverlap]);
  const markLocalLayoutChanges = useMemo(() => (before: any[], after: any[]) => {
    if (trackOverlap) store.markLocalLayoutChanges(before, after);
  }, [store, trackOverlap]);
  const getNextPendingTransition = useMemo(() => () => store.getNextPendingTransition(), [store]);
  const isPendingTransitionCurrent = useMemo(() => (item: any, sequence: any) => store.isPendingTransitionCurrent(item, sequence), [store]);
  const consumeTransition = useMemo(() => (sequence: any) => store.consumeTransition(sequence), [store]);
  const discardPendingTransitions = useMemo(() => () => store.discardPendingTransitions(), [store]);
  const hasCurrentMeasurement = useMemo(() => (item: any) => {
    if (!isMeasuredItemType(item?.type)) return true;
    const measured = item?.id ? store.getSize(item.id) : null;
    return Boolean(measured && measured.type === item?.type && measured.signature === getMeasuredItemLayoutSignature(item, interfaceScale));
  }, [interfaceScale, store]);

  return {
    getItemDimensions,
    getSnapshotItemDimensions,
    reportItemSize,
    markLocalLayoutChanges,
    getNextPendingTransition,
    isPendingTransitionCurrent,
    consumeTransition,
    discardPendingTransitions,
    geometryVersion,
    hasCurrentMeasurement
  };
};

