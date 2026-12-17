import { getNoteText, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../shared/domain/noteContent';
import { getTableCellTextStyle, normalizeTableCellTextStyle } from '../../shared/domain/tableTextStyle';
import { getNoteMarkForeground } from '../../frontend/features/notes/noteMarkStyles';
import { getTableCellValue } from './tableCellValues';
import type { TableCell } from './tableTypes';

/** Shared display rules for editable table cells and read-only previews. */
export const getTableCellPresentation = (cell: TableCell, evaluatedValue: unknown, formulaPending = false) => {
  const value = getTableCellValue(cell, evaluatedValue);
  const rawText = cell?.content ? getNoteText({ content: cell.content }) : '';
  const isFormula = rawText.startsWith('=') && (cell?.type || 'auto') !== 'text';
  const hasScalarValue = isFormula || ['number', 'currency', 'percentage', 'datetime'].includes(cell?.type || '')
    || typeof value.value === 'number' || typeof value.value === 'boolean';
  const textStyle = normalizeTableCellTextStyle(getTableCellTextStyle(cell));
  const textColor = textStyle.textColor ? (NOTE_TEXT_COLORS as Record<string, string | null>)[textStyle.textColor] : null;
  const highlight = textStyle.highlight ? (NOTE_HIGHLIGHT_COLORS as Record<string, string | null>)[textStyle.highlight] : null;
  return {
    value,
    isFormula,
    hasScalarValue,
    formulaPending: isFormula && formulaPending,
    textStyleCss: {
      fontWeight: textStyle.bold ? 700 : 400,
      color: textColor || getNoteMarkForeground(null, textStyle.highlight),
      backgroundColor: highlight || undefined
    }
  };
};
