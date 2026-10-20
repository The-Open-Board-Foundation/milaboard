import { getNoteText } from './noteContent.js';
import { getTableCellFormat } from './tableCellFormat.js';
import { getTableDatePickerParts } from './tableDateEditing.js';
import { parseTableDateInput } from './tableDateInput.js';
import { replaceTableCellText, withTableCellContent } from './tableTextStyle.js';

const inputText = content => content ? getNoteText({ content }) : '';

/**
 * Apply human date input to a table cell without changing unrelated cell fields.
 * @param {object} cell
 * @param {object} content
 * @param {{ today?: string, locale?: string }} [options]
 */
export const applyTableDateInput = (cell, content, { today, locale } = {}) => {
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

  const originalTimeFormat = getTableCellFormat('datetime', current.format || {}).timeFormat;
  const priorTime = originalTimeFormat.startsWith('twelveHour') ? getTableDatePickerParts(current)?.time : null;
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
    const existing = getTableCellFormat('datetime', current.format || {});
    const hasTime = parsed.value.includes('T');
    let dateFormat = existing.dateFormat;
    let timeFormat = 'none';
    if (hasTime) {
      const existingHourFamily = existing.timeFormat.startsWith('twelveHour') ? 'twelveHour'
        : existing.timeFormat.startsWith('twentyFourHour') ? 'twentyFourHour'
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
