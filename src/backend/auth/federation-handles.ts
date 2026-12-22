import type { Database } from 'bun:sqlite';

export function normalizeHandle(value: string) {
  const handle = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,62}$/.test(handle) ? handle : null;
}

export function parseFederatedHandle(value: string, allowLocalhost = false) {
  const parts = value.trim().toLowerCase().split('@');
  if (parts.length !== 2) return null;
  const [name, host] = parts;
  const handle = normalizeHandle(name);
  if (!handle || name !== handle || host.length > 253) return null;
  if (allowLocalhost && /^(localhost|127\.0\.0\.1|\[::1\])(?::[1-9]\d{0,4})?$/.test(host)) {
    if (!URL.canParse('http://' + host)) return null;
    return { handle, host };
  }
  if (!host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return { handle, host };
}

export function ensureLocalHandle(db: Database, userId: string): string {
  return db.transaction(() => {
    const user = db.query<{ handle: string | null; email: string }, [string]>(
      "SELECT handle, email FROM users WHERE id = ? AND account_type = 'local'"
    ).get(userId);
    if (!user) throw new Error('Local account not found.');
    if (user.handle) return user.handle;
    const base = user.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+/, '') || 'user';
    const assign = db.query('UPDATE OR IGNORE users SET handle = ? WHERE id = ?');
    for (let i = 0; ; i++) {
      const suffix = i ? `-${i}` : '';
      const handle = base.slice(0, 63 - suffix.length) + suffix;
      if (assign.run(handle, userId).changes) return handle;
    }
  }).immediate();
}
