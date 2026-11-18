import { useCallback, useEffect, useRef } from 'react';
import { createId } from '../../../shared/id.js';
import { createCommentContent } from '../../../shared/domain/commentContent.js';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry.js';
import { canAttachComment, findCommentDropTarget } from './commentDropTarget.js';

const ATTACH_HOVER_DELAY = 500;
/** Attach a dragged toolbar comment after the pointer rests over a card. */
export function useCommentToolbarDrop({ stateRef, setAllItems, commentActions }) {
  const hoverRef = useRef(null);
  const clear = useCallback(() => {
    const hover = hoverRef.current;
    if (!hover) return;
    clearTimeout(hover.timer);
    hover.node.removeAttribute('data-comment-drop-ready');
    hoverRef.current = null;
  }, []);

  useEffect(() => {
    document.addEventListener('dragend', clear);
    return () => { document.removeEventListener('dragend', clear); clear(); };
  }, [clear]);

  const hover = useCallback((event, token) => {
    const current = stateRef.current;
    const target = token && current?.canWriteComments && findCommentDropTarget(current.allItems, event.target);
    if (!target) { clear(); return false; }
    const previous = hoverRef.current;
    if (previous?.token === token && previous.itemId === target.item.id && previous.columnId === target.columnId && previous.taskId === target.taskId
        && previous.x === event.clientX && previous.y === event.clientY) return previous.ready;
    if (previous?.ready && previous.token === token && previous.itemId === target.item.id && previous.columnId === target.columnId && previous.taskId === target.taskId) return true;
    clear();
    const entry = { token, itemId: target.item.id, columnId: target.columnId, taskId: target.taskId, node: target.node,
      x: event.clientX, y: event.clientY, boardKey: current.boardKey, actorIdentity: current.actorIdentity,
      actorId: current.actorId, ready: false };
    hoverRef.current = entry;
    entry.timer = setTimeout(() => {
      if (hoverRef.current !== entry || !entry.node.isConnected) return;
      entry.ready = true;
      entry.node.setAttribute('data-comment-drop-ready', 'true');
    }, ATTACH_HOVER_DELAY);
    return false;
  }, [clear, stateRef]);

  const drop = useCallback((event, token) => {
    const entry = hoverRef.current;
    const current = stateRef.current;
    const target = current && findCommentDropTarget(current.allItems, event.target);
    const accepted = entry?.ready && token && entry.token === token && current?.canWriteComments
      && current.boardLoaded && current.loadedBoardKey === current.boardKey
      && current.boardKey === entry.boardKey && current.actorIdentity === entry.actorIdentity
      && current.actorId === entry.actorId
      && target?.item.id === entry.itemId && target.columnId === entry.columnId && target.taskId === entry.taskId;
    if (!accepted) { clear(); return false; }
    const rect = target.node.getBoundingClientRect();
    const width = (target.node instanceof HTMLElement && target.node.offsetWidth) || rect.width;
    const height = (target.node instanceof HTMLElement && target.node.offsetHeight) || rect.height;
    const x = Math.max(0, Math.min(width, (event.clientX - rect.left) * width / (rect.width || 1)));
    const y = Math.max(0, Math.min(height, (event.clientY - rect.top) * height / (rect.height || 1)));
    const thread = { id: createId(), type: 'comment', ...(entry.taskId ? { taskId: entry.taskId } : {}), x: Math.max(0, Math.min(width, current.snapToGrid(x))),
      y: Math.max(0, Math.min(height, current.snapToGrid(y))),
      data: { ...createCommentContent(), ...getDefaultItemDimensions('comment'), creatorId: commentActions.actorId } };
    const boardKey = entry.boardKey;
    const actorIdentity = entry.actorIdentity;
    clear();
    setAllItems(previous => {
      const live = stateRef.current;
      if (!live?.canWriteComments || live.boardKey !== boardKey || live.loadedBoardKey !== boardKey
          || live.actorIdentity !== actorIdentity || live.actorId !== entry.actorId) return previous;
      const add = item => canAttachComment(item) && item.id === entry.itemId
        && (!entry.taskId || item.data?.tasks?.some(task => task.id === entry.taskId))
        ? { ...item, data: { ...item.data, attachedComments: [...(Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : []), thread] } }
        : item;
      return previous.map(item => {
        if (!entry.columnId) return add(item);
        if (item.id !== entry.columnId || item.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
        const cards = item.data.cards.map(add);
        return cards.some((card, index) => card !== item.data.cards[index]) ? { ...item, data: { ...item.data, cards } } : item;
      });
    });
    commentActions.requestAttachedThread?.({ rootItemId: entry.columnId || entry.itemId,
      ...(entry.columnId ? { cardId: entry.itemId } : {}), hostItemId: entry.itemId, threadId: thread.id });
    return true;
  }, [clear, commentActions, setAllItems, stateRef]);

  return { hover, drop, clear };
}
