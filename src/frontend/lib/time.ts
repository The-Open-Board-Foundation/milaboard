// Human-friendly relative timestamps for the board-item context menu footer
// ("Created by you 5 minutes ago"). Deliberately coarse; this isn't a
// countdown, just enough context to place an edit in time.
export const formatRelativeTime = (ms: any) => {
  if (!ms) return '';

  const diffSeconds = Math.round((Date.now() - ms) / 1000);
  if (diffSeconds < 30) return 'just now';

  const units = [
    { seconds: 60 * 60 * 24 * 365, label: 'year' },
    { seconds: 60 * 60 * 24 * 30, label: 'month' },
    { seconds: 60 * 60 * 24, label: 'day' },
    { seconds: 60 * 60, label: 'hour' },
    { seconds: 60, label: 'minute' }
  ];

  for (const unit of units) {
    const value = Math.floor(diffSeconds / unit.seconds);
    if (value >= 1) return `${value} ${unit.label}${value === 1 ? '' : 's'} ago`;
  }
  return 'just now';
};
