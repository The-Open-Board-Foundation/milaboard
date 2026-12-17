import { getBoardTitle } from '../../../shared/domain/containerContent';
import { getNoteContent, getNoteText } from '../../../shared/domain/noteContent';
import { getCommentMessageText } from '../../../shared/domain/commentContent';
import { getLinkCaptionContent } from '../../../shared/domain/linkContent';
import { getTableCellValue } from '../../../cards/table/tableCellValues';
import { formatTableCellValue } from '../../../cards/table/tableCellFormatting';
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

const asArray = (value: any) => (Array.isArray(value) ? value : []);

interface FieldSink {
  add: (value: any) => void;
  addRichText: (content: any) => void;
}

const CONTAINER_TITLE_FIELDS: Record<string, string> = {
  board: 'label',
  shortcut: 'label',
  column: 'title',
  todo: 'title',
};

const addCaption = (data: any, sink: FieldSink, explicitOnly = false) => {
  const shown = explicitOnly ? data.showCaption === true : data.showCaption !== false;
  if (shown && data.caption) sink.addRichText(data.caption);
};

const formulaCellSearchText = (cell: any, row: any, column: any, item: any, options: Record<string, any>) => {
  const formulaEntry = options.formulaValuesByTableId?.[item.id];
  const evaluatedCell = formulaEntry?.data === item.data
    ? formulaEntry.values?.[row?.id]?.[column?.id]
    : null;
  // Pending or failed table-level calculations are not visible
  // search text. Evaluated cell errors remain visible like in TableCard.
  return evaluatedCell
    ? formatTableCellValue(cell, getTableCellValue(cell, evaluatedCell), options.tableLocale || 'en-US')
    : null;
};

const isPlainTextCell = (cell: any) => cell.type === undefined || cell.type === 'auto'
  || cell.type === 'text' || cell.autoValueType === 'text';

const tableCellSearchText = (cell: any, row: any, column: any, item: any, options: Record<string, any>) => {
  const cellText = cell.content ? getNoteText({ content: cell.content }) : '';
  if (cell.type !== 'text' && cellText.startsWith('=')) return formulaCellSearchText(cell, row, column, item, options);
  if (isPlainTextCell(cell)) return cellText;
  return formatTableCellValue(cell, getTableCellValue(cell), options.tableLocale || 'en-US');
};

const addTableFields = (item: any, data: any, options: Record<string, any>, sink: FieldSink) => {
  sink.add(data.title);
  addCaption(data, sink, true);
  for (const row of asArray(data.rows)) {
    for (const column of asArray(data.columns)) {
      const cell = data.cells?.[row?.id]?.[column?.id] || {};
      sink.add(tableCellSearchText(cell, row, column, item, options));
    }
  }
};

const addCommentMessages = (messages: any, sink: FieldSink) => {
  for (const message of asArray(messages)) {
    if (getCommentMessageText(message)) sink.addRichText(message.content);
  }
};

const FIELD_COLLECTORS: Record<string, (item: any, data: any, options: Record<string, any>, sink: FieldSink, fields: any[]) => void> = {
  link: (_item, data, _options, sink) => {
    sink.add(data.title);
    sink.add(data.url);
    if (data.showCaption !== false) {
      const caption = getLinkCaptionContent(data);
      if (caption) sink.addRichText(caption);
    }
  },
  note: (_item, data, _options, sink, fields) => {
    sink.add(data.title);
    fields.push(...noteFields(data));
    addCaption(data, sink);
  },
  file: (_item, data, options, sink) => {
    sink.add(data.title);
    sink.add(attachmentName(options.attachments, data.attachmentId));
    addCaption(data, sink, true);
  },
  color: (_item, data, _options, sink) => addCaption(data, sink),
  table: (item, data, options, sink) => addTableFields(item, data, options, sink),
  comment: (_item, data, _options, sink) => addCommentMessages(data.messages, sink),
};
FIELD_COLLECTORS.document = FIELD_COLLECTORS.note;
FIELD_COLLECTORS.heading = FIELD_COLLECTORS.note;
FIELD_COLLECTORS.draw = FIELD_COLLECTORS.color;

const itemData = (item: any) => (item?.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {});

const visibleItemFields = (item: any, options: Record<string, any> = {}) => {
  const { labelsById } = options;
  const data = itemData(item);
  const fields: any[] = [];
  const sink: FieldSink = {
    add: (value: any) => { if (typeof value === 'string' && value.length) fields.push(value); },
    addRichText: (content: any) => { fields.push(...richTextBlockFields(content)); },
  };

  if (isLabelableItemType(item)) {
    for (const labelId of asArray(data.labels)) sink.add(labelsById.get(labelId));
  }

  const titleField = Object.hasOwn(CONTAINER_TITLE_FIELDS, item?.type) ? CONTAINER_TITLE_FIELDS[item.type] : null;
  if (titleField) {
    sink.add(item.type === 'board' || item.type === 'shortcut' ? getBoardTitle(data[titleField]) : data[titleField]);
    return fields;
  }
  // Unknown local item types have no verified visible text projection.
  if (Object.hasOwn(FIELD_COLLECTORS, item?.type)) FIELD_COLLECTORS[item.type](item, data, options, sink, fields);

  // Container items return above: their attached threads do not match the
  // container. Other local items can match attached Comment message blocks.
  for (const thread of asArray(data.attachedComments)) {
    if (thread?.type === 'comment') addCommentMessages(thread.data?.messages, sink);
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
