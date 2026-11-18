import { useCallback, useEffect, useMemo, useRef } from 'react';
import { keepSectionRenderableArrows } from '../../../shared/domain/boardItems';
import { canAttachComment, findCommentDropTarget } from './commentDropTarget';
import { createAttachedCommentReplyDraftScope, createStandaloneCommentReplyDraftScope, hasActiveCommentEditor } from './commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../notes/editorDraftRecovery';

const findHost = (items: any, target: any) => {
  const root = items.find((item: any) => item.id === target.rootItemId);
  return target.cardId ? root?.type === 'column' ? root.data?.cards?.find((card: any) => card.id === target.cardId) : null : root;
};

const updateHost = (items: any, target: any, update: any) => items.map((item: any) => {
  if (item.id !== target.rootItemId) return item;
  if (!target.cardId) return update(item);
  if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
  const cards = item.data.cards.map((card: any) => card.id === target.cardId ? update(card) : card);
  return cards.some((card: any, index: any) => card !== item.data.cards[index]) ? { ...item, data: { ...item.data, cards } } : item;
});

/** Move an existing thread between hosts in one board update. */
export function useAttachedCommentTransfer({ stateRef, setAllItems, setIsDraggingOverUnsorted, setUnsortedItemDropPreview,
  commentActions, operationCoordinator, onNotice }: any) {
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const standaloneHoverRef = useRef<any>(null);
  const attachedUnsortedHoverRef = useRef(null);
  const clearAttachedUnsortedHover = useCallback((owner?: any) => {
    if (owner && attachedUnsortedHoverRef.current !== owner) return;
    attachedUnsortedHoverRef.current = null;
    setIsDraggingOverUnsorted?.(false);
    setUnsortedItemDropPreview?.(null);
  }, [setIsDraggingOverUnsorted, setUnsortedItemDropPreview]);
  useEffect(() => () => clearAttachedUnsortedHover(), [clearAttachedUnsortedHover]);
  const clearStandaloneHover = useCallback(() => {
    const hover: any = standaloneHoverRef.current;
    if (!hover) return;
    clearTimeout(hover.timer);
    hover.target.node.removeAttribute('data-comment-drop-ready');
    standaloneHoverRef.current = null;
  }, []);
  useEffect(() => () => clearStandaloneHover(), [clearStandaloneHover]);

  const locateDropTarget = useCallback((clientX: any, clientY: any, excludedItemId: any = null) => {
    const current = stateRef.current;
    if (!current) return null;
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      if (element.closest('[data-attached-comment-drag-pin]')) continue;
      if (element.closest('[role="dialog"], [role="menu"], [data-toolbar-size]')) return null;
      const unsortedZone = element.closest('#unsorted-dropzone');
      if (unsortedZone) {
        if (unsortedZone.tagName === 'BUTTON'
            || element.closest('button, input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar]')) {
          return null;
        }
        if (!element.closest('[data-unsorted-item-id]')) return null;
        return findCommentDropTarget(current.allItems, element);
      }
      const owner = element.closest('[data-board-item-id], [data-unsorted-item-id]');
      if (owner && excludedItemId && (owner.getAttribute('data-board-item-id') === excludedItemId
          || owner.getAttribute('data-unsorted-item-id') === excludedItemId)) continue;
      if (owner) {
        return findCommentDropTarget(current.allItems, element);
      }
    }
    return null;
  }, [stateRef]);

  const findDropTarget = useCallback((clientX: any, clientY: any, excludedItemId: any = null) => {
    const current = stateRef.current;
    if (!current?.canWriteComments || !commentActions.isCurrent?.()) return null;
    return locateDropTarget(clientX, clientY, excludedItemId);
  }, [commentActions, locateDropTarget, stateRef]);

  const getCurrentAttachedThread = useCallback((target: any) => {
    const current = stateRef.current;
    if (!current?.canWriteComments || !commentActions.isCurrent?.()
        || !target?.rootItemId || !target?.hostItemId || !target?.threadId) return null;
    const liveItems = operationCoordinator.getBoard?.(current.boardKey)?.items || current.allItems || [];
    const host = findHost(liveItems, target);
    if (!host || host.id !== target.hostItemId || (target.cardId && host.id !== target.cardId)) return null;
    const thread = host.data?.attachedComments?.find((entry: any) => entry?.id === target.threadId && entry.type === 'comment');
    if (!thread || (thread.taskId || null) !== (target.taskId || null)) return null;
    return thread;
  }, [commentActions, operationCoordinator, stateRef]);

  const hasUnresolvedReplyDraft = useCallback((scope: any) => {
    if (!editorDraftRecovery?.actor || typeof editorDraftRecovery.hasUnresolvedCommentReplyDraft !== 'function') return true;
    return editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope);
  }, [editorDraftRecovery]);

  const attachedDraftScope = useCallback((rootItemId: any, hostItemId: any, threadId: any, taskId: any = null, cardId: any = null) =>
    createAttachedCommentReplyDraftScope({ boardScope: commentActions.scopeKey, rootItemId, hostItemId, threadId,
      taskId: taskId ?? null, container: cardId != null ? rootItemId : null }), [commentActions.scopeKey]);

  const standaloneDraftScope = useCallback((threadId: any, drag: any = null) => {
    const isNestedColumnCard = drag?.containerType === 'column' && typeof drag.containerId === 'string';
    return createStandaloneCommentReplyDraftScope(commentActions.scopeKey, threadId, {
      rootItemId: isNestedColumnCard ? drag.containerId : threadId,
      hostItemId: threadId,
      container: isNestedColumnCard ? drag.containerId : null
    });
  }, [commentActions.scopeKey]);

  const notifyDraftBlock = useCallback(() => {
    onNotice?.('Resolve this thread reply draft before moving the comment thread.');
  }, [onNotice]);

  const isPending = useCallback(() => commentActions.hasPending === true || operationCoordinator?.hasPending === true, [commentActions.hasPending, operationCoordinator]);

  const updateAttachedUnsortedHover = useCallback((owner: any, target: any, thread: any, position: any) => {
    const current = stateRef.current;
    const liveThread = getCurrentAttachedThread(target);
    const matches = (() => {
      try { return JSON.stringify(liveThread) === JSON.stringify(thread); } catch { return false; }
    })();
    const scope = target && attachedDraftScope(target.rootItemId, target.hostItemId || target.cardId || target.rootItemId,
      thread?.id, target.taskId ?? null, target.cardId ?? null);
    const standaloneScope = thread?.id ? standaloneDraftScope(thread.id) : null;
    const canDrop = Boolean(owner && current?.canWriteComments && commentActions.isCurrent?.()
      && !isPending() && !hasActiveCommentEditor(current) && matches
      && scope && !hasUnresolvedReplyDraft(scope)
      && standaloneScope && !hasUnresolvedReplyDraft(standaloneScope));
    if (!canDrop) {
      clearAttachedUnsortedHover(owner);
      return false;
    }
    attachedUnsortedHoverRef.current = owner;
    setIsDraggingOverUnsorted?.(true);
    setUnsortedItemDropPreview?.(position
      ? position.empty
        ? { empty: true }
        : { empty: false, lineTop: position.lineTop, lineLeft: position.lineLeft, lineWidth: position.lineWidth }
      : null);
    return true;
  }, [attachedDraftScope, clearAttachedUnsortedHover, commentActions, getCurrentAttachedThread, hasUnresolvedReplyDraft,
    isPending, setIsDraggingOverUnsorted, setUnsortedItemDropPreview, standaloneDraftScope, stateRef]);

  const hoverStandalone = useCallback((drag: any, item: any, clientX: any, clientY: any) => {
    if (!drag || item?.type !== 'comment') { clearStandaloneHover(); return false; }
    const target: any = findDropTarget(clientX, clientY, item.id);
    if (!target) { clearStandaloneHover(); return false; }
    const previous: any = standaloneHoverRef.current;
    if (previous?.drag === drag && previous.target.item.id === target.item.id && previous.target.columnId === target.columnId
        && previous.target.taskId === target.taskId) {
      if (previous.ready || (previous.x === clientX && previous.y === clientY)) return previous.ready;
    }
    clearStandaloneHover();
    const hover: any = { drag, target, x: clientX, y: clientY, ready: item.data?.collapsed === true, timer: null as any };
    standaloneHoverRef.current = hover;
    const ready = () => {
      if (standaloneHoverRef.current !== hover || !target.node.isConnected) return;
      hover.ready = true;
      target.node.setAttribute('data-comment-drop-ready', 'true');
    };
    if (hover.ready) ready();
    else hover.timer = setTimeout(ready, 500);
    return hover.ready;
  }, [clearStandaloneHover, findDropTarget]);

  const dropStandalone = useCallback((drag: any, clientX: any, clientY: any) => {
    const hover: any = standaloneHoverRef.current;
    const initial = stateRef.current;
    const sourceId = drag?.items?.length === 1 ? drag.items[0].id : null;
    const target = sourceId && locateDropTarget(clientX, clientY, sourceId);
    const matchesHover = hover?.drag === drag && hover.ready && target?.node === hover.target.node;
    if (!matchesHover) { clearStandaloneHover(); return false; }
    if (!initial?.canWriteComments || isPending() || !commentActions.isCurrent?.() || hasActiveCommentEditor(initial)) {
      clearStandaloneHover();
      onNotice?.(hasActiveCommentEditor(initial)
        ? 'Close the active comment editor before attaching this thread.'
        : 'The comment could not be attached because board access or save state changed. Try again after the board finishes saving.');
      return { handled: true, blocked: true };
    }
    const sourceScope = standaloneDraftScope(sourceId, drag);
    const destinationScope = attachedDraftScope(target.columnId || target.item.id, target.item.id, sourceId, target.taskId ?? null, target.columnId ?? null);
    if (hasUnresolvedReplyDraft(sourceScope) || hasUnresolvedReplyDraft(destinationScope)) {
      clearStandaloneHover();
      notifyDraftBlock();
      return { handled: true, blocked: true };
    }
    const rect = target.node.getBoundingClientRect();
    const width = (target.node instanceof HTMLElement && target.node.offsetWidth) || rect.width;
    const height = (target.node instanceof HTMLElement && target.node.offsetHeight) || rect.height;
    if (rect.width <= 0 || rect.height <= 0) { clearStandaloneHover(); return false; }
    const x = Math.max(0, Math.min(width, initial.snapToGrid((clientX - rect.left) * width / rect.width)));
    const y = Math.max(0, Math.min(height, initial.snapToGrid((clientY - rect.top) * height / rect.height)));
    const destination = { rootItemId: target.columnId || target.item.id, ...(target.columnId ? { cardId: target.item.id } : {}) };
    const { boardKey, actorIdentity, actorId } = initial;
    clearStandaloneHover();
    setAllItems((previous: any) => {
      const live = stateRef.current;
      if (!live?.canWriteComments || !commentActions.isCurrent?.() || hasActiveCommentEditor(live) || live.boardKey !== boardKey
          || live.actorIdentity !== actorIdentity || live.actorId !== actorId) return previous;
      const source = previous.find((item: any) => item.id === sourceId && item.type === 'comment');
      const host = findHost(previous, destination);
      if (!source || !canAttachComment(host) || (target.taskId && !host.data?.tasks?.some((task: any) => task.id === target.taskId))
          || host.data?.attachedComments?.some((entry: any) => entry.id === sourceId)) return previous;
      if (isPending() || !commentActions.isCurrent?.()) return previous;
      if (hasUnresolvedReplyDraft(sourceScope) || hasUnresolvedReplyDraft(destinationScope)) return previous;
      const thread = { ...source, x, y, ...(target.taskId ? { taskId: target.taskId } : {}) };
      delete thread.section;
      const withoutSource = previous.filter((item: any) => item.id !== sourceId);
      return keepSectionRenderableArrows(updateHost(withoutSource, destination, (item: any) => ({ ...item, data: { ...item.data,
        attachedComments: [...(Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : []), thread] } })));
    });
    return true;
  }, [attachedDraftScope, clearStandaloneHover, commentActions, hasUnresolvedReplyDraft, isPending, locateDropTarget, notifyDraftBlock, onNotice, setAllItems, standaloneDraftScope, stateRef]);

  const transfer = useCallback((source: any, target: any, thread: any, clientX: any, clientY: any) => {
    const initial = stateRef.current;
    const destination = { rootItemId: target.columnId || target.item.id, ...(target.columnId ? { cardId: target.item.id } : {}) };
    const sameHost = source.rootItemId === destination.rootItemId && source.cardId === destination.cardId;
    if (sameHost && (source.taskId || null) === (target.taskId || null)) return false;
    if (!initial?.canWriteComments || !commentActions.isCurrent?.() || isPending() || !target?.node?.isConnected
        || hasActiveCommentEditor(initial)) {
      onNotice?.(hasActiveCommentEditor(initial)
        ? 'Close the active comment editor before moving this thread.'
        : 'The comment thread could not move because board access or save state changed. Try again after the board finishes saving.');
      return { handled: true, blocked: true };
    }
    const sourceScope = attachedDraftScope(source.rootItemId, source.hostItemId || source.cardId || source.rootItemId,
      thread.id, source.taskId ?? null, source.cardId ?? null);
    const destinationScope = attachedDraftScope(destination.rootItemId, target.item.id, thread.id, target.taskId ?? null, target.columnId ?? null);
    if (hasUnresolvedReplyDraft(sourceScope) || hasUnresolvedReplyDraft(destinationScope)) {
      notifyDraftBlock();
      return { handled: true, blocked: true };
    }
    const rect = target.node.getBoundingClientRect();
    const width = (target.node instanceof HTMLElement && target.node.offsetWidth) || rect.width;
    const height = (target.node instanceof HTMLElement && target.node.offsetHeight) || rect.height;
    if (rect.width <= 0 || rect.height <= 0) {
      onNotice?.('The comment target is no longer available. Try again.');
      return { handled: true, blocked: true };
    }
    const x = Math.max(0, Math.min(width, initial.snapToGrid((clientX - rect.left) * width / rect.width)));
    const y = Math.max(0, Math.min(height, initial.snapToGrid((clientY - rect.top) * height / rect.height)));
    const { boardKey, actorIdentity, actorId } = initial;
    setAllItems((previous: any) => {
      const live = stateRef.current;
      if (!live?.canWriteComments || !commentActions.isCurrent?.() || hasActiveCommentEditor(live) || live.boardKey !== boardKey
          || live.actorIdentity !== actorIdentity || live.actorId !== actorId) return previous;
      const sourceHost = findHost(previous, source);
      const destinationHost = findHost(previous, destination);
      const current = sourceHost?.data?.attachedComments?.find((entry: any) => entry.id === thread.id && entry.type === 'comment');
      if (!canAttachComment(sourceHost) || !canAttachComment(destinationHost) || !current
          || current.x !== thread.x || current.y !== thread.y || current.taskId !== thread.taskId
          || (target.taskId && !destinationHost.data?.tasks?.some((task: any) => task.id === target.taskId))
          || (!sameHost && destinationHost.data?.attachedComments?.some((entry: any) => entry.id === current.id))) return previous;
      if (isPending() || !commentActions.isCurrent?.()) return previous;
      if (hasUnresolvedReplyDraft(sourceScope) || hasUnresolvedReplyDraft(destinationScope)) return previous;
      const moved = { ...current, x, y };
      if (target.taskId) moved.taskId = target.taskId;
      else delete moved.taskId;
      const removed = updateHost(previous, source, (host: any) => ({ ...host, data: { ...host.data,
        attachedComments: host.data.attachedComments.filter((entry: any) => entry.id !== current.id) } }));
      return updateHost(removed, destination, (host: any) => ({ ...host, data: { ...host.data,
        attachedComments: [...(Array.isArray(host.data?.attachedComments) ? host.data.attachedComments : []), moved] } }));
    });
    return true;
  }, [attachedDraftScope, commentActions, hasUnresolvedReplyDraft, isPending, notifyDraftBlock, onNotice, setAllItems, stateRef]);

  const detach = useCallback(async (source: any, thread: any, destination: any) => {
    const initial = stateRef.current;
    const current = initial && getCurrentAttachedThread(source);
    let matches;
    try { matches = JSON.stringify(current) === JSON.stringify(thread); } catch { matches = false; }
    const validDestination = destination?.section === 'unsorted'
      ? (destination.beforeItemId === null || typeof destination.beforeItemId === 'string')
      : Number.isFinite(destination?.x) && Number.isFinite(destination?.y);
    if (!initial?.canWriteComments || !commentActions.isCurrent?.() || isPending() || !matches
        || !validDestination || hasActiveCommentEditor(initial)) {
      onNotice?.(hasActiveCommentEditor(initial)
        ? 'Close the active comment editor before moving this thread.'
        : 'The comment thread could not move because board access or save state changed. Try again after the board finishes saving.');
      return false;
    }
    const scope = attachedDraftScope(source.rootItemId, source.hostItemId || source.cardId || source.rootItemId,
      thread.id, source.taskId ?? null, source.cardId ?? null);
    if (hasUnresolvedReplyDraft(scope) || hasUnresolvedReplyDraft(standaloneDraftScope(thread.id))) {
      notifyDraftBlock();
      return false;
    }
    try {
      return await commentActions.detachAttachedThread?.(source, destination) === true;
    } catch (cause: any) {
      onNotice?.(cause?.message || 'The comment thread could not move. Its saved position was kept. Try again.');
      return false;
    }
  }, [attachedDraftScope, commentActions, getCurrentAttachedThread, hasUnresolvedReplyDraft, isPending, notifyDraftBlock, onNotice, standaloneDraftScope, stateRef]);

  return useMemo(() => ({ ...commentActions, findAttachedDropTarget: findDropTarget, transferAttachedThread: transfer,
    detachAttachedThread: detach,
    updateAttachedUnsortedHover, clearAttachedUnsortedHover,
    hoverStandaloneComment: hoverStandalone, dropStandaloneComment: dropStandalone, clearStandaloneCommentHover: clearStandaloneHover,
    getCurrentAttachedThread, onCommentNotice: onNotice }),
  [commentActions, findDropTarget, transfer, detach, updateAttachedUnsortedHover, clearAttachedUnsortedHover,
    hoverStandalone, dropStandalone, clearStandaloneHover, getCurrentAttachedThread, onNotice]);
}
