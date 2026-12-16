import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { clientToWorld, findTopItemAt, getColumnDropSlot } from '../canvas/interactions/geometry';
import { isPointerOverElement } from '../canvas/interactions/dropZones';
import { getUnsortedColumnIdAt } from '../unsorted/dropPosition';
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
  offsets?: Record<string, { dx: number; dy: number }>;
  itemSizes?: Record<string, { w: number; h: number }>;
  pointerId?: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  pendingTargetBoardId: string | null;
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
    offsets: transfer.offsets,
    itemSizes: transfer.itemSizes,
    pointerId: transfer.pointerId,
    pointerType: transfer.pointerType || 'mouse',
    clientX,
    clientY,
    pendingTargetBoardId: targetBoardId,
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

function canvasDropPositions(session: any, current: any, world: { x: number; y: number }) {
  const grid = current.gridSize || 10;
  const canvasPositions: Record<string, { x: number; y: number }> = {};
  for (const item of session.items) {
    const offset = session.offsets?.[item.id];
    const size = session.itemSizes?.[item.id];
    const rawX = world.x - (Number.isFinite(offset?.dx) ? offset!.dx : (size?.w || 0) / 2);
    const rawY = world.y - (Number.isFinite(offset?.dy) ? offset!.dy : (size?.h || 0) / 2);
    canvasPositions[item.id] = {
      x: current.snapToGrid ? Math.round(rawX / grid) * grid : rawX,
      y: current.snapToGrid ? Math.round(rawY / grid) * grid : rawY
    };
  }
  return canvasPositions;
}

function isDropTargetLoaded(session: any, current: any) {
  return Boolean(
    current.boardLoaded
    && current.loadedBoardKey === current.boardKey
    && (!session.pendingTargetBoardId || current.stableBoardId === session.pendingTargetBoardId)
  );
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
  return useCallback(async ({ target, accessRole, clientX, clientY }: any) => {
    const source: any = stateRef.current;
    if (!source || !target?.boardId || source.stableBoardId === target.boardId) return;

    const existingSession = dragRef.current;
    const preparedNav = await prepareBoardNavigation(target.boardId);
    if (!preparedNav) return;
    if (existingSession && dragRef.current !== existingSession) return;

    if (existingSession) {
      existingSession.clientX = clientX;
      existingSession.clientY = clientY;
      existingSession.pendingTargetBoardId = target.boardId;
    } else {
      const transfer = finishDragForBoardTransferRef.current?.(clientX, clientY);
      if (!transfer?.moveRequests?.length) return;
      start(createDragSession(source, transfer, target.boardId, clientX, clientY));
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
  stateRef: MutableRefObject<any>;
  clearBoardItemDrop: () => void;
  hoverBoardItemDrop: (drag: any, items: any[], clientX: number, clientY: number) => any;
  dropBoardItemDrop: (drag: any, items: any[], clientX: number, clientY: number) => any;
  moveToBoard: (request: MoveToBoardRequest) => Promise<unknown>;
  getItemDimensions: (item: any) => any;
  setIsDraggingOverUnsorted: Dispatch<SetStateAction<boolean>>;
  setDropTargetColumnId: (id: string | null, index?: number | null) => void;
}

type DropRequest = Omit<MoveToBoardRequest, 'sourceBoardId' | 'sourceBoardKey' | 'items'>;

/** Window pointer and key listeners for an active cross-board session. */
export function useCrossBoardDragListeners({
  crossBoard,
  stateRef,
  clearBoardItemDrop,
  hoverBoardItemDrop,
  dropBoardItemDrop,
  moveToBoard,
  getItemDimensions,
  setIsDraggingOverUnsorted,
  setDropTargetColumnId
}: ListenerOptions) {
  const { drag, dragRef, overlayRef, end } = crossBoard;

  useEffect(() => {
    const session = drag;
    if (!session || session.landing) return undefined;

    let moveFrame = 0;
    let pendingMove: PointerEvent | null = null;
    let overUnsorted: boolean | undefined;

    const cancelPendingMove = () => {
      if (moveFrame) cancelAnimationFrame(moveFrame);
      moveFrame = 0;
      pendingMove = null;
    };

    const clearDropFeedback = () => {
      clearBoardItemDrop();
      setIsDraggingOverUnsorted(false);
      setDropTargetColumnId(null);
    };

    // A mouse session takes any mouse event. Other sessions take only their own pointer.
    const matchesPointer = (event: PointerEvent) => (session.pointerType === 'mouse'
      ? event.pointerType === 'mouse'
      : session.pointerId === undefined || event.pointerId === session.pointerId);

    const findTargetColumn = (current: any, world: { x: number; y: number }) => findTopItemAt(
      current.items || [],
      world.x,
      world.y,
      current.gridSize || 10,
      (candidate: any) => candidate.type === 'column' && !candidate.data?.locked,
      getItemDimensions
    );

    const getColumnTarget = (event: PointerEvent, current: any, unsorted: HTMLElement | null) => {
      if (current.isReadOnly || !session.items.every(canBeColumnCard)) return null;
      const root = unsorted ?? current.boardRef?.current;
      if (!root) return null;
      const unsortedColumnId = unsorted ? getUnsortedColumnIdAt(unsorted, event.clientX, event.clientY) : null;
      const column = unsorted
        ? unsortedColumnId && current.allItems?.find((item: any) => item.id === unsortedColumnId
            && item.type === 'column' && itemSection(item) === SECTION_UNSORTED && !item.data?.locked)
        : findTargetColumn(current, clientToWorld(event, root.getBoundingClientRect(), current.transform));
      return column ? { targetColumnId: column.id, columnDropSlot: getColumnDropSlot(root, column.id, event.clientY) } : null;
    };

    /** Resolves where the drop lands. Returns null when nothing moves. */
    const resolveDrop = (event: PointerEvent, current: any, boardDrop: any, unsorted: HTMLElement | null): DropRequest | null => {
      if (!current || current.actorIdentity !== session.actorIdentity) return null;
      if (boardDrop) return { boardId: boardDrop.boardId, section: SECTION_UNSORTED };

      if (!isDropTargetLoaded(session, current)) {
        return session.pendingTargetBoardId && session.pendingTargetBoardId !== session.sourceBoardId
          ? { boardId: session.pendingTargetBoardId, section: SECTION_UNSORTED }
          : null;
      }

      const target = getColumnTarget(event, current, unsorted);
      if (target) return { boardId: current.stableBoardId, ...target };
      if (unsorted) return { boardId: current.stableBoardId, section: SECTION_UNSORTED };

      const boardEl = current.boardRef?.current;
      if (!boardEl) return null;
      const world = clientToWorld(event, boardEl.getBoundingClientRect(), current.transform);

      return { boardId: current.stableBoardId, section: SECTION_CANVAS, canvasPositions: canvasDropPositions(session, current, world) };
    };

    const onUp = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (!matchesPointer(event)) return;
      cancelPendingMove();
      const current: any = stateRef.current;
      const boardDrop = dropBoardItemDrop(session, session.items, event.clientX, event.clientY);
      const panel = document.getElementById('unsorted-dropzone');
      const unsorted = !boardDrop && isPointerOverElement(panel, event) ? panel : null;
      clearDropFeedback();

      const request = resolveDrop(event, current, boardDrop, unsorted);
      session.clientX = event.clientX;
      session.clientY = event.clientY;
      const base = { sourceBoardId: session.sourceBoardId, sourceBoardKey: session.sourceBoardKey, items: session.moveRequests };
      end(session, request ? moveToBoard({ ...base, ...request }) : null);
    };

    const processMove = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
      }

      const current: any = stateRef.current;
      if (!current || !current.boardLoaded || current.loadedBoardKey !== current.boardKey) return;
      if (session.pendingTargetBoardId) {
        if (current.stableBoardId !== session.pendingTargetBoardId) return;
        session.pendingTargetBoardId = null;
      }

      const boardTargetReady = Boolean(hoverBoardItemDrop(session, session.items, event.clientX, event.clientY));
      const panel = document.getElementById('unsorted-dropzone');
      const unsorted = !boardTargetReady && isPointerOverElement(panel, event) ? panel : null;
      const column = boardTargetReady ? null : getColumnTarget(event, current, unsorted);
      const nextOverUnsorted = Boolean(unsorted && !column);
      if (overUnsorted !== nextOverUnsorted) {
        overUnsorted = nextOverUnsorted;
        setIsDraggingOverUnsorted(overUnsorted);
      }

      setDropTargetColumnId(column?.targetColumnId ?? null, column?.columnDropSlot.index ?? null);
    };

    const onMove = (event: PointerEvent) => {
      if (dragRef.current !== session) return;
      if (!matchesPointer(event)) return;
      // Failsafe: if the primary mouse button was released before pointerup reached us, drop now.
      if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
        onUp(event);
        return;
      }
      session.clientX = event.clientX;
      session.clientY = event.clientY;
      pendingMove = event;
      if (moveFrame) return;
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        const move = pendingMove;
        pendingMove = null;
        if (move) processMove(move);
      });
    };

    const cancel = () => {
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

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelPendingMove();
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [clearBoardItemDrop, drag, dragRef, dropBoardItemDrop, end, getItemDimensions, hoverBoardItemDrop, moveToBoard,
    overlayRef, setDropTargetColumnId, setIsDraggingOverUnsorted, stateRef]);
}
