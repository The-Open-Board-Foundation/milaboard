import type { Database } from 'bun:sqlite';
import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import { activeDatabase } from '../database/connection';

const candidateBoardStatements = new WeakMap<Database, ReturnType<Database['query']>>();

export function queryCandidateBoards(userId: string, minimumGrant: 'viewer' | 'editor') {
  const database = activeDatabase();
  let statement = candidateBoardStatements.get(database);
  if (!statement) {
    statement = database.query(`WITH RECURSIVE candidates(id) AS (
      SELECT id FROM boards_v2 WHERE owner_user_id = ?1
      UNION SELECT b.id FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
        WHERE m.user_id = ?1 AND m.revoked_at IS NULL AND b.kind = 'board'
      UNION SELECT child.id FROM boards_v2 child JOIN candidates parent ON child.parent_board_id = parent.id
        WHERE child.kind = 'board'
    ), lineage(board_id, id, owner_id, parent_id, kind, trashed_at, depth, path, cycle) AS (
      SELECT b.id, b.id, b.owner_user_id, b.parent_board_id, b.kind, b.trashed_at, 0, json_array(b.id), 0
      FROM candidates c JOIN boards_v2 b ON b.id = c.id WHERE b.container_mode = 'board'
      UNION ALL
      SELECT l.board_id, p.id, p.owner_user_id, p.parent_board_id, p.kind, p.trashed_at,
        l.depth + 1, json_insert(l.path, '$[#]', p.id), EXISTS(SELECT 1 FROM json_each(l.path) WHERE value = p.id)
      FROM lineage l JOIN boards_v2 p ON p.id = l.parent_id WHERE l.cycle = 0 AND l.depth < ?2
    )
    SELECT b.id, b.owner_user_id, b.parent_board_id, b.kind, b.title, b.revision, b.updated_at,
      v.last_viewed_at AS lastViewedAt,
      MAX(CASE WHEN m.role = 'editor' THEN 2 WHEN m.role = 'viewer' THEN 1 ELSE 0 END) AS grant_rank
    FROM candidates c JOIN boards_v2 b ON b.id = c.id JOIN lineage l ON l.board_id = b.id
    LEFT JOIN board_members m ON m.board_id = l.id AND m.user_id = ?1 AND m.revoked_at IS NULL AND l.kind = 'board'
    LEFT JOIN user_board_views v ON v.board_id = b.id AND v.user_id = ?1
    WHERE b.container_mode = 'board' AND (b.kind = 'board' OR b.owner_user_id = ?1)
    GROUP BY b.id
    HAVING MAX(l.cycle OR l.owner_id != b.owner_user_id OR l.trashed_at IS NOT NULL
      OR (l.depth = ?2 AND l.parent_id IS NOT NULL)) = 0
      AND (b.owner_user_id = ?1 OR grant_rank >= ?3)
    ORDER BY b.id`);
    candidateBoardStatements.set(database, statement);
  }
  return statement.all(userId, MAX_CLONE_SUBTREE_DEPTH, minimumGrant === 'editor' ? 2 : 1);
}
