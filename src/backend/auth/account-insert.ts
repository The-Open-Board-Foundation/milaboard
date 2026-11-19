import { randomUUID } from 'node:crypto';
import { createId } from '../../shared/id';
import { reserveEntityIds } from '../boards/entity-ids.repository';
import { currentUtcTimestamp } from '../database/timestamp';
import { getRandomStoredBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';

// Inserts a user and its Home board into the given database. Call it inside a transaction.
export const insertAccountInto = (database: any, { email, firstName, lastName, passwordHash }: any) => {
  const userId = randomUUID();
  const homeBoardId = createId();
  database.query('INSERT INTO users (id, email, first_name, last_name, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(userId, email, firstName, lastName || null, passwordHash);
  reserveEntityIds(database, userId, [{ id: homeBoardId, kind: 'board' }]);
  database.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title, created_at, default_color_palette_json) VALUES (?, ?, 'home', 'Home', ?, ?)")
    .run(homeBoardId, userId, currentUtcTimestamp(), getRandomStoredBoardColorPalette());
  return { userId, homeBoardId };
};
