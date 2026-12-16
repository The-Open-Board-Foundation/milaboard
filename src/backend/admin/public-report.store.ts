import type { Database } from 'bun:sqlite';

export const publicReportReasons = ['spam', 'phishing', 'other'] as const;
export type PublicReportReason = typeof publicReportReasons[number];

type PublicReport = {
  id: number;
  boardId: string;
  fingerprint: string;
  reason: PublicReportReason;
  createdAt: string;
  resolvedAt: string | null;
};

const DAY_MS = 86_400_000;
const LIMIT = 1_000;
const date = (timestamp: number) => new Date(timestamp).toISOString();
const fields = 'id, board_id AS boardId, link_fingerprint AS fingerprint, reason, created_at AS createdAt, resolved_at AS resolvedAt';

export function createPublicReportStore(database: Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS public_link_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id TEXT NOT NULL,
      link_fingerprint TEXT NOT NULL,
      reason TEXT NOT NULL CHECK (reason IN ('spam', 'phishing', 'other')),
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      UNIQUE (board_id, link_fingerprint, reason)
    );
  `);

  const prune = (now: number) => {
    database.query('DELETE FROM public_link_reports WHERE created_at <= ?').run(date(now - 30 * DAY_MS));
    database.query(`DELETE FROM public_link_reports WHERE id IN (
      SELECT id FROM public_link_reports ORDER BY resolved_at IS NULL DESC, id DESC LIMIT -1 OFFSET ?
    )`).run(LIMIT);
  };
  return {
    add: database.transaction((boardId: string, fingerprint: string, reason: PublicReportReason, now = Date.now()) => {
      database.query(`DELETE FROM public_link_reports WHERE board_id = ? AND link_fingerprint = ? AND reason = ?
        AND created_at <= ?`).run(boardId, fingerprint, reason, date(now - DAY_MS));
      database.query(`INSERT OR IGNORE INTO public_link_reports (board_id, link_fingerprint, reason, created_at)
        VALUES (?, ?, ?, ?)`).run(boardId, fingerprint, reason, date(now));
      prune(now);
    }).immediate,
    list(now = Date.now()) {
      prune(now);
      return database.query<PublicReport, []>(`SELECT ${fields} FROM public_link_reports ORDER BY resolved_at IS NULL DESC, id DESC`).all();
    },
    get(id: number, now = Date.now()) {
      return database.query<PublicReport, [number, string]>(`SELECT ${fields} FROM public_link_reports WHERE id = ? AND created_at > ?`)
        .get(id, date(now - 30 * DAY_MS));
    },
    resolve(id: number) {
      return database.query('UPDATE public_link_reports SET resolved_at = COALESCE(resolved_at, ?) WHERE id = ?')
        .run(date(Date.now()), id).changes > 0;
    }
  };
}
