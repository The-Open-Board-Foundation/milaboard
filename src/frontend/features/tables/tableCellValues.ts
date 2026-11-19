import { getNoteText } from '../../../shared/domain/noteContent';
import { parseTableDateValue } from '../../../shared/domain/tableDate';
import { isCanonicalTableNumber } from '../../../shared/domain/tableNumericInput';
import { INVALID_ERROR, VALUE_ERROR, NUMBER_ERROR } from '../../../shared/domain/tableErrors';


const numericError = (code: any) => ({ value: null as any, error: code });

const parseNumericCell = (value: any) => {
  if (value === '') return { value: null };
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return numericError(VALUE_ERROR);
  const number = Number(value);
  return Number.isFinite(number) ? { value: number } : numericError(NUMBER_ERROR);
};

/** Decode a non-formula cell without loading the formula parser or evaluator. */
export const getTableCellRawValue = (cell: any) => {
  const text = cell?.content ? getNoteText({ content: cell.content }) : '';
  if (!text) return { value: null };
  const type = cell.type || 'auto';
  if (type === 'text') return { value: text };
  if (type === 'checkbox') return { value: text === 'TRUE' };
  if (['number', 'currency', 'percentage'].includes(type)) return parseNumericCell(text);
  if (type === 'datetime') return parseTableDateValue(text);
  if (cell.autoValueType === 'text') return { value: text };
  if (/^(?:TRUE|FALSE)$/i.test(text)) return { value: text.toUpperCase() === 'TRUE' };
  if (isCanonicalTableNumber(text)) {
    const number = Number(text);
    return Number.isFinite(number) ? { value: number } : numericError(NUMBER_ERROR);
  }
  return { value: text };
};

/** Return a lightweight display value for a cell, optionally using its evaluated formula result. */
export const getTableCellValue = (cell: any, evaluatedCell?: any) => {
  const text = cell?.content ? getNoteText({ content: cell.content }) : '';
  if ((cell?.type || 'auto') !== 'text' && text.startsWith('=')) {
    return evaluatedCell || { value: null, error: INVALID_ERROR };
  }
  return getTableCellRawValue(cell || {});
};
