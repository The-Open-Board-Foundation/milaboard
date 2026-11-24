import { normalizeNoteData } from './noteContent';
import { normalizeDocumentData } from './documentContent';
import { normalizeTodoTasks } from './todoContent';
import { normalizeCommentData } from './commentContent';
import { validateTableContent } from './tableContent';
import { canBeColumnCard, supportsAttachedComments } from './itemTypes';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Normalize note and to-do content once, including supported column cards. */
const normalizeItem = (item: unknown, nested = false) => {
  if (!isObject(item)) return null;
  if (nested && !canBeColumnCard(item)) return null;

  let normalized = item;
  if (item.type === 'note') {
    const data = normalizeNoteData(item.data);
    if (!data) return null;
    normalized = { ...item, data };
  } else if (item.type === 'document') {
    const data = normalizeDocumentData(item.data);
    if (!data) return null;
    normalized = { ...item, data };
  } else if (item.type === 'todo') {
    const tasks = normalizeTodoTasks(isObject(item.data) ? item.data.tasks : undefined);
    if (!tasks) return null;
    normalized = { ...item, data: { ...(isObject(item.data) ? item.data : {}), tasks } };
  } else if (item.type === 'comment') {
    const data = normalizeCommentData(item.data);
    if (!data) return null;
    normalized = { ...item, data };
  } else if (item.type === 'table') {
    // Table IDs, rows, and sparse cells are canonical. Validate them without
    // rewriting or synthesizing any part of the table data.
    if (validateTableContent(item.data)) return null;
  }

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
