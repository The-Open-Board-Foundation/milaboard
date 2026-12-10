import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Checkbox, Divider, Input, Select } from '@the-open-board-foundation/milaboard-design/react';
import { getTableCellFormat, isTableNumericCellType, MAX_TABLE_DECIMALS } from '../../../shared/domain/tableCellFormat';
import type { TableCellFormat } from './tableTypes';

function getCurrencyOptions(selectedCode: string | undefined) {
  let codes: string[] = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') codes = Intl.supportedValuesOf('currency');
  } catch {
    codes = [];
  }
  if (selectedCode && !codes.includes(selectedCode)) codes.push(selectedCode);
  let names;
  try { names = new Intl.DisplayNames(['en'], { type: 'currency' }); }
  catch { names = null; }
  const collator = new Intl.Collator('en');
  return codes.map(code => {
    let name = '';
    try { name = names?.of(code) || ''; } catch { /* Use the currency code when the locale has no display name. */ }
    return { code, name: name || code, label: name ? `${name} (${code})` : code };
  }).sort((left, right) => collator.compare(left.label, right.label));
}

function getCurrencyExample(format: TableCellFormat, locale: string) {
  const resolved = getTableCellFormat('currency', format);
  const currency = resolved.currency;
  const display = resolved.currencyDisplay;
  
  const options: Intl.NumberFormatOptions = {
    style: 'currency', currency, currencyDisplay: display as Intl.NumberFormatOptions['currencyDisplay'],
    minimumFractionDigits: 2, maximumFractionDigits: 2,
    useGrouping: true,
    ...(format.accountingStyle ? { currencySign: 'accounting' } : {})
  };
  try { return new Intl.NumberFormat(locale, options).format(12345); }
  catch { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(12345); }
}

function getCurrencyDisplayLabel(currency: string, display: 'symbol' | 'code' | 'name', locale: string) {
  try {
    return `${new Intl.NumberFormat(locale, {
      style: 'currency', currency, currencyDisplay: display as Intl.NumberFormatOptions['currencyDisplay'],
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(12345)} (${display})`;
  } catch {
    return display;
  }
}

function MixedCheckbox({ label, checked, mixed, onChange }: { label: string; checked: boolean; mixed: boolean; onChange: (checked: boolean) => void }) {
  const controlName = label.toLowerCase().replaceAll(' ', '-');
  return <label className="flex items-center gap-2 px-3 py-1.5 text-xs" data-note-toolbar>
      <Checkbox data-table-format-control={controlName} checked={mixed ? false : Boolean(checked)} aria-checked={mixed ? 'mixed' : Boolean(checked)} indeterminate={mixed}
      onCheckedChange={onChange} />
    <span>{label}{mixed ? ' · Mixed' : ''}</span>
  </label>;
}

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** Keeps arrow keys inside form fields from moving the table selection. */
const stopFieldArrowKeys = (event: ReactKeyboardEvent<HTMLElement>) => {
  const inField = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
  if (inField && ARROW_KEYS.has(event.key)) event.stopPropagation();
};

const formatDecimalDraft = (decimals: number | null | undefined, mixed: boolean) => mixed || decimals == null ? '' : String(decimals);

/** Parses a decimals draft. Returns undefined when the draft is not valid. */
const parseDecimalsDraft = (value: string | number): number | null | undefined => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || !Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.min(MAX_TABLE_DECIMALS, parsed);
};

interface CurrencyFormatControlsProps {
  format: TableCellFormat;
  mixed: boolean;
  mixedFields: string[];
  currencies: ReturnType<typeof getCurrencyOptions>;
  locale: string;
  changeFormat: (patch: TableCellFormat) => Promise<boolean>;
}

function CurrencyFormatControls({ format, mixed, mixedFields, currencies, locale, changeFormat }: CurrencyFormatControlsProps) {
  const currencyMixed = mixedFields.includes('currency');
  const displayMixed = mixedFields.includes('currencyDisplay');
  return <>
    <MixedCheckbox label="Accounting style" checked={format.accountingStyle === true} mixed={mixed && mixedFields.includes('accountingStyle')}
      onChange={accountingStyle => { void changeFormat({ accountingStyle }); }} />
    <label className="flex flex-col gap-1 px-3 py-1.5 text-xs">
      <span>Currency</span>
      <Select data-table-format-control="currency" aria-label="Currency" className="h-7 rounded border px-2 text-xs" value={currencyMixed ? '' : (format.currency || 'USD')}
        onChange={event => { void changeFormat({ currency: event.currentTarget.value }); }}>
        {currencyMixed && <option value="" disabled>Mixed</option>}
        {currencies.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
      </Select>
    </label>
    <label className="flex flex-col gap-1 px-3 py-1.5 text-xs">
      <span>Currency display</span>
      <Select data-table-format-control="currency-display" aria-label="Currency display" className="h-7 rounded border px-2 text-xs" value={displayMixed ? '' : (format.currencyDisplay || 'symbol')}
        onChange={event => { void changeFormat({ currencyDisplay: event.currentTarget.value }); }}>
        {displayMixed && <option value="" disabled>Mixed</option>}
        {(['symbol', 'code', 'name'] as const).map(display => <option key={display} value={display}>
          {getCurrencyDisplayLabel(format.currency || 'USD', display, locale)}
        </option>)}
      </Select>
    </label>
    <p className="px-3 pb-2 text-xs text-[var(--mila-ctx-muted)]" aria-live="polite">{getCurrencyExample(format, locale)}</p>
  </>;
}

export default function TableNumberFormatControls({ type, format = {}, numberFormatMixed = false,
  mixedFields = [], currencyFormatEnabled = type === 'currency', onChange, locale = 'en-US' }: {type:string,format?:TableCellFormat,numberFormatMixed?:boolean,mixedFields?:string[],currencyFormatEnabled?:boolean,locale?:string,onChange?:(patch:TableCellFormat)=>Promise<boolean|void>|boolean|void}) {
  const decimalsMixed = numberFormatMixed && mixedFields.includes('decimals');
  const [decimalDraft, setDecimalDraft] = useState(() => formatDecimalDraft(format.decimals, decimalsMixed));
  const [decimalDirty, setDecimalDirty] = useState(false);
  const [error, setError] = useState('');
  const decimalDirtyRef = useRef(false);
  const decimalCommitRef = useRef<Promise<boolean> | null>(null);
  const decimalRevisionRef = useRef(0);
  const currencies = useMemo(() => getCurrencyOptions(format.currency), [format.currency]);

  if (!isTableNumericCellType(type)) return null;

  const commitDecimals = async (nextValue: string | number) => {
    if (!decimalDirtyRef.current) return true;
    if (decimalCommitRef.current) return decimalCommitRef.current;
    const decimals = parseDecimalsDraft(nextValue);
    if (decimals === undefined) {
      setError('Enter a whole number from 0 to 20.');
      return false;
    }
    const revision = decimalRevisionRef.current;
    const commit = (async () => {
      const accepted = await onChange?.({ decimals });
      if (accepted === false) return false;
      if (revision !== decimalRevisionRef.current) return true;
      decimalDirtyRef.current = false;
      setDecimalDirty(false);
      setDecimalDraft(formatDecimalDraft(decimals, false));
      setError('');
      return true;
    })();
    decimalCommitRef.current = commit;
    try { return await commit; }
    finally { if (decimalCommitRef.current === commit) decimalCommitRef.current = null; }
  };

  const changeFormat = async (patch: TableCellFormat) => {
    if (decimalDirtyRef.current && !(await commitDecimals(decimalDraft))) return false;
    const accepted = await onChange?.(patch);
    if (accepted === false) setError('This format could not be applied.');
    else setError('');
    return accepted !== false;
  };

  const handleDecimalKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      void commitDecimals(decimalDraft);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const current = Number(decimalDraft || format.decimals || 0);
      const next = Math.max(0, Math.min(MAX_TABLE_DECIMALS, current + (event.key === 'ArrowUp' ? 1 : -1)));
      decimalRevisionRef.current += 1;
      decimalDirtyRef.current = true;
      setDecimalDirty(true);
      setDecimalDraft(String(next));
      void commitDecimals(next);
    } else if (event.key === 'Tab') {
      void commitDecimals(decimalDraft);
    }
  };

  const mixed = Boolean(numberFormatMixed);
  const displayedDecimalDraft = decimalDirty ? decimalDraft : formatDecimalDraft(format.decimals, decimalsMixed);
  return <div className="table-number-format-controls" data-note-toolbar aria-label="Number format options"
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={stopFieldArrowKeys}>
    <Divider />
    <label className="flex flex-col gap-1 px-3 py-2 text-xs">
      <span>Decimals</span>
      <Input data-table-number-format-decimals data-table-format-control="decimals" type="number" min="0" max={MAX_TABLE_DECIMALS} step="1"
        value={displayedDecimalDraft} placeholder={decimalsMixed ? 'Mixed' : 'Auto'} aria-label="Decimals"
        aria-invalid={Boolean(error)} className="h-7 rounded border px-2 text-xs"
        onChange={event => { decimalRevisionRef.current += 1; decimalDirtyRef.current = true; setDecimalDirty(true); setDecimalDraft(event.currentTarget.value); setError(''); }}
        onBlur={() => { if (decimalDirtyRef.current) void commitDecimals(decimalDraft); }}
        onKeyDown={handleDecimalKeyDown} />
    </label>
    <MixedCheckbox label="Thousands separator" checked={format.useGrouping !== false} mixed={mixed && mixedFields.includes('useGrouping')}
      onChange={useGrouping => { void changeFormat({ useGrouping }); }} />
    {type === 'currency' && currencyFormatEnabled
      && <CurrencyFormatControls format={format} mixed={mixed} mixedFields={mixedFields} currencies={currencies} locale={locale} changeFormat={changeFormat} />}
    {error && <p className="px-3 pb-2 text-xs text-danger-text" role="alert">{error}</p>}
  </div>;
}
