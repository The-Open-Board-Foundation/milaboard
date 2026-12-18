import type { useBoardReferenceToolbarDrop } from '../features/boards/useBoardReferenceToolbarDrop';
import { pushWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useEffect, useCallback } from 'react';
import { getBoardReferenceId } from '../lib/boardReferences';
import { useToolbarBoardDwell } from '../features/boards/useToolbarBoardDwell';
import { useBoardNodeDwellHighlight } from '../features/boards/useBoardNodeDwellHighlight';
import { getBoardPathForId, getSharedBoardPath } from '../lib/routes';
import { findWorkspaceItem } from './workspaceDrop';

interface WorkspaceToolbarDwellOptions {
  boardReferenceToolbarDrop: ReturnType<typeof useBoardReferenceToolbarDrop>;
  stateRef: React.RefObject<any>;
  boardDropHoverRef: React.RefObject<any>;
  prepareBoardNavigation: (boardId: any) => Promise<any>;
  toolbarAuthUserId: any;
  toolbarDragStateRef: React.RefObject<any>;
  setToolbarDragSession: (next: any) => void;
  dismissFilePreviewForNavigation: () => void;
  lastBoardPathRef: React.RefObject<string | null>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  recordCommittedLocation: (state?: any) => void;
  setSharedBoardMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  toolbarDwellCancelRef: React.RefObject<any>;
  toolbarDwellScheduleRef: React.RefObject<any>;
}

export function useWorkspaceToolbarDwell({
  boardReferenceToolbarDrop, stateRef, boardDropHoverRef, prepareBoardNavigation, toolbarAuthUserId,
  toolbarDragStateRef, setToolbarDragSession, dismissFilePreviewForNavigation, lastBoardPathRef,
  setRefreshMessage, recordCommittedLocation, setSharedBoardMode, setIsSettingsOpen, setCurrentBoardId,
  toolbarDwellCancelRef, toolbarDwellScheduleRef
}: WorkspaceToolbarDwellOptions) {
  const prepareToolbarDwellTarget = useCallback((target: any) => boardReferenceToolbarDrop.prepareNavigation(target), [boardReferenceToolbarDrop]);
  const navigateToolbarDwellTarget = useCallback(async (target: any, prepared: any, isDwellCurrent: any) => {
    if (!isDwellCurrent()) return false;
    const beforeNavigation: any = stateRef.current;
    const hover = boardDropHoverRef.current;
    if (!beforeNavigation || hover.token !== target.token || hover.itemId !== target.itemId
        || hover.containerId !== target.containerId || hover.targetId !== target.boardId
        || prepared.actorIdentity !== beforeNavigation.actorIdentity
        || prepared.sourceBoardKey !== beforeNavigation.boardKey
        || prepared.sourceStableBoardId !== beforeNavigation.stableBoardId) return false;

    const freshTarget = await boardReferenceToolbarDrop.prepareNavigation(target);
    if (!isDwellCurrent() || freshTarget.status !== 'eligible' || freshTarget.targetBoardKey !== prepared.targetBoardKey
        || freshTarget.targetAccessRole !== prepared.targetAccessRole) return false;
    const current = await prepareBoardNavigation(target.boardId);
    if (!current || !isDwellCurrent()) return false;
    const latest: any = stateRef.current;
    const latestHover = boardDropHoverRef.current;
    const reference = findWorkspaceItem(latest?.allItems, target.itemId);
    const containerMatches = target.containerId
      ? latest?.allItems?.some((item: any) => item?.id === target.containerId && item.type === 'column'
        && item.data?.cards?.some((card: any) => card?.id === target.itemId))
      : !latest?.allItems?.some((item: any) => item?.type === 'column' && item.data?.cards?.some((card: any) => card?.id === target.itemId));
    if (!latest || latest.actorIdentity !== prepared.actorIdentity || latest.actorId !== toolbarAuthUserId || latest.boardKey !== prepared.sourceBoardKey
        || latest.stableBoardId !== prepared.sourceStableBoardId || !containerMatches
        || !latest.boardLoaded || latest.loadedBoardKey !== latest.boardKey
        || !['owner', 'editor'].includes(latest.accessRole) || latest.isReadOnly || latest.boardTrashed
        || !reference || getBoardReferenceId(reference) !== target.boardId
        || toolbarDragStateRef.current?.token !== target.token
        || toolbarDragStateRef.current?.actorIdentity !== latest.actorIdentity
        || toolbarDragStateRef.current?.authUserId !== toolbarAuthUserId
        || latestHover.token !== target.token || latestHover.itemId !== target.itemId
        || latestHover.containerId !== target.containerId || latestHover.targetId !== target.boardId
        || !isDwellCurrent()) return false;

    const targetIsShared = prepared.targetAccessRole !== 'owner';
    const title = reference.data?.label || latest.breadcrumbs.find((crumb: any) => crumb.id === target.boardId)?.title || 'Board';
    const nextPath = targetIsShared ? getSharedBoardPath(target.boardId)
      : getBoardPathForId(target.boardId, title, latest.homeBoardId);
    setToolbarDragSession((session: any) => session?.token === target.token
      ? {
        ...session,
        boardKey: prepared.targetBoardKey,
        actorIdentity: prepared.actorIdentity,
        authorizedFromBoardKey: prepared.sourceBoardKey,
        authorizedTargetKey: prepared.targetBoardKey,
        hasNavigated: true
      }
      : session);
    dismissFilePreviewForNavigation();
    lastBoardPathRef.current = nextPath;
    setRefreshMessage('');
    pushWorkspaceHistoryEntry(nextPath);
    recordCommittedLocation();
    setSharedBoardMode(targetIsShared);
    setIsSettingsOpen(false);
    setCurrentBoardId(target.boardId);
    return true;
  }, [boardDropHoverRef, boardReferenceToolbarDrop, dismissFilePreviewForNavigation, lastBoardPathRef, prepareBoardNavigation, recordCommittedLocation, setCurrentBoardId, setIsSettingsOpen, setRefreshMessage, setSharedBoardMode, setToolbarDragSession, stateRef, toolbarAuthUserId, toolbarDragStateRef]);
  const toolbarDwell = useToolbarBoardDwell({ prepareTarget: prepareToolbarDwellTarget, navigate: navigateToolbarDwellTarget });
  useEffect(() => {
    toolbarDwellCancelRef.current = toolbarDwell.cancel;
    toolbarDwellScheduleRef.current = toolbarDwell.schedule;
  }, [toolbarDwell.cancel, toolbarDwell.schedule, toolbarDwellCancelRef, toolbarDwellScheduleRef]);
  useBoardNodeDwellHighlight(toolbarDwell.feedbackTarget);
}
