import { getFileImageFrameRatio } from '../../shared/domain/fileImageFrame';
import { elementsAtOverviewPoint } from '../../frontend/features/canvas/overviewPointerTargets';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { getNoteText } from '../../shared/domain/noteContent';
import { itemSection } from '../../shared/domain/itemSections';
import { isRasterImageMime } from './rasterImageUtils';
import { checkCommentDraftScopeChange, enumerateCommentReplyDraftScopesForItem } from '../comment/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../../frontend/features/notes/editorDraftRecovery';
import { restoreCancelledInteraction } from '../../frontend/features/canvas/interactions/boardState';

const findFile = (items: any, id: any) => {
  for (const item of items || []) {
    if (item.id === id) return { item, container: null };
    if (item.type === 'column') {
      const card = item.data?.cards?.find((entry: any) => entry.id === id);
      if (card) return { item: card, container: item };
    }
  }
  return null;
};

function buildReplacementItem(source: any, target: any) {
  const sourceData = source.data || {}, targetData = target.data || {};
  const sourceHasCaption = sourceData.showCaption === true && Boolean(getNoteText({ content: sourceData.caption }).trim());
  const ratio = getFileImageFrameRatio(sourceData);
  const width = targetData.width;
  return { ...source, data: { ...sourceData,
    ...(Number.isFinite(width) && width > 0 ? { width } : {}),
    ...(Number.isFinite(width) && width > 0 && ratio ? { height: width / ratio } : {}),
    showCaption: targetData.showCaption === true,
    caption: sourceHasCaption ? sourceData.caption : targetData.caption,
    locked: targetData.locked === true,
    attachedComments: mergedImageComments(sourceData, targetData)
  } };
}

function hasImageReplacementAccess(live: any, entry: any) {
  return live && !live.isReadOnly && live.canWriteBoardItems === true && live.boardKey === entry.boardKey
    && live.actorIdentity === entry.actorIdentity && live.stableBoardId === entry.stableBoardId
    && live.loadedBoardKey === live.boardKey && live.boardLoaded;
}

function isCurrentImageDrop(entry: any, drag: any, target: any) {
  return entry?.ready && entry.drag === drag && target?.item.id === entry.targetId
    && drag.items?.length === 1 && drag.items[0].id === entry.sourceId;
}

function isImageTarget(target: ReturnType<typeof findFile>, sourceId: string, attachments: any) {
  if (!target || target.item.id === sourceId || target.item.type !== 'file') return false;
  const attachmentId = target.item.data?.attachmentId;
  return attachmentId === null || isRasterImageMime(attachments?.[attachmentId]?.mimeType);
}

function hasReplacementCandidate(items: any[], sourceId: string) {
  const isCandidate = (item: any) => item.id !== sourceId && item.type === 'file';
  return (items || []).some(item => isCandidate(item)
    || (item.type === 'column' && Array.isArray(item.data?.cards) && item.data.cards.some(isCandidate)));
}

function isSameHover(previous: any, drag: any, node: Element, x: number, y: number) {
  return previous?.drag === drag && previous.node === node
    && (previous.ready || (previous.x === x && previous.y === y));
}

function replacementBoardFields(live: any) {
  return {
    boardKey: live?.boardKey, actorIdentity: live?.actorIdentity,
    stableBoardId: live?.stableBoardId, namespace: live?.namespace
  };
}

// Replacing an image moves the source into the target's position. The target
// is removed so the board operation records it in Trash and undo restores it.
function replaceImage(items: any, sourceId: any, targetId: any, expectedSourceAttachment: any, expectedTargetAttachment: any, sourcePosition: any) {
  const source = findFile(items, sourceId);
  const target = findFile(items, targetId);
  if (!source || source.container || source.item.type !== 'file' || target?.item.type !== 'file'
      || source.item.data?.attachmentId !== expectedSourceAttachment || target.item.data?.attachmentId !== expectedTargetAttachment) return items;
  const moved = buildReplacementItem(source.item, target.item);
  let next;
  if (target.container) {
    delete moved.x; delete moved.y; delete moved.section;
    next = items.filter((item: any) => item.id !== sourceId).map((item: any) => item.id === target.container.id
      ? { ...item, data: { ...item.data, cards: item.data.cards.map((card: any) => card.id === targetId ? moved : card) } } : item);
  } else {
    moved.x = target.item.x; moved.y = target.item.y; moved.section = target.item.section;
    next = items.filter((item: any) => item.id !== sourceId).map((item: any) => item.id === targetId ? moved : item);
  }
  const destinationSection = itemSection(target.container || moved);
  next = next.map((item: any) => {
    if (item.type !== 'arrow') return item;
    const data = { ...item.data };
    for (const end of ['start', 'end']) {
      const id = `${end}Id`, point = `${end}Point`;
      if (data[id] === targetId) data[id] = sourceId;
      if (data[id] === sourceId && itemSection(item) !== destinationSection) {
        data[id] = null;
        delete data[`${end}Anchor`];
        data[point] = { x: sourcePosition.startX + sourcePosition.width / 2, y: sourcePosition.startY + sourcePosition.height / 2 };
      }
    }
    return { ...item, data };
  });
  return keepSectionRenderableArrows(next);
}

function mergedImageComments(source: any, target: any) {
  return [...(source?.attachedComments || []), ...(target?.attachedComments || [])];
}

function imageReplacementScopeOptions(boardScope: string, itemId: string, container: any) {
  const containerId = container?.id;
  return { boardScope, rootItemId: containerId || itemId, container: containerId || null };
}

function getDropOwnerId(owner: Element) {
  return owner.getAttribute('data-board-item-id') || owner.getAttribute('data-unsorted-item-id');
}

function boardDraftScope(live: any) {
  return `${live.namespace === 'shared' ? 'shared:' : ''}${live.stableBoardId || ''}`;
}

function scopesForReplacement(boardScope: string, items: any, sourceItem: any, targetItem: any) {
  const source = findFile(items, sourceItem.id);
  const targetFile = findFile(items, targetItem.id);
  if (!source || source.container || source.item.type !== 'file' || !targetFile || targetFile.item.type !== 'file') return null;
  const sourceScopes = enumerateCommentReplyDraftScopesForItem(source.item, { boardScope });
  const targetScopes = enumerateCommentReplyDraftScopesForItem(targetFile.item,
    imageReplacementScopeOptions(boardScope, targetFile.item.id, targetFile.container));
  if (!sourceScopes || !targetScopes) return null;
  const merged = { ...source.item, data: { ...source.item.data,
    attachedComments: mergedImageComments(source.item.data, targetFile.item.data) } };
  const destinationScopes = enumerateCommentReplyDraftScopesForItem(merged,
    imageReplacementScopeOptions(boardScope, merged.id, targetFile.container));
  return destinationScopes ? { sourceScopes: [...sourceScopes, ...targetScopes], destinationScopes } : null;
}

function replacementBlockMessage(blockReason: any) {
  return blockReason === 'access-changed'
        ? 'Board access changed. Reload the board before replacing this file.'
        : blockReason === 'data-changed'
          ? 'A file or comment thread changed. Reload the board before replacing this file.'
          : commentDraftBlockMessage(blockReason);
}

export function useImageReplacementDrop({ stateRef, setAllItems, attachments, setSelectedItemIds, setNestedSelection, onNotice }: any) {
  const editorDraftRecovery = useEditorDraftRecovery();
  const hoverRef = useRef<any>(null);
  const attachmentsRef = useRef(attachments);
  useLayoutEffect(() => { attachmentsRef.current = attachments; }, [attachments]);
  const clear = useCallback(() => {
    const hover: any = hoverRef.current;
    if (!hover) return;
    clearTimeout(hover.timer);
    hover.node.removeAttribute('data-image-replacement-ready');
    hoverRef.current = null;
  }, []);
  useEffect(() => () => clear(), [clear]);

  const findTarget = useCallback((x: any, y: any, sourceId: any, allowReadOnly = false) => {
    const live = stateRef.current;
    if (!live || (!allowReadOnly && live.isReadOnly) || !live.boardLoaded || live.loadedBoardKey !== live.boardKey) return null;
    if (!hasReplacementCandidate(live.allItems, sourceId)) return null;
    for (const element of elementsAtOverviewPoint(x, y)) {
      if (element.closest('[role="dialog"], [role="menu"], [data-toolbar-size]')) return null;
      if (element.matches('[data-overview-previews]')) return null;
      const owner = element.closest('[data-board-item-id], [data-unsorted-item-id]');
      if (!owner || getDropOwnerId(owner) === sourceId) continue;
      const node = element.closest('[data-image-replacement-target]');
      if (!node) return null;
      const target = findFile(live.allItems, node.getAttribute('data-image-replacement-target'));
      if (!isImageTarget(target, sourceId, attachmentsRef.current)) return null;
      return { ...target, node };
    }
    return null;
  }, [stateRef]);

  const hover = useCallback((drag: any, source: any, x: any, y: any) => {
    const attachmentId = source?.data?.attachmentId;
    if (source?.type !== 'file' || !isRasterImageMime(attachmentsRef.current?.[attachmentId]?.mimeType)) { clear(); return false; }
    const target = findTarget(x, y, source.id);
    if (!target) { clear(); return false; }
    const previous: any = hoverRef.current;
    if (isSameHover(previous, drag, target.node, x, y)) return previous.ready;
    clear();
    const entry: any = { drag, sourceId: source.id, sourceAttachment: attachmentId, targetId: target.item.id,
      targetAttachment: target.item.data?.attachmentId, sourceItem: structuredClone(source), targetItem: structuredClone(target.item),
      ...replacementBoardFields(stateRef.current),
      node: target.node, x, y, ready: false, timer: null as any };
    hoverRef.current = entry;
    const ready = () => {
      if (hoverRef.current !== entry || !entry.node.isConnected) return;
      entry.ready = true;
      entry.node.setAttribute('data-image-replacement-ready', 'true');
    };
    if (entry.targetAttachment === null) ready(); else entry.timer = setTimeout(ready, 500);
    return entry.ready;
  }, [clear, findTarget, stateRef]);

  const drop = useCallback((drag: any, x: any, y: any) => {
    const entry: any = hoverRef.current;
    const live = stateRef.current;
    const target: any = entry && findTarget(x, y, entry.sourceId, true);
    if (!isCurrentImageDrop(entry, drag, target) || !live) { clear(); return false; }
    const restoreDraggedPosition = () => setAllItems((previous: any) => restoreCancelledInteraction(previous, drag));
    const handleLostAccess = () => {
      clear();
      if (live.boardKey === entry.boardKey && live.actorIdentity === entry.actorIdentity) {
        restoreDraggedPosition();
        onNotice?.('Board access changed. Reload the board before replacing this file.');
        return true;
      }
      return false;
    };
    if (!hasImageReplacementAccess(live, entry)) return handleLostAccess();
    const targetContainerId = target.container?.id;
    const boardScope = boardDraftScope(live);
    const checkReplacementScope = (state: any, items: any, source: any, targetItem: any) => {
      const scopes = scopesForReplacement(boardScope, items, source, targetItem);
      return scopes ? checkCommentDraftScopeChange(state, scopes.sourceScopes, scopes.destinationScopes, editorDraftRecovery)
        : { safe: false, reason: 'invalid-scope' };
    };
    const initialScopeCheck = checkReplacementScope(live, live.allItems, entry.sourceItem, entry.targetItem);
    if (!initialScopeCheck.safe) {
      clear();
      restoreDraggedPosition();
      onNotice?.(commentDraftBlockMessage(initialScopeCheck.reason));
      return true;
    }
    clear();
    let didApply = false;
    let blockReason = null;
    setAllItems((previous: any) => {
      const current = stateRef.current;
      if (!hasImageReplacementAccess(current, entry)) {
        blockReason = 'access-changed';
        return restoreCancelledInteraction(previous, drag);
      }
      const source = findFile(previous, entry.sourceId);
      const currentTarget = findFile(previous, entry.targetId);
      const sourceMatches = source && !source.container && source.item.type === entry.sourceItem.type
        && JSON.stringify(source.item.data) === JSON.stringify(entry.sourceItem.data);
      if (!sourceMatches || !currentTarget || JSON.stringify(currentTarget.item) !== JSON.stringify(entry.targetItem)) {
        blockReason = 'data-changed';
        return restoreCancelledInteraction(previous, drag);
      }
      const liveScopeCheck = checkReplacementScope(current, previous, source.item, currentTarget.item);
      if (!liveScopeCheck.safe) {
        blockReason = liveScopeCheck.reason;
        return restoreCancelledInteraction(previous, drag);
      }
      const next = replaceImage(previous, entry.sourceId, entry.targetId, entry.sourceAttachment,
        entry.targetAttachment, drag.items[0]);
      if (next === previous) { blockReason = 'data-changed'; return restoreCancelledInteraction(previous, drag); }
      didApply = true;
      return next;
    });
    if (!didApply) {
      onNotice?.(replacementBlockMessage(blockReason));
      return true;
    }
    setSelectedItemIds(targetContainerId ? [targetContainerId] : [entry.sourceId]);
    setNestedSelection?.(targetContainerId ? { columnId: targetContainerId, cardId: entry.sourceId } : null);
    return true;
  }, [clear, editorDraftRecovery, findTarget, onNotice, setAllItems, setNestedSelection, setSelectedItemIds, stateRef]);
  return { hover, drop, clear };
}

function commentDraftBlockMessage(reason: any) {
  if (reason === 'active-editor') return 'Close the active comment editor before replacing this file.';
  if (reason === 'unresolved-draft') return 'Resolve comment reply drafts before replacing this file.';
  if (reason === 'draft-unavailable') return 'Comment reply drafts could not be checked. Restore browser storage access and retry.';
  return 'Comment thread data changed or is invalid. Reload the board before replacing this file.';
}
