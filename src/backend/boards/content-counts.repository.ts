import { getContentTypeCounts, EMPTY_CONTENT_COUNTS } from '../../shared/domain/contentCounts';
import { SQL_ID_BATCH_SIZE } from '../database/batch';


export const getBoardReferenceMetadata = (db: any, boardIds: any, ownerUserId: any) => {
  const ids = [...new Set<any>(boardIds)].filter(id => typeof id === 'string' && id);
  const countsByBoard = new Map<any, any>();
  const childRevisions = Object.fromEntries(ids.map((id): [any, any] => [id, null]));
  for (let start = 0; start < ids.length; start += SQL_ID_BATCH_SIZE) {
    const batch = ids.slice(start, start + SQL_ID_BATCH_SIZE);
    const placeholders = batch.map(() => '?').join(',');
    const rows = db.query(`WITH requested_boards AS (
        SELECT id, revision, container_mode, is_template FROM boards_v2 WHERE owner_user_id = ? AND id IN (${placeholders})
      ), content_types(board_id, type) AS (
        SELECT i.board_id, i.type
        FROM board_items_v2 i JOIN requested_boards b ON b.id = i.board_id
        WHERE i.type != 'column' AND b.container_mode = 'board'
        UNION ALL
        SELECT i.board_id, json_extract(CASE WHEN json_valid(card.value) THEN card.value ELSE '{}' END, '$.type')
        FROM board_items_v2 i JOIN requested_boards b ON b.id = i.board_id,
          json_each(CASE WHEN json_valid(i.data) THEN
            CASE WHEN json_type(i.data, '$.cards') = 'array' THEN i.data ELSE '{"cards":[]}' END
            ELSE '{"cards":[]}' END, '$.cards') card
        WHERE i.type = 'column' AND b.container_mode = 'board'
      )
      SELECT b.id AS board_id, b.revision, b.container_mode, b.is_template, c.type, COUNT(c.type) AS count
      FROM requested_boards b LEFT JOIN content_types c ON c.board_id = b.id
      GROUP BY b.id, c.type`)
      .all(ownerUserId, ...batch);
    for (const row of rows) {
      childRevisions[row.board_id] = row.revision;
      if (row.container_mode !== 'board') continue;
      if (!countsByBoard.has(row.board_id)) {
        countsByBoard.set(row.board_id, { ...EMPTY_CONTENT_COUNTS, ...(row.is_template ? { isTemplate: true } : {}) });
      }
      const boardCounts = countsByBoard.get(row.board_id);
      const contribution = getContentTypeCounts(row.type);
      boardCounts.boardCount += contribution.boardCount * row.count;
      boardCounts.cardCount += contribution.cardCount * row.count;
      boardCounts.fileCount += contribution.fileCount * row.count;
    }
  }
  return { childCounts: Object.fromEntries(countsByBoard), childRevisions };
};

export const countBoardContents = (db: any, boardIds: any, ownerUserId: any) => getBoardReferenceMetadata(db, boardIds, ownerUserId).childCounts;
