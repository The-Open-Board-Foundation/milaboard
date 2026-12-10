import { useEffect, useLayoutEffect, useRef } from 'react';
import { createId } from '../../shared/id';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards';
import { itemPresentationKeyMatchesScope } from '../features/items/itemPresentationKeys';
import { toolRegistry } from '../tools/registry';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { selectBoardAutoColor } from '../../shared/domain/boardAutoColor';

const SUPPORTED_TYPES = new Set<any>(['note', 'board', 'column']);
const isDisabled = (value: any) => typeof value === 'function' ? value() : Boolean(value);

function getActiveNoteSource(options: any, target: any) {
  const { activeEditor, activeEditorMode, activeEditorActions } = options;
  const element = target instanceof Element ? target : null;
  if (activeEditorMode !== 'note' || !element || !activeEditor?.view?.dom?.contains(element)) return null;

  const key = activeEditorActions?.itemPresentationKey;
  if (typeof key !== 'string') return null;
  let parsed;
  try { parsed = JSON.parse(key); } catch { return null; }
  if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return null;
  const state = options.keyboardStateRef.current;
  const scope = state?.namespace === 'shared' ? `shared:${state.stableBoardId}` : state?.stableBoardId;
  if (!itemPresentationKeyMatchesScope(key, scope)) return null;
  if (parsed.length === 3 && parsed[1] === 'item' && typeof parsed[2] === 'string') {
    return { id: parsed[2], type: 'note', kind: 'note-editor' };
  }
  if (parsed.length === 4 && parsed[1] === 'nested'
      && typeof parsed[2] === 'string' && typeof parsed[3] === 'string') {
    return { id: parsed[3], type: 'note', kind: 'nested-note-editor', containerId: parsed[2] };
  }
  return null;
}

function getTitleTarget(element: any) {
  if (!(element instanceof Element)) return null;
  const marker = element.closest('[data-add-another-item-id][data-add-another-item-type]');
  if (!marker) return null;
  const type = marker.getAttribute('data-add-another-item-type');
  const id = marker.getAttribute('data-add-another-item-id');
  const containerId = marker.getAttribute('data-add-another-item-container-id');
  return SUPPORTED_TYPES.has(type) && id
    ? { id, type, kind: 'title', ...(containerId ? { containerId } : {}) }
    : null;
}

function isEditableTarget(element: any) {
  if (!(element instanceof Element)) return false;
  return Boolean(element.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]'))
    || (element instanceof HTMLElement && element.isContentEditable);
}

function findSource(keyboardState: any, source: any) {
  const items = keyboardState?.allItems || keyboardState?.items;
  if (source.containerId) {
    const column = items?.find((item: any) => item.id === source.containerId && item.type === 'column');
    const card = column?.data?.cards?.find((item: any) => item.id === source.id && item.type === source.type);
    return column && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(column)) && card
      ? { item: card, column, section: itemSection(column) }
      : null;
  }
  const item = items?.find((candidate: any) => candidate.id === source.id && candidate.type === source.type);
  return item && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(item))
    ? { item, column: null, section: itemSection(item) }
    : null;
}

function getShortcutSource(initial: any, eventTarget: Element | null, activeElement: Element | null) {
  const editorSource = getTitleTarget(eventTarget) || getTitleTarget(activeElement)
    || getActiveNoteSource(initial, eventTarget || activeElement);
  if (editorSource) return editorSource;
  if (isEditableTarget(eventTarget) || isEditableTarget(activeElement)
      || isCanvasNavigationTargetExcluded(eventTarget) || isCanvasNavigationTargetExcluded(activeElement)) return;
  return getSelectedSource(initial.keyboardStateRef.current);
}

function getSelectedSource(current: any) {
  if (current?.nestedSelection) {
    const { columnId, cardId } = current.nestedSelection;
    const nestedCard = (current.allItems || []).find((item: any) => item.id === columnId && item.type === 'column')
      ?.data?.cards?.find((item: any) => item.id === cardId && ['note', 'board'].includes(item.type));
    if (!nestedCard) return;
    return { id: nestedCard.id, type: nestedCard.type, kind: 'nested-selection', containerId: columnId };
  }
  const ids = current?.selectedItemIds;
  if (!Array.isArray(ids) || ids.length !== 1) return;
  const item = (current.allItems || current.items)?.find((candidate: any) => candidate.id === ids[0]);
  if (!item || !SUPPORTED_TYPES.has(item.type)) return;
  return { id: item.id, type: item.type, kind: 'selection' };
}

function selectionMatchesSource(current: any, source: any, nested: boolean) {
  return nested
    ? current?.nestedSelection?.columnId === source.containerId && current?.nestedSelection?.cardId === source.id
    : !current?.nestedSelection && current?.selectedItemIds?.length === 1
      && current.selectedItemIds[0] === source.id;
}

function isSourceBoardReady(current: any, initial: any) {
  return current?.boardLoaded && current.loadedBoardKey === current.boardKey
    && !current.isReadOnly && !current.drawingMode && !initial.dragState?.current;
}

function copyNoteStyle(sourceData: any, defaultData: any) {
  const width = Number.isFinite(sourceData.width) && sourceData.width > 0;
  const widthGU = Number.isFinite(sourceData.widthGU) && sourceData.widthGU > 0;
  const height = Number.isFinite(sourceData.height) && sourceData.height > 0 ? sourceData.height : defaultData.height;
  const hasAutoHeight = typeof sourceData.autoHeight === 'boolean';
  return {
    width: width ? sourceData.width : (widthGU ? defaultData.width : getDefaultItemDimensions('note').width),
    widthGU: widthGU ? sourceData.widthGU : undefined,
    autoHeight: hasAutoHeight ? sourceData.autoHeight : undefined,
    minHeightGU: Number.isFinite(sourceData.minHeightGU) ? sourceData.minHeightGU : undefined,
    maxHeightGU: Number.isFinite(sourceData.maxHeightGU) ? sourceData.maxHeightGU : undefined,
    height,
    minHeight: hasAutoHeight ? sourceData.minHeight : height,
  ...(sourceData.backgroundColor !== undefined ? { backgroundColor: sourceData.backgroundColor } : {}),
  ...(sourceData.color !== undefined ? { color: sourceData.color } : {})
  };
}

export function useAddAnotherItem(options: any) {
  const optionsRef = useRef(options);
  const inFlightRef = useRef(false);
  const intentRef = useRef(0);
  const mountedRef = useRef(true);

  useLayoutEffect(() => { optionsRef.current = options; });

  useEffect(() => {
    mountedRef.current = true;
    const createAnotherItem = (itemId: string, expectedType: any, sourceData: any) => {
      const defaultData = (toolRegistry as any)[expectedType!].getInitialData();
      const copiedStyle = expectedType === 'note' ? copyNoteStyle(sourceData, defaultData)
        : expectedType === 'column' && Number.isFinite(sourceData.width) && sourceData.width > 0
          ? { width: sourceData.width }
          : {};
      const insertedItem = {
        id: itemId,
        type: expectedType,
        x: 0,
        y: 0,
        data: { ...defaultData, ...copiedStyle, createdAt: Date.now() }
      };
      if (expectedType === 'board' && insertedItem.data.label?.trim()) {
        const current = optionsRef.current.stateRef.current;
        Object.assign(insertedItem.data, selectBoardAutoColor({ title: insertedItem.data.label,
          locale: current?.locale, createdAt: current?.createdAt, palette: current?.defaultColorPalette,
          items: current?.allItems || current?.items }));
      }

      return insertedItem;
    };

    const addAnotherItem = async (current: any, source: any, nested: boolean, sourceSection: any, activeElement: Element | null) => {
      const intent = ++intentRef.current;
      const expectedBoardKey = current.boardKey;
      const expectedActor = current.actorIdentity;
      const expectedType = source.type;

      const isLive = () => {
        const latest = optionsRef.current;
        const state = latest.stateRef.current;
        const keyboardState = latest.keyboardStateRef.current;
        const currentSource = findSource(keyboardState, source);
        return mountedRef.current && intentRef.current === intent && latest.enabled && !isDisabled(latest.disabled)
          && isSourceBoardReady(state, latest) && state.boardKey === expectedBoardKey && state.actorIdentity === expectedActor
          && selectionMatchesSource(state, source, nested) && selectionMatchesSource(keyboardState, source, nested)
          && currentSource?.item?.type === expectedType && currentSource?.section === sourceSection;
      };

      const positionTopLevelItem = (insertedItem: any, liveSource: any, sourceData: any) => {
        if (expectedType === 'note') {
          const sourceSize = optionsRef.current.getItemSize(liveSource);
          if (Number.isFinite(sourceSize?.h) && sourceSize.h > 0) {
            insertedItem.data.height = sourceSize.h;
            if (typeof sourceData.autoHeight !== 'boolean') insertedItem.data.minHeight = sourceSize.h;
          }
        }
        if (sourceSection === SECTION_UNSORTED) {
          insertedItem.x = 0;
          insertedItem.y = 0;
        } else {
          const size = optionsRef.current.getItemSize(liveSource);
          if (!Number.isFinite(liveSource.x) || !Number.isFinite(liveSource.y)
              || !Number.isFinite(size?.w) || !Number.isFinite(size?.h)) return;
          if (expectedType === 'note') {
            insertedItem.x = liveSource.x;
            insertedItem.y = liveSource.y + size.h + 12.5;
          } else if (expectedType === 'board') {
            insertedItem.x = liveSource.x + 170;
            insertedItem.y = liveSource.y;
          } else {
            insertedItem.x = liveSource.x + size.w + 22.5;
            insertedItem.y = liveSource.y;
          }
        }
        return true;
      };

      const insertNestedItem = (insertedItem: any) => {
        const itemId = insertedItem.id;
        const accepted = optionsRef.current.setAllItems((previous: any) => {
          const column = previous.find((item: any) => item.id === source.containerId && item.type === 'column');
          const cards = column?.data?.cards;
          const sourceIndex = cards?.findIndex((item: any) => item.id === source.id && item.type === expectedType) ?? -1;
          if (!column || itemSection(column) !== sourceSection || !Array.isArray(cards) || sourceIndex < 0) return previous;
          const nextCards = [...cards];
          nextCards.splice(sourceIndex + 1, 0, { id: itemId, type: expectedType, data: { ...insertedItem.data } });
          return previous.map((item: any) => item.id === source.containerId
            ? { ...item, data: { ...item.data, cards: nextCards } }
            : item);
        });
        if (accepted !== true) return;
        if (sourceSection === SECTION_UNSORTED) optionsRef.current.setIsUnsortedOpen(true);
        optionsRef.current.setSelectedItemIds([]);
        optionsRef.current.setNestedSelection({ columnId: source.containerId, cardId: itemId });
        optionsRef.current.setEditingItemId(itemId);
      };

      const insertTopLevelItem = (insertedItem: any, sourceData: any) => {
        const itemId = insertedItem.id;
        const liveSource = optionsRef.current.stateRef.current?.allItems?.find((item: any) => item.id === source.id);
        if (!liveSource || !isLive()) return;
        if (!positionTopLevelItem(insertedItem, liveSource, sourceData)) return;
        const accepted = optionsRef.current.setAllItems((previous: any) => {
          const sourceIndex = previous.findIndex((item: any) => item.id === source.id && item.type === expectedType
            && itemSection(item) === sourceSection);
          if (sourceIndex < 0) return previous;
          const next = [...previous];
          if (sourceSection === SECTION_UNSORTED) {
            const newItem = { ...insertedItem, section: SECTION_UNSORTED, data: { ...insertedItem.data } };
            next.splice(sourceIndex + 1, 0, newItem);
            return next;
          }
          next.push({ ...insertedItem, data: { ...insertedItem.data } });
          return next;
        });
        if (accepted !== true) return;
        if (sourceSection === SECTION_UNSORTED) optionsRef.current.setIsUnsortedOpen(true);
        optionsRef.current.setNestedSelection(null);
        optionsRef.current.setSelectedItemIds([itemId]);
        optionsRef.current.setEditingItemId(expectedType === 'column' && sourceSection === SECTION_CANVAS ? null : itemId);
      };

      try {
        if (source.kind === 'title' && activeElement instanceof HTMLElement) activeElement.blur();
        const ticket = await optionsRef.current.prepareEditorNavigationTicket?.();
        if (!ticket || !optionsRef.current.isEditorNavigationCurrent?.(ticket) || !isLive()) return;

        const itemId = createId();
        const committedSource = findSource(optionsRef.current.keyboardStateRef.current, source);
        if (!committedSource) return;
        const sourceData = committedSource.item.data || {};
        const insertedItem = createAnotherItem(itemId, expectedType, sourceData);

        if (nested) insertNestedItem(insertedItem);
        else insertTopLevelItem(insertedItem, sourceData);
      } catch (error: any) {
        optionsRef.current.onNotice?.(error?.message || 'The new item could not be created.');
      } finally {
        if (mountedRef.current && intentRef.current === intent) inFlightRef.current = false;
      }
    };

    const isAddAnotherShortcut = (event: any) => {
      return !(event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
          || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey
          || inFlightRef.current);
    };

    const handleKeyDown = async (event: any) => {
      if (!isAddAnotherShortcut(event)) return;

      const initial = optionsRef.current;
      const eventTarget = event.target instanceof Element ? event.target : null;
      const activeElement = document.activeElement;
      const source = getShortcutSource(initial, eventTarget, activeElement);
      if (!source) return;

      const current = initial.keyboardStateRef.current;
      const sourceRef = findSource(current, source);
      const nested = Boolean(source.containerId);
      const sourceSection = sourceRef?.section;
      if (!initial.enabled || !isSourceBoardReady(current, initial) || !sourceRef
          || !selectionMatchesSource(current, source, nested)
          || !SUPPORTED_TYPES.has(source.type) || isDisabled(initial.disabled)) return;

      event.preventDefault();
      event.stopPropagation();
      inFlightRef.current = true;
      await addAnotherItem(current, source, nested, sourceSection, activeElement);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      mountedRef.current = false;
      intentRef.current += 1;
      inFlightRef.current = false;
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);
}
