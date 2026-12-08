import { Calendar } from '@the-open-board-foundation/milaboard-design/react';

/** A reusable Sunday-first calendar grid. Month numbers are 1 through 12. */
export default function CalendarDateGrid({
  month,
  selectedDate,
  today,
  minDate = null,
  onMonthChange,
  onSelect,
  initialFocusRef,
  navigationEnd = null,
  showYearNavigation = true,
  compact = false
}: any) {
  return (
    <Calendar
      month={month}
      selectedDate={selectedDate}
      today={today}
      minDate={minDate}
      onMonthChange={onMonthChange}
      onSelect={onSelect}
      initialFocusRef={initialFocusRef}
      navigationEnd={navigationEnd}
      showYearNavigation={showYearNavigation}
      compact={compact}
    />
  );
}
