import { useCallback, useMemo, useRef } from 'react';

import { SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { createId } from '../../../shared/id';
import { api } from '../../lib/api';
import { getBoardReferenceId } from '../../lib/boardReferences';
import { resolveDropSpec, toolRegistry, isSupportedUnsortedToolbarDrop } from '../../tools/registry';
import { isValidColorSwatchData } from '../../../shared/domain/colorSwatch';
import { selectBoardAutoColor } from '../../../shared/domain/boardAutoColor';
import { sharedBoardPath } from '../../../shared/api/routes';
import { isBoardReferenceType } from '../../tools/cardCapabilities';

const cloneItems = (items: any) => structuredClone(items || []);

export function canEditPayload(payload: any, boardId: any) {
  return Boolean(payload
    && payload.boardId === boardId
    && payload.sharedBoardId === boardId
    && ['board', 'home'].includes(payload.kind)
    && ['owner', 'editor'].includes(payload.accessRole)
    && payload.readOnly !== true
    && payload.trashed !== true
    && payload.containerMode === 'board');
}

export function sourceCanSave(state: any) {
  return Boolean(state?.boardLoaded && state.loadedBoardKey === state.boardKey
    && ['owner', 'editor'].includes(state.accessRole)
    && !state.isReadOnly && !state.boardTrashed);
}

function currentReference(state: any, itemId: any, boardId: any, containerId: any = null) {
  let item = null;
  let currentContainerId = null;
  for (const candidate of state?.allItems || []) {
    if (candidate?.id === itemId) {
      item = candidate;
      break;
    }
    if (candidate?.type === 'column') {
      const nested = candidate.data?.cards?.find((card: any) => card?.id === itemId);
      if (nested) {
        item = nested;
        currentContainerId = candidate.id;
        break;
      }
    }
  }
  return Boolean(item && currentContainerId === containerId && isBoardReferenceType(item.type)
    && getBoardReferenceId(item) === boardId);
}

export function prependUnsorted(items: any, item: any) {
  const firstUnsorted = items.findIndex((candidate: any) => itemSection(candidate) === SECTION_UNSORTED);
  const index = firstUnsorted < 0 ? items.length : firstUnsorted;
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function useBoardReferenceToolbarDrop({ stateRef, operationCoordinator, onNotice }: any) {
  const permissionCacheRef = useRef(new Map<any, any>());

  const clearPermissionCache = useCallback(() => {
    permissionCacheRef.current.clear();
  }, []);

  const loadTarget = useCallback((boardId: any, { cached = false }: any = {}) => {
    const actor = stateRef.current?.actorIdentity;
    const cacheKey = `${actor || ''}\u0000${boardId}`;
    if (cached) {
      const entry = permissionCacheRef.current.get(cacheKey);
      if (entry) return entry;
    }
    const request = api.get(`${sharedBoardPath(boardId)}?intent=drop`, { cache: 'no-store' });
    if (cached) {
      permissionCacheRef.current.set(cacheKey, request);
      request.catch(() => {
        if (permissionCacheRef.current.get(cacheKey) === request) permissionCacheRef.current.delete(cacheKey);
      });
    }
    return request;
  }, [stateRef]);

  const canDrop = useCallback(async ({ itemId, boardId, rawType, containerId = null }: any) => {
    const source = stateRef.current;
    if (!sourceCanSave(source) || !isSupportedUnsortedToolbarDrop(rawType)
        || source.stableBoardId === boardId || !currentReference(source, itemId, boardId, containerId)) return false;
    try {
      const payload = await loadTarget(boardId, { cached: true });
      const current = stateRef.current;
      return Boolean(sourceCanSave(current) && current.actorIdentity === source.actorIdentity
        && current.boardKey === source.boardKey && current.stableBoardId === source.stableBoardId
        && currentReference(current, itemId, boardId, containerId) && canEditPayload(payload, boardId));
    } catch {
      return false;
    }
  }, [loadTarget, stateRef]);

  const prepareDropTarget = useCallback(async ({ itemId, boardId, rawType, containerId = null }: any) => {
    const source = stateRef.current;
    if (!sourceCanSave(source) || !isSupportedUnsortedToolbarDrop(rawType)
        || source.stableBoardId === boardId || !currentReference(source, itemId, boardId, containerId)) {
      return { status: 'ineligible' };
    }
    try {
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Finish saving this board before creating an item in another board.');
      }
      const current = stateRef.current;
      if (!sourceCanSave(current) || current.actorIdentity !== source.actorIdentity
          || current.boardKey !== source.boardKey || current.stableBoardId !== source.stableBoardId) return { status: 'stale' };
      if (!currentReference(current, itemId, boardId, containerId)) return { status: 'ineligible' };

      const payload = await loadTarget(boardId);
      const latest = stateRef.current;
      if (!sourceCanSave(latest) || latest.actorIdentity !== source.actorIdentity
          || latest.boardKey !== source.boardKey || latest.stableBoardId !== source.stableBoardId) return { status: 'stale' };
      if (!currentReference(latest, itemId, boardId, containerId)) return { status: 'ineligible' };
      if (!canEditPayload(payload, boardId)) return { status: 'ineligible' };
      return {
        status: 'eligible',
        targetBoardKey: payload.accessRole === 'owner' ? boardId : `shared:${boardId}`,
        targetAccessRole: payload.accessRole,
        actorIdentity: source.actorIdentity,
        sourceBoardKey: source.boardKey,
        sourceStableBoardId: source.stableBoardId,
        itemId,
        containerId,
        boardId
      };
    } catch (error: any) {
      if (error?.status === 403 || error?.status === 404) return { status: 'ineligible' };
      const latest = stateRef.current;
      if (!sourceCanSave(latest) || latest.actorIdentity !== source.actorIdentity
          || latest.boardKey !== source.boardKey || latest.stableBoardId !== source.stableBoardId) return { status: 'stale' };
      onNotice?.(error?.message || 'The target board could not be checked.');
      return { status: 'error' };
    }
  }, [loadTarget, onNotice, operationCoordinator, stateRef]);

  const prepareDrop = useCallback(async (input: any) => (await prepareDropTarget(input)).status,
    [prepareDropTarget]);

  const prepareNavigation = useCallback((input: any) => prepareDropTarget(input), [prepareDropTarget]);

  const createOnBoard = useCallback(async ({ itemId, boardId, rawType, containerId = null, creationData = null }: any) => {
    const source = stateRef.current;
    if (!sourceCanSave(source) || source.stableBoardId === boardId
        || !currentReference(source, itemId, boardId, containerId)) {
      onNotice?.('This board can no longer receive the item.');
      return false;
    }
    const spec = resolveDropSpec(rawType);
    const tool = toolRegistry[spec.type];
    if (!isSupportedUnsortedToolbarDrop(rawType) || !tool) {
      onNotice?.('This item cannot be placed in another board.');
      return false;
    }

    const isSourceCurrent = () => {
      const current = stateRef.current;
      return Boolean(sourceCanSave(current) && current.actorIdentity === source.actorIdentity
        && current.boardKey === source.boardKey && current.stableBoardId === source.stableBoardId
        && current.loadedBoardKey === source.loadedBoardKey
        && currentReference(current, itemId, boardId, containerId));
    };

    try {
      await operationCoordinator.flush();
      if (!isSourceCurrent()) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Finish saving this board before creating an item in another board.');
      }

      let payload = await loadTarget(boardId);
      if (!isSourceCurrent()) return false;
      if (!canEditPayload(payload, boardId)) {
        throw new Error('This board is read-only, unavailable, or cannot receive items.');
      }

      const targetKey = payload.accessRole === 'owner' ? boardId : `shared:${boardId}`;
      let target = operationCoordinator.getBoard(targetKey);
      if (!target) {
        operationCoordinator.registerBoard(targetKey, payload);
      } else {
        if (target.hasLocalChanges) {
          await operationCoordinator.flush();
          if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
            throw new Error(operationCoordinator.error || 'Finish saving the target board before adding an item.');
          }
          payload = await loadTarget(boardId);
          if (!isSourceCurrent() || !canEditPayload(payload, boardId)
              || (payload.accessRole === 'owner' ? boardId : `shared:${boardId}`) !== targetKey) {
            throw new Error('The target board changed before the item could be added.');
          }
          target = operationCoordinator.getBoard(targetKey);
        }
        if (typeof operationCoordinator.applyRemotePayload !== 'function') {
          throw new Error('The target board cannot be refreshed safely.');
        }
        await operationCoordinator.applyRemotePayload(targetKey, payload);
      }
      operationCoordinator.setBoardAccess?.(targetKey, payload.accessRole, payload);
      if (!isSourceCurrent()) return false;

      target = operationCoordinator.getBoard(targetKey);
      if (!target || target.hasLocalChanges || target.payload?.boardId !== boardId
          || target.payload?.sharedBoardId !== boardId || !canEditPayload(target.payload, boardId)) {
        throw new Error('The target board changed before the item could be added.');
      }

      const item = {
        id: createId(),
        type: spec.type,
        section: SECTION_UNSORTED,
        x: 0,
        y: 0,
        data: {
          ...tool.getInitialData(),
          ...spec.dataOverrides,
          ...(spec.type === 'color' && isValidColorSwatchData(creationData) ? creationData : {}),
          createdAt: Date.now()
        }
      };
      if (spec.type === 'board' && item.data.label?.trim()) Object.assign(item.data, selectBoardAutoColor({
        title: item.data.label, locale: stateRef.current?.locale,
        createdAt: target.payload?.createdAt, palette: target.payload?.defaultColorPalette, items: target.items
      }));
      operationCoordinator.observeBoard(targetKey, prependUnsorted(cloneItems(target.items), item));
      await operationCoordinator.flush();
      if (!isSourceCurrent()) return false;
      const saved = operationCoordinator.getBoard(targetKey);
      const created = saved?.payload?.items?.find((candidate: any) => candidate?.id === item.id);
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending || created?.type !== spec.type) {
        throw new Error(operationCoordinator.error || 'The item was not saved to the target board.');
      }
      return true;
    } catch (error: any) {
      if (isSourceCurrent()) onNotice?.(error?.message || 'The item could not be added to the target board.');
      return false;
    }
  }, [loadTarget, onNotice, operationCoordinator, stateRef]);

  return useMemo(() => ({ canDrop, prepareDrop, prepareNavigation, createOnBoard, clearPermissionCache }),
    [canDrop, prepareDrop, prepareNavigation, createOnBoard, clearPermissionCache]);
}
