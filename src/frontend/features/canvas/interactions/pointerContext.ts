import { createDragEdgeScroll } from './dragEdgeScroll';
import { SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { type InteractionBounds } from './geometry';
import { type SelectionTarget } from '../../boards/nestedSelection';
import type { RefObject, Dispatch, SetStateAction } from 'react';
import { type BoundsCache } from './pointerGeometry';

export const SAVE_GESTURES = new Set<any>(['drag', 'drag_pickup', 'card_pickup', 'resize', 'linking', 'curve_arrow', 'anchor_arrow', 'move_arrow', 'drawing']);

export function getUnsortedSlots(items: any[], ids: ReadonlySet<string>) {
  return items.filter(item => itemSection(item) === SECTION_UNSORTED && item.type !== 'arrow')
    .map((item, index) => ({ item, index })).filter(({ item }) => ids.has(item.id));
}

export const getDragVisualInput = (drag: any) => ({
  origins: drag.origins ??= new Map(drag.items.map((item: any) => [
    item.id, `${drag.startWorld.x - item.startX}px ${drag.startWorld.y - item.startY}px`
  ])),
  unsortedSlots: drag.unsortedSlots,
  pointerType: drag.pointerType,
  originClientX: drag.originClientX,
  originClientY: drag.originClientY,
  originCameraX: drag.originCameraX,
  originCameraY: drag.originCameraY,
  pointerClientX: drag.pointerClientX,
  pointerClientY: drag.pointerClientY
});

export const hasConnectedArrows = (items: any[], ids: ReadonlySet<string>) => items.some(item =>
  item.type === 'arrow' && (
    ids.has(item.data?.startId) || ids.has(item.data?.endId)
    || ids.has(item.data?.startContainerId) || ids.has(item.data?.endContainerId)
  )
);

export const hasCurrentInteractionScope = (latestState: any, interaction: any, requireEdit = true) => {
  const state = latestState.stateRef?.current;
  if (!state) return true;
  return state.boardKey === interaction.boardKey
    && state.loadedBoardKey === interaction.boardKey
    && state.actorIdentity === interaction.actorKey
    && state.boardLoaded
    && (!requireEdit || !state.isReadOnly);
};

export const resolveDraggedItems = (itemById: ReadonlyMap<string, any>, activeDrag: any): any[] => (
  (activeDrag.items || [])
    .map(({ id }: any) => itemById.get(id) ?? activeDrag.itemSnapshotsById?.get(id))
    .filter(Boolean)
);

export const canBeginInteraction = (type: any, current: any) => {
  if (type === 'pan') return Boolean(current.canNavigate);
  if (!current.canInteract) return false;
  return !current.stateRef?.current || hasCurrentInteractionScope(current, {
    boardKey: current.boardKey,
    actorKey: current.actorKey
  });
};

export const buildRollbackInteraction = (type: any, details: Record<string, any>, rollbackDetails: Record<string, any>, allItems: any) => {
  const fallbackIds = details.mixedTargets?.map((target: SelectionTarget) => target.cardId)
    ?? details.columnCardIds ?? (details.rollbackDraggedItemId ? [details.rollbackDraggedItemId] : []);
  return {
    ...rollbackDetails,
    type: type === 'drag_pickup' || type === 'card_pickup' ? 'drag' : type,
    items: details.items || fallbackIds.map((id: any) => ({ id })),
    cancelDraggedIds: details.items?.map((item: any) => item.id) || fallbackIds,
    itemsBefore: allItems
  };
};

export const finiteOrZero = (value: any) => Number.isFinite(value) ? value : 0;

export const getVisualDragOrigin = (type: any, details: Record<string, any>, transform: any) => {
  if (type !== 'drag_pickup' && type !== 'card_pickup') return {};
  const startTransform = transform || {};
  return {
    pointerType: details.pointerType || 'mouse',
    originClientX: details.startX,
    originClientY: details.startY,
    originCameraX: finiteOrZero(startTransform.x),
    originCameraY: finiteOrZero(startTransform.y),
    pointerClientX: details.startX,
    pointerClientY: details.startY
  };
};

export const captureInteractionSnapshot = (current: any) => ({
  itemsBefore: current.items,
  allItemsBefore: current.allItems,
  selectedBefore: current.selectedItemIds,
  nestedSelectionBefore: current.nestedSelection,
  drawingBefore: current.drawingMode,
  transformBefore: current.transform,
  boardIdentity: current.boardIdentity,
  boardKey: current.boardKey,
  actorKey: current.actorKey
});

interface PointerSample {
  clientX: number;
  clientY: number;
  pointerId?: number;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

type UpdateItems = (update: (items: any[]) => any[]) => unknown;
type Camera = { x: number; y: number; scale: number };

// Each gesture receives only the fields it needs. Mutable refs stay owned by the canvas hook.
export interface PointerContext {
  boardRef: RefObject<HTMLElement>;
  latest: RefObject<any>;
  boundsCacheRef: RefObject<BoundsCache | null>;
  dragStateRef: RefObject<any>;
  items: any[];
  setItems: UpdateItems;
  transform: Camera;
  interfaceScale: number;
  resizeModifierRevision: number;
  touchScrollCooldownUntilRef: RefObject<number>;
  touchCandidateRef: RefObject<Record<string, any> | null>;
  rafRef: RefObject<number>;
  pendingMoveRef: RefObject<PointerSample | null>;
  cancelLiveDrawingStroke: () => void;
  finishInteraction: (activeDrag: any) => void;
  setCursorMode: (mode: string) => void;
  onDragEnd: (() => void) | undefined;
  handlePointerCancelRef: RefObject<any>;
  handlePointerMoveRef: RefObject<any>;
  setResizeModifierRevision: Dispatch<SetStateAction<number>>;
  spacePressedRef: RefObject<boolean>;
  todoDropIndicatorRef: RefObject<{ row: Element; position: "before" | "after"; } | null>;
  clearTodoDropIndicator: () => void;
  toWorld: (e: any) => { x: number; y: number; };
  liveDrawingStrokeRef: RefObject<any>;
  livePointsRef: RefObject<any[]>;
  liveStrokeRef: RefObject<SVGPathElement | null>;
  beginInteraction: (type: any, details?: Record<string, any>) => void;
  setSelectedItemIds: (ids: string[]) => void;
  setEditingItemId: (id: string | null) => void;
  closeContextMenu: () => void;
  setNestedSelection: any;
  setSelectionBox: (bounds: InteractionBounds | null) => void;
  spacePanPointerIdsRef: RefObject<Set<any>>;
  suppressSpaceDoubleClickUntilRef: RefObject<number>;
  activeDrag: any;
  move: PointerSample;
  worldX: number;
  worldY: number;
  commentScopeChangeBlock: (scopes: any) => "active-editor" | "draft" | null;
  notifyTaskMoveBlocked: (reason: any) => void;
  setAllItems: UpdateItems;
  setDraggedColumnCard: any;
  getItemSize: (item: any) => { w: number; h: number; };
  setDragVisualInput: any;
  setDraggedIds: (ids: Set<string>) => void;
  setDraggedTodoTask: any;
  queryBounds: (bounds: InteractionBounds) => any[];
  setMarqueeHits: (hits: Set<string> | null) => void;
  processPointerMoveRef: RefObject<any>;
  liveLinkRef: RefObject<SVGPathElement | null>;
  dxWorld: number;
  dyWorld: number;
  setIsDraggingOverTrash: (over: boolean) => void;
  setIsDraggingOverUnsorted: (over: boolean) => void;
  setUnsortedItemDropPreview: any;
  findItemAt: (worldX: number, worldY: number, predicate: (item: any) => boolean) => any;
  findNestedTodoAt: (column: any, pointer: { clientX: number; clientY: number; }) => any;
  setDropTargetColumnId: (id: string | null, index?: number | null) => void;
  showTodoDropIndicator: (todoId: string | null, clientY: number) => void;
  columnResizeWidth: number;
  gridSize: number;
  snapToGrid: (value: number) => number;
  setTransform: any;
  canInteract: boolean;
  panByDragEdge: ((dx: number, dy: number) => boolean) | undefined;
  boardIdentity: unknown;
  dragEdgeScrollRef: RefObject<ReturnType<typeof createDragEdgeScroll> | null>;
  clearTouchCandidate: (pointerId?: any) => any;
  drawingToolbarHiddenRef: RefObject<boolean>;
  setDrawingToolbarHidden: Dispatch<SetStateAction<boolean>>;
  processPointerMove: (move: any) => void;
  setSelectionTargets: (targets: SelectionTarget[]) => void;
  e: PointerSample;
  isPointerOverElement: (elementId: any, e: any) => boolean;
  deleteItems: (ids: string[]) => void;
  takeDragForTransfer: (activeDrag: any) => any;
  resetDragUi: (activeDrag: any) => void;
  moveItemsToUnsorted: (ids: string[], beforeId: string | null | undefined, mixed: boolean, positioned: boolean) => unknown;
  revealUnsortedDrop: (id: string, columnId: string) => void;
  setDrawingMode: any;
  handlePointerUp: (e: any) => void;
  clearLiveDrawingStroke: () => void;
  boardKey: unknown;
  actorKey: unknown;
  handlePointerCancel: (event?: any) => void;
  canNavigate: boolean;
  handlePointerMove: (e: any) => void;
  isUnsortedOpen: boolean;
}
