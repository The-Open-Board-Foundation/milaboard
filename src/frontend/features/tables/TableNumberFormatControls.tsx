import { useEffect, useMemo, useRef, useState } from 'react';
import { getTableCellFormat, isTableNumericCellType, MAX_TABLE_DECIMALS } from '../../../shared/domain/tableCellFormat';
import { ContextMenuDivider } from '../../components/ContextMenuPrimitives';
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = mixed;
  }, [mixed]);
  return <label className="flex items-center gap-2 px-3 py-1.5 text-xs" data-note-toolbar>
    <input ref={inputRef} type="checkbox" data-table-format-control={controlName} checked={mixed ? false : Boolean(checked)} aria-checked={mixed ? 'mixed' : Boolean(checked)}
      onChange={event => onChange(event.currentTarget.checked)} />
    <span>{label}{mixed ? ' · Mixed' : ''}</span>
  </label>;
}


export default function TableNumberFormatControls({ type, format = {}, numberFormatMixed = false,
  mixedFields = [], currencyFormatEnabled = type === 'currency', onChange, locale = 'en-US' }: {type:string,format?:TableCellFormat,numberFormatMixed?:boolean,mixedFields?:string[],currencyFormatEnabled?:boolean,locale?:string,onChange?:(patch:TableCellFormat)=>Promise<boolean|void>|boolean|void}) {
  const decimalsMixed = numberFormatMixed && mixedFields.includes('decimals');
  const [decimalDraft, setDecimalDraft] = useState(() => decimalsMixed || format.decimals == null ? '' : String(format.decimals));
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
    const trimmed = String(nextValue ?? '').trim();
    let decimals = null;
    if (trimmed) {
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || !Number.isFinite(parsed) || parsed < 0) {
        setError('Enter a whole number from 0 to 20.');
        return false;
      }
      decimals = Math.min(MAX_TABLE_DECIMALS, parsed);
    }
    const revision = decimalRevisionRef.current;
    const commit = (async () => {
      const accepted = await onChange?.({ decimals });
      if (accepted === false) return false;
      if (revision !== decimalRevisionRef.current) return true;
      decimalDirtyRef.current = false;
      setDecimalDirty(false);
      setDecimalDraft(decimals == null ? '' : String(decimals));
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

  const mixed = Boolean(numberFormatMixed);
  const displayedDecimalDraft = decimalDirty
    ? decimalDraft
    : (decimalsMixed || format.decimals == null ? '' : String(format.decimals));
  return <div className="table-number-format-controls" data-note-toolbar aria-label="Number format options"
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation();
      }
    }}>
    <ContextMenuDivider />
    <label className="flex flex-col gap-1 px-3 py-2 text-xs">
      <span>Decimals</span>
      <input data-table-number-format-decimals data-table-format-control="decimals" type="number" min="0" max={MAX_TABLE_DECIMALS} step="1"
        value={displayedDecimalDraft} placeholder={decimalsMixed ? 'Mixed' : 'Auto'} aria-label="Decimals"
        aria-invalid={Boolean(error)} className="h-7 rounded border px-2 text-xs"
        onChange={event => { decimalRevisionRef.current += 1; decimalDirtyRef.current = true; setDecimalDirty(true); setDecimalDraft(event.currentTarget.value); setError(''); }}
        onBlur={() => { if (decimalDirtyRef.current) void commitDecimals(decimalDraft); }}
        onKeyDown={event => {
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
        }} />
    </label>
    <MixedCheckbox label="Thousands separator" checked={format.useGrouping !== false} mixed={mixed && mixedFields.includes('useGrouping')}
      onChange={useGrouping => { void changeFormat({ useGrouping }); }} />
    {type === 'currency' && currencyFormatEnabled && <>
      <MixedCheckbox label="Accounting style" checked={format.accountingStyle === true} mixed={mixed && mixedFields.includes('accountingStyle')}
        onChange={accountingStyle => { void changeFormat({ accountingStyle }); }} />
      <label className="flex flex-col gap-1 px-3 py-1.5 text-xs">
        <span>Currency</span>
        <select data-table-format-control="currency" aria-label="Currency" className="h-7 rounded border px-2 text-xs" value={mixedFields.includes('currency') ? '' : (format.currency || 'USD')}
          onChange={event => { void changeFormat({ currency: event.currentTarget.value }); }}>
          {mixedFields.includes('currency') && <option value="" disabled>Mixed</option>}
          {currencies.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 px-3 py-1.5 text-xs">
        <span>Currency display</span>
        <select data-table-format-control="currency-display" aria-label="Currency display" className="h-7 rounded border px-2 text-xs" value={mixedFields.includes('currencyDisplay') ? '' : (format.currencyDisplay || 'symbol')}
          onChange={event => { void changeFormat({ currencyDisplay: event.currentTarget.value }); }}>
          {mixedFields.includes('currencyDisplay') && <option value="" disabled>Mixed</option>}
          {(['symbol', 'code', 'name'] as const).map(display => <option key={display} value={display}>
            {getCurrencyDisplayLabel(format.currency || 'USD', display, locale)}
          </option>)}
        </select>
      </label>
      <p className="px-3 pb-2 text-xs text-[var(--mila-ctx-muted)]" aria-live="polite">{getCurrencyExample(format, locale)}</p>
    </>}
    {error && <p className="px-3 pb-2 text-xs text-danger-text" role="alert">{error}</p>}
  </div>;
}
