import { useMemo } from 'react';
import { getTableCellFormat, TABLE_DATE_FORMATS, TABLE_TIME_FORMATS } from '../../../shared/domain/tableCellFormat';
import { parseTableDateValue } from '../../../shared/domain/tableDate';
import { formatTableCellValue } from './tableCellFormatting';
import { ContextMenuDivider } from '../../components/ContextMenuPrimitives';
import type { TableCellFormat } from './tableTypes';

const EXAMPLE_VALUE = parseTableDateValue('2016-02-29T13:24:56').value;

const formatExample = (dateFormat: string, timeFormat: string, locale: string) => {
  if (EXAMPLE_VALUE === null) return '';
  const text = formatTableCellValue({ type: 'datetime', format: { dateFormat, timeFormat } }, { value: EXAMPLE_VALUE }, locale);
  return timeFormat !== 'none' && dateFormat === 'none' ? text.replace(/^\((.*)\)$/, '$1') : text;
};


export default function TableDateFormatControls({ format = {}, mixedFields = [], dateFormatEnabled = true,
  canSetDateFormatNone = true, canSetTimeFormatNone = true, onChange, locale = 'en-US' }: {format?:TableCellFormat,mixedFields?:string[],dateFormatEnabled?:boolean,canSetDateFormatNone?:boolean,canSetTimeFormatNone?:boolean,locale?:string,onChange?:(patch:TableCellFormat)=>Promise<boolean|void>|boolean|void}) {
  const resolved = getTableCellFormat('datetime', format);
  const dateOptions = useMemo(() => TABLE_DATE_FORMATS.map(value => ({
    value,
    label: value === 'none' ? 'None' : formatExample(value, 'none', locale)
  })), [locale]);
  const timeOptions = useMemo(() => TABLE_TIME_FORMATS.map(value => ({
    value,
    label: value === 'none' ? 'None' : formatExample('none', value, locale)
  })), [locale]);
  if (!dateFormatEnabled) return null;

  const dateMixed = mixedFields.includes('dateFormat');
  const timeMixed = mixedFields.includes('timeFormat');
  const change = async (patch: TableCellFormat) => onChange?.(patch);
  return <div className="table-date-format-controls" data-note-toolbar aria-label="Date and time format options"
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => {
      if ((event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
          && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation();
    }}>
    <ContextMenuDivider />
    <label className="flex flex-col gap-1 px-3 py-2 text-xs">
      <span>Date format</span>
      <select data-table-format-control="date-format" aria-label="Date format" className="h-7 rounded border px-2 text-xs"
        value={dateMixed ? '' : resolved.dateFormat}
        onChange={event => { void change({ dateFormat: event.currentTarget.value }); }}>
        {dateMixed && <option value="" disabled>Mixed</option>}
        {dateOptions.map(option => <option key={option.value} value={option.value}
          disabled={option.value === 'none' && !canSetDateFormatNone}>
          {option.label}
        </option>)}
      </select>
    </label>
    <label className="flex flex-col gap-1 px-3 py-2 text-xs">
      <span>Time format</span>
      <select data-table-format-control="time-format" aria-label="Time format" className="h-7 rounded border px-2 text-xs"
        value={timeMixed ? '' : resolved.timeFormat}
        onChange={event => { void change({ timeFormat: event.currentTarget.value }); }}>
        {timeMixed && <option value="" disabled>Mixed</option>}
        {timeOptions.map(option => <option key={option.value} value={option.value}
          disabled={option.value === 'none' && !canSetTimeFormatNone}>
          {option.label}
        </option>)}
      </select>
    </label>
  </div>;
}
