import { TimeFields } from '@the-open-board-foundation/milaboard-design/react';

/** Time selectors for a 24-hour HH:mm value. */
export default function CalendarTimeFields({
  value = '00:00',
  onChange,
  onClear,
  idPrefix,
  compact = false,
  use24HourTime = false
}: any) {
  return (
    <TimeFields
      value={value}
      onChange={onChange}
      onClear={onClear}
      idPrefix={idPrefix}
      compact={compact}
      use24HourTime={use24HourTime}
    />
  );
}
