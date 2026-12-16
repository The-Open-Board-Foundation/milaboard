import type { DesktopAlertType } from './desktopNotificationTypes';

const SEEN_LIMIT = 300;
const SEEN_AGE_MS = 14 * 24 * 60 * 60 * 1000;

type SeenEntry = [string, number];

const storageKeyFor = (actorKey: string, type: DesktopAlertType) => {
  // Retain the existing keys so earlier reminders and mentions stay deduplicated.
  const key = type === 'mention' || type === 'task-reminder'
    ? `milaboard:${type}-desktop:v1` : `milaboard:desktop-alert:v1:${type}`;
  return `${key}:${encodeURIComponent(actorKey)}`;
};

export function retainRecentClaims(entries: SeenEntry[], now = Date.now()) {
  return entries.filter(([, timestamp]) => timestamp <= now && now - timestamp < SEEN_AGE_MS).slice(-SEEN_LIMIT);
}

function readSeen(key: string) {
  try {
    const rows: unknown = JSON.parse(window.localStorage.getItem(key) || '[]');
    if (!Array.isArray(rows)) return new Map<string, number>();
    return new Map(retainRecentClaims(rows.filter((row): row is SeenEntry =>
      Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1]))));
  } catch {
    return new Map<string, number>();
  }
}

/** Claim one feed entry per account. A failed native alert remains eligible for retry. */
export async function publishOnce(actorKey: string, type: DesktopAlertType, id: string, publish: () => boolean) {
  const storageKey = storageKeyFor(actorKey, type);
  const claim = () => {
    const seen = readSeen(storageKey);
    if (seen.has(id)) return true;
    if (!publish()) return false;
    seen.set(id, Date.now());
    try {
      window.localStorage.setItem(storageKey, JSON.stringify([...seen].slice(-SEEN_LIMIT)));
    } catch { /* The browser may block storage. The current tab still deduplicates. */ }
    return true;
  };

  const locks = window.navigator?.locks;
  if (typeof locks?.request !== 'function') return claim();
  try {
    return await locks.request(`milaboard:desktop-alert:claim:v1:${encodeURIComponent(actorKey)}:${type}`, { mode: 'exclusive' }, claim);
  } catch {
    // A failed lock request must not publish an unclaimed alert.
    return false;
  }
}
