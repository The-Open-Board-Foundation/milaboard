import { getNoteContent, getNoteText } from '../../../shared/domain/noteContent';
import { getCommentMessageText } from '../../../shared/domain/commentContent';
import { getLinkCaptionContent } from '../../../shared/domain/linkContent';
import { getTableCellValue } from '../tables/tableCellValues';
import { formatTableCellValue } from '../tables/tableCellFormatting';
import { compileCanvasSearchQuery } from '../search/canvasSearchQuery';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';

const text = (value: any) => typeof value === 'string' ? value : '';
const richTextBlockFields = (content: any) => {
  const document = typeof content === 'string'
    ? getNoteContent({ text: content })
    : getNoteContent({ content });
  if (!document) return [];
  const inlineText = (nodes: any) => (Array.isArray(nodes) ? nodes : []).map(node => (
    node?.type === 'text' ? text(node.text)
      : node?.type === 'hardBreak' ? '\n'
        : node?.type === 'mention' ? `@${text(node.attrs?.label)}`
          : node?.type === 'boardLink' ? text(node.attrs?.label)
            : ''
  )).join('');
  const visitBlock = (node: any) => {
    if (['paragraph', 'heading', 'codeBlock'].includes(node?.type)) return [inlineText(node.content)];
    if (node?.type === 'text') return [text(node.text)];
    if (node?.type === 'hardBreak') return ['\n'];
    return Array.isArray(node?.content) ? node.content.flatMap(visitBlock) : [];
  };
  return document.content.flatMap(visitBlock).filter(Boolean);
};

const noteFields = (data: any) => {
  const document = getNoteContent(data);
  return document ? richTextBlockFields(document) : [];
};

const attachmentName = (attachments: any, id: any) => {
  const entry = attachments instanceof Map ? attachments.get(id) : attachments?.[id];
  return text(entry?.name);
};

const visibleItemFields = (item: any, options: Record<string, any> = {}) => {
  const { attachments, labelsById, tableLocale } = options;
  const data = item?.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {};
  const fields: any[] = [];
  const add = (value: any) => { if (typeof value === 'string' && value.length) fields.push(value); };
  const addRichText = (content: any) => fields.push(...richTextBlockFields(content));

  if (isLabelableItemType(item)) {
    for (const labelId of Array.isArray(data.labels) ? data.labels : []) add(labelsById.get(labelId));
  }

  switch (item?.type) {
    case 'board':
    case 'shortcut':
      add(data.label);
      return fields;
    case 'column':
      add(data.title);
      return fields;
    case 'todo':
      add(data.title);
      return fields;
    case 'link': {
      add(data.title);
      add(data.url);
      if (data.showCaption !== false) {
        const caption = getLinkCaptionContent(data);
        if (caption) addRichText(caption);
      }
      break;
    }
    case 'note':
    case 'document':
    case 'heading':
      add(data.title);
      fields.push(...noteFields(data));
      if (data.showCaption !== false && data.caption) addRichText(data.caption);
      break;
    case 'file':
      add(data.title);
      add(attachmentName(attachments, data.attachmentId));
      if (data.showCaption === true && data.caption) addRichText(data.caption);
      break;
    case 'color':
      if (data.showCaption !== false && data.caption) addRichText(data.caption);
      break;
    case 'draw':
      if (data.showCaption !== false && data.caption) addRichText(data.caption);
      break;
    case 'table':
      add(data.title);
      if (data.showCaption === true && data.caption) addRichText(data.caption);
      for (const row of Array.isArray(data.rows) ? data.rows : []) {
        for (const column of Array.isArray(data.columns) ? data.columns : []) {
          const cell = data.cells?.[row?.id]?.[column?.id] || {};
          const cellText = cell.content ? getNoteText({ content: cell.content }) : '';
          if (cell.type !== 'text' && cellText.startsWith('=')) {
            const formulaEntry = options.formulaValuesByTableId?.[item.id];
            const evaluatedCell = formulaEntry?.data === item.data
              ? formulaEntry.values?.[row?.id]?.[column?.id]
              : null;
            // Pending or failed table-level calculations are not visible
            // search text. Evaluated cell errors remain visible like in TableCard.
            if (!evaluatedCell) continue;
            add(formatTableCellValue(cell, getTableCellValue(cell, evaluatedCell), tableLocale || 'en-US'));
            continue;
          }
          if (cell.type === undefined || cell.type === 'auto' || cell.type === 'text'
              || cell.autoValueType === 'text') {
            add(cellText);
            continue;
          }
          const value = getTableCellValue(cell);
          add(formatTableCellValue(cell, value, tableLocale || 'en-US'));
        }
      }
      break;
    case 'comment':
      for (const message of Array.isArray(data.messages) ? data.messages : []) {
        if (getCommentMessageText(message)) addRichText(message.content);
      }
      break;
    default:
      // Unknown local item types have no verified visible text projection.
      break;
  }

  // Container items return above: their attached threads do not match the
  // container. Other local items can match attached Comment message blocks.
  for (const thread of Array.isArray(data.attachedComments) ? data.attachedComments : []) {
    if (thread?.type !== 'comment') continue;
    for (const message of Array.isArray(thread.data?.messages) ? thread.data.messages : []) {
      if (getCommentMessageText(message)) addRichText(message.content);
    }
  }
  return fields;
};

/** Return true when a Column has a direct labeled Link or Note child. */
export const columnHasDirectLabelItem = (item: any, labelId: any) => typeof labelId === 'string'
  && labelId.length > 0
  && item?.type === 'column'
  && Array.isArray(item.data?.cards)
  && item.data.cards.some((card: any) => isLabelableItemType(card)
    && Array.isArray(card.data?.labels)
    && card.data.labels.includes(labelId));

export const columnHasDirectLabelLink = columnHasDirectLabelItem;

/** Build a visible-text matcher for one canvas item. Exact label scopes are handled by their dedicated matchers. */
export const createCanvasItemSearchMatcher = (searchContext: any, options: Record<string, any> = {}) => {
  if (typeof searchContext?.labelId === 'string' && searchContext.labelId) return () => false;
  const query = compileCanvasSearchQuery(searchContext?.query);
  if (!query) return () => false;
  const labelsById = new Map<any, any>((Array.isArray(options.labels) ? options.labels : [])
    .filter(label => typeof label?.id === 'string' && typeof label.name === 'string')
    .map(label => [label.id, label.name]));
  const itemOptions = { ...options, labelsById };
  return (item: any) => visibleItemFields(item, itemOptions).some(field => query.test(field));
};

/** Build one exact-scope or visible-text matcher for direct Column children. */
export const createColumnSearchMatcher = (searchContext: any, options: Record<string, any> = {}) => {
  if (typeof searchContext?.labelId === 'string' && searchContext.labelId) {
    return (item: any) => columnHasDirectLabelItem(item, searchContext.labelId);
  }
  const matchesCanvasItem = createCanvasItemSearchMatcher(searchContext, options);
  return (item: any) => item?.type === 'column' && Array.isArray(item.data?.cards)
    && item.data.cards.some(matchesCanvasItem);
};
