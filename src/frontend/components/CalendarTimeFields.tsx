const pad = (value: any) => String(value).padStart(2, '0');

/** Time selectors for a 24-hour HH:mm value. */
export default function CalendarTimeFields({ value = '00:00', onChange, onClear, idPrefix, compact = false, use24HourTime = false }: any) {
  const [rawHour, rawMinute] = String(value || '00:00').split(':').map(Number);
  const hour = Number.isInteger(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : 0;
  const minute = Number.isInteger(rawMinute) && rawMinute >= 0 && rawMinute <= 59 ? rawMinute : 0;
  const hour12 = hour % 12 || 12;
  const period = hour < 12 ? 'AM' : 'PM';
  const minuteChoices = [...new Set<any>([...Array.from({ length: 12 }, (_, index) => index * 5), minute])]
    .sort((left, right) => left - right);
  const update = (nextHour: any, nextMinute: any, nextPeriod: any) => {
    const valueHour = (Number(nextHour) % 12) + (nextPeriod === 'PM' ? 12 : 0);
    onChange?.(`${pad(valueHour)}:${pad(Number(nextMinute))}`);
  };
  const update24Hour = (nextHour: any, nextMinute: any) => onChange?.(`${pad(Number(nextHour))}:${pad(Number(nextMinute))}`);

  return <div className="flex items-center gap-1 border-t pt-3" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
    <label className="sr-only" htmlFor={`${idPrefix}-hour`}>Hour</label>
    <select id={`${idPrefix}-hour`} aria-label="Hour" value={use24HourTime ? hour : hour12}
      onChange={event => use24HourTime ? update24Hour(event.target.value, minute) : update(event.target.value, minute, period)}
      className={`rounded border ${compact ? 'px-1 text-xs' : 'px-2 text-sm'} py-1`} style={{ color: 'var(--mila-ctx-text)', background: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-divider)' }}>
      {(use24HourTime ? Array.from({ length: 24 }, (_, index) => index) : [12, ...Array.from({ length: 11 }, (_, index) => index + 1)])
        .map(option => <option key={option} value={option}>{pad(option)}</option>)}
    </select>
    <label className="sr-only" htmlFor={`${idPrefix}-minute`}>Minute</label>
    <select id={`${idPrefix}-minute`} aria-label="Minute" value={minute} onChange={event => use24HourTime ? update24Hour(hour, event.target.value) : update(hour12, event.target.value, period)}
      className={`rounded border ${compact ? 'px-1 text-xs' : 'px-2 text-sm'} py-1`} style={{ color: 'var(--mila-ctx-text)', background: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-divider)' }}>
      {minuteChoices.map(option => <option key={option} value={option}>{pad(option)}</option>)}
    </select>
    {!use24HourTime && <>
      <label className="sr-only" htmlFor={`${idPrefix}-period`}>AM or PM</label>
      <select id={`${idPrefix}-period`} aria-label="AM or PM" value={period} onChange={event => update(hour12, minute, event.target.value)}
        className={`rounded border ${compact ? 'px-1 text-xs' : 'px-2 text-sm'} py-1`} style={{ color: 'var(--mila-ctx-text)', background: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-divider)' }}>
        <option>AM</option><option>PM</option>
      </select>
    </>}
    <button type="button" className={`${compact ? '' : 'ml-auto'} text-xs underline focus-visible:outline focus-visible:outline-2`} onClick={onClear}>Clear time</button>
  </div>;
}
