export const FREQUENCIES = ['hourly', '6h', '12h', 'daily', 'weekly'] as const;
export type Frequency = typeof FREQUENCIES[number];

export type RemoteSettings = {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
};

export type BackupSettings = {
  enabled: boolean;
  frequency: Frequency;
  time: string;
  weekday: number;
  keep: number;
  remote: RemoteSettings;
};

export const defaultBackupSettings = (enabled: boolean): BackupSettings => ({
  enabled,
  frequency: 'daily',
  time: '04:00',
  weekday: 0,
  keep: 14,
  remote: { enabled: false, endpoint: '', region: 'auto', bucket: '', prefix: 'milaboard/', accessKeyId: '' }
});

export const ARCHIVE_NAME = /^milaboard-\d{8}T\d{6}Z-[A-Za-z0-9]{6}\.tar\.gz$/;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RETRY_SHORT = 15 * 60_000;

// Returns when the next backup is due. `lastAttempt` is the start of the latest
// run of any result. `lastSuccess` is the start of the latest good run.
export const nextRunAt = (
  settings: BackupSettings,
  lastSuccess: Date | null,
  lastAttempt: Date | null,
  consecutiveFailures: number,
  now = new Date()
): Date => {
  if (!lastAttempt) return now;
  if (consecutiveFailures > 0) {
    return new Date(lastAttempt.getTime() + (consecutiveFailures >= 3 ? HOUR : RETRY_SHORT));
  }
  const base = lastSuccess || lastAttempt;
  if (settings.frequency === 'hourly') return new Date(base.getTime() + HOUR);
  if (settings.frequency === '6h') return new Date(base.getTime() + 6 * HOUR);
  if (settings.frequency === '12h') return new Date(base.getTime() + 12 * HOUR);
  const [hours, minutes] = settings.time.split(':').map(Number) as [number, number];
  let slot = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hours, minutes);
  while (slot <= base.getTime() || (settings.frequency === 'weekly' && new Date(slot).getUTCDay() !== settings.weekday)) slot += DAY;
  return new Date(slot);
};

const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value.trim() : null;

// Checks panel input. Returns the new settings or an error message.
export const parseBackupSettings = (input: any, current: BackupSettings): { settings: BackupSettings } | { error: string } => {
  if (!input || typeof input !== 'object') return { error: 'Settings are missing.' };
  const frequency = FREQUENCIES.includes(input.frequency) ? input.frequency as Frequency : null;
  if (!frequency) return { error: 'Choose how often to back up.' };
  const time = text(input.time, 5) ?? current.time;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'Time must look like 04:00.' };
  const weekday = Number.isInteger(input.weekday) ? input.weekday : current.weekday;
  if (weekday < 0 || weekday > 6) return { error: 'Weekday is invalid.' };
  const keep = Number(input.keep);
  if (!Number.isInteger(keep) || keep < 3 || keep > 365) return { error: 'Keep must be a whole number from 3 to 365.' };

  const parsedRemote = parseRemoteSettings(input.remote || {});
  if ('error' in parsedRemote) return parsedRemote;
  return { settings: { enabled: input.enabled === true, frequency, time, weekday, keep, remote: parsedRemote.remote } };
};

function parseRemoteSettings(r: any): { remote: RemoteSettings } | { error: string } {
  const remote: RemoteSettings = {
    enabled: r.enabled === true,
    endpoint: text(r.endpoint, 200) ?? '',
    region: text(r.region, 50) || 'auto',
    bucket: text(r.bucket, 63) ?? '',
    prefix: text(r.prefix, 100) ?? '',
    accessKeyId: text(r.accessKeyId, 128) ?? ''
  };
  if (!isValidRemoteEndpoint(remote.endpoint)) return { error: 'Endpoint must be a web address like https://s3.example.com.' };
  if (remote.bucket && !/^[A-Za-z0-9][A-Za-z0-9._-]{1,62}$/.test(remote.bucket)) return { error: 'Bucket name is invalid.' };
  if (remote.prefix && (remote.prefix.startsWith('/') || remote.prefix.includes('..') || [...remote.prefix].some(char => char.charCodeAt(0) < 32))) {
    return { error: 'Folder prefix must not start with a slash or contain "..".' };
  }
  if (remote.prefix && !remote.prefix.endsWith('/')) remote.prefix += '/';
  return { remote };
}

function isValidRemoteEndpoint(endpoint: string) {
  if (!endpoint) return true;
  try {
    const url = new URL(endpoint);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}
