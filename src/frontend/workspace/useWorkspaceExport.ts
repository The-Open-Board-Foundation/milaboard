import { getBoardTitle } from '../../shared/domain/containerContent';
import { useRef, useLayoutEffect, useCallback } from 'react';
import { useBoardExport } from '../features/exports/useBoardExport';
import { useBoardArchiveImport } from '../features/exports/useBoardArchiveImport';

interface WorkspaceExportOptions {
  itemPresentationActorIdentity: string | null;
  coordinatorBoardKey: string;
  stableBoardId: string;
  sharedBoardMode: boolean;
  boardLoaded: boolean;
  loadedBoardKey: any;
  breadcrumbs: any;
  operationCoordinator: any;
  boardNamespace: "owner" | "shared";
  boardIdentity: string;
  isReadOnly: boolean;
  isSettingsOpen: boolean;
  authState: any;
  accountName: any;
  setAllItems: (updater: any, imported?: boolean) => any;
  finishActiveEditor: any;
}

export function useWorkspaceExport({
  itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, sharedBoardMode, boardLoaded, loadedBoardKey,
  breadcrumbs, operationCoordinator, boardNamespace, boardIdentity, isReadOnly, isSettingsOpen, authState,
  accountName, setAllItems, finishActiveEditor
}: WorkspaceExportOptions) {
  const exportContextRef = useRef<any>(null);
  useLayoutEffect(() => {
    exportContextRef.current = {
      actorIdentity: itemPresentationActorIdentity,
      boardKey: coordinatorBoardKey,
      stableBoardId,
      namespace: sharedBoardMode ? 'shared' : 'owner',
      boardLoaded,
      loadedBoardKey,
      title: getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title)
    };
  }, [itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, sharedBoardMode, boardLoaded, loadedBoardKey, breadcrumbs]);
  const getExportScope = useCallback(() => {
    const { actorIdentity, boardKey, stableBoardId: id, namespace } = exportContextRef.current || {};
    return { actorIdentity, boardKey, stableBoardId: id, namespace };
  }, []);
  const getExportSnapshot = useCallback((scope: any) => {
    const current: any = exportContextRef.current;
    if (!current || current.actorIdentity !== scope.actorIdentity || current.boardKey !== scope.boardKey
      || current.stableBoardId !== scope.stableBoardId || current.namespace !== scope.namespace) return null;
    return { ...current, coordinator: operationCoordinator };
  }, [operationCoordinator]);
  const isExportCurrent = useCallback((scope: any) => {
    const current: any = exportContextRef.current;
    return Boolean(current && current.actorIdentity === scope.actorIdentity && current.boardKey === scope.boardKey
      && current.stableBoardId === scope.stableBoardId && current.namespace === scope.namespace
      && current.boardLoaded && current.loadedBoardKey === scope.boardKey);
  }, []);
  const exportScopeKey = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${boardNamespace}`)();
  const boardArchiveImport = useBoardArchiveImport({
    boardId: boardIdentity,
    isReadOnly: isReadOnly || !boardLoaded,
    isOpen: isSettingsOpen,
    accountEmail: authState?.email,
    accountName,
    setItems: setAllItems,
    flushBoard: async () => {
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'Could not save the imported board.');
      }
    }
  });
  const boardExport = useBoardExport({ getSnapshot: getExportSnapshot, getScope: getExportScope, finishActiveEditor, isCurrent: isExportCurrent, scopeKey: exportScopeKey });

  return {
    boardExport, boardArchiveImport
  };
}
