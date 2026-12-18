import type { useColumnDisplay } from '../../cards/column/useColumnDisplay';
import type { NestedSelection } from '../tools/toolContext';
import { pushWorkspaceHistoryEntry, replaceWorkspaceHistoryEntry } from '../lib/workspaceHistory';
import { useCallback } from 'react';
import { useSearchNavigation } from '../features/search/useSearchNavigation';
import { itemSection } from '../../shared/domain/itemSections';
import { isValidLabelId } from '../../shared/domain/linkLabels';
import { api } from '../lib/api';
import { getBoardPathForId, getSharedBoardPath } from '../lib/routes';
import { boardPathFor, boardReferenceOriginalLocationPath } from '../../shared/api/routes';
import { findWorkspaceItem } from './workspaceDrop';
import { canFindOriginalBoard, isSameLoadedBoardSource } from './workspaceScope';

interface WorkspaceSearchNavigationOptions {
  homeBoardId: any;
  sharedBoardMode: boolean;
  stableBoardId: string;
  setSelectedItemIds: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  setAttachedThreadSelection: React.Dispatch<any>;
  setEditingItemId: React.Dispatch<any>;
  dismissFilePreviewForNavigation: () => void;
  recordCommittedLocation: (state?: any) => void;
  setSearchLaunch: React.Dispatch<any>;
  setRefreshMessage: React.Dispatch<React.SetStateAction<string>>;
  setSharedBoardMode: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  lastBoardPathRef: React.RefObject<string | null>;
  setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authState: any;
  currentBoardId: string;
  boardNamespace: "owner" | "shared";
  loadedBoardKey: any;
  coordinatorBoardKey: string;
  boardLoaded: boolean;
  loadError: any;
  allItems: any;
  operationCoordinator: any;
  centerOnItem: (item: any, gridSize: any, point?: any) => void;
  gridSize: number;
  boardRef: React.RefObject<any>;
  setTransform: (updater: any, mode?: string, metadata?: any) => void;
  selectedItemIds: any;
  nestedSelection: NestedSelection | null;
  setIsUnsortedOpen: (value: boolean) => void;
  columnDisplay: ReturnType<typeof useColumnDisplay>;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  stateRef: React.RefObject<any>;
  closeContextMenu: () => void;
  setItemActionNotice: React.Dispatch<any>;
}

export function useWorkspaceSearchNavigation({
  homeBoardId, sharedBoardMode, stableBoardId, setSelectedItemIds, setNestedSelection, setAttachedThreadSelection,
  setEditingItemId, dismissFilePreviewForNavigation, recordCommittedLocation, setSearchLaunch, setRefreshMessage,
  setSharedBoardMode, setCurrentBoardId, lastBoardPathRef, setIsSettingsOpen, setIsSearchOpen, authState,
  currentBoardId, boardNamespace, loadedBoardKey, coordinatorBoardKey, boardLoaded, loadError, allItems,
  operationCoordinator, centerOnItem, gridSize, boardRef, setTransform, selectedItemIds, nestedSelection,
  setIsUnsortedOpen, columnDisplay, prepareEditorNavigationTicket, isEditorNavigationCurrent, stateRef,
  closeContextMenu, setItemActionNotice
}: WorkspaceSearchNavigationOptions) {
  const navigateToSearchBoard: (target: { boardId: string, namespace: string, title?: string }, options?: { query?: string, labelId?: string | null, context?: string | null, match?: { itemId?: string, containerId?: string | null, section?: string } | null }) => void = useCallback((target, options: Record<string, any> = {}) => {
    const { query, match, labelId, context } = options;
    const params = new URLSearchParams();
    if (query?.trim()) {
      params.set('filter_query', query.trim());
      if (isValidLabelId(labelId)) params.set('filter_label', labelId);
    }
    if (match?.itemId) params.set('filter_id', match.itemId);
    if (match?.containerId) params.set('filter_container', match.containerId);
    if (match?.section) params.set('filter_section', match.section);
    if (context === 'search') params.set('filter_context', 'search');
    const path = target.namespace === 'shared'
      ? getSharedBoardPath(target.boardId)
      : getBoardPathForId(target.boardId, target.title, homeBoardId);
    const currentIdentity = `${sharedBoardMode ? 'shared' : 'owner'}:${stableBoardId}`;
    const targetIdentity = `${target.namespace}:${target.boardId}`;
    const nextUrl = params.size ? `${path}?${params.toString()}` : path;
    if (context === 'search' && query?.trim()) {
      const sourceUrl = new URL(window.location.href);
      for (const key of ['filter_id', 'filter_ids', 'filter_container', 'filter_section', 'filter_label']) {
        sourceUrl.searchParams.delete(key);
      }
      sourceUrl.searchParams.set('filter_query', query.trim());
      sourceUrl.searchParams.set('filter_context', 'search');
      if (isValidLabelId(labelId)) sourceUrl.searchParams.set('filter_label', labelId);
      replaceWorkspaceHistoryEntry(`${sourceUrl.pathname}${sourceUrl.search}${sourceUrl.hash}`);
      if (currentIdentity !== targetIdentity) {
        setSelectedItemIds([]);
        setNestedSelection(null);
        setAttachedThreadSelection(null);
        setEditingItemId(null);
      }
    }
    dismissFilePreviewForNavigation();
    pushWorkspaceHistoryEntry(nextUrl);
    recordCommittedLocation();
    setSearchLaunch(null);
    setRefreshMessage('');
    if (currentIdentity !== targetIdentity) {
      setSharedBoardMode(target.namespace === 'shared');
      setCurrentBoardId(target.boardId);
    }
    lastBoardPathRef.current = path;
    setIsSettingsOpen(false);
    setIsSearchOpen(Boolean(query?.trim()));
    return nextUrl;
  }, [dismissFilePreviewForNavigation, homeBoardId, lastBoardPathRef, recordCommittedLocation, setAttachedThreadSelection, setCurrentBoardId, setEditingItemId, setIsSearchOpen, setIsSettingsOpen, setNestedSelection, setRefreshMessage, setSearchLaunch, setSelectedItemIds, setSharedBoardMode, sharedBoardMode, stableBoardId]);

  const searchNavigation: any = useSearchNavigation({
    actorKey: (() => authState?.homeBoardId || authState?.email || authState?.username)(),
    boardId: currentBoardId,
    namespace: boardNamespace,
    stableBoardId,
    loadedBoardKey,
    boardKey: coordinatorBoardKey,
    boardLoaded,
    loadError,
    allItems,
    operationCoordinator,
    centerOnItem,
    gridSize,
    boardRef,
    setTransform,
    setSelectedItemIds,
    selectedItemIds,
    nestedSelection,
    setNestedSelection,
    setEditingItemId,
    setIsUnsortedOpen,
    setIsSearchOpen,
    revealColumn: columnDisplay.revealColumn,
    navigateToBoard: navigateToSearchBoard,
    prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent,
    onHistoryCommit: recordCommittedLocation
  });
  const chooseSearchResult = searchNavigation.chooseSearchResult;
  const findOriginalBoard = useCallback(async (shortcut: any) => {
    const source: any = stateRef.current;
    const targetBoardId = shortcut?.data?.targetBoardId;
    const currentShortcut = findWorkspaceItem(source?.allItems, shortcut?.id);
    const sourceIsCurrent = (current: any) => isSameLoadedBoardSource(current, source);
    const shortcutIsCurrent = (current: any) => {
      const latestShortcut = findWorkspaceItem(current?.allItems, shortcut?.id);
      return latestShortcut?.type === 'shortcut' && latestShortcut.data?.targetBoardId === targetBoardId;
    };
    const unavailable = (ticket: any = null) => {
      if (!sourceIsCurrent(stateRef.current) || (ticket && !isEditorNavigationCurrent(ticket))) return false;
      closeContextMenu();
      setItemActionNotice('The original board is not available.');
      return false;
    };
    if (!canFindOriginalBoard(source, currentShortcut, targetBoardId)) return unavailable();

    closeContextMenu();
    let ticket: any = null;
    const isLive = (candidate: any) => isEditorNavigationCurrent(candidate) && sourceIsCurrent(stateRef.current);
    const flushSavedBoard = async () => {
      try {
        await operationCoordinator.flush();
      } catch (error: any) {
        if (isLive(ticket)) {
          setItemActionNotice(error?.message || 'Board changes could not be saved. The original board was not opened.');
        }
        return false;
      }
      if (!isLive(ticket)) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending
          || operationCoordinator.getBoard(source.boardKey)?.hasLocalChanges || !shortcutIsCurrent(stateRef.current)) {
        setItemActionNotice(operationCoordinator.error || 'Save board changes before finding the original board.');
        return false;
      }
      return true;
    };
    const isValidLocation = (location: any) => Boolean(location && location.targetBoardId === targetBoardId
      && location.parentBoardId && ['owner', 'shared'].includes(location.namespace)
      && ['canvas', 'unsorted'].includes(location.section));
    const lookupOnce = async (): Promise<any> => {
      const lookupRevision = operationCoordinator.getBoard(source.boardKey)?.revision;
      const location = await api.get(boardReferenceOriginalLocationPath(targetBoardId), { cache: 'no-store' });
      if (!isLive(ticket)) return { result: false };
      if (!isValidLocation(location)) return { result: unavailable(ticket) };
      const parentPayload = await api.get(boardPathFor(location.namespace === 'shared', location.parentBoardId), { cache: 'no-store' });
      if (!isLive(ticket)) return { result: false };
      if (!parentPayload || parentPayload.boardId !== location.parentBoardId) return { result: unavailable(ticket) };

      // A move can start while either lookup is pending. Finish any new edit,
      // drain its writes, and retry if the source board changed in the meantime.
      const refreshedTicket = await prepareEditorNavigationTicket();
      if (!refreshedTicket || !isLive(refreshedTicket)) return { result: false };
      ticket = refreshedTicket;
      if (!(await flushSavedBoard())) return { result: false };
      return { location, parentPayload, stable: operationCoordinator.getBoard(source.boardKey)?.revision === lookupRevision };
    };
    const openOriginal = async (location: any, parentPayload: any) => {
      const container: any = location.containerId
        ? parentPayload.items?.find((item: any) => item?.id === location.containerId && item.type === 'column')
        : null;
      const original = container
        ? container.data?.cards?.find((card: any) => card?.id === targetBoardId && card.type === 'board')
        : parentPayload.items?.find((item: any) => item?.id === targetBoardId && item.type === 'board');
      const containingItem = container || original;
      if (!original || itemSection(containingItem) !== location.section) return unavailable(ticket);
      if (!shortcutIsCurrent(stateRef.current)) return false;

      return await chooseSearchResult({
        boardId: location.parentBoardId,
        namespace: location.namespace,
        title: parentPayload.breadcrumbs?.at(-1)?.title || 'Board'
      }, {
        itemId: targetBoardId,
        containerId: location.containerId || null,
        section: location.section,
        type: 'board'
      });
    };
    try {
      // Finish the active editor and all queued board writes before asking the
      // server for the original placement. The server only knows saved moves.
      ticket = await prepareEditorNavigationTicket();
      if (!ticket || !isLive(ticket)) return false;
      if (!(await flushSavedBoard())) return false;

      let lookup: any = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        lookup = await lookupOnce();
        if ('result' in lookup) return lookup.result;
        if (lookup.stable) break;
      }
      if (!lookup.stable) {
        setItemActionNotice('The original board location is still changing. Try again after the save completes.');
        return false;
      }
      return await openOriginal(lookup.location, lookup.parentPayload);
    } catch {
      return unavailable(ticket);
    }
  }, [chooseSearchResult, closeContextMenu, isEditorNavigationCurrent, operationCoordinator, prepareEditorNavigationTicket, setItemActionNotice, stateRef]);

  return {
    searchNavigation, findOriginalBoard
  };
}
