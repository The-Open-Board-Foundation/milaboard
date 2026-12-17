import type { TableCell } from './tableTypes';
import { getTableCellValue } from './tableCellValues';
import { formatTableCellValue } from './tableCellFormatting';
import { clean, heading, paragraph, noteBlocks, markdownHeading, captionText } from '../../shared/domain/linearExport';
import { escapeMarkdownText } from '../../shared/domain/noteTextExport';
import { boundedLabel, withComments } from '../../shared/domain/searchFields';
import { COLUMN_CARD_FRAME } from '../../shared/domain/cardDimensions';
import { validateTableContent, getTableDimensions, getTableText } from '../../shared/domain/tableContent';
import type { ItemRecord, SharedCardDefinition, LinearData } from '../../shared/cards/types';

const validateTableData = (item: ItemRecord, data: ItemRecord): string | null => {
  const tableError = validateTableContent(data);
  if (tableError) return `Table ${item.id || ''} has invalid content: ${tableError}`;
  return null;
};

const tableText = (data: LinearData, format: string, evaluateTableFormulas: typeof import('./tableFormulaEngine').evaluateTableFormulas) => {
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const columns = Array.isArray(data?.columns) ? data.columns : [];
  if (!rows.length || !columns.length) return '';
  let formulas;
  try { formulas = evaluateTableFormulas(data); }
  catch (error) { throw new TypeError('A table is invalid and cannot be exported.', { cause: error }); }
  const matrix = rows.map((row) => columns.map((column) => {
    const cell = (data.cells as Record<string, Record<string, TableCell>>)?.[row.id]?.[column.id] || {};
    const value = getTableCellValue(cell, formulas?.[row.id]?.[column.id]);
    const text = formatTableCellValue(cell, value);
    return format === 'markdown'
      ? escapeMarkdownText(text).replace(/\r?\n/g, '<br>')
      : text.replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
  }));
  if (format === 'text') return matrix.map((row) => row.join('\t')).join('\n');
  const separator = columns.map(() => '---');
  return [
    `| ${matrix[0].join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...matrix.slice(1).map((row) => `| ${row.join(' | ')} |`)
  ].join('\n');
};

const card = {
  searchLabel: data => boundedLabel(data.title) || boundedLabel(getTableText(data)) || 'Table',
  searchParts: data => [data.label, data.text, getTableText(data)],
  indexText: data => withComments(getTableText(data), data),
  toLinearExport: (data, { format, evaluateFormulas }) => {
    const caption = data.caption ? captionText(data.caption, format) : '';
    const body = [caption, tableText(data, format, evaluateFormulas)].filter(Boolean).join('\n\n');
    const title = clean(data.title);
    if (!body || !title) return body;
    return [format === 'markdown' ? markdownHeading(title, 3) : title, body].join('\n\n');
  },
  toWordBlocks: data => [
    ...(data.title?.trim() ? [heading(data.title.trim(), 3)] : []),
    ...(data.caption ? noteBlocks({ content: data.caption }) : []),
    // Preserve the literal placeholder used by native Word export.
    paragraph('Table element string placeholder')
  ],
  type: 'table',
  surface: 'framed',
  dragShadow: true,
  unsortedFrame: 'card',
  order: 80,
  domainOrder: 120,
  capabilities: { attachedComments: true, reactions: true, unsorted: true },
  validateData: validateTableData,
  geometry: {
    column: ({ rowWidth, saved }) => ({ width: rowWidth, height: saved.height + 2 * COLUMN_CARD_FRAME }),
    defaults: Object.freeze(getTableDimensions(undefined)),
    measure: data => getTableDimensions(data)
  },
  toolbar: [
    { id: 'table', section: 'cards', order: 80, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { table: typeof card }
}

export default card;
