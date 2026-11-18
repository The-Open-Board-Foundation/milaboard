import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { supportsAttachedComments } from '../../../shared/domain/itemTypes';

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Collect canonical message arrays from a server board result, including nested threads. */
export function collectAuthoritativeCommentMessages(boardPayloads: any) {
  const messagesByThreadId = new Map<any, any>();
  for (const payload of Array.isArray(boardPayloads) ? boardPayloads : []) {
    for (const { item } of walkBoardItemTree(payload?.items)) {
      if (item?.type === 'comment' && typeof item.id === 'string' && Array.isArray(item.data?.messages)) {
        messagesByThreadId.set(item.id, item.data.messages);
      }
    }
  }
  return messagesByThreadId;
}

/** Collect server-owned creator IDs for attached comment threads. */
export function collectAuthoritativeCommentCreators(boardPayloads: any) {
  const creatorIdsByThreadId = new Map<any, any>();
  for (const payload of Array.isArray(boardPayloads) ? boardPayloads : []) {
    for (const entry of walkBoardItemTree(payload?.items)) {
      const item = entry.item;
      if (entry.kind === 'attached-comment' && item?.type === 'comment'
          && typeof item.id === 'string' && typeof item.data?.creatorId === 'string') {
        creatorIdsByThreadId.set(item.id, item.data.creatorId);
      }
    }
  }
  return creatorIdsByThreadId;
}

/** Replace only server-owned messages on existing threads. Keep local card structure and content. */
export function applyAuthoritativeCommentMessages(items: any, messagesByThreadId: any) {
  if (!Array.isArray(items) || !(messagesByThreadId instanceof Map) || messagesByThreadId.size === 0) return items;
  let changed = false;
  const update = (item: any) => {
    if (!isObject(item)) return item;
    if (item.type === 'comment' && messagesByThreadId.has(item.id)) {
      const messages = messagesByThreadId.get(item.id);
      if (JSON.stringify(item.data?.messages) === JSON.stringify(messages)) return item;
      changed = true;
      return { ...item, data: { ...(item.data || {}), messages: structuredClone(messages) } };
    }
    let data = item.data;
    if (item.type === 'column' && Array.isArray(data?.cards)) {
      const cards = data.cards.map(update);
      if (cards.some((card: any, index: any) => card !== data.cards[index])) data = { ...data, cards };
    }
    if (supportsAttachedComments(item) && Array.isArray(data?.attachedComments)) {
      const attachedComments = data.attachedComments.map(update);
      if (attachedComments.some((thread: any, index: any) => thread !== data.attachedComments[index])) {
        data = { ...data, attachedComments };
      }
    }
    if (data === item.data) return item;
    changed = true;
    return { ...item, data };
  };
  const nextItems = items.map(update);
  return changed ? nextItems : items;
}

/** Apply only canonical thread creator IDs without replacing local comment data. */
export function applyAuthoritativeCommentCreators(items: any, creatorIdsByThreadId: any) {
  if (!Array.isArray(items) || !(creatorIdsByThreadId instanceof Map) || creatorIdsByThreadId.size === 0) return items;
  let changed = false;
  const update = (item: any) => {
    if (!isObject(item)) return item;
    if (item.type === 'comment' && creatorIdsByThreadId.has(item.id)) {
      const creatorId = creatorIdsByThreadId.get(item.id);
      if (item.data?.creatorId === creatorId) return item;
      changed = true;
      return { ...item, data: { ...(item.data || {}), creatorId } };
    }
    let data = item.data;
    if (item.type === 'column' && Array.isArray(data?.cards)) {
      const cards = data.cards.map(update);
      if (cards.some((card: any, index: any) => card !== data.cards[index])) data = { ...data, cards };
    }
    if (supportsAttachedComments(item) && Array.isArray(data?.attachedComments)) {
      const attachedComments = data.attachedComments.map(update);
      if (attachedComments.some((thread: any, index: any) => thread !== data.attachedComments[index])) {
        data = { ...data, attachedComments };
      }
    }
    if (data === item.data) return item;
    changed = true;
    return { ...item, data };
  };
  const nextItems = items.map(update);
  return changed ? nextItems : items;
}
