/** Return a UTC SQLite-compatible timestamp with millisecond precision. */
export function currentUtcTimestamp() {
  return new Date().toISOString().replace('T', ' ').replace('Z', '');
}
