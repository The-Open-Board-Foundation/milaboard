import { createHash } from 'node:crypto';
import type { Database } from 'bun:sqlite';

type Presentation = { welcomeMessage: string; embedEnabled: number; viewCount: number };
export type PublicLinkPresentationUpdate = { welcomeMessage: string } | { embedEnabled: boolean };

type LinkKey = { boardId: string; ownerId: string; token: string; epoch: string };
export const publicLinkFingerprint = (epoch: string, token: string) =>
  createHash('sha256').update(JSON.stringify([epoch, token])).digest('hex');
const tokenDigest = (key: LinkKey) => publicLinkFingerprint(key.epoch, key.token);

export function createPublicLinkPresentationStore(database: Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS public_link_presentation (
      board_id TEXT NOT NULL PRIMARY KEY,
      owner_id TEXT NOT NULL,
      epoch TEXT NOT NULL,
      token_digest TEXT NOT NULL,
      welcome_message TEXT NOT NULL DEFAULT '',
      embed_enabled INTEGER NOT NULL DEFAULT 0 CHECK (embed_enabled IN (0, 1)),
      view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count BETWEEN 0 AND 9007199254740991)
    );
    CREATE INDEX IF NOT EXISTS public_link_presentation_owner ON public_link_presentation(owner_id);
  `);
  const ensure = database.query(`INSERT INTO public_link_presentation(board_id, owner_id, epoch, token_digest) VALUES (?, ?, ?, ?)
    ON CONFLICT(board_id) DO UPDATE SET owner_id = excluded.owner_id, epoch = excluded.epoch,
      token_digest = excluded.token_digest, welcome_message = '',
      embed_enabled = 0, view_count = 0 WHERE token_digest != excluded.token_digest`);
  return {
    get(key: LinkKey) {
      return database.query<Presentation, [string, string]>(`SELECT welcome_message AS welcomeMessage,
        embed_enabled AS embedEnabled, view_count AS viewCount FROM public_link_presentation
        WHERE board_id = ? AND token_digest = ?`).get(key.boardId, tokenDigest(key));
    },
    set: database.transaction((key: LinkKey, update: PublicLinkPresentationUpdate) => {
      ensure.run(key.boardId, key.ownerId, key.epoch, tokenDigest(key));
      if ('embedEnabled' in update) {
        database.query('UPDATE public_link_presentation SET embed_enabled = ? WHERE board_id = ?')
          .run(update.embedEnabled ? 1 : 0, key.boardId);
      } else {
        database.query('UPDATE public_link_presentation SET welcome_message = ? WHERE board_id = ?').run(update.welcomeMessage, key.boardId);
      }
    }).immediate,
    count: database.transaction((key: LinkKey) => {
      ensure.run(key.boardId, key.ownerId, key.epoch, tokenDigest(key));
      database.query('UPDATE public_link_presentation SET view_count = MIN(view_count + 1, 9007199254740991) WHERE board_id = ?')
        .run(key.boardId);
    }).immediate,
    disableEmbed(key: LinkKey) {
      database.query('UPDATE public_link_presentation SET embed_enabled = 0 WHERE board_id = ? AND token_digest = ?')
        .run(key.boardId, tokenDigest(key));
    },
    remove(boardId: string) {
      database.query('DELETE FROM public_link_presentation WHERE board_id = ?').run(boardId);
    },
    removeOwner(ownerId: string) {
      database.query('DELETE FROM public_link_presentation WHERE owner_id = ?').run(ownerId);
    },
    removeFromEarlierEpochs(epoch: string) {
      database.query('DELETE FROM public_link_presentation WHERE epoch != ?').run(epoch);
    }
  };
}
