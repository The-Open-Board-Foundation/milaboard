import { createPortal } from 'react-dom';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { clientToWorld } from '../canvas/interactions/geometry';
import CommentCard, { AttachedCommentPinVisual } from './CommentCard';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import { getUnsortedDropPosition } from '../unsorted/dropPosition';

const CLUSTER_PAGE_SIZE = 50;
const EMPTY_TASKS = Object.freeze([]);

const isBoardDropContext = (ctx: any) => !ctx.presentationActive && !ctx.isPresentationFocus
  && !ctx.isPreview && !ctx.isTrashPreview && !ctx.isUnsorted;

const canMoveAttachedPin = (ctx: any) => !ctx.readOnly && ctx.commentActions?.canWrite === true
  && ctx.commentActions.hasPending !== true && ctx.commentActions.isCurrent?.()
  && typeof ctx.updateItemData === 'function';

function getPinScales(ctx: any) {
  const interfaceScale = Number.isFinite(ctx.interfaceScale) && ctx.interfaceScale > 0 ? ctx.interfaceScale : 1;
  const canvasScale = Number.isFinite(ctx.transform?.scale) && ctx.transform.scale > 0 ? ctx.transform.scale : interfaceScale;
  return { interfaceScale, canvasScale };
}

function getPhysicalPin(interfaceScale: number) {
  if (interfaceScale <= 0.85) return { width: 19, height: 23, left: -10 };
  if (interfaceScale <= 0.95) return { width: 20, height: 23, left: -11 };
  return { width: 24, height: 29, left: -12 };
}

function isSelectedThread(actions: any, target: any) {
  const selected = actions?.attachedThreadSelection;
  return selected?.scopeKey === actions?.scopeKey
    && selected?.rootItemId === target.rootItemId
    && selected?.hostItemId === target.hostItemId
    && selected?.threadId === target.threadId
    && (selected?.taskId || null) === (target.taskId || null);
}

function getPinTarget(thread: any, hostItem: any, ctx: any) {
  return {
    rootItemId: ctx.columnId || hostItem.id,
    ...(ctx.columnId ? { cardId: hostItem.id } : {}),
    hostItemId: hostItem.id,
    ...(ctx.taskCommentId ? { taskId: ctx.taskCommentId } : {}),
    threadId: thread.id
  };
}

function pinSnap(ctx: any) {
  return typeof ctx.resizeContext?.snapDelta === 'function' ? ctx.resizeContext.snapDelta : (value: any) => value;
}

function isInsideRect(x: number, y: number, rect: DOMRect) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

const isBlankCanvasDrop = (ctx: any, clientX: any, clientY: any) => {
  if (!isBoardDropContext(ctx)) return false;
  const board = ctx.boardRef?.current;
  if (!(board instanceof HTMLElement) || board.getAttribute('data-board-surface') === null) return false;
  const rect = board.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const element of elements) {
    if (!(element instanceof Element) || element.closest('[data-attached-comment-drag-pin]')) continue;
    if (element.closest('[data-board-item-id], [data-unsorted-item-id], [role="dialog"], [role="menu"], [data-toolbar-size], [data-note-toolbar], [data-unsorted-dropzone], #unsorted-dropzone')) {
      return false;
    }
  }
  return elements.some(element => element === board || element instanceof Element && element.closest('[data-board-surface]') === board);
};

const findUnsortedDropDestination = (clientX: any, clientY: any) => {
  for (const element of document.elementsFromPoint(clientX, clientY)) {
    if (!(element instanceof Element) || element.closest('[data-attached-comment-drag-pin]')) continue;
    if (element.closest('[role="dialog"], [role="menu"], [data-toolbar-size]')) return null;
    const zone = element.closest('#unsorted-dropzone');
    if (!zone) continue;
    if (zone.tagName !== 'BUTTON' && element.closest('button, input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"]')) return null;
    const position = getUnsortedDropPosition(zone, clientY);
    return { section: 'unsorted', beforeItemId: position?.beforeId ?? null };
  }
  return null;
};

function AttachedCommentPin({ thread, hostItem, ctx, hiddenAnchor = false, placementOnly = false, restoreFocusTarget = null }: any) {
  const dragCleanupRef = useRef<any>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);
  const target = getPinTarget(thread, hostItem, ctx);
  const updateItemData = (_threadId: any, updater: any) => {
    ctx.updateItemData?.(hostItem.id, (currentHostData: any) => {
      const comments = Array.isArray(currentHostData.attachedComments) ? currentHostData.attachedComments : [];
      let changed = false;
      const attachedComments = comments.map((current: any) => {
        if (current?.id !== thread.id || current.type !== 'comment') return current;
        const data = typeof updater === 'function' ? updater(current.data || {}) : updater;
        if (data === current.data) return current;
        changed = true;
        return { ...current, data };
      });
      return changed ? { ...currentHostData, attachedComments } : currentHostData;
    });
  };
  const removeAttachedThread = () => {
    const actions = ctx.commentActions;
    if (actions?.canWrite !== true || actions.hasPending === true || !actions.isCurrent?.() || thread.data?.creatorId !== actions.actorId
      || (Array.isArray(thread.data?.messages) && thread.data.messages.length > 0)) return false;
    return actions.deleteAttachedThread?.(target) || false;
  };
  const isSelected = isSelectedThread(ctx.commentActions, target);
  const x = Number.isFinite(thread.x) ? thread.x : null;
  const y = Number.isFinite(thread.y) ? thread.y : 20;
  const { interfaceScale, canvasScale } = getPinScales(ctx);
  const physicalPin = getPhysicalPin(interfaceScale);
  const placementLocalWidth = physicalPin.width / canvasScale;
  const placementLocalHeight = physicalPin.height / canvasScale;
  const pinStyle = () => ({
    left: placementOnly && x === null ? `max(0px, calc(100% - ${placementLocalWidth}px))`
      : x === null ? 'max(0px, calc(100% - 20px))' : `max(0px, min(${x}px, 100%))`,
    top: placementOnly && !Number.isFinite(thread.y) ? `max(0px, min(20px, calc(100% - ${placementLocalHeight}px)))` : `max(0px, min(${y}px, 100%))`,
    width: 19, height: 23, visibility: hiddenAnchor ? 'hidden' as const : undefined
  });
  const readPinGeometry = (pin: HTMLElement, overlay: HTMLElement) => {
    const pinRect = pin.getBoundingClientRect();
    const rect = overlay.getBoundingClientRect();
    const width = overlay.offsetWidth || rect.width;
    const height = overlay.offsetHeight || rect.height;
    const scaleX = rect.width / (width || 1) || 1;
    const scaleY = rect.height / (height || 1) || 1;
    const startX = placementOnly && x === null ? Math.max(0, width - placementLocalWidth)
      : x === null ? Math.max(0, width - 20) : x;
    const startY = placementOnly && !Number.isFinite(thread.y) ? Math.max(0, Math.min(20, height - placementLocalHeight)) : y;
    return { pinRect, rect, width, height, scaleX, scaleY, startX, startY };
  };

  const onPointerDown = (event: any) => {
    event.stopPropagation();
    if (event.button !== 0 || !canMoveAttachedPin(ctx) || !(event.target instanceof Element)) return;
    const trigger = event.target.closest('[data-comment-pin-trigger]');
    if (!trigger || trigger.getAttribute('aria-expanded') === 'true') return;
    let sourceSnapshot = null;
    try { sourceSnapshot = JSON.stringify(thread); } catch { sourceSnapshot = null; }
    if (!sourceSnapshot) return;
    const matchesSourceSnapshot = (value: any) => {
      try { return JSON.stringify(value) === sourceSnapshot; } catch { return false; }
    };
    const pin = event.currentTarget;
    const overlay = pin.parentElement?.parentElement;
    if (!(overlay instanceof HTMLElement)) return;
    dragCleanupRef.current?.();
    const { pinRect, rect, width, height, scaleX, scaleY, startX, startY } = readPinGeometry(pin, overlay);
    const gesture = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      grabOffsetX: event.clientX - pinRect.left, grabOffsetY: event.clientY - pinRect.top,
      moved: false, dropTarget: null as any, canvasDrop: false };
    const cleanup = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      ctx.commentActions?.clearAttachedUnsortedHover?.(gesture);
      gesture.dropTarget?.node?.removeAttribute('data-comment-drop-ready');
      if (gesture.canvasDrop) ctx.boardRef?.current?.removeAttribute('data-comment-detach-ready');
      pin.style.transform = '';
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const getAttachedDestination = (next: PointerEvent) =>
      placementOnly ? null : ctx.commentActions?.findAttachedDropTarget?.(next.clientX, next.clientY) || null;
    const isDifferentHost = (candidate: any) => candidate.item.id !== hostItem.id
      || candidate.columnId !== (ctx.columnId || null) || (candidate.taskId || null) !== (ctx.taskCommentId || null);
    const updateAttachedHover = (next: PointerEvent) => {
      const candidate = getAttachedDestination(next);
      const destination = candidate && isDifferentHost(candidate) ? candidate : null;
      if (gesture.dropTarget?.node !== destination?.node) {
        gesture.dropTarget?.node?.removeAttribute('data-comment-drop-ready');
        destination?.node?.setAttribute('data-comment-drop-ready', 'true');
      }
      gesture.dropTarget = destination;
      return destination;
    };
    const updateUnsortedHover = (next: PointerEvent, destination: any) => {
      const canDropToUnsorted = !placementOnly && !destination && isBoardDropContext(ctx);
      const unsortedDestination = canDropToUnsorted
        ? findUnsortedDropDestination(next.clientX, next.clientY)
        : null;
      if (unsortedDestination) {
        const root = document.getElementById('unsorted-dropzone');
        const position = root ? getUnsortedDropPosition(root, next.clientY) : null;
        ctx.commentActions?.updateAttachedUnsortedHover?.(gesture, target, thread, position);
      } else {
        ctx.commentActions?.clearAttachedUnsortedHover?.(gesture);
      }
    };
    const move = (next: any) => {
      if (next.pointerId !== gesture.pointerId) return;
      const dx = next.clientX - gesture.clientX;
      const dy = next.clientY - gesture.clientY;
      if (Math.hypot(dx, dy) <= 4 && !gesture.moved) return;
      gesture.moved = true;
      pin.style.transform = `translate(${dx / scaleX}px, ${dy / scaleY}px)`;
      const destination = updateAttachedHover(next);
      updateUnsortedHover(next, destination);
      const canvasDrop = !placementOnly && !destination && isBlankCanvasDrop(ctx, next.clientX, next.clientY);
      if (canvasDrop !== gesture.canvasDrop) {
        if (canvasDrop) ctx.boardRef?.current?.setAttribute('data-comment-detach-ready', 'true');
        else ctx.boardRef?.current?.removeAttribute('data-comment-detach-ready');
        gesture.canvasDrop = canvasDrop;
      }
    };
    const reportMoveBlocked = (insideHost: boolean, destination: any) => {
      if ((insideHost || destination) && ctx.commentActions?.isCurrent?.()) {
        ctx.commentActions.onCommentNotice?.('The comment pin could not be moved because board access or save state changed. Try again after the board finishes saving.');
      }
    };
    const isPlacementCurrent = () => {
      const currentThread = ctx.commentActions?.getCurrentAttachedThread?.(target);
      if (!currentThread || !matchesSourceSnapshot(currentThread) || Number.isFinite(currentThread.x) || Number.isFinite(currentThread.y)) {
        if (ctx.commentActions?.isCurrent?.()) {
          ctx.commentActions.onCommentNotice?.('This comment thread changed before pin placement. Its saved position was kept. Open the thread list and try again.');
        }
        return false;
      }
      return true;
    };
    const readCurrentThreadForMove = () => {
      const currentThread = ctx.commentActions?.getCurrentAttachedThread?.(target);
      if (currentThread && matchesSourceSnapshot(currentThread)) return currentThread;
      ctx.commentActions?.onCommentNotice?.('This comment thread changed before it could move. Its saved position was kept. Open the thread list and try again.');
      return null;
    };
    const dropPinOnUnsorted = (next: PointerEvent, destination: any) => {
      if (!destination && isBoardDropContext(ctx)) {
        const unsortedDestination = findUnsortedDropDestination(next.clientX, next.clientY);
        if (unsortedDestination) {
          const currentThread = readCurrentThreadForMove();
          if (currentThread) void ctx.commentActions?.detachAttachedThread?.(target, currentThread, unsortedDestination);
          return true;
        }
      }
      return false;
    };
    const dropPinOnCanvas = (next: PointerEvent, insideHost: boolean, destination: any) => {
      if (!placementOnly && !insideHost && !destination && isBlankCanvasDrop(ctx, next.clientX, next.clientY)) {
        const currentThread = readCurrentThreadForMove();
        if (!currentThread) return true;
        const board = ctx.boardRef?.current;
        const transform = ctx.transform;
        if (!board || !Number.isFinite(transform?.scale) || transform.scale <= 0) return true;
        const world = clientToWorld({
          clientX: next.clientX - gesture.grabOffsetX,
          clientY: next.clientY - gesture.grabOffsetY
        }, board.getBoundingClientRect(), transform);
        const snap = pinSnap(ctx);
        const point = { x: snap(world.x), y: snap(world.y) };
        void ctx.commentActions?.detachAttachedThread?.(target, currentThread, point);
        return true;
      }
      return false;
    };
    const savePinPosition = (next: PointerEvent) => {
      const snap = pinSnap(ctx);
      const maxX = Math.max(0, width - (placementOnly ? placementLocalWidth : 0));
      const maxY = Math.max(0, height - (placementOnly ? placementLocalHeight : 0));
      const newX = Math.max(0, Math.min(maxX, snap(startX + (next.clientX - gesture.clientX) / scaleX)));
      const newY = Math.max(0, Math.min(maxY, snap(startY + (next.clientY - gesture.clientY) / scaleY)));
      ctx.updateItemData(hostItem.id, (data: any) => {
        if (!ctx.commentActions?.isCurrent?.() || !Array.isArray(data?.attachedComments)) return data;
        let changed = false;
        const attachedComments = data.attachedComments.map((current: any) => {
          if (current?.id !== thread.id || current.type !== 'comment') return current;
          if (placementOnly) {
            if (!matchesSourceSnapshot(current) || Number.isFinite(current.x) || Number.isFinite(current.y)) return current;
          } else if (current.x !== thread.x || current.y !== thread.y) return current;
          changed = true;
          return { ...current, x: newX, y: newY };
        });
        return changed ? { ...data, attachedComments } : data;
      });
      if (placementOnly) {
        requestAnimationFrame(() => {
          if (!ctx.commentActions?.isCurrent?.()) return;
          const currentThread = ctx.commentActions?.getCurrentAttachedThread?.(target);
          if (!currentThread || currentThread.x !== newX || currentThread.y !== newY) {
            ctx.commentActions.onCommentNotice?.('This comment thread changed before pin placement. Its saved position was kept. Open the thread list and try again.');
          }
        });
      }
    };
    const transferPin = (next: PointerEvent, destination: any) => {
      const transferResult = !placementOnly && destination
        ? ctx.commentActions?.transferAttachedThread?.(target, destination, thread, next.clientX, next.clientY)
        : false;
      return transferResult === true || transferResult?.handled === true;
    };
    const finish = (next: any) => {
      if (next.pointerId !== gesture.pointerId) return;
      const moved = gesture.moved;
      const destination = getAttachedDestination(next);
      cleanup();
      if (!moved || !overlay.isConnected) return;
      const insideHost = isInsideRect(next.clientX, next.clientY, rect);
      if (!canMoveAttachedPin(ctx)) {
        reportMoveBlocked(insideHost, destination);
        return;
      }
      if (placementOnly && !isPlacementCurrent()) return;
      if (dropPinOnUnsorted(next, destination) || dropPinOnCanvas(next, insideHost, destination)) return;
      if (transferPin(next, destination)) return;
      if (!insideHost || !ctx.commentActions?.isCurrent?.()) return;
      savePinPosition(next);
    };
    const cancel = (next: any) => { if (next.pointerId === gesture.pointerId) cleanup(); };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
  };
  return (
    <div data-attached-comment-drag-pin="" data-attached-comment-placement={placementOnly ? '' : undefined} className="absolute z-sticky" onPointerDown={onPointerDown} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      style={pinStyle()}>
      <CommentCard item={{ ...thread, data: { ...thread.data, collapsed: true } }} ctx={{
        ...ctx,
        attachedCommentTarget: target,
        ownerPreviewTargetRevision: Number.isSafeInteger(ctx.ownerPreviewParentRevision)
          ? ctx.ownerPreviewParentRevision : hostItem.revision,
        itemPresentationKey: `attached-comment:${ctx.commentActions?.scopeKey || ''}:${target.rootItemId}:${target.hostItemId}:${thread.id}`,
        isColumnCard: false,
        isSelected: false,
        attachedThreadSelected: isSelected,
        attachedPlacementMode: placementOnly,
        updateItemData,
        removeAttachedThread,
        ...(restoreFocusTarget ? { attachedCommentFocusTarget: restoreFocusTarget } : {})
      }} />
    </div>
  );
}

function matchesClusterRequest(request: any, actions: any, columnId: string | null, taskId: string | null, itemId: string) {
  return request && request.scopeKey === actions?.scopeKey
    && request.scopeToken === actions?.scopeToken
    && request.rootItemId === (columnId || itemId) && request.hostItemId === itemId
    && (request.cardId || null) === (columnId ? itemId : null)
    && (!request.taskId || request.taskId === (taskId || null));
}

function canPlaceClusterPin(ctx: any, coordinateFreeIds: Set<string>, threadId: string) {
  const actions = ctx.commentActions;
  return coordinateFreeIds.has(threadId) && !ctx.readOnly && actions?.canWrite === true
    && actions.hasPending !== true && actions.isCurrent?.() === true;
}

function AttachedCommentThreadCluster({ threads, coordinateFreeIds, item, ctx }: any) {
  const [isOpen, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedThreadId, setSelectedThreadId] = useState(null);
  const [placingThreadId, setPlacingThreadId] = useState(null);
  const [openError, setOpenError] = useState('');
  const triggerRef = useRef<any>(null);
  const dialogRef = useRef<any>(null);
  const firstRowRef = useRef<any>(null);
  const cancelPlacementRef = useRef<any>(null);
  const handledOpenRequestRef = useRef(null);
  const id = useId();
  const pageCount = Math.max(1, Math.ceil(threads.length / CLUSTER_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageStart = currentPage * CLUSTER_PAGE_SIZE;
  const pageThreads = threads.slice(pageStart, pageStart + CLUSTER_PAGE_SIZE);
  const { interfaceScale, canvasScale } = getPinScales(ctx);
  const physicalPin = getPhysicalPin(interfaceScale);

  const clusterTriggerStyle: import('react').CSSProperties = {
    position: 'absolute',
    left: `${physicalPin.left / canvasScale}px`,
    top: `${(2 - physicalPin.height) / canvasScale}px`,
    width: `${physicalPin.width / interfaceScale}px`,
    height: `${physicalPin.height / interfaceScale}px`,
    transform: `scale(${interfaceScale / canvasScale})`,
    transformOrigin: 'top left'
  };
  const [dialogPosition, setDialogPosition] = useState({ left: 8, top: 8, width: 320, maxHeight: 360 });

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setOpenError('');
    setPlacingThreadId(null);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const cancelPlacement = useCallback(() => {
    setPlacingThreadId(null);
  }, []);

  const positionDialog = useCallback(() => {
    const anchor = triggerRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const width = Math.max(1, Math.min(360, window.innerWidth - 16));
    const maxHeight = Math.max(1, Math.min(420, window.innerHeight - 16));
    const measuredHeight = Math.min(dialogRef.current?.getBoundingClientRect().height || maxHeight, maxHeight);
    const leftMax = Math.max(0, window.innerWidth - width - 8);
    const left = Math.max(Math.min(8, leftMax), Math.min(anchor.left, leftMax));
    let top = anchor.bottom + 8;
    if (top + measuredHeight > window.innerHeight - 8) top = anchor.top - measuredHeight - 8;
    const topMax = Math.max(0, window.innerHeight - measuredHeight - 8);
    top = Math.max(Math.min(8, topMax), Math.min(top, topMax));
    setDialogPosition({ left, top, width, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    positionDialog();
    const frame = requestAnimationFrame(() => firstRowRef.current?.focus());
    window.addEventListener('resize', positionDialog);
    window.addEventListener('scroll', positionDialog, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', positionDialog);
      window.removeEventListener('scroll', positionDialog, true);
    };
  }, [canvasScale, ctx.transform?.x, ctx.transform?.y, interfaceScale, isOpen, item.data?.height, item.data?.width, item.x, item.y, page, positionDialog, threads.length]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const outside = (event: any) => {
      const target = event.target;
      if (triggerRef.current?.contains(target) || dialogRef.current?.contains(target)) return;
      if (placingThreadId && target instanceof Element && target.closest('[data-attached-comment-drag-pin]')) return;
      if (placingThreadId) setPlacingThreadId(null);
      close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [close, isOpen, placingThreadId]);

  useEffect(() => {
    const placed = threads.find((thread: any) => thread.id === placingThreadId);
    const completed = placed && Number.isFinite(placed.x) && Number.isFinite(placed.y);
    const unavailable = ctx.readOnly || ctx.attachedCommentsHidden === true
      || ctx.commentActions?.canWrite !== true || ctx.commentActions?.hasPending === true
      || !ctx.commentActions?.isCurrent?.();
    if (!placingThreadId || (!completed && !unavailable)) return undefined;
    const frame = requestAnimationFrame(() => setPlacingThreadId(null));
    return () => cancelAnimationFrame(frame);
  }, [ctx.attachedCommentsHidden, ctx.commentActions, ctx.readOnly, placingThreadId, threads]);

  useEffect(() => {
    if (placingThreadId) requestAnimationFrame(() => cancelPlacementRef.current?.focus());
  }, [placingThreadId]);

  useEffect(() => {
    const request = ctx.commentActions?.attachedOpenRequest;
    if (!matchesClusterRequest(request, ctx.commentActions, ctx.columnId, ctx.taskCommentId, item.id) || !threads.some((thread: any) => thread.id === request.threadId)
        || handledOpenRequestRef.current === request.token) return;
    handledOpenRequestRef.current = request.token;
    setSelectedThreadId(request.threadId);
    close(false);
  }, [close, ctx.commentActions, ctx.columnId, ctx.taskCommentId, item.id, threads]);

  const openThread = (thread: any) => {
    const target = getPinTarget(thread, item, ctx);
    if (ctx.commentActions?.openAttachedThread?.(target) !== true) {
      setOpenError('This thread is no longer available. Close this list and try again.');
      return;
    }
    setSelectedThreadId(thread.id);
    close(false);
  };

  const taskList = Array.isArray(item.data?.tasks) ? item.data.tasks : EMPTY_TASKS;
  const taskMap = new Map<any, any>(taskList.map((task: any) => [task.id, task]));

  const renderPlacementNotice = () => (
    placingThreadId && !ctx.attachedCommentsHidden && typeof document !== 'undefined' && createPortal(
        <section role="dialog" aria-modal="false" aria-label="Pin placement" data-attached-comment-thread-cluster-dialog
          className="fixed bottom-2 left-2 z-menu-top flex max-w-[min(420px,calc(100vw-16px))] items-center gap-3 rounded-md border p-2 text-xs shadow-xl"
          style={{ background: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelPlacement(); } }}>
          <span>Drag the visible pin to place it. Cancel to keep it unplaced.</span>
          <button ref={cancelPlacementRef} type="button" className="shrink-0 rounded px-2 py-1 underline underline-offset-2 hover:bg-black/5"
            onClick={cancelPlacement}>Cancel</button>
        </section>, document.body)
  );

  return (
    <>
      <div data-attached-comment-thread-cluster className="absolute z-sticky" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
        style={{ left: 'max(0px, calc(100% - 20px))', top: 'max(0px, min(20px, 100%))', width: 19, height: 23 }}>
        <button ref={triggerRef} type="button" aria-label={`Open ${threads.length} comment threads`} aria-haspopup="dialog" aria-expanded={isOpen} aria-controls={id}
          className="absolute inline-flex items-center justify-center rounded-sm focus-visible:outline focus-visible:outline-2"
          style={clusterTriggerStyle} onClick={() => { if (isOpen && placingThreadId) setPlacingThreadId(null); setOpen(value => !value); setOpenError(''); }}>
          <AttachedCommentPinVisual count={threads.length} accent={null} />
        </button>
      </div>
      {isOpen && !ctx.attachedCommentsHidden && typeof document !== 'undefined' && createPortal(
        <section id={id} ref={dialogRef} data-attached-comment-thread-cluster-dialog role="dialog" aria-modal="false" aria-label={`${threads.length} comment threads`}
          className="fixed z-menu-top flex flex-col overflow-hidden rounded-md border p-3 shadow-xl focus-visible:outline focus-visible:outline-2"
          style={{ left: dialogPosition.left, top: dialogPosition.top, width: dialogPosition.width, maxHeight: dialogPosition.maxHeight,
            background: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
          onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelPlacement(); close(); }
          }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-sm font-semibold">Comment threads</h2>
            <button type="button" aria-label="Close comment thread list" className="rounded px-2 py-1 text-sm hover:bg-black/5" onClick={() => close()}>Close</button>
          </div>
          <p className="mb-2 text-xs opacity-70">Unplaced threads share one pin. If it covers a saved pin, open that thread here. You cannot drag a thread from this list.</p>
          {placingThreadId && <div className="mb-2 flex items-center justify-between gap-2 rounded border px-2 py-1 text-xs" role="status">
            <span>Drag the visible pin to place it. Cancel to keep it unplaced.</span>
            <button ref={cancelPlacementRef} type="button" className="shrink-0 rounded px-2 py-1 underline underline-offset-2 hover:bg-black/5"
              onClick={cancelPlacement}>Cancel</button>
          </div>}
          <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0" aria-label="Comment thread choices">
            {pageThreads.map((thread: any, offset: any) => {
              const ordinal = pageStart + offset + 1;
              const messages = Array.isArray(thread.data?.messages) ? thread.data.messages : [];
              const task = thread.taskId ? taskMap.get(thread.taskId) : null;
              const taskText = task ? getTodoTaskText(task).trim() : '';
              const title = taskText || `Comment thread ${ordinal}`;
              const countLabel = `${messages.length} ${messages.length === 1 ? 'message' : 'messages'}`;
              const canPlace = canPlaceClusterPin(ctx, coordinateFreeIds, thread.id);
              return <li key={thread.id} className="flex items-center gap-1"><button ref={offset === 0 ? firstRowRef : undefined} type="button"
                  aria-label={`${title}, ${countLabel}`} title={title}
                  className="flex min-h-10 min-w-0 flex-1 items-center justify-between gap-3 rounded px-2 py-1 text-left text-sm hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
                  onClick={() => openThread(thread)}>
                  <span className="min-w-0 truncate">{title}</span><span className="shrink-0 text-xs opacity-70">{countLabel}</span>
                </button>{canPlace && <button type="button" className="min-h-10 shrink-0 rounded px-2 py-1 text-xs underline underline-offset-2 hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
                  aria-label={`Place ${title} pin`} onClick={() => {
                    if (ctx.readOnly || ctx.commentActions?.canWrite !== true || ctx.commentActions?.hasPending === true
                        || !ctx.commentActions?.isCurrent?.()) {
                      setOpenError('Pin placement is no longer available. Refresh this board and try again.');
                      return;
                    }
                    setPlacingThreadId(thread.id);
                    setOpen(false);
                  }}>
                  Place pin
                </button>}</li>;
            })}
          </ul>
          {openError && <p role="alert" className="mt-2 text-xs">{openError}</p>}
          <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2 text-xs">
            <button type="button" className="rounded px-2 py-1 hover:bg-black/5 disabled:opacity-40" disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span role="status" aria-live="polite">Page {currentPage + 1} of {pageCount}</span>
            <button type="button" className="rounded px-2 py-1 hover:bg-black/5 disabled:opacity-40" disabled={currentPage + 1 >= pageCount}
              onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>
        </section>, document.body)}
      {selectedThreadId && (() => {
        const selected = threads.find((thread: any) => thread.id === selectedThreadId);
        return selected && coordinateFreeIds.has(selected.id) ? <AttachedCommentPin key={`cluster-anchor:${selected.id}`} thread={selected} hostItem={item} ctx={ctx}
          hiddenAnchor restoreFocusTarget={() => triggerRef.current?.focus()} /> : null;
      })()}
      {placingThreadId && (() => {
        const placing = threads.find((thread: any) => thread.id === placingThreadId);
        return placing && coordinateFreeIds.has(placing.id) ? <AttachedCommentPin key={`cluster-placement:${placing.id}`} thread={placing} hostItem={item} ctx={ctx}
          placementOnly restoreFocusTarget={() => triggerRef.current?.focus()} /> : null;
      })()}
      {renderPlacementNotice()}
    </>
  );
}

function AttachedCommentLayer({ item, ctx }: any) {
  const comments = Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : [];
  const threads = comments.filter((thread: any) => thread?.type === 'comment' && typeof thread.id === 'string'
    && (thread.taskId || null) === (ctx.taskCommentId || null));
  if (threads.length === 0) return null;
  const coordinateFree = threads.filter((thread: any) => !Number.isFinite(thread.x) && !Number.isFinite(thread.y))
    .slice().sort((left: any, right: any) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const clustered = coordinateFree.length > 1;
  const coordinateFreeIds: any = clustered ? new Set<any>(coordinateFree.map((thread: any) => thread.id)) : null;
  const visibleThreads = clustered ? threads.filter((thread: any) => !coordinateFreeIds.has(thread.id)) : threads;
  const clusterThreads = clustered ? threads.slice().sort((left: any, right: any) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0) : null;
  const key = JSON.stringify([ctx.commentActions?.scopeKey || '', ctx.commentActions?.scopeToken || '', ctx.columnId || null,
    item.id, ctx.taskCommentId || null]);
  return <div hidden={ctx.attachedCommentsHidden === true} className="pointer-events-none absolute inset-0 z-sticky" aria-label="Attached comments">
    {visibleThreads.map((thread: any) => <div key={thread.id} className="pointer-events-auto">
      <AttachedCommentPin thread={thread} hostItem={item} ctx={ctx} />
    </div>)}
    {clustered && <div className="pointer-events-auto">
      <AttachedCommentThreadCluster key={key} threads={clusterThreads} coordinateFreeIds={coordinateFreeIds} item={item} ctx={ctx} />
    </div>}
  </div>;
}

export default function AttachedComments({ item, ctx }: any) {
  if (ctx.isPreview || ctx.isTrashPreview || ctx.presentationHideComments) return null;
  const key = JSON.stringify([ctx.commentActions?.scopeKey || '', ctx.commentActions?.scopeToken || '', ctx.columnId || null,
    item.id, ctx.taskCommentId || null]);
  return <AttachedCommentLayer key={key} item={item} ctx={ctx} />;
}
