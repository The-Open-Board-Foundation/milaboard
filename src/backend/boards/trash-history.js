const isObject = value => value !== null && typeof value === 'object';
const inspectJsonIds = (value, ids, boardIds, depth = 0, seen = new Set()) => {
  if (depth > 64) return { matched: false, malformed: true };
  if (typeof value === 'string') {
    if (ids.has(value) || boardIds.has(value)) return { matched: true, malformed: false };
    return { matched: false, malformed: false };
  }
  if (value === null || typeof value !== 'object' || seen.has(value)) return { matched: false, malformed: false };
  seen.add(value);
  const children = Array.isArray(value) ? value.map(child => ['', child]) : Object.entries(value);
  let matched = false;
  let malformed = false;
  for (const [key, child] of children) {
    if (ids.has(key) || boardIds.has(key)) matched = true;
    let parsed = child;
    if (key === 'payload_json' && typeof child === 'string') {
      try { parsed = JSON.parse(child); } catch { malformed = true; }
    }
    const result = inspectJsonIds(parsed, ids, boardIds, depth + 1, seen);
    matched ||= result.matched;
    malformed ||= result.malformed;
  }
  return { matched, malformed };
};

const collectSavedBoardIds = (value, knownBoards, output, depth = 0, seen = new Set()) => {
  if (depth > 64 || value === null || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const child of value) collectSavedBoardIds(child, knownBoards, output, depth + 1, seen);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (knownBoards.has(key)) output.add(key);
    if (typeof child === 'string' && knownBoards.has(child)) output.add(child);
    else if (key === 'payload_json' && typeof child === 'string') {
      try { collectSavedBoardIds(JSON.parse(child), knownBoards, output, depth + 1, seen); } catch { /* marked by caller */ }
    } else collectSavedBoardIds(child, knownBoards, output, depth + 1, seen);
  }
};

export const invalidateTrashHistory = (db, ownerId, retiredIds, affectedBoardIds, removedBoardIds) => {
  const rows = db.query(`SELECT m.actor_user_id, m.board_id, m.mutation_id, m.result_json, m.inverse_json
    FROM mutation_dedup m JOIN boards_v2 root ON root.id = m.board_id
    WHERE root.owner_user_id = ?`).all(ownerId);
  const knownBoards = new Set(db.query('SELECT id FROM boards_v2 WHERE owner_user_id = ?').all(ownerId).map(row => row.id));
  const affected = new Set(affectedBoardIds);
  const removed = new Set(removedBoardIds);
  const retired = new Set(retiredIds);
  const targetBoards = new Set([...affected, ...removed]);
  const expire = [];

  for (const row of rows) {
    let result;
    let inverse = null;
    let malformed = false;
    try { result = JSON.parse(row.result_json); } catch { malformed = true; }
    if (row.inverse_json !== null) {
      try { inverse = JSON.parse(row.inverse_json); } catch { malformed = true; }
    }
    if (!malformed && (!isObject(result) || (inverse !== null && !isObject(inverse)))) malformed = true;
    const parsed = [result, inverse];
    const checks = malformed ? [] : parsed.map(value => inspectJsonIds(value, retired, targetBoards));
    malformed ||= checks.some(result => result.malformed);
    const matches = malformed || targetBoards.has(row.board_id) || checks.some(result => result.matched);
    if (!matches) continue;

    const extraBoardIds = new Set();
    if (!malformed) for (const value of parsed) collectSavedBoardIds(value, knownBoards, extraBoardIds);
    if (knownBoards.has(row.board_id)) extraBoardIds.add(row.board_id);
    for (const boardId of extraBoardIds) {
      if (!removed.has(boardId)) affected.add(boardId);
    }
    expire.push(row);
  }

  for (const row of expire) {
    db.query(`INSERT OR IGNORE INTO mutation_expired(actor_user_id, board_id, mutation_id)
      VALUES (?, ?, ?)`).run(row.actor_user_id, row.board_id, row.mutation_id);
  }
  for (const row of expire) {
    db.query('DELETE FROM mutation_dedup WHERE actor_user_id = ? AND board_id = ? AND mutation_id = ?')
      .run(row.actor_user_id, row.board_id, row.mutation_id);
  }
  return { affectedBoardIds: affected, removedBoardIds: removed };
};

