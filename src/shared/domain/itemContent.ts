import { normalizeNoteData } from './noteContent';
import { normalizeDocumentData } from './documentContent';
import { normalizeTodoTasks } from './todoContent';
import { normalizeCommentData } from './commentContent';
import { validateTableContent } from './tableContent';
import { canBeColumnCard, supportsAttachedComments } from './itemTypes';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

const itemDataNormalizers = new Map<unknown, (data: unknown) => unknown>([
  ['note', normalizeNoteData],
  ['document', normalizeDocumentData],
  ['comment', normalizeCommentData],
  ['todo', data => {
    const source = isObject(data) ? data : {};
    const tasks = normalizeTodoTasks(source.tasks);
    return tasks ? { ...source, tasks } : null;
  }],
]);

const normalizeItemData = (item: Record<string, unknown>) => {
  const normalize = itemDataNormalizers.get(item.type);
  if (normalize) {
    const data = normalize(item.data);
    return data ? { ...item, data } : null;
  }
  if (item.type === 'table' && validateTableContent(item.data)) return null;
  return item;
};

/** Normalize note and to-do content once, including supported column cards. */
const normalizeItem = (item: unknown, nested = false) => {
  if (!isObject(item)) return null;
  if (nested && !canBeColumnCard(item)) return null;

  let normalized = normalizeItemData(item);
  if (!normalized) return null;
  if (normalized.type === 'column' && isObject(normalized.data) && Array.isArray(normalized.data.cards)) {
    const cards: Record<string, unknown>[] = [];
    for (const card of normalized.data.cards) {
      const next = normalizeItem(card, true);
      if (!next) return null;
      cards.push(next);
    }
    normalized = { ...normalized, data: { ...normalized.data, cards } };
  }
  if (supportsAttachedComments(normalized.type) && isObject(normalized.data) && Array.isArray(normalized.data.attachedComments)) {
    const attachedComments: Record<string, unknown>[] = [];
    for (const thread of normalized.data.attachedComments) {
      if (!isObject(thread) || thread.type !== 'comment') return null;
      const data = normalizeCommentData(thread.data);
      if (!data) return null;
      attachedComments.push({ ...thread, data });
    }
    normalized = { ...normalized, data: { ...normalized.data, attachedComments } };
  }
  return normalized;
};

export const normalizeItemContent = (item: unknown) => normalizeItem(item);
