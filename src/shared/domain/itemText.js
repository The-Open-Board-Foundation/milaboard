import { getBoardTitle, getColumnTitle } from './containerContent.js';
import { MAX_BOARD_ITEMS } from './limits.js';
import { getNoteText } from './noteContent.js';
import { getTodoTaskText } from './todoContent.js';
import { getCommentMessageText, getCommentText } from './commentContent.js';
import { getTableText } from './tableContent.js';
import { getColorSwatchHex, getColorSwatchName } from './colorSwatch.js';
import { getLinkCaptionText } from './linkContent.js';
import { getLineStyle } from './lineStyle.js';

const text = value => typeof value === 'string' ? value.trim() : '';
const dataOf = item => item && typeof item === 'object' && item.data && typeof item.data === 'object' && !Array.isArray(item.data)
  ? item.data
  : {};
const attachmentOf = (attachments, attachmentId) => {
  if (!attachmentId || !attachments) return null;
  return attachments instanceof Map ? attachments.get(attachmentId) : attachments[attachmentId] || null;
};

export const getColorSwatchCaptionText = data => getNoteText({ content: data?.caption });

export const getColorSwatchValueText = data => {
  if (!data || data.showColorValue === false || !data.color) return '';
  if (data.color.space === 'HEX' && typeof data.color.value === 'string') return data.color.value.toUpperCase();
  if (data.color.space === 'RGB') return `${data.color.r},${data.color.g},${data.color.b}`;
  if (data.color.space === 'HSL') return `${data.color.h},${data.color.s}%,${data.color.l}%`;
  return getColorSwatchHex(data.color) || '';
};

export const getColorSwatchDisplayText = data => [
  data?.showCaption === false ? '' : getColorSwatchCaptionText(data),
  getColorSwatchValueText(data)
].filter(Boolean).join(' · ');

const collectText = (item, depth, seen, attachments) => {
  if (!item || typeof item !== 'object' || depth > 4 || seen.has(item)) return [];
  seen.add(item);
  const data = dataOf(item);
  const noteText = item.type === 'note' || item.type === 'document' ? getNoteText(data) : data.text;
  const attachment = item.type === 'file' ? attachmentOf(attachments, data.attachmentId) : null;
  const commentText = item.type === 'comment' ? getCommentText(data) : null;
  const tableText = item.type === 'table' ? getTableText(data) : null;
  const colorCaption = item.type === 'color' ? getColorSwatchCaptionText(data) : null;
  const colorName = item.type === 'color' ? getColorSwatchName(data.color) : null;
  const colorHex = item.type === 'color' ? getColorSwatchHex(data.color) : null;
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
 * @param {object} item
 * @param {{attachments?: Map<string, {name?: string}>|Record<string, {name?: string}>}} [options]
 */
export const getItemSearchText = (item, { attachments } = {}) => collectText(item, 0, new Set(), attachments).filter(Boolean).join(' ');

/** Return a short, type-aware Unsorted summary without exposing raw item data. */
/** @param {object} item @param {{attachments?: Map<string, {name?: string}>|Record<string, {name?: string}>}} [options] */
export const getItemDisplayText = (item, { attachments } = {}) => {
  const data = dataOf(item);
  if (item?.type === 'board' || item?.type === 'shortcut') return getBoardTitle(data.label);
  if (item?.type === 'column') return getColumnTitle(data.title);
  if (item?.type === 'arrow') { const line = getLineStyle(data); return line.labelVisible ? line.label.trim() : ''; }
  if (item?.type === 'color') return getColorSwatchDisplayText(data) || getColorSwatchName(data.color) || 'Color';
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
        const childText = getItemDisplayText(card, { attachments });
        if (childText) return childText;
      }
    }
  }
  return '';
};

