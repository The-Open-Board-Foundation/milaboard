import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { clientToWorld, getColumnDropSlot } from '../canvas/interactions/geometry';
import { createDragEdgeScroll } from '../canvas/interactions/dragEdgeScroll';
import { resolveOverviewPointerTarget } from '../canvas/overviewPointerTargets';
import { sourceCanSave } from './useBoardReferenceToolbarDrop';
import { getBoardDropHit } from './boardDropHit';
import { canvasDropPositions } from './crossBoardDropPositions';
import { getUnsortedColumnIdAt, getUnsortedDropPosition } from '../unsorted/dropPosition';
import { getBoardReferenceDropTarget } from './boardReferenceDropTarget';
import { pushWorkspaceHistoryEntry } from '../../lib/workspaceHistory';
import { getBoardPathForId, getSharedBoardPath } from '../../lib/routes';
import type { MoveItemEntry, MoveToBoardRequest } from './useMoveToBoard';

/** A drag that left its source board. Fields are mutated in place by pointer events. */
export interface CrossBoardDragSession {
  sourceBoardKey: string;
  sourceBoardId: string;
  actorIdentity: string | null | undefined;
  items: any[];
  moveRequests: MoveItemEntry[];
  anchorId?: string;
  offsets?: Record<string, { dx: number; dy: number }>;
  itemSizes?: Record<string, { w: number; h: number }>;
  pointerId?: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  targetBoardId: string;
  departingBoardKey: string;
  childCounts: Record<string, number>;
  attachments: Record<string, any>;
  /** Dropped and waiting for the move to settle. No pointer listeners run in this state. */
  landing?: boolean;
}

/** Session state, hidden-item filtering, and the drop landing phase. */
export function useCrossBoardDrag(stableBoardId: string) {
  const [drag, setDrag] = useState<CrossBoardDragSession | null>(null);
  const dragRef = useRef<CrossBoardDragSession | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const start = useCallback((session: CrossBoardDragSession) => {
    dragRef.current = session;
    setDrag(session);
  }, []);

  /** Ends the active session. With pending work, the ghost stays at the drop point until the work settles. */
  const end = useCallback((session: CrossBoardDragSession, work?: Promise<unknown> | null) => {
    if (dragRef.current === session) dragRef.current = null;
    if (!work) {
      setDrag(previous => (previous === session ? null : previous));
      return;
    }
    const landing: CrossBoardDragSession = { ...session, landing: true };
    setDrag(previous => (previous === session ? landing : previous));
    void work.catch(() => undefined).finally(() => {
      setDrag(previous => (previous === landing ? null : previous));
    });
  }, []);

  const hiddenIds = useMemo(() => {
    if (!drag || drag.sourceBoardId !== stableBoardId) return null;
    return new Set<string>(drag.moveRequests.map(entry => entry.itemId));
  }, [drag, stableBoardId]);

  const filterHidden = useCallback((list: any[]) => {
    if (!hiddenIds) return list;
    return list
      .filter((candidate: any) => !hiddenIds.has(candidate.id))
      .map((candidate: any) => {
        if (candidate.type !== 'column' || !Array.isArray(candidate.data?.cards)) return candidate;
        if (!candidate.data.cards.some((card: any) => hiddenIds.has(card.id))) return candidate;
        return {
          ...candidate,
          data: { ...candidate.data, cards: candidate.data.cards.filter((card: any) => !hiddenIds.has(card.id)) }
        };
      });
  }, [hiddenIds]);

  return { drag, dragRef, overlayRef, start, end, filterHidden };
}

export type CrossBoardDrag = ReturnType<typeof useCrossBoardDrag>;

interface DwellEnterOptions {
  crossBoard: CrossBoardDrag;
  stateRef: MutableRefObject<any>;
  finishDragForBoardTransferRef: MutableRefObject<any>;
  prepareBoardNavigation: (boardId: string) => Promise<any>;
  dismissFilePreviewForNavigation: () => void;
  lastBoardPathRef: MutableRefObject<string | null>;
  setRefreshMessage: (message: string) => void;
  recordCommittedLocation: () => void;
  setSharedBoardMode: (shared: boolean) => void;
  setIsSettingsOpen: (open: boolean) => void;
  setCurrentBoardId: (boardId: string) => void;
}

/** Starts or continues a cross-board session when a drag dwells on a board target, then opens that board. */
function createDragSession(source: any, transfer: any, targetBoardId: string, clientX: number, clientY: number) {
  return {
    sourceBoardKey: source.boardKey,
    sourceBoardId: source.stableBoardId,
    actorIdentity: source.actorIdentity,
    items: transfer.items,
    moveRequests: transfer.moveRequests,
    anchorId: transfer.anchorId,
    offsets: transfer.offsets,
    itemSizes: transfer.itemSizes,
    pointerId: transfer.pointerId,
    pointerType: transfer.pointerType || 'mouse',
    clientX,
    clientY,
    targetBoardId,
    departingBoardKey: source.boardKey,
    childCounts: source.childCounts || {},
    attachments: source.attachments || {}
  };
}

function resolveDwellTarget(source: any, target: any, accessRole: any) {
  const targetIsShared = accessRole ? accessRole !== 'owner' : source.boardKey?.startsWith('shared:');
  // The home board opens under the 'home' id so the coordinator keeps one entry for it.
  const targetIsHome = !targetIsShared && Boolean(source.homeBoardId) && target.boardId === source.homeBoardId;
  const title = target.title || source.breadcrumbs.find((crumb: any) => crumb.id === target.boardId)?.title || 'Board';
  const nextPath = targetIsShared
    ? getSharedBoardPath(target.boardId)
    : targetIsHome
      ? getBoardPathForId('home', undefined, source.homeBoardId)
      : getBoardPathForId(target.boardId, title, source.homeBoardId);
  return { targetIsShared, targetIsHome, nextPath };
}

export function useCrossBoardDwellEnter({
  crossBoard,
  stateRef,
  finishDragForBoardTransferRef,
  prepareBoardNavigation,
  dismissFilePreviewForNavigation,
  lastBoardPathRef,
  setRefreshMessage,
  recordCommittedLocation,
  setSharedBoardMode,
  setIsSettingsOpen,
  setCurrentBoardId
}: DwellEnterOptions) {
  const { dragRef, start } = crossBoard;
  return useCallback(async ({ drag, target, accessRole, clientX, clientY, isTargetCurrent }: any) => {
    const source: any = stateRef.current;
    if (!sourceCanSave(source) || !target?.boardId || source.stableBoardId === target.boardId) return;

    const existingSession = dragRef.current;
    if (existingSession && existingSession !== drag) return;
    const preparedNav = await prepareBoardNavigation(target.boardId);
    if (!preparedNav || !sourceCanSave(preparedNav) || preparedNav.boardKey !== source.boardKey
        || preparedNav.actorIdentity !== source.actorIdentity || dragRef.current !== existingSession
        || document.hidden || !isTargetCurrent()) return;

    if (existingSession) {
      existingSession.targetBoardId = target.boardId;
      existingSession.departingBoardKey = source.boardKey;
    } else {
      const x = drag.pointerClientX ?? clientX;
      const y = drag.pointerClientY ?? clientY;
      const transfer = finishDragForBoardTransferRef.current?.(x, y, drag);
      if (!transfer?.moveRequests?.length) return;
      start(createDragSession(source, transfer, target.boardId, x, y));
    }

    const { targetIsShared, targetIsHome, nextPath } = resolveDwellTarget(source, target, accessRole);

    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSharedBoardMode(targetIsShared);
    setIsSettingsOpen(false);
    setCurrentBoardId(targetIsHome ? 'home' : target.boardId);
  }, [dismissFilePreviewForNavigation, dragRef, finishDragForBoardTransferRef, lastBoardPathRef, prepareBoardNavigation,
    recordCommittedLocation, setCurrentBoardId, setIsSettingsOpen, setRefreshMessage, setSharedBoardMode, start, stateRef]);
}

interface ListenerOptions {
  crossBoard: CrossBoardDrag;
  boardKey: string;
  stateRef: MutableRefObject<any>;
  clearBoardItemDrop: () => void;
  hoverBoardItemDrop: (drag: any, items: any[], clientX: number, clientY: number) => any;
  dropBoardItemDrop: (drag: any, items: any[], clientX: number, clientY: number) => any;
  panByDragEdge: (dx: number, dy: number) => boolean;
  moveToBoard: (request: MoveToBoardRequest) => Promise<unknown>;
  setIsDraggingOverUnsorted: Dispatch<SetStateAction<boolean>>;
  setUnsortedItemDropPreview: (preview: any) => void;
  setDropTargetColumnId: (id: string | null, index?: number | null) => void;
}

type DropRequest = Omit<MoveToBoardRequest, 'sourceBoardId' | 'sourceBoardKey' | 'items'>;
type DropPoint = Pick<PointerEvent, 'clientX' | 'clientY'>;

/** Window pointer and key listeners for an active cross-board session. */
export function useCrossBoardDragListeners({
  crossBoard,
  boardKey,
  stateRef,
  clearBoardItemDrop,
  hoverBoardItemDrop,
  dropBoardItemDrop,
  panByDragEdge,
  moveToBoard,
  setIsDraggingOverUnsorted,
  setUnsortedItemDropPreview,
  setDropTargetColumnId
}: ListenerOptions) {
  const { drag, dragRef, overlayRef, end } = crossBoard;

  useLayoutEffect(() => {
    const session = drag;
    if (!session || session.landing) return undefined;

    let moveFrame = 0;
    let pendingMove: DropPoint | null = null;
    let overUnsorted: boolean | undefined;
    const sourceIds = new Set(session.moveRequests.map(entry => entry.itemId));

    const cancelPendingMove = () => {
      if (moveFrame) cancelAnimationFrame(moveFrame);
      moveFrame = 0;
      pendingMove = null;
    };

    const clearDropFeedback = () => {
      clearBoardItemDrop();
      overUnsorted = undefined;
      setIsDraggingOverUnsorted(false);
      setUnsortedItemDropPreview(null);
      setDropTargetColumnId(null);
    };

    const matchesPointer = (event: PointerEvent) => event.pointerType === session.pointerType
      && (session.pointerId === undefined || event.pointerId === session.pointerId);

    const resolveDrop = (event: DropPoint, commit: boolean): DropRequest | null => {
      const current = stateRef.current;
      if (document.hidden || !sourceCanSave(current) || current.actorIdentity !== session.actorIdentity) {
        clearBoardItemDrop();
        return null;
      }

      const { clientX, clientY } = event;
      const hit = getBoardDropHit(clientX, clientY);
      if (!hit) {
        clearBoardItemDrop();
        return null;
      }
      const onDestination = current.stableBoardId === session.targetBoardId;
      if (!onDestination && (!commit || current.boardKey !== session.departingBoardKey)) {
        clearBoardItemDrop();
        return null;
      }
      const boardTarget = commit
        ? dropBoardItemDrop(session, session.items, clientX, clientY)
        : hoverBoardItemDrop(session, session.items, clientX, clientY);
      if (boardTarget && (onDestination || boardTarget.boardId === session.targetBoardId)) {
        return { boardId: boardTarget.boardId, section: SECTION_UNSORTED };
      }
      if (!onDestination) return null;

      const board = current.boardRef?.current;
      const panel = hit.closest<HTMLElement>('#unsorted-dropzone');
      if (!panel && !board?.contains(hit)) return null;

      const target = resolveOverviewPointerTarget(hit, clientX, clientY);
      if (target.closest('[data-board-item-id], [data-unsorted-item-id]')
          && getBoardReferenceDropTarget(current.allItems, target, clientY)) return null;
      const columnId = panel ? getUnsortedColumnIdAt(panel, clientX, clientY)
        : target.closest('[data-column-render-id]')?.getAttribute('data-column-render-id');
      if (columnId && session.items.every(canBeColumnCard)) {
        const section = panel ? SECTION_UNSORTED : SECTION_CANVAS;
        const column = current.allItems?.find((item: any) => item.id === columnId
          && item.type === 'column' && itemSection(item) === section);
        if (!column || column.data?.locked) return null;
        return { boardId: current.stableBoardId, targetColumnId: columnId,
          columnDropSlot: getColumnDropSlot(panel ?? board, columnId, clientY, sourceIds) };
      }
      if (panel) {
        const insertion = getUnsortedDropPosition(panel, clientY, sourceIds);
        if (!commit) setUnsortedItemDropPreview(insertion);
        return { boardId: current.stableBoardId, section: SECTION_UNSORTED,
          ...(insertion ? { unsortedBeforeId: insertion.beforeId } : {}) };
      }

      const world = clientToWorld(event, board.getBoundingClientRect(), current.transform);
      return { boardId: current.stableBoardId, section: SECTION_CANVAS, canvasPositions: canvasDropPositions(session, current, world) };
    };

    const onUp = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (!matchesPointer(event)) return;
      edgeScroll.stop();
      cancelPendingMove();
      const request = resolveDrop(event, true);
      clearDropFeedback();

      session.clientX = event.clientX;
      session.clientY = event.clientY;
      const base = { sourceBoardId: session.sourceBoardId, sourceBoardKey: session.sourceBoardKey, items: session.moveRequests };
      end(session, request ? moveToBoard({ ...base, ...request }) : null);
    };

    const processMove = (event: DropPoint) => {
      if (dragRef.current !== session) return;
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
      }

      const target = resolveDrop(event, false);
      const nextOverUnsorted = target?.section === SECTION_UNSORTED
        && target.boardId === session.targetBoardId;
      if (overUnsorted !== nextOverUnsorted) {
        overUnsorted = nextOverUnsorted;
        setIsDraggingOverUnsorted(overUnsorted);
      }
      if (!nextOverUnsorted) setUnsortedItemDropPreview(null);
      setDropTargetColumnId(target?.targetColumnId ?? null, target?.columnDropSlot?.index ?? null);
    };

    const onMove = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (!matchesPointer(event)) return;
      // A release outside the window can leave no pointerup in this document.
      if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
        cancel();
        return;
      }
      session.clientX = event.clientX;
      session.clientY = event.clientY;
      edgeScroll.update(event);
      queueMove(event);
    };

    const queueMove = (point: DropPoint) => {
      pendingMove = point;
      if (moveFrame) return;
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        const move = pendingMove;
        pendingMove = null;
        if (move) processMove(move);
      });
    };

    const edgeScroll = createDragEdgeScroll({
      getCanvas: () => stateRef.current?.boardRef?.current ?? null,
      isActive: () => {
        const current = stateRef.current;
        return dragRef.current === session && sourceCanSave(current)
          && current.boardKey === boardKey && current.actorIdentity === session.actorIdentity
          && current.stableBoardId === session.targetBoardId;
      },
      panBy: panByDragEdge,
      onScroll: queueMove
    });

    const cancel = () => {
      if (dragRef.current !== session) return;
      edgeScroll.stop();
      cancelPendingMove();
      clearDropFeedback();
      end(session);
    };

    const onCancel = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (!matchesPointer(event)) return;
      cancel();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dragRef.current === session) {
        event.preventDefault();
        cancel();
      }
    };

    const onVisibilityChange = () => { if (document.hidden) cancel(); };
    const onScroll = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('#unsorted-dropzone')
          && getBoardDropHit(session.clientX, session.clientY)?.closest('#unsorted-dropzone')) queueMove(session);
    };
    const onLeave = (event: PointerEvent) => {
      if (!matchesPointer(event) || event.relatedTarget || getBoardDropHit(event.clientX, event.clientY)) return;
      edgeScroll.stop();
      cancelPendingMove();
      clearDropFeedback();
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerout', onLeave, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      edgeScroll.stop();
      cancelPendingMove();
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerout', onLeave, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [boardKey, clearBoardItemDrop, drag, dragRef, dropBoardItemDrop, end, hoverBoardItemDrop, moveToBoard,
    overlayRef, panByDragEdge, setDropTargetColumnId, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, stateRef]);
}
