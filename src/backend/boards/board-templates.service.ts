import { DEFAULT_BOARD_TITLE } from '../../shared/domain/containerContent';

const MAX_PLACEMENT_DEPTH = 8;
const BOARD_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const PLACEMENT_BATCH_SIZE = 400;

const addPlacement = (placements: any, childBoardId: any, parentBoardId: any, item: any) => {
  if (typeof childBoardId !== 'string' || typeof parentBoardId !== 'string') return;
  const entries = placements.get(childBoardId) || [];
  entries.push({ parentBoardId, item });
  placements.set(childBoardId, entries);
};

const collectColumnBoardPlacements = (column: any, parentBoardId: any, placements: any, depth = 0) => {
  if (!column || typeof column !== 'object' || Array.isArray(column) || depth > MAX_PLACEMENT_DEPTH) return;
  const cards = column.data?.cards;
  if (!Array.isArray(cards)) return;
  for (const card of cards) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) continue;
    if (card.type === 'board' && typeof card.id === 'string') addPlacement(placements, card.id, parentBoardId, card);
    if (card.type === 'column') collectColumnBoardPlacements(card, parentBoardId, placements, depth + 1);
  }
};

const hasLiveAncestorChain = (board: any, boardsById: any, placements: any, ownerId: any) => {
  const visited = new Set<any>();
  let current = board;
  while (current) {
    if (visited.has(current.id) || current.owner_user_id !== ownerId || current.trashed_at) return false;
    visited.add(current.id);
    if (current.kind === 'home') return current.parent_board_id == null;
    if (current.kind !== 'board' || !current.parent_board_id) return false;

    const parent = boardsById.get(current.parent_board_id);
    const boardPlacements = placements.get(current.id) || [];
    if (!parent || boardPlacements.length !== 1 || boardPlacements[0].parentBoardId !== current.parent_board_id) return false;
    current = parent;
  }
  return false;
};

const validOwnerId = (ownerId: any) => typeof ownerId === 'string' && ownerId.length > 0 && ownerId.length <= 128;

/** List custom templates that are placed on a live board path owned by userId. */
export const createBoardTemplatesService = (database: any) => {
  const listOwnerBoardTemplates = database.transaction((ownerId: any) => {
    if (!validOwnerId(ownerId)) return [];

    const boardRows = database.query(`SELECT id, owner_user_id, parent_board_id, kind, title, revision,
      trashed_at, is_template FROM boards_v2 WHERE owner_user_id = ?`).all(ownerId);
    const boardsById = new Map<any, any>(boardRows.map((row: any) => [row.id, row]));
    const candidates = boardRows.filter((board: any) => board.kind === 'board' && board.is_template === 1
      && typeof board.id === 'string' && BOARD_ID_PATTERN.test(board.id)
      && Number.isSafeInteger(board.revision) && board.revision >= 0);
    if (!candidates.length) return [];

    const parentBoardIds = new Set<any>();
    for (const candidate of candidates) {
      const visited = new Set<any>();
      let current = candidate;
      while (current?.kind === 'board' && current.parent_board_id && !visited.has(current.id)) {
        visited.add(current.id);
        parentBoardIds.add(current.parent_board_id);
        current = boardsById.get(current.parent_board_id);
      }
    }
    const placementBoardIds = [...parentBoardIds];
    const placements = new Map<any, any>();
    for (let start = 0; start < placementBoardIds.length; start += PLACEMENT_BATCH_SIZE) {
      const batch = placementBoardIds.slice(start, start + PLACEMENT_BATCH_SIZE);
      const placeholders = batch.map(() => '?').join(',');
      const itemRows = database.query(`SELECT id, board_id, type, data FROM board_items_v2
        WHERE board_id IN (${placeholders}) AND type IN ('board', 'column')`).all(...batch);
      for (const itemRow of itemRows) {
        let data;
        try { data = JSON.parse(itemRow.data); } catch { continue; }
        if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
        const item = { id: itemRow.id, type: itemRow.type, data };
        if (itemRow.type === 'board') addPlacement(placements, itemRow.id, itemRow.board_id, item);
        else collectColumnBoardPlacements(item, itemRow.board_id, placements);
      }
    }

    return candidates.flatMap((board: any) => {
      if (!hasLiveAncestorChain(board, boardsById, placements, ownerId)) return [];
      const placement = placements.get(board.id)?.[0]?.item;
      const label = placement?.data?.label;
      const title = typeof label === 'string' && label.trim() ? label : DEFAULT_BOARD_TITLE;
      return [{ id: board.id, title: title.slice(0, 500), revision: board.revision }];
    }).sort((left: any, right: any) => left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  });

  return { listOwnerBoardTemplates };
};
