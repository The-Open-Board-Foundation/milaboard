import { elementsAtOverviewPoint } from '../canvas/overviewPointerTargets';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { sharedBoardPath } from '../../../shared/api/routes';
import { api } from '../../lib/api';
import { getBoardReferenceId } from '../../lib/boardReferences';
import { getBoardReferenceDropTarget } from './boardReferenceDropTarget';
import { canEditPayload, sourceCanSave } from './useBoardReferenceToolbarDrop';
import { collectMovedBoardIds } from './useMoveToBoard';
import { getBoardDropHit } from './boardDropHit';

const DWELL_DELAY_MS = 700;
const DWELL_PULSE_MS = 300;

export interface BoardItemDropTarget {
  kind: 'item' | 'breadcrumb';
  boardId: string;
  itemId: string | null;
  containerId: string | null;
  title: string;
  item?: any;
}

interface PermissionEntry {
  promise: Promise<{ allowed: boolean; accessRole: string | null }>;
  allowed?: boolean;
  accessRole?: string | null;
}

const isUsableTargetBoard = (boardId: string | null, live: any, draggedBoardIds: Set<string>) => (
  Boolean(boardId) && boardId !== live.stableBoardId && !draggedBoardIds.has(boardId as string)
);

function breadcrumbDropTarget(node: Element, live: any, draggedBoardIds: Set<string>): BoardItemDropTarget | null {
  const boardId = node.getAttribute('data-breadcrumb-board-id');
  if (!isUsableTargetBoard(boardId, live, draggedBoardIds)) return null;
  return {
    kind: 'breadcrumb',
    boardId: boardId as string,
    itemId: null,
    containerId: null,
    title: node.getAttribute('data-breadcrumb-board-title') || 'Board'
  };
}

function referenceDropTarget(refTarget: any, live: any, draggedIds: Set<string>, draggedBoardIds: Set<string>): BoardItemDropTarget | null {
  if (refTarget.item?.data?.locked || (refTarget.containerId
      && live.allItems?.find((item: any) => item.id === refTarget.containerId)?.data?.locked)) return null;
  if (draggedIds.has(refTarget.itemId) || (refTarget.containerId && draggedIds.has(refTarget.containerId))) {
    return null;
  }
  const boardId = getBoardReferenceId(refTarget.item);
  if (!isUsableTargetBoard(boardId, live, draggedBoardIds)) return null;
  return {
    kind: 'item',
    boardId: boardId as string,
    itemId: refTarget.itemId,
    containerId: refTarget.containerId,
    title: refTarget.item?.data?.label || 'Board',
    item: refTarget.item
  };
}

export function useBoardItemDrop({
  stateRef,
  setDropTargetBoardItemId,
  setDropTargetBreadcrumbBoardId,
  setDropTargetColumnId,
  moveToBoard,
  onDwellEnter
}: any) {
  const permissionCacheRef = useRef(new Map<string, PermissionEntry>());
  const hoverRef = useRef<{
    request: number;
    drag: any;
    key: string | null;
    target: BoardItemDropTarget | null;
    clientX: number;
    clientY: number;
    delayTimer: ReturnType<typeof setTimeout> | null;
    pulseTimer: ReturnType<typeof setTimeout> | null;
  }>({
    request: 0,
    drag: null,
    key: null,
    target: null,
    clientX: 0,
    clientY: 0,
    delayTimer: null,
    pulseTimer: null
  });
  const onDwellEnterRef = useRef(onDwellEnter);
  useEffect(() => { onDwellEnterRef.current = onDwellEnter; }, [onDwellEnter]);
  const [dwellFeedbackTarget, setDwellFeedbackTarget] = useState<BoardItemDropTarget | null>(null);

  const clearTimers = useCallback(() => {
    const hover = hoverRef.current;
    if (hover.delayTimer !== null) {
      clearTimeout(hover.delayTimer);
      hover.delayTimer = null;
    }
    if (hover.pulseTimer !== null) {
      clearTimeout(hover.pulseTimer);
      hover.pulseTimer = null;
    }
  }, []);

  const clear = useCallback(() => {
    clearTimers();
    const hadTarget = hoverRef.current.key !== null || hoverRef.current.target !== null;
    hoverRef.current = {
      request: hoverRef.current.request + 1,
      drag: null,
      key: null,
      target: null,
      clientX: 0,
      clientY: 0,
      delayTimer: null,
      pulseTimer: null
    };
    if (hadTarget) {
      setDropTargetBoardItemId(null);
      setDropTargetBreadcrumbBoardId(null);
      setDwellFeedbackTarget(null);
    }
  }, [clearTimers, setDropTargetBoardItemId, setDropTargetBreadcrumbBoardId]);

  useEffect(() => () => clear(), [clear]);

  const clearPermissionCache = useCallback(() => {
    permissionCacheRef.current.clear();
  }, []);

  const getPermissionEntry = useCallback((boardId: string): PermissionEntry | null => {
    const source = stateRef.current;
    if (!sourceCanSave(source)) return null;
    const cacheKey = `${source.actorIdentity || ''}\u0000${source.ownerUserId || ''}\u0000${boardId}`;
    const cached = permissionCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const entry: PermissionEntry = {
      promise: api.get(`${sharedBoardPath(boardId)}?intent=drop`, { cache: 'no-store' })
        .then((payload: any) => {
          const allowed = Boolean(canEditPayload(payload, boardId) && payload.ownerUserId === source.ownerUserId);
          const accessRole: string | null = allowed && typeof payload.accessRole === 'string' ? payload.accessRole : null;
          entry.allowed = allowed;
          entry.accessRole = accessRole;
          return { allowed, accessRole };
        })
        .catch(() => {
          if (permissionCacheRef.current.get(cacheKey) === entry) {
            permissionCacheRef.current.delete(cacheKey);
          }
          entry.allowed = false;
          entry.accessRole = null;
          return { allowed: false, accessRole: null };
        })
    };
    permissionCacheRef.current.set(cacheKey, entry);
    return entry;
  }, [stateRef]);

  const findTarget = useCallback((
    clientX: number,
    clientY: number,
    draggedIds: Set<string>,
    draggedBoardIds: Set<string>
  ): BoardItemDropTarget | null => {
    const live = stateRef.current;
    if (!sourceCanSave(live)) return null;
    const hit = getBoardDropHit(clientX, clientY);
    if (!hit) return null;
    const breadcrumbNode = hit.closest('[data-breadcrumb-board-id]');
    if (breadcrumbNode) return breadcrumbDropTarget(breadcrumbNode, live, draggedBoardIds);
    const surface = hit.closest('[data-board-surface], #unsorted-dropzone');
    if (!surface) return null;
    for (const element of elementsAtOverviewPoint(clientX, clientY)) {
      if (!surface.contains(element)) return null;
      if (element.closest('[role="dialog"], [role="menu"], [data-toolbar-size]')) return null;
      if (element.matches('[data-overview-previews]')) return null;
      const owner = element.closest('[data-board-item-id], [data-unsorted-item-id]');
      const ownerId = owner?.getAttribute('data-board-item-id') || owner?.getAttribute('data-unsorted-item-id');
      if (ownerId && draggedIds.has(ownerId)) continue;
      const refTarget = getBoardReferenceDropTarget(live.allItems, element, clientY);
      if (refTarget) return referenceDropTarget(refTarget, live, draggedIds, draggedBoardIds);
      if (owner) return null;
    }
    return null;
  }, [stateRef]);

  const scheduleDwell = useCallback((request: number, drag: any, target: BoardItemDropTarget, accessRole: string | null,
    draggedIds: Set<string>, draggedBoardIds: Set<string>) => {
    const hover = hoverRef.current;
    if (hover.request !== request || hover.drag !== drag) return;
    if (hover.delayTimer !== null || hover.pulseTimer !== null) return;
    hover.delayTimer = setTimeout(() => {
      if (hoverRef.current.request !== request || hoverRef.current.drag !== drag) return;
      hoverRef.current.delayTimer = null;
      setDwellFeedbackTarget(target);
      hoverRef.current.pulseTimer = setTimeout(() => {
        if (hoverRef.current.request !== request || hoverRef.current.drag !== drag) return;
        const { clientX, clientY } = hoverRef.current;
        clear();
        const isTargetCurrent = () => {
          const current = findTarget(drag.clientX ?? drag.pointerClientX ?? clientX,
            drag.clientY ?? drag.pointerClientY ?? clientY,
            draggedIds, draggedBoardIds);
          return current?.boardId === target.boardId && current.itemId === target.itemId
            && current.containerId === target.containerId;
        };
        void onDwellEnterRef.current?.({ drag, target, accessRole, clientX, clientY, isTargetCurrent });
      }, DWELL_PULSE_MS);
    }, DWELL_DELAY_MS);
  }, [clear, findTarget]);

  const hover = useCallback((drag: any, draggedTopItems: any[], clientX: number, clientY: number) => {
    if (!drag || !Array.isArray(draggedTopItems) || draggedTopItems.length === 0
        || draggedTopItems.some(item => !item || item.type === 'arrow')) {
      clear();
      return false;
    }
    const draggedIds = new Set<string>(draggedTopItems.map(item => item.id));
    const draggedBoardIds = collectMovedBoardIds(draggedTopItems);
    const target = findTarget(clientX, clientY, draggedIds, draggedBoardIds);
    if (!target) {
      clear();
      return false;
    }

    const permission = getPermissionEntry(target.boardId);
    if (!permission) {
      clear();
      return false;
    }
    if (permission.allowed === false) {
      clear();
      return false;
    }

    const targetKey = `${target.kind}\u0000${target.boardId}\u0000${target.itemId || ''}\u0000${target.containerId || ''}`;
    const current = hoverRef.current;
    if (current.drag === drag && current.key === targetKey) {
      current.clientX = clientX;
      current.clientY = clientY;
      return permission.allowed === true ? target : false;
    }

    clearTimers();
    const request = current.request + 1;
    hoverRef.current = {
      request,
      drag,
      key: targetKey,
      target,
      clientX,
      clientY,
      delayTimer: null,
      pulseTimer: null
    };
    setDwellFeedbackTarget(null);

    const activate = (accessRole: string | null) => {
      setDropTargetBoardItemId(target.kind === 'item' ? target.itemId : null);
      setDropTargetBreadcrumbBoardId(target.kind === 'breadcrumb' ? target.boardId : null);
      setDropTargetColumnId?.(null);
      scheduleDwell(request, drag, target, accessRole, draggedIds, draggedBoardIds);
    };

    if (permission.allowed === true) {
      activate(permission.accessRole ?? null);
      return target;
    }

    setDropTargetBoardItemId(null);
    setDropTargetBreadcrumbBoardId(null);
    void permission.promise.then(({ allowed, accessRole }) => {
      if (hoverRef.current.request !== request || hoverRef.current.drag !== drag) return;
      if (!allowed) {
        clear();
        return;
      }
      activate(accessRole);
    });
    return false;
  }, [clear, clearTimers, findTarget, getPermissionEntry, scheduleDwell, setDropTargetBoardItemId, setDropTargetBreadcrumbBoardId, setDropTargetColumnId]);

  const drop = useCallback((drag: any, draggedTopItems: any[], clientX: number, clientY: number) => {
    if (!drag || !Array.isArray(draggedTopItems) || draggedTopItems.length === 0
        || draggedTopItems.some(item => !item || item.type === 'arrow')) {
      clear();
      return null;
    }
    const draggedIds = new Set<string>(draggedTopItems.map(item => item.id));
    const draggedBoardIds = collectMovedBoardIds(draggedTopItems);
    const target = findTarget(clientX, clientY, draggedIds, draggedBoardIds);
    clear();
    if (!target) return null;
    const permission = getPermissionEntry(target.boardId);
    if (!permission || permission.allowed !== true) return null;
    return { target, boardId: target.boardId };
  }, [clear, findTarget, getPermissionEntry]);

  return useMemo(() => ({
    hover,
    drop,
    clear,
    clearPermissionCache,
    move: moveToBoard,
    dwellFeedbackTarget
  }), [clear, clearPermissionCache, drop, dwellFeedbackTarget, hover, moveToBoard]);
}
