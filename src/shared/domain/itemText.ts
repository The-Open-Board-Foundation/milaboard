import { getBoardTitle, getColumnTitle } from './containerContent';
import { MAX_BOARD_ITEMS } from './limits';
import { getNoteText } from './noteContent';
import { getTodoTaskText } from './todoContent';
import { getCommentMessageText, getCommentText } from './commentContent';
import { getTableText } from './tableContent';
import { getColorSwatchHex, getColorSwatchName } from './colorSwatch';
import { getLinkCaptionText } from './linkContent';
import { getLineStyle } from './lineStyle';

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const dataOf = (item: { data?: unknown } | null | undefined) => item && typeof item === 'object' && item.data && typeof item.data === 'object' && !Array.isArray(item.data)
  ? item.data as Record<string, unknown>
  : {};
type Attachments = Map<string, { name?: unknown }> | Record<string, { name?: unknown }>;
const attachmentOf = (attachments: Attachments | undefined, attachmentId: unknown) => {
  if (typeof attachmentId !== 'string' || !attachmentId || !attachments) return null;
  return attachments instanceof Map ? attachments.get(attachmentId) : attachments[attachmentId] || null;
};

export const getColorSwatchCaptionText = (data: Record<string, unknown>) => getNoteText({ content: data?.caption });

export const getColorSwatchValueText = (data: Record<string, unknown>) => {
  if (!data || data.showColorValue === false || !data.color || typeof data.color !== 'object') return '';
  const color = data.color as Record<string, unknown>;
  if (color.space === 'HEX' && typeof color.value === 'string') return color.value.toUpperCase();
  if (color.space === 'RGB') return `${color.r},${color.g},${color.b}`;
  if (color.space === 'HSL') return `${color.h},${color.s}%,${color.l}%`;
  return getColorSwatchHex(data.color as Parameters<typeof getColorSwatchHex>[0]) || '';
};

export const getColorSwatchDisplayText = (data: Record<string, unknown>) => [
  data?.showCaption === false ? '' : getColorSwatchCaptionText(data),
  getColorSwatchValueText(data)
].filter(Boolean).join(' · ');

const collectText = (item: Record<string, unknown>, depth: number, seen: Set<object>, attachments: Attachments | undefined): string[] => {
  if (!item || typeof item !== 'object' || depth > 4 || seen.has(item)) return [];
  seen.add(item);
  const data = dataOf(item);
  const noteText = item.type === 'note' || item.type === 'document' ? getNoteText(data) : data.text;
  const attachment = item.type === 'file' ? attachmentOf(attachments, data.attachmentId) : null;
  const commentText = item.type === 'comment' ? getCommentText(data) : null;
  const tableText = item.type === 'table' ? getTableText(data) : null;
  const colorCaption = item.type === 'color' ? getColorSwatchCaptionText(data) : null;
  const colorName = item.type === 'color' ? getColorSwatchName(data.color as Parameters<typeof getColorSwatchName>[0]) : null;
  const colorHex = item.type === 'color' ? getColorSwatchHex(data.color as Parameters<typeof getColorSwatchHex>[0]) : null;
  const colorValue = item.type === 'color' ? getColorSwatchValueText(data) : null;
  const linkCaption = item.type === 'link' ? getLinkCaptionText(data) : null;
  const lineLabel = item.type === 'arrow' && getLineStyle(data).labelVisible ? data.lineLabel : null;
  const fileCaption = item.type === 'file' ? getNoteText({ content: data.caption }) : null;
  const parts = [data.label, item.type === 'table' ? null : data.title, item.type === 'file' ? attachment?.name : null, noteText, commentText, tableText, colorCaption, colorName, colorHex, colorValue, linkCaption, fileCaption, lineLabel, data.url, data.description, data.siteName]
    .map(text).filter(Boolean).filter((part, index, all) => all.indexOf(part) === index);
  if (Array.isArray(data.tasks)) {
    for (const task of data.tasks) if (task && typeof task === 'object') parts.push(text(getTodoTaskText(task)));
  }
  if (Array.isArray(data.cards)) {
    for (const card of data.cards.slice(0, MAX_BOARD_ITEMS)) parts.push(...collectText(card, depth + 1, seen, attachments));
  }
  if (Array.isArray(data.attachedComments)) {
    for (const thread of data.attachedComments.slice(0, MAX_BOARD_ITEMS)) {
      parts.push(...collectText(thread, depth + 1, seen, attachments));
    }
  }
  return parts;
};

/** Collect only known text fields. Malformed records and media payloads are ignored.
 */
export const getItemSearchText = (item: Record<string, unknown>, { attachments }: { attachments?: Attachments } = {}) => collectText(item, 0, new Set<object>(), attachments).filter(Boolean).join(' ');

/** Return a short, type-aware Unsorted summary without exposing raw item data. */
export const getItemDisplayText = (item: Record<string, unknown>, { attachments }: { attachments?: Attachments } = {}): string => {
  const data = dataOf(item);
  if (item?.type === 'board' || item?.type === 'shortcut') return getBoardTitle(data.label);
  if (item?.type === 'column') return getColumnTitle(data.title);
  if (item?.type === 'arrow') { const line = getLineStyle(data); return line.labelVisible ? line.label.trim() : ''; }
  if (item?.type === 'color') return getColorSwatchDisplayText(data) || getColorSwatchName(data.color as Parameters<typeof getColorSwatchName>[0]) || 'Color';
  const noteText = item?.type === 'note' || item?.type === 'document' ? getNoteText(data) : data.text;
  const attachment = item?.type === 'file' ? attachmentOf(attachments, data.attachmentId) : null;
  const commentPreview = item?.type === 'comment' && Array.isArray(data.messages)
    ? getCommentMessageText(data.messages[0])
    : '';
  const tableText = item?.type === 'table' ? getTableText(data) : '';
  const linkCaption = item?.type === 'link' ? getLinkCaptionText(data) : '';
  const preferred = text(data.label) || text(data.title) || text(attachment?.name) || text(noteText) || text(commentPreview) || text(tableText) || text(data.url)
    || (item?.type === 'link' && data.showCaption !== false ? text(linkCaption) : '');
  if (preferred) return preferred;
  if (Array.isArray(data.tasks)) {
    const taskText = data.tasks.map(getTodoTaskText).find(text);
    if (taskText) return text(taskText);
  }
  if (Array.isArray(data.cards)) {
    for (const card of data.cards.slice(0, MAX_BOARD_ITEMS)) {
      if (card?.type === 'todo' || card?.type === 'link' || card?.type === 'comment') {
        const childText: string = getItemDisplayText(card, { attachments });
        if (childText) return childText;
      }
    }
  }
  return '';
};

