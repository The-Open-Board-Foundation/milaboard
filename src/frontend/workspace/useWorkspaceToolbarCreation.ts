import type { useColumnDisplay } from '../../cards/column/useColumnDisplay';
import type { useBoardReferenceToolbarDrop } from '../features/boards/useBoardReferenceToolbarDrop';
import { getToolbarDragHotspot } from '../tools/toolbarDragHotspot';
import type { NestedSelection } from '../tools/toolContext';
import { useCallback } from 'react';
import { getDrawingPalette } from '../lib/drawingPalette';
import { getBoardReferenceId } from '../lib/boardReferences';
import { isTrashDragSessionActive, takeTrashDragGesture, TRASH_DRAG_TYPE } from '../features/trash/trashDragGesture';
import { COLLAPSED_COLUMN_DROP_SLOT, getColumnDropSlot, insertAtColumnDropSlot, type ColumnDropSlot } from '../features/canvas/interactions/geometry';
import { getBoardReferenceDropTarget } from '../features/boards/boardReferenceDropTarget';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { DEFAULT_COLOR_SWATCH_HEX } from '../lib/colors';
import { createDefaultLineGeometry } from '../../cards/arrow/defaultLineGeometry';
import { findClearCanvasPosition } from '../features/boards/itemPlacement';
import { canBeColumnCard, isArrowItem, isContainerItem } from '../../shared/domain/itemTypes';
import { toolRegistry, createToolbarSession, toolbarAcceptsCommentDrop, toolbarDataForDestination, toolbarUsesPalette, type ToolbarCreationSession, isSupportedUnsortedToolbarDrop } from '../tools/registry';
import { createId } from '../../shared/id';
import { COLOR_SWATCH_DRAG_MIME } from '../../shared/domain/clipboardTypes';
import { readToolbarDragData, findWorkspaceItem, captureDropSourceScope, isDropSourceScopeCurrent } from './workspaceDrop';
import type { useWorkspaceUnsortedDrop } from './useWorkspaceUnsortedDrop';
import type { useWorkspacePreferences } from './useWorkspacePreferences';
import type { useWorkspaceDragSession } from './useWorkspaceDragSession';
import type { useWorkspaceComments } from './useWorkspaceComments';
import type { useWorkspaceTrash } from './useWorkspaceTrash';
import type { useWorkspaceToolbarHover } from './useWorkspaceToolbarHover';

interface WorkspaceToolbarCreationOptions {
  toolbarDragStateRef: React.RefObject<any>;
  stateRef: React.RefObject<any>;
  isReadOnly: boolean;
  boardLoaded: boolean;
  clearToolbarDrag: () => void;
  setAllItems: (updater: any, imported?: boolean) => any;
  setIsUnsortedOpen: (value: boolean) => void;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  setSelectedItemIds: React.Dispatch<any>;
  setEditingItemId: React.Dispatch<any>;
  setUnsortedReveal: ReturnType<typeof useWorkspaceUnsortedDrop>['setUnsortedReveal'];
  clearBoardDropHover: () => void;
  boardReferenceToolbarDrop: ReturnType<typeof useBoardReferenceToolbarDrop>;
  findItemAt: (worldX: number, worldY: number, predicate: (item: any) => boolean) => any;
  columnDisplay: ReturnType<typeof useColumnDisplay>;
  revealUnsortedDrop: (id: string, columnId?: string) => void;
  transform: { x: number; y: number; scale: number; };
  canvasSettings: ReturnType<typeof useWorkspacePreferences>['canvasSettings'];
  gridSize: number;
  items: any[];
  getItemSize: (item: any) => { w: number; h: number; };
  snapToGrid: (value: any) => any;
  setDrawingMode: (value: any) => void;
  setItems: (update: any) => any;
  boardRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  colorPaletteCycleRef: React.RefObject<any>;
  coordinatorBoard: any;
  userSettings: ReturnType<typeof useWorkspacePreferences>['userSettings'];
  toWorld: (e: any) => { x: number; y: number; };
  isUnsortedOpen: boolean;
  latestTransformRef: React.RefObject<{ x: number; y: number; scale: number; }>;
  setToolbarDragSession: (next: any) => void;
  authState: any;
  startToolbarDragPreview: ReturnType<typeof useWorkspaceDragSession>['startToolbarDragPreview'];
  commentToolbarDrop: ReturnType<typeof useWorkspaceComments>['commentToolbarDrop'];
  setDropTargetColumnId: (id: string | null, index?: number | null) => void;
  uploadFiles: (fileList: any, placement?: any) => string[];
  activeToolbarDragToken: any;
  allItems: any;
  trashIdentity: string;
  isTrashOpen: boolean;
  canAccessTrash: boolean;
  trashPanel: ReturnType<typeof useWorkspaceTrash>['trashPanel'];
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  activeToolbarDropType: any;
  updateBoardDropHover: ReturnType<typeof useWorkspaceToolbarHover>['updateBoardDropHover'];
  nativeToolbarDragToken: any;
  toolbarEdgeScroll: ReturnType<typeof useWorkspaceToolbarHover>['toolbarEdgeScroll'];
  activeToolbarDragType: string | null;
  boardDropHoverRef: React.RefObject<any>;
  drawingMode: any;
}

export function useWorkspaceToolbarCreation({
  toolbarDragStateRef, stateRef, isReadOnly, boardLoaded, clearToolbarDrag, setAllItems, setIsUnsortedOpen,
  setNestedSelection, setSelectedItemIds, setEditingItemId, setUnsortedReveal, clearBoardDropHover,
  boardReferenceToolbarDrop, findItemAt, columnDisplay, revealUnsortedDrop, transform, canvasSettings, gridSize,
  items, getItemSize, snapToGrid, setDrawingMode, setItems, boardRef, coordinatorBoardKey, colorPaletteCycleRef,
  coordinatorBoard, userSettings, toWorld, isUnsortedOpen, latestTransformRef, setToolbarDragSession, authState,
  startToolbarDragPreview, commentToolbarDrop, setDropTargetColumnId, uploadFiles, activeToolbarDragToken,
  allItems, trashIdentity, isTrashOpen, canAccessTrash, trashPanel, prepareEditorNavigationTicket,
  isEditorNavigationCurrent, activeToolbarDropType, updateBoardDropHover, nativeToolbarDragToken,
  toolbarEdgeScroll, activeToolbarDragType, boardDropHoverRef, drawingMode
}: WorkspaceToolbarCreationOptions) {
  type ToolbarCreation = ToolbarCreationSession & { onCreated?: () => void };
  const getDropCreation = useCallback((rawType: string, suppliedData: unknown, captured?: ToolbarCreation): ToolbarCreation | null => {
    const session = toolbarDragStateRef.current;
    return captured ?? (session?.type === rawType ? session.creation as ToolbarCreation : createToolbarSession(rawType, suppliedData));
  }, [toolbarDragStateRef]);

  function getToolbarDestination(current: any) {
    return { locale: current.locale, createdAt: current.createdAt, palette: current.defaultColorPalette,
      items: current.allItems || current.items };
  }

  const createUnsortedItemFromToolbar = useCallback((
    rawType: string, beforeId: any = null, suppliedColorData: any = null,
    { dataOverrides, selectOnCreate, reveal = true, focusEditor = true, creation: captured }: {
      dataOverrides?: Record<string, unknown>; selectOnCreate?: boolean; reveal?: boolean; focusEditor?: boolean; creation?: ToolbarCreation;
    } = {}
  ) => {
    if (!isSupportedUnsortedToolbarDrop(rawType)) return false;

    const source: any = stateRef.current;
    if (!source || source.isReadOnly || isReadOnly || !boardLoaded || !source.boardLoaded
        || source.loadedBoardKey !== source.boardKey) return false;
    const creation = getDropCreation(rawType, suppliedColorData, captured);
    if (!creation) return false;
    clearToolbarDrag();
    const { tool, type } = creation;

    const { actorIdentity, boardKey } = source;
    const id = createId();
    const item = {
      id,
      type,
      section: SECTION_UNSORTED,
      x: 0,
      y: 0,
      data: { ...toolbarDataForDestination(creation, getToolbarDestination(source), dataOverrides), createdAt: Date.now() }
    };

    const added = setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.actorIdentity !== actorIdentity || current.boardKey !== boardKey
          || current.loadedBoardKey !== boardKey || current.isReadOnly || !current.boardLoaded) return previous;
      const unsortedIndexes: any[] = [];
      previous.forEach((candidate: any, index: any) => {
        if (itemSection(candidate) === SECTION_UNSORTED) unsortedIndexes.push(index);
      });
      const beforeIndex = beforeId
        ? previous.findIndex((candidate: any) => candidate.id === beforeId && itemSection(candidate) === SECTION_UNSORTED)
        : -1;
      const insertAt = beforeIndex >= 0
        ? beforeIndex
        : unsortedIndexes.length ? unsortedIndexes[unsortedIndexes.length - 1] + 1 : 0;
      return [...previous.slice(0, insertAt), item, ...previous.slice(insertAt)];
    });
    if (added === false) return false;
    creation.onCreated?.();
    const select = selectOnCreate ?? tool.selectOnCreate;
    setIsUnsortedOpen(true);
    setNestedSelection(null);
    setSelectedItemIds(select ? [id] : []);
    setEditingItemId(select && tool.editOnCreate && focusEditor ? id : null);
    if (reveal) setUnsortedReveal({ boardKey, actor: actorIdentity, id });
    return true;
  }, [boardLoaded, clearToolbarDrag, getDropCreation, isReadOnly, setAllItems, setEditingItemId, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, setUnsortedReveal, stateRef]);

  type UnsortedToolbarColumn = { id: string; slot: ColumnDropSlot; createdAt: number };

  function createUnsortedColumnToolbarItem(rawType: string, target: UnsortedToolbarColumn, suppliedColorData: unknown, captured?: ToolbarCreation) {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current) || !isSupportedUnsortedToolbarDrop(rawType)) return;
    const creation = getDropCreation(rawType, suppliedColorData, captured);
    if (!creation || !canBeColumnCard(creation)) return;
    const destination = current.allItems.find((item: any) => item.id === target.id && isContainerItem(item)
      && itemSection(item) === SECTION_UNSORTED && !item.data?.locked);
    if (!destination) return;
    const data = toolbarDataForDestination(creation, getToolbarDestination(current));
    if (insertToolbarCardIntoColumn(destination, target.slot, creation.type, data, target.createdAt)) creation.onCreated?.();
  }

  const handleUnsortedBoardToolbarDrop = (itemId: any, rawType: any, beforeId: any = null, containerId: any = null,
    suppliedColorData: any = null, columnTarget: UnsortedToolbarColumn | null = null) => {
    const initial: any = stateRef.current;
    const creation = getDropCreation(rawType, suppliedColorData);
    if (!creation) return;
    const scope = captureDropSourceScope(initial);
    const reference = findWorkspaceItem(initial?.allItems, itemId);
    const targetId = getBoardReferenceId(reference);
    clearBoardDropHover();
    const fallback = () => {
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (columnTarget) createUnsortedColumnToolbarItem(rawType, columnTarget, null, creation);
      else createUnsortedItemFromToolbar(rawType, beforeId, null, { creation });
    };
    void (async () => {
      const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType, containerId });
      if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
      if (result === 'ineligible') { fallback(); return; }
      if (result !== 'eligible') return;
      if (await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType, containerId, creation })) creation.onCreated?.();
    })();
  };

  function canPlaceToolbarItem(current: any) {
    return !isReadOnly && boardLoaded && Boolean(current?.boardLoaded)
      && current.loadedBoardKey === current.boardKey && !current.isReadOnly;
  }

  function findToolbarDropColumn(type: string | null, worldX: number, worldY: number) {
    if (!type || !toolRegistry[type] || !canBeColumnCard({ type })) return null;
    return findItemAt(worldX, worldY, (item: any) => isContainerItem(item) && !item.data?.locked);
  }

  function insertToolbarCardIntoColumn(targetColumn: any, slot: ColumnDropSlot, type: string, initialData: Record<string, unknown>, createdAt: number) {
    const tool = toolRegistry[type];
    const section = itemSection(targetColumn);
    const collapsed = columnDisplay.getCollapsed(targetColumn);
    const dropSlot = collapsed ? COLLAPSED_COLUMN_DROP_SLOT : slot;
    const newCard = { id: createId(), type, data: { ...initialData, createdAt } };
    const added = setAllItems((prev: any[]) => {
      const destination = prev.find(item => item.id === targetColumn.id && item.type === 'column'
        && itemSection(item) === section && !item.data?.locked);
      if (!destination) return prev;
      return prev.map(item => item === destination
        ? { ...item, data: { ...item.data, cards: insertAtColumnDropSlot(item.data.cards || [], [newCard], dropSlot) } }
        : item);
    });
    if (!added) return;
    if (section === SECTION_UNSORTED && !dropSlot.prepend) revealUnsortedDrop(newCard.id, targetColumn.id);
    const selectCard = tool.selectOnCreate && !dropSlot.prepend;
    setSelectedItemIds([]);
    setNestedSelection(selectCard ? { columnId: targetColumn.id, cardId: newCard.id } : null);
    setEditingItemId(selectCard && tool.editOnCreate ? newCard.id : null);
    return true;
  }
  type ToolbarViewport = { minX: number; minY: number; maxX: number; maxY: number };

  function getToolbarClickPosition(origin: { x: number; y: number }, width: number, height: number, viewport: ToolbarViewport) {
    const minVisible = 48 / transform.scale;
    const step = canvasSettings.snapToGrid ? gridSize : 16 / transform.scale;
    const axis = (desired: number, size: number, lower: number, upper: number, spacing: number) => {
      const firstGridPoint = Math.ceil(lower / spacing) * spacing;
      const first = canvasSettings.snapToGrid && firstGridPoint <= upper ? firstGridPoint : lower;
      const fitSteps = Math.floor((upper - size - first) / spacing);
      const slots = Math.max(1, Math.floor((upper - Math.min(size, minVisible) - first) / spacing) + 1);
      const start = Math.max(0, Math.min(fitSteps, Math.round((desired - first) / spacing)));
      return { first, fitSteps, slots, start };
    };
    const searchStep = canvasSettings.snapToGrid ? step : 1 / transform.scale;
    const fitHorizontal = axis(origin.x, width, viewport.minX, viewport.maxX, searchStep);
    const fitVertical = axis(origin.y, height, viewport.minY, viewport.maxY, searchStep);

    if (fitHorizontal.fitSteps >= 0 && fitVertical.fitSteps >= 0) {
      function* measuredObstacles() {
        for (const item of items) {
          if (item.x >= viewport.maxX || item.y >= viewport.maxY) continue;
          const { w, h } = getItemSize(item);
          if (item.x + w <= viewport.minX || item.y + h <= viewport.minY) continue;
          yield { x: item.x, y: item.y, width: w, height: h };
        }
      }
      const clearPosition = findClearCanvasPosition(fitHorizontal, fitVertical, searchStep, width, height, measuredObstacles());
      if (clearPosition) return clearPosition;
    }

    const horizontal = axis(origin.x, width, viewport.minX, viewport.maxX, step);
    const vertical = axis(origin.y, height, viewport.minY, viewport.maxY, step);
    const occupied = new Set(items.map((item: any) => `${item.x}:${item.y}`));
    const start = horizontal.start * vertical.slots + vertical.start;
    const total = horizontal.slots * vertical.slots;
    const slotPosition = (slot: number) => ({
      x: horizontal.first + Math.floor(slot / vertical.slots) * step,
      y: vertical.first + (slot % vertical.slots) * step
    });
    for (let offset = 0; offset < Math.min(total, occupied.size + 1); offset += 1) {
      const point = slotPosition((start + offset) % total);
      if (!occupied.has(`${point.x}:${point.y}`)) return point;
    }
    return slotPosition(start);
  }

  function placeDefaultArrow(worldX: any, worldY: any, viewport?: ToolbarViewport) {
    const line = createDefaultLineGeometry({ x: worldX, y: worldY }, 10, snapToGrid);
    const position = viewport ? getToolbarClickPosition(line, line.endPoint.x - line.startPoint.x,
      line.startPoint.y - line.endPoint.y, viewport) : line;
    const { x, y } = position;
    const movePoint = (point: { x: number; y: number }) => ({ x: point.x + (x - line.x), y: point.y + (y - line.y) });
    const arrowId = createId();
    setDrawingMode(null);
    setItems((prev: any) => [...prev, {
      id: arrowId,
      type: 'arrow',
      x,
      y,
      data: {
        startId: null,
        startPoint: movePoint(line.startPoint),
        endId: null,
        endPoint: movePoint(line.endPoint),
        cpOffset: { x: 0, y: 0 }
      }
    }]);
    setSelectedItemIds([arrowId]);
  }
  const placeCanvasToolbarItem = (creation: ToolbarCreation, worldX: number, worldY: number, clientY: number | null,
    createdAt: number, viewport?: ToolbarViewport, hotspot?: { x: number; y: number }) => {
    const current: any = stateRef.current;
    if (!canPlaceToolbarItem(current)) return;
    const { type, tool } = creation;
    const initialData = toolbarDataForDestination(creation, getToolbarDestination(current));
    const { w: itemWidth, h: itemHeight } = getItemSize({ type, data: initialData });

    if (isArrowItem(creation)) {
      placeDefaultArrow(worldX, worldY, viewport);
      return;
    }

    const targetColumn = clientY === null ? null : findToolbarDropColumn(type, worldX, worldY);
    if (targetColumn && clientY !== null) {
      if (insertToolbarCardIntoColumn(targetColumn, getColumnDropSlot(boardRef.current, targetColumn.id, clientY), type, initialData, createdAt)) creation.onCreated?.();
      return;
    }

    const scale = current.transform.scale;
    const anchor = viewport ? { x: itemWidth * scale / 2, y: itemHeight * scale / 2 }
      : hotspot ?? getToolbarDragHotspot(type, itemWidth, itemHeight, scale);
    const origin = { x: worldX - anchor.x / scale, y: worldY - anchor.y / scale };
    const position = viewport ? getToolbarClickPosition(origin, itemWidth, itemHeight, viewport)
      : { x: snapToGrid(origin.x), y: snapToGrid(origin.y) };
    const newItem = { id: createId(), type, ...position, data: { ...initialData, createdAt } };
    if (!setItems((prev: any) => [...prev, newItem])) return;
    creation.onCreated?.();
    setNestedSelection(null);
    setSelectedItemIds(tool.selectOnCreate ? [newItem.id] : []);
    setEditingItemId(tool.selectOnCreate && tool.editOnCreate ? newItem.id : null);
  };

  const startToolbarCreation = (id: string): ToolbarCreation | null => {
    if (!toolbarUsesPalette(id)) return createToolbarSession(id);
    const cycleKey = `${stateRef.current?.actorIdentity || ''}\u0000${coordinatorBoardKey || ''}`;
    if (colorPaletteCycleRef.current.boardKey !== cycleKey) colorPaletteCycleRef.current = { boardKey: cycleKey, index: 0 };
    const palette = getDrawingPalette(coordinatorBoard?.payload?.createdAt, coordinatorBoard?.payload?.defaultColorPalette);
    const hex = palette[colorPaletteCycleRef.current.index % palette.length] || DEFAULT_COLOR_SWATCH_HEX;
    const creation = createToolbarSession(id, null, { hex, display: userSettings.preferredColorDisplay });
    if (!creation) return null;
    let advanced = false;
    return {
      ...creation,
      onCreated: () => {
        if (advanced || colorPaletteCycleRef.current.boardKey !== cycleKey) return;
        advanced = true;
        colorPaletteCycleRef.current.index += 1;
      }
    };
  };

  const createCardFromSidebar = (type: string, createdAt: number) => {
    if (!canPlaceToolbarItem(stateRef.current) || !boardRef.current || toolbarDragStateRef.current) return;
    const bounds = boardRef.current.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const { x, y } = toWorld({ clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 });
    const padding = Math.min(8, bounds.width / 4, bounds.height / 4);
    const start = toWorld({ clientX: bounds.left + padding, clientY: bounds.top + padding });
    const end = toWorld({ clientX: bounds.right - padding, clientY: bounds.bottom - padding });
    const viewport = { minX: start.x, minY: start.y, maxX: end.x, maxY: end.y };
    const creation = startToolbarCreation(type);
    if (!creation) return;
    if (isUnsortedOpen) setIsUnsortedOpen(false);
    placeCanvasToolbarItem(creation, x, y, null, createdAt, viewport);
  };

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e: any, type: any) => {
    if (!canPlaceToolbarItem(stateRef.current)) {
      e.preventDefault();
      return;
    }
    boardReferenceToolbarDrop.clearPermissionCache();
    clearBoardDropHover();
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const sourceBoardKey = coordinatorBoardKey;
    const creation = startToolbarCreation(type);
    if (!creation) {
      e.preventDefault();
      return;
    }
    const { dragData, previewSize } = creation;
    if (dragData) e.dataTransfer.setData(COLOR_SWATCH_DRAG_MIME, JSON.stringify(dragData));
    const scale = latestTransformRef.current.scale;
    const { w, h } = getItemSize(creation);
    const { width, height } = previewSize ?? { width: w, height: h };
    const hotspot = getToolbarDragHotspot(creation.type, width, height, scale);
    setToolbarDragSession({
      type, boardKey: sourceBoardKey, sourceBoardKey, token: createId(), actorIdentity: stateRef.current?.actorIdentity,
      authUserId: authState?.userId || null, hasNavigated: false, creation, hotspot
    });
    startToolbarDragPreview({ event: e.nativeEvent, type, fallbackType: creation.type, scale, hotspot, creationData: dragData });
  };
  const handleToolbarDragEnd = () => {
    commentToolbarDrop.clear();
    clearToolbarDrag();
    clearBoardDropHover();
    boardReferenceToolbarDrop.clearPermissionCache();
  };

  const handleDrop = (e: any) => {
    e.preventDefault();
    setDropTargetColumnId(null);
    clearBoardDropHover();

    if (Array.from(e.dataTransfer.types || []).includes(TRASH_DRAG_TYPE)) {
      void handleTrashRestoreDrop(e, SECTION_CANVAS);
      return;
    }

    if (e.dataTransfer.files?.length) {
      if (isReadOnly || !boardLoaded) return;
      const { x: worldX, y: worldY } = toWorld(e);
      uploadFiles(e.dataTransfer.files, { section: SECTION_CANVAS, x: worldX, y: worldY });
      return;
    }

    const dragType = e.dataTransfer.getData('application/board-item');
    if (!dragType) return;
    if (toolbarAcceptsCommentDrop(dragType) && commentToolbarDrop.drop(e, activeToolbarDragToken)) return;
    commentToolbarDrop.clear();
    const session = toolbarDragStateRef.current;
    const hotspot = session?.type === dragType ? session.hotspot : undefined;
    const creation = getDropCreation(dragType, readToolbarDragData(e.nativeEvent));
    if (!creation) return;
    const { x: worldX, y: worldY } = toWorld(e);
    const createdAt = performance.timeOrigin + e.timeStamp;
    const { clientY } = e;
    const targetReference = getBoardReferenceDropTarget(allItems, e.target, e.clientY);
    if (targetReference) {
      const { itemId, containerId } = targetReference;
      const targetId = getBoardReferenceId(targetReference.item);
      const scope = captureDropSourceScope(stateRef.current);
      const fallback = () => {
        if (isDropSourceScopeCurrent(stateRef.current, scope)) placeCanvasToolbarItem(creation, worldX, worldY, clientY, createdAt, undefined, hotspot);
      };
      void (async () => {
        const result = await boardReferenceToolbarDrop.prepareDrop({ itemId, boardId: targetId, rawType: dragType, containerId });
        if (!isDropSourceScopeCurrent(stateRef.current, scope)) return;
        if (result === 'ineligible') { fallback(); return; }
        if (result !== 'eligible') return;
        if (await boardReferenceToolbarDrop.createOnBoard({ itemId, boardId: targetId, rawType: dragType, containerId, creation })) creation.onCreated?.();
      })();
      return;
    }
    placeCanvasToolbarItem(creation, worldX, worldY, clientY, createdAt, undefined, hotspot);
  };

  const handleTrashRestoreDrop = async (event: any, section: any) => {
    event.preventDefault();
    event.stopPropagation();
    const gesture = takeTrashDragGesture(event.dataTransfer.getData(TRASH_DRAG_TYPE));
    if (!gesture || !isTrashDragSessionActive(gesture.sessionToken)) return false;
    const initial: any = stateRef.current;
    const matchesScope = (current: any) => Boolean(current
      && current.actorIdentity === gesture.actorIdentity
      && current.boardKey === gesture.targetBoardKey
      && current.stableBoardId === gesture.targetStableBoardId
      && current.namespace === gesture.targetNamespace
      && current.boardLoaded && current.loadedBoardKey === current.boardKey
      && !current.isReadOnly
      && isTrashDragSessionActive(gesture.sessionToken)
      && gesture.scopeKey === trashIdentity
      && isTrashOpen && canAccessTrash);
    if (!matchesScope(initial)) return false;
    const initialEntry: any = trashPanel.entries.find((entry: any) => entry?.id === gesture.entryId && entry.canDragRestore === true);
    if (!initialEntry || isArrowItem(initialEntry.item) || typeof trashPanel.onRestoreAt !== 'function') return false;

    const pointerWorld = toWorld(event);
    const scale = Math.max(0.01, initial.transform?.scale || 1);
    const dropX = initial.snapToGrid(pointerWorld.x - gesture.grabOffsetX / scale);
    const dropY = initial.snapToGrid(pointerWorld.y - gesture.grabOffsetY / scale);
    let target: any = { boardId: initial.stableBoardId, namespace: initial.namespace, section, x: dropX, y: dropY };
    if (section === SECTION_CANVAS && canBeColumnCard(initialEntry.item)) {
      const column = findItemAt(pointerWorld.x, pointerWorld.y, (item: any) => item.type === 'column');
      if (column) target = {
        ...target,
        containerId: column.id,
        position: Array.isArray(column.data?.cards) ? column.data.cards.length : 0
      };
    }

    const ticket = await prepareEditorNavigationTicket();
    if (!ticket || !isEditorNavigationCurrent(ticket) || !matchesScope(stateRef.current)) return false;
    const selectedEntry: any = trashPanel.entries.find((entry: any) => entry?.id === gesture.entryId && entry.canDragRestore === true);
    if (!selectedEntry || isArrowItem(selectedEntry.item)) return false;
    return trashPanel.onRestoreAt(selectedEntry.id, target);
  };

  const handleTrashRestoreDragOver = (event: any) => {
    if (!Array.from(event.dataTransfer.types || []).includes(TRASH_DRAG_TYPE) || isReadOnly || !boardLoaded) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTargetColumnId(null);
    return true;
  };

  const updateCanvasToolbarHover = (event: { clientX: number; clientY: number; target: EventTarget | null }) => {
    const current = stateRef.current;
    const session = toolbarDragStateRef.current;
    if (!session || session.token !== activeToolbarDragToken || !canPlaceToolbarItem(current)) return;
    if (session.creation?.attachComment && commentToolbarDrop.hover(event, session.token)) {
      setDropTargetColumnId(null);
      clearBoardDropHover();
      return;
    }
    if (!session.creation?.attachComment) commentToolbarDrop.clear();

    const { x, y } = toWorld(event);
    const hoverColumn = findToolbarDropColumn(activeToolbarDropType, x, y);
    const hoverBoardReference = getBoardReferenceDropTarget(current.allItems, event.target, event.clientY);
    if (hoverBoardReference) {
      setDropTargetColumnId(null);
      const { itemId, containerId } = hoverBoardReference;
      const columnIndex = containerId && hoverColumn?.id === containerId
        ? getColumnDropSlot(boardRef.current, containerId, event.clientY).index
        : null;
      updateBoardDropHover(itemId, session.type, session.token, containerId, columnIndex);
      return;
    }
    clearBoardDropHover();
    setDropTargetColumnId(hoverColumn?.id ?? null,
      hoverColumn ? getColumnDropSlot(boardRef.current, hoverColumn.id, event.clientY).index : null);
  };

  const handleCanvasDragOver = (event: any) => {
    const types = Array.from(event.dataTransfer.types || []);
    const hasToolbarItem = !types.includes('Files') && !types.includes(TRASH_DRAG_TYPE)
      && types.includes('application/board-item') && nativeToolbarDragToken
      && canPlaceToolbarItem(stateRef.current);
    if (hasToolbarItem) {
      event.preventDefault();
      toolbarEdgeScroll.update(event.currentTarget, event, updateCanvasToolbarHover);
      if (activeToolbarDragType) {
        updateCanvasToolbarHover(event);
        return;
      }
    } else {
      toolbarEdgeScroll.stop(event.currentTarget);
      if (handleTrashRestoreDragOver(event)) { commentToolbarDrop.clear(); return; }
      if (types.includes('Files')) event.dataTransfer.dropEffect = 'copy';
    }
    event.preventDefault();
    commentToolbarDrop.clear();
    clearBoardDropHover();
    setDropTargetColumnId(null);
  };

  const handleCanvasDragLeave = (event: any) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node) {
      if (event.currentTarget.contains(nextTarget)) return;
      toolbarEdgeScroll.stop(event.currentTarget);
      const nextTargetReference = getBoardReferenceDropTarget(stateRef.current?.allItems, nextTarget, event.clientY);
      if (nextTargetReference && boardDropHoverRef.current.itemId === nextTargetReference.itemId
          && boardDropHoverRef.current.containerId === nextTargetReference.containerId) {
        setDropTargetColumnId(null);
        return;
      }
    } else {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX >= bounds.left && event.clientX < bounds.right
          && event.clientY >= bounds.top && event.clientY < bounds.bottom) return;
    }
    toolbarEdgeScroll.stop(event.currentTarget);
    setDropTargetColumnId(null);
    commentToolbarDrop.clear();
    clearBoardDropHover();
  };

  const handleDoubleClick = (e: any) => {
    if (userSettings.doubleClickNotes === false) return;
    if (drawingMode) return;
    if (e.button !== 0) return;

    const { x: worldX, y: worldY } = toWorld(e);

    const noteTool = toolRegistry['note'];
    if (!noteTool) return;
    if (!canPlaceToolbarItem(stateRef.current) || findItemAt(worldX, worldY, (item: any) => !isArrowItem(item))) return;
    const initialData = noteTool.getInitialData();

    const newNoteId = createId();
    const newNote = {
      id: newNoteId,
      type: 'note',
      x: snapToGrid(worldX),
      y: snapToGrid(worldY),
      data: { ...initialData, createdAt: performance.timeOrigin + e.timeStamp }
    };

    if (!setItems((prev: any) => [...prev, newNote])) return;
    setNestedSelection(null);
    setSelectedItemIds([newNoteId]);
    setEditingItemId(noteTool.editOnCreate ? newNoteId : null);
  };

  return {
    createUnsortedItemFromToolbar, handleDragStart, handleToolbarDragEnd, createCardFromSidebar,
    handleCanvasDragOver, handleCanvasDragLeave, handleDrop, handleDoubleClick, handleTrashRestoreDrop,
    createUnsortedColumnToolbarItem, handleUnsortedBoardToolbarDrop
  };
}
