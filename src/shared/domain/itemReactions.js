import { isValidCommentReactionEmoji } from './commentContent.js';

export const MAX_ITEM_REACTION_EMOJIS = 20;
export const MAX_ITEM_REACTION_ENTRIES = 200;
const ITEM_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isItemReactionOperationType = type => type === 'item.react';

export const validateItemReactionOperation = operation => {
  if (!isObject(operation) || operation.type !== 'item.react'
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'emoji', 'expectedItemRevision'].includes(key))
      || !ITEM_ID_PATTERN.test(operation.itemId || '')
      || (operation.boardId !== undefined && !ITEM_ID_PATTERN.test(operation.boardId || ''))
      || (operation.cardId !== undefined && !ITEM_ID_PATTERN.test(operation.cardId || ''))
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
      || !isValidCommentReactionEmoji(operation.emoji)) return 'The item reaction operation is invalid.';
  return null;
};

export const validateItemReactions = reactions => {
  if (reactions === undefined) return null;
  if (!Array.isArray(reactions) || reactions.length === 0 || reactions.length > MAX_ITEM_REACTION_EMOJIS) {
    return 'Item reactions are invalid.';
  }
  const emojis = new Set();
  let entries = 0;
  for (const reaction of reactions) {
    if (!isObject(reaction) || Object.keys(reaction).some(key => !['emoji', 'userIds'].includes(key))
        || !isValidCommentReactionEmoji(reaction.emoji) || emojis.has(reaction.emoji)
        || !Array.isArray(reaction.userIds) || reaction.userIds.length === 0
        || reaction.userIds.some(id => typeof id !== 'string' || !ITEM_ID_PATTERN.test(id))
        || new Set(reaction.userIds).size !== reaction.userIds.length) return 'Item reactions are invalid.';
    emojis.add(reaction.emoji);
    entries += reaction.userIds.length;
    if (entries > MAX_ITEM_REACTION_ENTRIES) return 'Item reactions exceed the limit.';
  }
  return null;
};

export const stripItemReactions = item => {
  if (!isObject(item)) return item;
  const copy = { ...item };
  if (isObject(copy.data) && Object.hasOwn(copy.data, 'reactions')) {
    copy.data = { ...copy.data };
    delete copy.data.reactions;
  }
  return copy;
};
