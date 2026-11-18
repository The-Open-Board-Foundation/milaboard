import {
  MAX_ITEM_REACTION_EMOJIS,
  MAX_ITEM_REACTION_ENTRIES,
  validateItemReactionOperation
} from '../../shared/domain/itemReactions.js';
import { walkBoardItemTree } from '../../shared/domain/boardItems.js';
import { supportsItemReactions } from '../../shared/domain/itemTypes.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

const findInRows = (rows, itemId, cardId) => {
  if (cardId === undefined) return rows.find(item => item.id === itemId) || null;
  const parent = rows.find(item => item.id === itemId && item.type === 'column');
  return parent?.data?.cards?.find(card => card?.id === cardId) || null;
};

const getBeforeReactionIndex = ctx => {
  if (ctx.beforeItemReactionIndex) return ctx.beforeItemReactionIndex;
  const index = new Map();
  for (const [boardId, rows] of ctx.before) {
    for (const entry of walkBoardItemTree(rows)) index.set(entry.item.id, { ...entry, boardId });
  }
  ctx.beforeItemReactionIndex = index;
  return index;
};

const getTrustedReactions = (ctx, itemId) => {
  const before = getBeforeReactionIndex(ctx).get(itemId)?.item;
  if (before) return before.data?.reactions;
  const restored = ctx.restoredItemSnapshots.get(itemId);
  if (restored) return restored.data?.reactions;
  const clone = ctx.trustedCloneSnapshots.get(itemId);
  if (clone) return clone.data?.reactions;
  return undefined;
};

/** Toggle the authenticated actor's reaction on one top-level or column card item. */
export const applyItemReactionOperation = (ctx, operation, boardId, rows, { originalItem }) => {
  const validationError = validateItemReactionOperation(operation);
  if (validationError) fail(validationError, 400);
  const placement = operation.cardId === undefined
    ? { parent: findInRows(rows, operation.itemId), targetId: operation.itemId }
    : { parent: rows.find(item => item.id === operation.itemId && item.type === 'column'),
      targetId: operation.cardId };
  if (!placement.parent) fail('The item was not found.', 404);
  const item = operation.cardId === undefined ? placement.parent
    : placement.parent.data?.cards?.find(card => card?.id === operation.cardId);
  if (!item || typeof item.id !== 'string') fail('The item was not found.', 404);
  if (!supportsItemReactions(item)) fail('This item does not support reactions.', 400);
  originalItem(ctx, boardId, placement.parent.id, operation.expectedItemRevision);
  const beforeIndex = getBeforeReactionIndex(ctx);
  const authorized = ctx.authorizedItemReactions.get(item.id);
  let trusted = authorized === undefined ? getTrustedReactions(ctx, item.id) : authorized;
  if (!beforeIndex.has(item.id) && !ctx.restoredItemSnapshots.has(item.id)
      && !ctx.trustedCloneSnapshots.has(item.id) && !ctx.authorizedItemReactions.has(item.id)) {
    // Newly copied items must not import another item's actor memberships.
    if (item.data && Object.hasOwn(item.data, 'reactions')) {
      item.data = { ...item.data };
      delete item.data.reactions;
    }
    trusted = undefined;
  }
  if (!same(item.data?.reactions, trusted)) fail('Item reactions can only change through a reaction operation.', 403);

  const reactions = structuredClone(item.data?.reactions || []);
  const index = reactions.findIndex(reaction => reaction.emoji === operation.emoji);
  if (index < 0) {
    if (reactions.length >= MAX_ITEM_REACTION_EMOJIS) fail('This item has reached its reaction limit.', 413);
    const total = reactions.reduce((sum, reaction) => sum + reaction.userIds.length, 0);
    if (total >= MAX_ITEM_REACTION_ENTRIES) fail('This item has reached its reaction limit.', 413);
    reactions.push({ emoji: operation.emoji, userIds: [ctx.actor] });
  } else {
    const users = reactions[index].userIds;
    const actorIndex = users.indexOf(ctx.actor);
    if (actorIndex >= 0) {
      users.splice(actorIndex, 1);
      if (!users.length) reactions.splice(index, 1);
    } else {
      const total = reactions.reduce((sum, reaction) => sum + reaction.userIds.length, 0);
      if (total >= MAX_ITEM_REACTION_ENTRIES) fail('This item has reached its reaction limit.', 413);
      users.push(ctx.actor);
    }
  }
  item.data = { ...item.data, ...(reactions.length ? { reactions } : {}) };
  if (!reactions.length) delete item.data.reactions;
  ctx.authorizedItemReactions.set(item.id, structuredClone(item.data.reactions));
};

/** Reject any item reaction edit that did not pass through item.react. */
export const validateItemReactionIntegrity = (ctx, nextIndex) => {
  if (ctx.restore) return null;
  const beforeIndex = getBeforeReactionIndex(ctx);
  for (const [id, entry] of nextIndex) {
    const actual = entry.item.data?.reactions;
    const authorized = ctx.authorizedItemReactions.get(id);
    if (authorized !== undefined || ctx.authorizedItemReactions.has(id)) {
      if (!same(actual, authorized)) return 'Item reactions can only change through a reaction operation.';
      continue;
    }
    const isNewUntrustedItem = !beforeIndex.has(id)
      && !ctx.restoredItemSnapshots.has(id) && !ctx.trustedCloneSnapshots.has(id);
    if (isNewUntrustedItem && actual !== undefined) {
      // Copy/create operations carry card content, not the source actors' reactions.
      entry.item.data = { ...entry.item.data };
      delete entry.item.data.reactions;
      continue;
    }
    const trusted = getTrustedReactions(ctx, id);
    if (!same(actual, trusted)) return 'Item reactions can only change through a reaction operation.';
  }
  return null;
};
