import { findCardPlacement, resolveCardPlacement, updateCardPlacements } from '../features/boards/cardPlacements';
import { getFileImageFrameRatio, isValidImageAspectRatio } from '../../shared/domain/fileImageFrame';
import type { ToolItem } from '../tools/toolContext';
import { useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { useAttachmentUploads } from '../../cards/file/useAttachmentUploads';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { api } from '../lib/api';
import { toolRegistry } from '../tools/registry';
import { createId } from '../../shared/id';
import { attachmentsConfigPath } from '../../shared/api/routes';
import { isEditableUploadScope } from './workspaceScope';

export function useWorkspaceUploads({
  fileUploadScopeKey, isReadOnly, boardLoaded, stateRef, coordinatorBoardKey,
  itemPresentationActorIdentity, setAllItems, setSelectedItemIds, setIsUnsortedOpen,
  authState, stableBoardId, sharedBoardMode, maxAttachmentBytes, coordinatorBoard,
  uploadFilesRef, getItemDimensions
}: {
  fileUploadScopeKey: string;
  isReadOnly: boolean;
  boardLoaded: boolean;
  stateRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  setAllItems: (updater: any) => any;
  setSelectedItemIds: React.Dispatch<any>;
  setIsUnsortedOpen: (open: boolean) => void;
  authState: any;
  stableBoardId: string;
  sharedBoardMode: boolean;
  maxAttachmentBytes: number | null;
  coordinatorBoard: any;
  uploadFilesRef: React.RefObject<any>;
  getItemDimensions: (item: any, fallbackSize?: number) => { width: number; height: number };
}) {
  const createUploadedFileItem = useCallback((attachment: any, placement: any, uploadScope: any, imageDimensions: any) => {
    if (uploadScope !== fileUploadScopeKey || isReadOnly || !boardLoaded) return false;
    const imageAspectRatio = imageDimensions?.width > 0 && imageDimensions?.height > 0
      ? imageDimensions.width / imageDimensions.height : null;
    const withImageLayout = (data: any, fitNaturalWidth: boolean) => {
      const next = { ...data };
      delete next.imageAspectRatio;
      delete next.imageFrameAspectRatio;
      if (!isValidImageAspectRatio(imageAspectRatio)) return next;
      const currentWidth = Number.isFinite(data.width) && data.width > 0 ? data.width : toolRegistry.file.getInitialData().width;
      const width = fitNaturalWidth ? Math.min(currentWidth, imageDimensions.width) : currentWidth;
      const frame = data.imageFrameAspectRatio;
      const imageFrameAspectRatio = !fitNaturalWidth && isValidImageAspectRatio(frame) && isValidImageAspectRatio(width / frame)
        ? frame : undefined;
      const ratio = getFileImageFrameRatio({ imageAspectRatio, imageFrameAspectRatio }) ?? imageAspectRatio;
      return { ...next, width, height: width / ratio, imageAspectRatio,
        ...(imageFrameAspectRatio === undefined ? {} : { imageFrameAspectRatio }) };
    };
    const target = { itemId: placement?.targetId, columnId: placement?.targetColumnId };
    const matchesAttachment = (card: ToolItem) => card.type === 'file'
      && card.data?.attachmentId === placement.expectedAttachmentId;
    const findTarget = (items: any) => Boolean(target.itemId) && Boolean(resolveCardPlacement(items, target, matchesAttachment));
    function replaceFileAttachment() {
      return setAllItems((previous: any) => updateCardPlacements(previous, [target], matchesAttachment,
        data => withImageLayout({ ...data, attachmentId: attachment.id }, false)));
    }
    if (placement?.targetId) {
      const current: any = stateRef.current;
      if (!isEditableUploadScope(current, coordinatorBoardKey, itemPresentationActorIdentity)) return false;
      if (placement.offset === 0) return replaceFileAttachment();
    }
    function insertFileItem() {
      const id = createId();
      const defaults = withImageLayout(toolRegistry.file.getInitialData(), true);
      const offset = Math.max(0, Number(placement?.offset) || 0) * 24;
      const section = placement?.section === SECTION_CANVAS ? SECTION_CANVAS : SECTION_UNSORTED;
      const item = {
        id,
        type: 'file',
        section,
        x: section === SECTION_CANVAS ? Math.round((placement?.x || 0) - defaults.width / 2 + offset) : 0,
        y: section === SECTION_CANVAS ? Math.round((placement?.y || 0) - defaults.height / 2 + offset) : 0,
        data: { ...defaults, attachmentId: attachment.id, title: '' }
      };
      const accepted = setAllItems((current: any) => placement?.targetId && !findTarget(current)
        ? current
        : section === SECTION_UNSORTED ? [item, ...current] : [...current, item]);
      if (accepted === false) return false;
      if (section === SECTION_CANVAS) setSelectedItemIds([id]);
      if (section === SECTION_UNSORTED) setIsUnsortedOpen(true);
      return true;
    }

    return insertFileItem();
  }, [boardLoaded, coordinatorBoardKey, fileUploadScopeKey, isReadOnly, itemPresentationActorIdentity, setAllItems, setIsUnsortedOpen, setSelectedItemIds, stateRef]);

  function getAttachmentUploadOptions(): Parameters<typeof useAttachmentUploads>[0] {
    return {
      actorKey: authState?.homeBoardId || authState?.email || authState?.username,
      boardId: stableBoardId,
      namespace: sharedBoardMode ? 'shared' : 'owner',
      canEdit: !isReadOnly && boardLoaded,
      maxFileBytes: maxAttachmentBytes,
      confirmedAttachments: coordinatorBoard?.payload?.attachments || {},
      onCreateFile: createUploadedFileItem
    };
  }

  const { uploads, pendingAttachments, uploadFiles, cancelUpload, retryUpload, dismissUploads } = useAttachmentUploads(getAttachmentUploadOptions());
  useLayoutEffect(() => {
    uploadFilesRef.current = uploadFiles;
    return () => { if (uploadFilesRef.current === uploadFiles) uploadFilesRef.current = null; };
  }, [uploadFiles, uploadFilesRef]);
  const uploadToFileCard = useCallback((targetId: any, expectedAttachmentId: any, files: any, rasterOnly = false) => {
    const current: any = stateRef.current;
    if (!isEditableUploadScope(current, coordinatorBoardKey, itemPresentationActorIdentity)) return;
    const placement = findCardPlacement(current.allItems, targetId, card => card.type === 'file');
    if (!placement || placement.parent?.data?.locked || placement.card.data?.locked
        || placement.card.data?.attachmentId !== expectedAttachmentId) return;
    const container = placement.parent ?? placement.card;
    const dimensions = getItemDimensions(container);
    uploadFiles(files, {
      targetId,
      targetColumnId: placement.parent?.id,
      expectedAttachmentId,
      rasterOnly,
      section: itemSection(container),
      x: (container.x ?? 0) + dimensions.width / 2,
      y: (container.y ?? 0) + dimensions.height / 2
    });
  }, [coordinatorBoardKey, getItemDimensions, itemPresentationActorIdentity, stateRef, uploadFiles]);
  // Images from the Add image menu go to the board's Unsorted panel.
  const addImageFilesToCanvas = useCallback((files: File[]) => {
    uploadFiles(files, { section: SECTION_UNSORTED });
  }, [uploadFiles]);
  const fileCardActions = useMemo(() => ({
    uploadPlaceholder: (id: any, files: any) => uploadToFileCard(id, null, files),
    replaceImage: (id: string, attachmentId: string, files: FileList, options?: { rasterOnly?: boolean }) => uploadToFileCard(id, attachmentId, files, options?.rasterOnly)
  }), [uploadToFileCard]);
  const boardAttachments = useMemo(() => ({ ...pendingAttachments, ...coordinatorBoard?.payload?.attachments }), [coordinatorBoard?.payload?.attachments, pendingAttachments]);
  return { boardAttachments, uploadFiles, uploadToFileCard, addImageFilesToCanvas, fileCardActions, uploads, cancelUpload, retryUpload, dismissUploads };
}

export function useWorkspaceAttachmentLimit(attachmentActorKey: string | null) {
  const [attachmentLimitState, setAttachmentLimitState] = useState<{ actorKey: string | null; value: number | null }>({ actorKey: null, value: null });
  const maxAttachmentBytes = attachmentLimitState.actorKey === attachmentActorKey ? attachmentLimitState.value : null;
  useEffect(() => {
    if (!attachmentActorKey) return undefined;
    const controller = new AbortController();
    let active = true;
    api.get(attachmentsConfigPath, { signal: controller.signal })
      .then(config => { if (active) setAttachmentLimitState({ actorKey: attachmentActorKey, value: Number.isSafeInteger(config?.maxFileBytes) && config.maxFileBytes > 0 ? config.maxFileBytes : null }); })
      .catch(() => { if (active) setAttachmentLimitState({ actorKey: attachmentActorKey, value: null }); });
    return () => { active = false; controller.abort(); };
  }, [attachmentActorKey]);
  return maxAttachmentBytes;
}
