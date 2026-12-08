import { useId } from 'react';
import { ChevronDown, Globe2 } from 'lucide-react';
import { LOCALIZATION_TIME_FORMATS } from '../../../shared/domain/settings';
import { getBrowserLocale, TABLE_LOCALE_OPTIONS } from '../../../shared/domain/tableLocale';
import { TABLE_CURRENCY_OPTIONS } from '../../../shared/domain/tableCurrency';
import { ICON_SIZE, uiPx } from '../../lib/uiScale';
import { Select } from '@the-open-board-foundation/milaboard-design/react';

const NUMBER_DATE_LOCALE_OPTIONS = TABLE_LOCALE_OPTIONS.map(option => ({
  value: option.value,
  label: `${option.label} (${option.description})`
}));

const LocalizationSelect = ({ label, value, onChange, options, icon = null, disabled = false }: any) => {
  const id = useId();
  return (
    <div className="mila-settings-localization-row grid items-center" style={{ gridTemplateColumns: `${uiPx(210)} ${uiPx(249)}`, minHeight: uiPx(52) }} aria-disabled={disabled} title={disabled ? 'Not available' : undefined}>
      <label htmlFor={id} className="text-ui-lg font-bold text-label">{label}{disabled && <span className="ml-2 text-xs font-normal">Not available</span>}</label>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute left-[12px] top-1/2 flex -translate-y-1/2 text-muted">
            {icon}
          </span>
        )}
        <Select
          id={id}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`h-7.75 w-full appearance-none rounded-ui-sm border border-edge bg-input text-ui-md text-heading outline-none transition-colors hover:border-edge-hover focus:border-edge-focus ${icon ? 'pl-9.5' : 'pl-2.75'} pr-8.5`}
        >
          {options.map((option: any) => {
            const optionValue = typeof option === 'string' ? option : option.value;
            const optionLabel = typeof option === 'string' ? option : option.label;
            return (
              <option key={optionValue} value={optionValue}>{optionLabel}</option>
            );
          })}
        </Select>
        <ChevronDown
          size={ICON_SIZE.md}
          strokeWidth={2}
          className="pointer-events-none absolute right-[11px] top-1/2 -translate-y-1/2 text-muted"
        />
      </div>
    </div>
  );
};

export default function LocalizationTab({ localization, updateLocalization }: any) {
  return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(27), fontSize: uiPx(22) }}>
          Localization
        </h2>
        <div className="grid" style={{ gap: 0 }}>
          <LocalizationSelect
            disabled
            label="Language"
            value={localization.language}
            onChange={(value: any) => updateLocalization('language', value)}
            options={['English', 'Deutsch', 'Français', 'Español']}
            icon={<Globe2 size={ICON_SIZE.lg} strokeWidth={1.8} />}
          />
          <LocalizationSelect
            label="Numbers & dates (in tables)"
            value={localization.numbersDates}
            onChange={(value: any) => updateLocalization('numbersDates', value)}
            options={[
              { value: '', label: `Use browser language ${getBrowserLocale()}` },
              ...NUMBER_DATE_LOCALE_OPTIONS
            ]}
          />
          <LocalizationSelect
            label="Currency"
            value={localization.currency}
            onChange={(value: any) => updateLocalization('currency', value)}
            options={TABLE_CURRENCY_OPTIONS.map(option => ({
              value: option.value,
              label: `${option.label} ${option.description}`
            }))}
          />
          <LocalizationSelect
            label="Time"
            value={localization.time}
            onChange={(value: any) => updateLocalization('time', value)}
            options={LOCALIZATION_TIME_FORMATS}
          />
        </div>
      </div>
  );
}
