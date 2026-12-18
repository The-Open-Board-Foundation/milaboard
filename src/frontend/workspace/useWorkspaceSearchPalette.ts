import { getBoardTitle } from '../../shared/domain/containerContent';
import { useEffect, useCallback, useMemo } from 'react';
import useCanvasSearchFormulaValues from '../../cards/table/useCanvasSearchFormulaValues';
import { collectSearchDocuments } from '../../shared/domain/search';
import { isValidLabelId } from '../../shared/domain/linkLabels';
import { getContentCounts } from '../../shared/domain/contentCounts';

interface WorkspaceSearchPaletteOptions {
  itemPresentationActorIdentity: string | null;
  coordinatorBoardKey: string;
  stableBoardId: string;
  loadedBoardKey: any;
  allItems: any;
  boardLoaded: boolean;
  loadError: any;
  boardTrashed: any;
  searchNavigation: any;
  isSearchOpen: boolean;
  authState: any;
  sharedBoardMode: boolean;
  breadcrumbs: any;
  boardAttachments: any;
  searchLaunch: any;
  setSearchLaunch: React.Dispatch<any>;
  setIsSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useWorkspaceSearchPalette({
  itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, loadedBoardKey, allItems, boardLoaded,
  loadError, boardTrashed, searchNavigation, isSearchOpen, authState, sharedBoardMode, breadcrumbs,
  boardAttachments, searchLaunch, setSearchLaunch, setIsSearchOpen
}: WorkspaceSearchPaletteOptions) {
  function getCanvasSearchScope() {
    const canvasSearchFormulaScope = `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${loadedBoardKey || ''}`;
    return { canvasSearchFormulaScope };
  }

  const { canvasSearchFormulaScope } = getCanvasSearchScope();

  function getFormulaSearchOptions(): Parameters<typeof useCanvasSearchFormulaValues>[0] {
    return {
      items: allItems,
      enabled: Boolean(boardLoaded && loadedBoardKey === coordinatorBoardKey && !loadError && !boardTrashed
        && searchNavigation.searchContext?.query?.trim() && !searchNavigation.searchContext?.labelId),
      scopeKey: canvasSearchFormulaScope
    };
  }

  const canvasSearchFormulaValues = useCanvasSearchFormulaValues(getFormulaSearchOptions());
  const optimisticSearchBoard = useMemo(() => isSearchOpen && boardLoaded && authState && authState !== false ? {
    actorKey: authState.homeBoardId || authState.email || authState.username,
    boardId: stableBoardId,
    namespace: sharedBoardMode ? 'shared' : 'owner',
    title: getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title),
    pathLabel: breadcrumbs.map((crumb: any) => getBoardTitle(crumb.title)).filter(Boolean).join(' / '),
    icon: breadcrumbs[breadcrumbs.length - 1]?.icon,
    color: breadcrumbs[breadcrumbs.length - 1]?.color,
    ...getContentCounts(allItems),
    documents: collectSearchDocuments(allItems, { attachments: boardAttachments })
  } : null, [allItems, authState, boardAttachments, boardLoaded, breadcrumbs, isSearchOpen, sharedBoardMode, stableBoardId]);
  function getSearchLaunch() {
    const workspaceSearchActorKey = authState?.homeBoardId || authState?.email || authState?.username;
    const activeSearchLaunch: any = searchLaunch
      && searchLaunch.actorKey === workspaceSearchActorKey
      && searchLaunch.boardId === stableBoardId
      && searchLaunch.boardKey === coordinatorBoardKey
      && searchLaunch.namespace === (sharedBoardMode ? 'shared' : 'owner')
      ? searchLaunch : null;
    const routeSearchParams = new URLSearchParams(window.location.search);
    const routeLabelId = routeSearchParams.get('filter_label');
    const initialSearchLabelId = activeSearchLaunch?.labelId || (isValidLabelId(routeLabelId) ? routeLabelId : null);
    return { workspaceSearchActorKey, activeSearchLaunch, routeSearchParams, initialSearchLabelId };
  }

  const { workspaceSearchActorKey, activeSearchLaunch, routeSearchParams, initialSearchLabelId } = getSearchLaunch();

  const closeSearchPalette = useCallback(() => {
    setSearchLaunch(null);
    setIsSearchOpen(false);
  }, [setIsSearchOpen, setSearchLaunch]);

  useEffect(() => {
    if (!isSearchOpen) return undefined;
    // Allow Escape while the search panel chunk is still loading.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing
          || document.querySelector('[data-workspace-search-dialog]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeSearchPalette();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [closeSearchPalette, isSearchOpen]);

  return {
    canvasSearchFormulaValues, workspaceSearchActorKey, activeSearchLaunch, optimisticSearchBoard,
    routeSearchParams, initialSearchLabelId, closeSearchPalette
  };
}
