import { cardsByType } from '../cards';
export { MAX_FILE_CARD_TITLE_LENGTH, isValidSyncDuplicatePrompt } from './cardValidation';
import { isValidGitAttachments } from './gitCard';
import { BOARD_ITEM_TYPE_SET, canBeColumnCard, ITEM_TYPES, supportsAttachedComments, supportsGitAttachments } from './itemTypes';
import { MAX_BOARD_DATA_BYTES, MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_ITEM_DATA_BYTES } from './limits';
import { hasValidItemSection, itemSection } from './itemSections';
import { isLabelableItemType, isValidItemLabelIds } from './itemLabels';
import { validateItemReactions } from './itemReactions';
import { ID_PATTERN, isObject, validDimension, DIMENSION_FIELDS } from './cardValidation';
import type { ItemRecord } from '../cards/types';

const defaultRegisterId = (id: unknown) => (typeof id === 'string' ? null : 'Invalid entity id.');

const validateCard = (card: unknown, registerId: RegisterId, options: ValidationOptions): string | null => {
  if (!isObject(card) || typeof card.id !== 'string' || !ID_PATTERN.test(card.id)) return 'Every column card must have a valid id.';
  if (!BOARD_ITEM_TYPE_SET.has(card.type) || !canBeColumnCard(card) || !isObject(card.data)) return `Column card ${card.id} has an unsupported type or data.`;
  const idError = registerId(card.id);
  if (idError) return idError;
  return validateItemDataInternal(card, { ...options, nested: true, registerId });
};

type RegisterId = (id: unknown) => string | null;
type ValidationOptions = { nested?: boolean; allowRedactedShortcut?: boolean; registerId?: RegisterId };

const validateItemPlacement = (item: ItemRecord, nested: boolean): string | null => {
  if (nested && Object.hasOwn(item, 'section')) return `Nested item ${item.id || ''} cannot have a section.`;
  if (!nested && !hasValidItemSection(item)) return `Item ${item.id || ''} has an invalid section.`;
  if (!nested && (!Number.isFinite(item.x) || !Number.isFinite(item.y))) return `Item ${item.id || ''} has invalid coordinates.`;
  return null;
};

const validateCommonData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (data.gitAttachments !== undefined && (!supportsGitAttachments(item.type) || !isValidGitAttachments(data.gitAttachments))) {
    return `Item ${item.id || ''} has invalid Git attachments.`;
  }
  const reactionError = validateItemReactions(data.reactions);
  if (reactionError) return `Item ${item.id || ''} has invalid reactions.`;
  for (const field of DIMENSION_FIELDS) {
    if (!validDimension(data, field)) return `Item ${item.id || ''} has invalid ${field}.`;
  }
  return null;
};

const validateItemFields = (item: ItemRecord, data: ItemRecord): string | null => {
  if (item.type !== ITEM_TYPES.COLUMN && data.cards !== undefined) return `Item ${item.id || ''} cannot contain column cards.`;
  if (data.labels !== undefined && !isLabelableItemType(item)) return `Item ${item.id || ''} cannot contain labels.`;
  if (data.labels !== undefined && !isValidItemLabelIds(data.labels)) {
    const labelType = cardsByType.get(item.type as string)?.labelErrorName ?? 'Item';
    return `${labelType} ${item.id || ''} has invalid labels.`;
  }
  if (!supportsAttachedComments(item.type) && data.attachedComments !== undefined) {
    return `Item ${item.id || ''} cannot contain attached comments.`;
  }
  return null;
};

const validAttachedThreadShape = (thread: ItemRecord): thread is ItemRecord & { id: string } =>
  typeof thread.id === 'string' && ID_PATTERN.test(thread.id)
  && thread.type === ITEM_TYPES.COMMENT && isObject(thread.data) && !Object.hasOwn(thread, 'section')
  && ((thread.x === undefined && thread.y === undefined)
    || (Number.isFinite(thread.x) && Number.isFinite(thread.y)));

const validAttachedThreadTask = (thread: ItemRecord, item: ItemRecord, data: ItemRecord) =>
  thread.taskId === undefined || (item.type === ITEM_TYPES.TODO && typeof thread.taskId === 'string'
    && Array.isArray(data.tasks) && data.tasks.some((task: unknown) => isObject(task) && task.id === thread.taskId));

const validateAttachedComments = (item: ItemRecord, data: ItemRecord, registerId: RegisterId, allowRedactedShortcut: boolean): string | null => {
  if (data.attachedComments !== undefined && !Array.isArray(data.attachedComments)) {
    return `${item.type} ${item.id || ''} attached comments must be an array.`;
  }
  const threads = data.attachedComments ?? [];
  if (threads.length > MAX_BOARD_ITEMS) return `${item.type} ${item.id || ''} has too many attached comments.`;
  for (const thread of threads) {
    if (!isObject(thread) || !validAttachedThreadShape(thread)
      || !validAttachedThreadTask(thread, item, data)) {
      return `${item.type} ${item.id || ''} has an invalid attached comment.`;
    }
    const idError = registerId(thread.id);
    if (idError) return idError;
    const threadError: string | null = validateItemDataInternal(thread, { nested: true, allowRedactedShortcut, registerId });
    if (threadError) return `Attached comment ${thread.id} is invalid: ${threadError}`;
  }
  return null;
};

const validateItemDataInternal = (item: unknown, { nested = false, allowRedactedShortcut = false, registerId = defaultRegisterId }: ValidationOptions = {}): string | null => {
  if (!isObject(item) || !BOARD_ITEM_TYPE_SET.has(item.type) || !isObject(item.data)) return 'Item type or data is invalid.';
  const data = item.data;
  const card = cardsByType.get(item.type as string)!;
  const validate = () => card.validateData(item, data, {
    allowRedactedShortcut,
    validateChild: child => validateCard(child, registerId, { allowRedactedShortcut })
  });
  // Keep the first reported error stable for saved boards with multiple invalid fields.
  return validateItemPlacement(item, nested)
    ?? validateCommonData(item, data)
    ?? (card.validationPhase === 'beforeFields' ? validate() : null)
    ?? validateItemFields(item, data)
    ?? (!card.acceptsDuplicatePrompt && Object.hasOwn(data, 'syncDuplicatePrompt')
      ? `Item ${item.id || ''} cannot contain duplicate prompt data.` : null)
    ?? (card.validationPhase === 'beforeComments' ? validate() : null)
    ?? (supportsAttachedComments(item.type) ? validateAttachedComments(item, data, registerId, allowRedactedShortcut) : null)
    ?? (!card.validationPhase ? validate() : null);
};

/** Return an error string when known item fields are invalid, otherwise null. */
export const validateItemData = (item: unknown, { nested = false, allowRedactedShortcut = false }: ValidationOptions = {}) => (
  validateItemDataInternal(item, { nested, allowRedactedShortcut })
);

const validateImportedArrowTargets = (items: ItemRecord[], placements: Map<unknown, { item: ItemRecord; section: unknown }>) => {
  for (const item of items) {
    if (item.type !== ITEM_TYPES.ARROW) continue;
    for (const field of ['startId', 'endId']) {
      const target = (item.data as ItemRecord)[field];
      if (target == null) continue;
      if (!placements.has(target)) return `Arrow ${item.id} points to an unavailable item.`;
      if (placements.get(target)?.item.type === ITEM_TYPES.ARROW) {
        return `Arrow ${item.id} cannot point to another arrow.`;
      }
      if (itemSection(item) !== placements.get(target)?.section) {
        return `Arrow ${item.id} cannot connect across item sections.`;
      }
    }
  }
  return null;
};

/** Validate a complete imported board, including nested ids and arrow targets. */
export const validateImportedItems = (items: unknown) => {
  if (!Array.isArray(items)) return 'Board items must be an array.';
  const ids = new Set<unknown>();
  const registerId = (id: unknown) => {
    if (ids.has(id)) return `Duplicate item id: ${id}.`;
    ids.add(id);
    return null;
  };
  const placements = new Map<unknown, { item: Record<string, unknown>; section: unknown }>();
  if (items.length > MAX_BOARD_ITEMS) return `A board may contain at most ${MAX_BOARD_ITEMS} items.`;
  let totalDataBytes = 0;
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string' || !ID_PATTERN.test(item.id)) return 'Every item must have a valid id.';
    const idError = registerId(item.id);
    if (idError) return idError;
    placements.set(item.id, { item, section: itemSection(item) });
    let dataBytes;
    try { dataBytes = new TextEncoder().encode(JSON.stringify(item.data)).byteLength; }
    catch { return `Item ${item.id} contains invalid data.`; }
    if (dataBytes > MAX_ITEM_DATA_BYTES) return `Item ${item.id} contains too much data.`;
    totalDataBytes += dataBytes;
    if (totalDataBytes > MAX_BOARD_DATA_BYTES) return 'Board item data is too large.';
    const error = validateItemDataInternal(item, { registerId });
    if (error) return error;
    if (item.type === ITEM_TYPES.COLUMN && isObject(item.data) && Array.isArray(item.data.cards)) {
      for (const card of item.data.cards) placements.set(card.id, { item: card, section: itemSection(item) });
    }
  }
  try {
    if (new TextEncoder().encode(JSON.stringify(items)).byteLength > MAX_BOARD_REQUEST_BYTES) return 'Board backup is too large.';
  } catch { return 'Board items contain invalid data.'; }
  return validateImportedArrowTargets(items, placements);
};
