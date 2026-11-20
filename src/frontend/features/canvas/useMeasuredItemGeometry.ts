import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { getItemDimensions as getSavedItemDimensions } from '../../../shared/domain/itemGeometry';
import { getNoteContent } from '../../../shared/domain/noteContent';
import { getDocumentContent, isDocumentDetailView } from '../../../shared/domain/documentContent';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import { getTableDimensions } from '../../../shared/domain/tableContent';
import { itemSection } from '../../../shared/domain/itemSections';
import { isBoardReferenceType } from '../../tools/cardCapabilities';

const MEASURED_TYPES = new Set<any>(['board', 'column', 'color', 'comment', 'document', 'draw', 'file', 'link', 'note', 'shortcut', 'table', 'todo']);
const layoutSignatureCache = new WeakMap();

export const isMeasuredItemType = (type: any) => MEASURED_TYPES.has(typeof type === 'string' ? type : type?.type);

const projectNestedItem = (item: any, depth = 0, ancestors = new WeakSet(), interfaceScale = 1) => {
  if (!item || typeof item !== 'object') return ['invalid'];
  if (depth >= 6 || ancestors.has(item)) return ['nested-limit'];
  ancestors.add(item);
  const type = item?.type || 'note';
  const data = item?.data || {};
  let result;
  if (type === 'todo') result = [type, data.width, data.title, data.showTitle, data.titlePromptDismissed, Array.isArray(data.tasks) ? data.tasks.map((task: any) => [getTodoTaskText(task), task?.content, task?.depth, task?.completed, task?.due]) : []];
  else if (type === 'link') result = [type, data.linkType, data.width, data.widthGU, data.height, data.minHeight, data.url, data.title, data.description, data.caption, data.showCaption, data.showMedia, data.image, data.imageSize, data.imageFrameSize, data.icon, data.siteName, data.mediaType, data.media, data.mediaOnlyDisplay, data.labels];
  else if (type === 'draw') result = [type, data.width, data.height, data.originalWidth, data.originalHeight];
  else if (type === 'file') result = [type, data.width, data.height, data.imageAspectRatio, data.caption, data.showCaption, data.title, data.attachmentId, data.name, data.filename];
  else if (isBoardReferenceType(type)) result = [type, data.width, data.height, data.label, data.title, data.targetBoardId];
  else if (type === 'column') result = [type, data.width, data.title, data.collapsed === true, Array.isArray(data.cards) ? data.cards.map((card: any) => projectNestedItem(card, depth + 1, ancestors, interfaceScale)) : []];
  else if (type === 'color') result = [type, data.width, data.media, data.color, data.caption, data.captionModified, data.showCaption, data.showColorValue, interfaceScale];
  else if (type === 'comment') result = [type, data.width, Array.isArray(data.messages) ? data.messages : []];
  else if (type === 'table') result = [type, getTableDimensions(data), data.rows, data.columns, data.cells, data.title, data.showTitle, data.caption, data.showCaption];
  else if (type === 'document') result = [type, isDocumentDetailView(data), data.title, getDocumentContent(data), data.showCaption, data.caption, interfaceScale];
  else result = [type, data.width, type === 'note' ? data.widthGU : undefined, type === 'note' ? interfaceScale : undefined, data.height, type === 'note' ? data.autoHeight : undefined, type === 'note' ? data.minHeightGU : undefined, type === 'note' ? data.maxHeightGU : undefined, type === 'note' ? getNoteContent(data) : data.text];
  ancestors.delete(item);
  return result;
};

export const getMeasuredItemLayoutSignature = (item: any, interfaceScale = 1) => {
  const type = item?.type;
  if (!isMeasuredItemType(type)) return '';
  const data = item?.data && typeof item.data === 'object' ? item.data : {};
  let cache = layoutSignatureCache.get(data);
  if (!cache) {
    cache = new Map<any, any>();
    layoutSignatureCache.set(data, cache);
  }
  const cacheKey = `${type}:${interfaceScale}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  let layout;
  if (type === 'column') {
    const cards = Array.isArray(data.cards) ? data.cards.map((card: any) => projectNestedItem(card, 0, new WeakSet(), interfaceScale)) : [];
    layout = [type, data.width, data.title, data.collapsed === true, cards];
  } else if (type === 'todo') {
    const tasks = Array.isArray(data.tasks) ? data.tasks.map((task: any) => [getTodoTaskText(task), task?.content, task?.depth, task?.completed, task?.due]) : [];
    layout = [type, data.width, data.title, data.showTitle, data.titlePromptDismissed, tasks];
  } else if (type === 'note') {
    layout = [type, data.width, data.widthGU, data.height, data.minHeight, data.autoHeight, data.minHeightGU, data.maxHeightGU, interfaceScale, getNoteContent(data)];
  } else if (type === 'comment') {
    layout = [type, data.width, data.collapsed === true, Array.isArray(data.messages) ? data.messages : []];
  } else if (type === 'color') {
    layout = [type, data.width, data.media, data.color, data.caption, data.captionModified, data.showCaption, data.showColorValue, interfaceScale];
  } else if (type === 'table') {
    layout = [type, getTableDimensions(data), data.rows, data.columns, data.cells, data.title, data.showTitle, data.caption, data.showCaption];
  } else if (type === 'document') {
    layout = [type, isDocumentDetailView(data), data.title, getDocumentContent(data), data.showCaption, data.caption, interfaceScale];
  } else if (type === 'draw') {
    layout = [type, data.width, data.height, data.originalWidth, data.originalHeight];
  } else if (type === 'file') {
    layout = [type, data.width, data.height, data.imageAspectRatio, data.caption, data.showCaption, data.title, data.attachmentId, data.name, data.filename];
  } else if (isBoardReferenceType(type)) {
    layout = [type, data.width, data.height, data.label, data.title, data.targetBoardId];
  } else {
    layout = [type, data.linkType, data.width, data.widthGU, data.height, data.minHeight, data.url, data.title, data.description, data.caption, data.showCaption, data.showMedia, data.image, data.imageSize, data.imageFrameSize, data.icon, data.siteName, data.mediaType, data.media, data.mediaOnlyDisplay, data.labels];
  }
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

const createMeasuredGeometryStore = (scope: any, interfaceScale: any) => {
  let version = 0;
  let sequence = 0;
  const sizes = new Map<any, any>();
  const pendingTransitions: any[] = [];
  const listeners = new Set<any>();
  const notify = () => {
    version += 1;
    listeners.forEach((listener) => listener());
  };
  const cloneMeasurement = (value: any) => value ? { ...value } : null;
  const cloneTransition = (value: any) => ({
    itemId: value.itemId,
    sequence: value.sequence,
    previous: cloneMeasurement(value.previous),
    current: cloneMeasurement(value.current),
    candidateSizes: value.candidateSizes.map((size: any) => ({ ...size }))
  });
  const snapshotCandidateSizes = () => [...sizes.entries()].map(([id, entry]) => ({
    id,
    type: entry.current.type,
    width: entry.current.width,
    height: entry.current.height
  }));
  const enqueueTransition = (itemId: any, previous: any, current: any, eventSequence: any) => {
    pendingTransitions.push({
      itemId,
      sequence: eventSequence,
      previous: cloneMeasurement(previous),
      current: cloneMeasurement(current),
      candidateSizes: snapshotCandidateSizes()
    });
  };
  const invalidateSourceTransitions = (itemId: any) => {
    for (let index = pendingTransitions.length - 1; index >= 0; index -= 1) {
      if (pendingTransitions[index].itemId === itemId) pendingTransitions.splice(index, 1);
    }
  };
  return {
    scope,
    getVersion: () => version,
    subscribe: (listener: any) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSize: (itemId: any) => sizes.get(itemId)?.current,
    getPendingTransitions: () => pendingTransitions.map(cloneTransition),
    hasPendingTransition: (eventSequence: any) => pendingTransitions.some(event => event.sequence === eventSequence),
    isPendingTransitionCurrent: (item: any, eventSequence: any) => {
      const event = pendingTransitions.find(candidate => candidate.sequence === eventSequence);
      const entry = item?.id ? sizes.get(item.id) : null;
      if (!event || event.itemId !== item?.id || !event.current || !entry) return false;
      const liveSection = itemSection(item);
      const latest = entry.current;
      const devicePixelRatio = getDevicePixelRatio();
      return event.current.type === item.type && event.current.x === item.x && event.current.y === item.y
        && event.current.section === liveSection && event.current.devicePixelRatio === devicePixelRatio
        && latest.type === item.type && latest.x === item.x && latest.y === item.y
        && latest.section === liveSection && latest.devicePixelRatio === devicePixelRatio
        && event.current.type === latest.type && event.current.x === latest.x && event.current.y === latest.y
        && event.current.section === latest.section && event.current.devicePixelRatio === latest.devicePixelRatio;
    },
    consumeTransition: (eventSequence: any) => {
      const index = pendingTransitions.findIndex(event => event.sequence === eventSequence);
      if (index < 0) return false;
      pendingTransitions.splice(index, 1);
      return true;
    },
    discardPendingTransitions: () => {
      if (!pendingTransitions.length) return false;
      pendingTransitions.length = 0;
      notify();
      return true;
    },
    reportSize: (item: any, size: any) => {
      if (!item?.id || !isMeasuredItemType(item.type)) return;
      const width = size?.width;
      const height = size?.height;
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return;
      const signature = getMeasuredItemLayoutSignature(item, interfaceScale);
      const current = {
        type: item.type,
        width,
        height,
        signature,
        x: Number.isFinite(item.x) ? item.x : null,
        y: Number.isFinite(item.y) ? item.y : null,
        section: itemSection(item),
        devicePixelRatio: getDevicePixelRatio()
      };
      const entry = sizes.get(item.id);
      if (!entry) {
        const nextSequence = ++sequence;
        sizes.set(item.id, { previous: null, current, sequence: nextSequence });
        enqueueTransition(item.id, null, current, nextSequence);
        notify();
        return;
      }
      const measuredSizeChanged = !sameMeasuredSize(entry.current, current);
      const identityChanged = entry.current.type !== current.type;
      const positionOrPixelRatioChanged = !samePosition(entry.current, current)
        || entry.current.devicePixelRatio !== current.devicePixelRatio || identityChanged;
      if (measuredSizeChanged) {
        if (positionOrPixelRatioChanged) invalidateSourceTransitions(item.id);
        const nextSequence = ++sequence;
        sizes.set(item.id, {
          previous: positionOrPixelRatioChanged ? null : entry.current,
          current,
          sequence: nextSequence
        });
        if (!positionOrPixelRatioChanged) enqueueTransition(item.id, entry.current, current, nextSequence);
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
    getLatestTransition: (item: any) => {
      if (!item?.id) return null;
      const entry = sizes.get(item.id);
      if (!entry || entry.current.type !== item.type || entry.current.signature !== getMeasuredItemLayoutSignature(item, interfaceScale)
          || entry.current.x !== (Number.isFinite(item.x) ? item.x : null)
          || entry.current.y !== (Number.isFinite(item.y) ? item.y : null)
          || entry.current.section !== itemSection(item)) return null;
      return {
        sequence: entry.sequence,
        previous: entry.previous ? { ...entry.previous } : null,
        current: { ...entry.current }
      };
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

/**
 * Keep observed content bounds in a store scoped to one board identity.
 * Coordinates and non-layout data do not invalidate a measurement.
 */
export const useMeasuredItemGeometry = (boardKey: any, items: any[] = [], interfaceScale = 1) => {
  const store = useMemo(() => createMeasuredGeometryStore(boardKey, interfaceScale), [boardKey, interfaceScale]);
  const geometryVersion = useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);

  useEffect(() => {
    store.retainItems(items);
  }, [items, store]);

  const getItemDimensions = useMemo(() => (item: any, fallbackSize = 120) => {
    const saved = getSavedItemDimensions(item, fallbackSize, interfaceScale);
    const measured = item?.id ? store.getSize(item.id) : null;
    if (!measured || measured.type !== item?.type || measured.signature !== getMeasuredItemLayoutSignature(item, interfaceScale)) return saved;
    return item.type === 'table'
      ? { width: saved.width, height: measured.height }
      : { width: measured.width, height: measured.height };
  }, [interfaceScale, store]);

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
    store.reportSize(item, reportedSize);
  }, [interfaceScale, store]);
  const getLatestTransition = useMemo(() => (item: any) => store.getLatestTransition(item), [store]);
  const getPendingTransitions = useMemo(() => () => store.getPendingTransitions(), [store]);
  const hasPendingTransition = useMemo(() => (sequence: any) => store.hasPendingTransition(sequence), [store]);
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
    reportItemSize,
    getLatestTransition,
    getPendingTransitions,
    hasPendingTransition,
    isPendingTransitionCurrent,
    consumeTransition,
    discardPendingTransitions,
    geometryVersion,
    hasCurrentMeasurement
  };
};

