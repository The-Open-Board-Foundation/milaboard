import { getNoteText } from './noteContent';
import { getTableCellFormat } from './tableCellFormat';
import { getTableDatePickerParts } from './tableDateEditing';
import { parseTableDateInput } from './tableDateInput';
import { replaceTableCellText, withTableCellContent } from './tableTextStyle';

const inputText = (content: unknown) => content ? getNoteText({ content }) : '';

const asAutoCell = (cell: Record<string, unknown>, content: unknown) => {
  const next = withTableCellContent(cell, content);
  next.type = 'auto';
  delete next.format;
  return next;
};

const dateInputFormat = (existing: ReturnType<typeof getTableCellFormat>, parsed: NonNullable<ReturnType<typeof parseTableDateInput>>) => {
  const inferred = parsed.format;
  const hasTime = parsed.value.includes('T');
  let dateFormat = existing.dateFormat;
  let timeFormat = 'none';
  if (hasTime) {
    const existingHourFamily = existing.timeFormat?.startsWith('twelveHour') ? 'twelveHour'
      : existing.timeFormat?.startsWith('twentyFourHour') ? 'twentyFourHour'
        : inferred.timeFormat.startsWith('twelveHour') ? 'twelveHour' : 'twentyFourHour';
    const hasSeconds = inferred.timeFormat.endsWith('Seconds');
    timeFormat = `${existingHourFamily}${hasSeconds ? 'Seconds' : ''}`;
  }
  if (dateFormat === 'none' && timeFormat === 'none') dateFormat = inferred.dateFormat;
  return { dateFormat, timeFormat };
};

/**
 * Apply human date input to a table cell without changing unrelated cell fields.
 */
export const applyTableDateInput = (cell: Record<string, unknown>, content: unknown, { today, locale }: { today?: string; locale?: string } = {}) => {
  const current = cell && typeof cell === 'object' && !Array.isArray(cell) ? cell : {};
  const text = inputText(content);
  const type = current.type || 'auto';

  if (type !== 'auto' && type !== 'datetime') return withTableCellContent(current, content);

  if (type === 'datetime' && text.trim() === '') return withTableCellContent(current, content);
  if (text.startsWith('=')) return type === 'auto' ? withTableCellContent(current, content) : asAutoCell(current, content);

  const existing = getTableCellFormat('datetime', current.format);
  const originalTimeFormat = existing.timeFormat;
  const priorTime = originalTimeFormat?.startsWith('twelveHour') ? getTableDatePickerParts(current)?.time : null;
  const referenceTime = priorTime ? /^([01]\d|2[0-3]):/.exec(priorTime) : null;
  const referenceHour = referenceTime ? Number(referenceTime[1]) : undefined;
  const parsed = parseTableDateInput(text, { today, locale, referenceHour });
  if (!parsed) return type === 'datetime' ? asAutoCell(current, content) : withTableCellContent(current, content);

  const format = type === 'auto' ? { ...parsed.format } : dateInputFormat(existing, parsed);
  const styledSource = withTableCellContent({ ...current, content }, content);
  const replacedContent = replaceTableCellText(styledSource, parsed.value).content;
  return {
    ...styledSource,
    type: 'datetime',
    content: replacedContent,
    format
  };
};
