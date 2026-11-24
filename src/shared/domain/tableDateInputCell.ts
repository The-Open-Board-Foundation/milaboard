import { getNoteText } from './noteContent';
import { getTableCellFormat } from './tableCellFormat';
import { getTableDatePickerParts } from './tableDateEditing';
import { parseTableDateInput } from './tableDateInput';
import { replaceTableCellText, withTableCellContent } from './tableTextStyle';

const inputText = (content: unknown) => content ? getNoteText({ content }) : '';

/**
 * Apply human date input to a table cell without changing unrelated cell fields.
 */
export const applyTableDateInput = (cell: Record<string, unknown>, content: unknown, { today, locale }: { today?: string; locale?: string } = {}) => {
  const current = cell && typeof cell === 'object' && !Array.isArray(cell) ? cell : {};
  const text = inputText(content);
  const type = current.type || 'auto';

  if (type !== 'auto' && type !== 'datetime') return withTableCellContent(current, content);

  if (type === 'datetime' && text.trim() === '') return withTableCellContent(current, content);
  if (text.startsWith('=') && type === 'auto') return withTableCellContent(current, content);
  if (text.startsWith('=')) {
    const next = withTableCellContent(current, content);
    next.type = 'auto';
    delete next.format;
    return next;
  }

  const originalTimeFormat = getTableCellFormat('datetime', (current.format && typeof current.format === 'object' && !Array.isArray(current.format) ? current.format : {}) as Record<string, unknown>).timeFormat;
  const priorTime = originalTimeFormat?.startsWith('twelveHour') ? getTableDatePickerParts(current)?.time : null;
  const referenceTime = priorTime ? /^([01]\d|2[0-3]):/.exec(priorTime) : null;
  const referenceHour = referenceTime ? Number(referenceTime[1]) : undefined;
  const parsed = parseTableDateInput(text, { today, locale, referenceHour });
  if (!parsed) {
    if (type === 'datetime') {
      const next = withTableCellContent(current, content);
      next.type = 'auto';
      delete next.format;
      return next;
    }
    return withTableCellContent(current, content);
  }

  const inferred = parsed.format;
  let format;
  if (type === 'auto') {
    format = { ...inferred };
  } else {
    const existing = getTableCellFormat('datetime', (current.format && typeof current.format === 'object' && !Array.isArray(current.format) ? current.format : {}) as Record<string, unknown>);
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
    format = { dateFormat, timeFormat };
  }

  const styledSource = withTableCellContent({ ...current, content }, content);
  const replacedContent = replaceTableCellText(styledSource, parsed.value).content;
  return {
    ...styledSource,
    type: 'datetime',
    content: replacedContent,
    format
  };
};
