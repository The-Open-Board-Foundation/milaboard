const dayStamp = (date: any) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

const localDayOffset = (date: any, today: any) => {
  const current = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const target = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return (current - target) / 86400000;
};

export function getTrashDateGroupLabel(value: any, now = new Date()) {
  const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return 'Date unavailable';
  const offset = localDayOffset(date, now);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(date);
}

export function groupTrashEntriesByDate(entries: any[] = [], now = new Date()) {
  const groups: any[] = [];
  for (const [index, entry] of entries.entries()) {
    const value = entry?.deletedAt;
    const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
    const valid = date && !Number.isNaN(date.getTime());
    const key = valid ? dayStamp(date) : 'unavailable';
    const previous = groups[groups.length - 1];
    if (!previous || previous.dateKey !== key) {
      groups.push({
        key: `${key}:${typeof entry?.id === 'string' ? entry.id : index}`,
        dateKey: key,
        label: valid ? getTrashDateGroupLabel(date, now) : 'Date unavailable',
        entries: [entry]
      });
    } else {
      previous.entries.push(entry);
    }
  }
  return groups;
}
