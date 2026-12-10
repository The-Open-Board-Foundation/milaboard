import { db } from '../database/connection';
import { getBoardAccess } from '../boards/access.service';

export function readBoardReferenceData(
  board: any, userId: string, parseObject: (value: any) => any, selectCardData: (card: any) => any
) {
  const parent = db.query('SELECT id FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(board.parent_board_id, board.owner_user_id);
  const parentAccess = parent && getBoardAccess(userId, parent.id);
  if (!parentAccess || parentAccess.trashed) return null;
  const direct = db.query("SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ? AND type = 'board'").get(parent.id, board.id);
  let data = direct ? parseObject(direct.data) : null;
  if (!data) {
    const nested = db.query(`SELECT card.value AS card_json FROM board_items_v2 i,
            json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') card
          WHERE i.board_id = ? AND i.type = 'column'
            AND json_extract(card.value, '$.id') = ? AND json_extract(card.value, '$.type') = 'board' LIMIT 1`).get(parent.id, board.id);
    const card = nested && parseObject(nested.card_json);
    data = selectCardData(card);
  }
  return data;
}
