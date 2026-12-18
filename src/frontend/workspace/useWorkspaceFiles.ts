import type { useColumnDisplay } from '../../cards/column/useColumnDisplay';
import { useWorkspaceFileFlows } from '../features/workspace/useWorkspaceFileFlows';
import { getBoardTitle } from '../../shared/domain/containerContent';
import { useEffect, useCallback, useMemo } from 'react';
import { isCopyableLinkAddress } from '../lib/linkAddress';
import { attachmentBasePath, attachmentDownloadUrl } from '../../cards/file/attachmentTransport';
import { useFilePreviewNavigation } from '../../cards/file/useFilePreviewNavigation';
import { SECTION_UNSORTED } from '../../shared/domain/itemSections';
import { collectFileAttachmentIds } from '../../shared/domain/attachmentReferences';
import { findWorkspaceItem } from './workspaceDrop';

interface WorkspaceFilesOptions {
  items: any[];
  unsortedItems: any[];
  boardAttachments: any;
  authState: any;
  currentBoardId: string;
  setCurrentBoardId: React.Dispatch<React.SetStateAction<string>>;
  sharedBoardMode: boolean;
  setSharedBoardMode: React.Dispatch<React.SetStateAction<boolean>>;
  boardLoaded: boolean;
  loadError: any;
  loadErrorBoardId: any;
  loadedBoardKey: any;
  stableBoardId: string;
  allItems: any;
  getItemDimensions: (item: any, fallbackSize?: number) => { width: any; height: any; };
  geometryVersion: number;
  operationCoordinator: any;
  stateRef: React.RefObject<any>;
  refreshBoard: any;
  homeBoardId: any;
  breadcrumbs: any;
  setBoardDataEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setFileRouteActorKey: React.Dispatch<React.SetStateAction<null>>;
  setFilePreviewOverlayOpen: React.Dispatch<React.SetStateAction<boolean>>;
  prepareEditorNavigationTicket: () => Promise<{ requestId: number; scope: any; } | null>;
  isEditorNavigationCurrent: (ticket: any) => boolean;
  recordCommittedLocation: (state?: any) => void;
  clearNavigationMessage: () => void;
  isUnsortedOpen: boolean;
  filePreviewNavigationRef: React.RefObject<any>;
  columnDisplay: ReturnType<typeof useColumnDisplay>;
  boardNamespace: "owner" | "shared";
  closeContextMenu: () => void;
  setItemActionNotice: React.Dispatch<any>;
  itemPresentationActorIdentity: string | null;
}

export function useWorkspaceFiles({
  items, unsortedItems, boardAttachments, authState, currentBoardId, setCurrentBoardId, sharedBoardMode,
  setSharedBoardMode, boardLoaded, loadError, loadErrorBoardId, loadedBoardKey, stableBoardId, allItems,
  getItemDimensions, geometryVersion, operationCoordinator, stateRef, refreshBoard, homeBoardId, breadcrumbs,
  setBoardDataEnabled, setFileRouteActorKey, setFilePreviewOverlayOpen, prepareEditorNavigationTicket,
  isEditorNavigationCurrent, recordCommittedLocation, clearNavigationMessage, isUnsortedOpen,
  filePreviewNavigationRef, columnDisplay, boardNamespace, closeContextMenu, setItemActionNotice,
  itemPresentationActorIdentity
}: WorkspaceFilesOptions) {
  const exportAttachmentIds = useMemo(() => collectFileAttachmentIds([...items, ...unsortedItems]), [items, unsortedItems]);
  const exportAttachmentBytes = useMemo(() => {
    let total = 0;
    for (const id of exportAttachmentIds) {
      const size = boardAttachments[id]?.size;
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return undefined;
      total += size;
    }
    return total;
  }, [boardAttachments, exportAttachmentIds]);
  const filePreviewNavigation = useFilePreviewNavigation({
    authState,
    currentBoardId,
    setCurrentBoardId,
    sharedBoardMode,
    setSharedBoardMode,
    boardLoaded,
    loadError,
    loadErrorBoardId,
    loadedBoardKey,
    stableBoardId,
    allItems,
    boardAttachments,
    getItemDimensions,
    geometryVersion,
    operationCoordinator,
    stateRef,
    refreshBoard,
    homeBoardId,
    boardTitle: (() => getBoardTitle(breadcrumbs[breadcrumbs.length - 1]?.title))(),
    setBoardDataEnabled,
    setFileRouteActorKey,
    setOverlayOpen: setFilePreviewOverlayOpen,
    prepareNavigation: prepareEditorNavigationTicket,
    isNavigationCurrent: isEditorNavigationCurrent,
    onHistoryCommit: recordCommittedLocation,
    onNavigationComplete: clearNavigationMessage
  });
  const dismissFilePreviewForNavigation = filePreviewNavigation.dismissForNavigation;
  const filePreviewRequest = filePreviewNavigation.request;
  const filePreviewReturnPath = (() => filePreviewRequest?.returnPath)();
  const filePreviewPhase = (() => filePreviewRequest?.phase)();
  const showUnsortedPanel = (() => isUnsortedOpen || (filePreviewPhase === 'open' && filePreviewNavigation.section === SECTION_UNSORTED))();
  useEffect(() => { filePreviewNavigationRef.current = filePreviewNavigation; }, [filePreviewNavigation, filePreviewNavigationRef]);
  useEffect(() => {
    if (!filePreviewNavigation.isOpen || filePreviewPhase !== 'open') return;
    if (filePreviewNavigation.containerId) columnDisplay.revealColumn(filePreviewNavigation.containerId);
  }, [columnDisplay, filePreviewNavigation.containerId, filePreviewNavigation.isOpen, filePreviewPhase]);
  const boardAttachmentPath = attachmentBasePath(boardNamespace, stableBoardId);
  const boardImages = useMemo(() => items
    .filter((item: any) => item.type === 'file' && item.data?.attachmentId && item.data?.imageAspectRatio > 0)
    .map((item: any) => ({
      id: item.id,
      name: item.data.title || 'Image',
      url: attachmentDownloadUrl(boardAttachmentPath, item.data.attachmentId)
    })), [boardAttachmentPath, items]);
  const { downloadFile, copyFileLink } = useWorkspaceFileFlows({ boardAttachmentPath, boardAttachments, closeContextMenu, setItemActionNotice });
  const copyLinkAddress = useCallback(async (item: any) => {
    const sourceUrl = item?.data?.url;
    const current: any = stateRef.current;
    if (item?.type !== 'link' || !item.id || !current?.boardLoaded
        || current.loadedBoardKey !== current.boardKey || current.actorIdentity !== itemPresentationActorIdentity) return;
    const liveItem = findWorkspaceItem(current.allItems, item.id);
    if (!liveItem || liveItem.data?.url !== sourceUrl || !isCopyableLinkAddress(sourceUrl)) {
      closeContextMenu();
      setItemActionNotice('This Link changed or is no longer available.');
      return;
    }
    const boardKey = current.boardKey;
    const actor = current.actorIdentity;
    closeContextMenu();
    try {
      await navigator.clipboard.writeText(sourceUrl);
      if (stateRef.current?.boardKey === boardKey && stateRef.current?.actorIdentity === actor) {
        setItemActionNotice('Link address copied.');
      }
    } catch {
      if (stateRef.current?.boardKey === boardKey && stateRef.current?.actorIdentity === actor) {
        setItemActionNotice({ message: 'Clipboard access is blocked. Copy this link:', url: sourceUrl });
      }
    }
  }, [closeContextMenu, itemPresentationActorIdentity, setItemActionNotice, stateRef]);

  return {
    dismissFilePreviewForNavigation, filePreviewReturnPath, filePreviewNavigation, exportAttachmentIds,
    exportAttachmentBytes, showUnsortedPanel, boardAttachmentPath, boardImages, downloadFile, copyFileLink,
    copyLinkAddress
  };
}
