import { db } from '../database/connection.js';
import { queueUnreferencedTrashAttachments } from '../files/trash-attachment-cleanup.js';
import { processAttachmentCleanupQueue } from '../files/file-storage.js';
import { buildTrashPurgePlan, buildExpiredTrashPurgePlan } from './trash-purge-plan.js';
import { getBoardAccess } from './access.service.js';
import { publishBoardChanges } from './realtime.js';
import { retireEntityIds } from './entity-ids.repository.js';
import { invalidateTrashHistory } from './trash-history.js';

const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };
const childFirst = (ownerId, boardIds) => {
  const remaining = new Set(boardIds);
  const rows = db.query('SELECT id, parent_board_id FROM boards_v2 WHERE owner_user_id = ?').all(ownerId);
  const parents = new Map(rows.map(row => [row.id, row.parent_board_id]));
  const depth = id => {
    let value = 0;
    let parent = parents.get(id);
    const seen = new Set([id]);
    while (parent && remaining.has(parent) && !seen.has(parent)) {
      value += 1;
      seen.add(parent);
      parent = parents.get(parent);
    }
    return value;
  };
  return [...remaining].sort((a, b) => depth(b) - depth(a));
};

const purgeOwner = (actorUserId, ownerPlan) => {
  const ownerId = ownerPlan.ownerId;
  const retiredEntries = ownerPlan.retiredEntries || [];
  const removedBoardIds = ownerPlan.removedBoardIds || [];
  const retiredIds = retiredEntries.map(entry => entry.id).filter(id => typeof id === 'string');
  const beforeAccess = new Map();
  for (const boardId of [...(ownerPlan.affectedBoardIds || []), ...removedBoardIds]) {
    if (!beforeAccess.has(boardId)) beforeAccess.set(boardId, getBoardAccess(actorUserId, boardId));
  }
  const affected = invalidateTrashHistory(db, ownerId, retiredIds, ownerPlan.affectedBoardIds || [], removedBoardIds);
  const finalAffected = affected.affectedBoardIds;
  for (const boardId of finalAffected) {
    if (!beforeAccess.has(boardId)) beforeAccess.set(boardId, getBoardAccess(actorUserId, boardId));
  }

  // Retire IDs before removing their rows. Entity reservations survive board deletion.
  retireEntityIds(db, ownerId, retiredEntries);

  for (let start = 0; start < retiredIds.length; start += 400) {
    const batch = retiredIds.slice(start, start + 400);
    if (!batch.length) continue;
    const placeholders = batch.map(() => '?').join(',');
    db.query(`DELETE FROM field_versions WHERE item_id IN (${placeholders})
      AND board_id IN (SELECT id FROM boards_v2 WHERE owner_user_id = ?)`).run(...batch, ownerId);
  }
  for (const key of ownerPlan.tombstoneKeys || []) {
    db.query('DELETE FROM item_tombstones WHERE board_id = ? AND item_id = ?').run(key.boardId, key.itemId);
  }

  const sortedRemovedBoards = childFirst(ownerId, removedBoardIds);
  for (const boardId of sortedRemovedBoards) {
    const board = db.query('SELECT kind FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(boardId, ownerId);
    if (board?.kind === 'home') fail('The home board cannot be permanently deleted.', 409);
    db.query('DELETE FROM boards_v2 WHERE id = ? AND owner_user_id = ?').run(boardId, ownerId);
  }

  const survivingAffected = [...finalAffected].filter(boardId => !affected.removedBoardIds.has(boardId)
    && db.query('SELECT 1 FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(boardId, ownerId));
  for (const boardId of survivingAffected) {
    db.query('DELETE FROM undo_revision_links WHERE board_id = ?').run(boardId);
    db.query(`UPDATE boards_v2 SET revision = revision + 1, history_floor = revision + 1,
      updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_user_id = ?`).run(boardId, ownerId);
  }
  const attachmentCleanup = queueUnreferencedTrashAttachments(db, ownerId, ownerPlan.attachmentIds || []);
  return {
    internalAffectedBoardIds: survivingAffected,
    internalRemovedBoardIds: sortedRemovedBoards,
    affectedBoardIds: survivingAffected.filter(id => beforeAccess.get(id)),
    removedBoardIds: sortedRemovedBoards.filter(id => beforeAccess.get(id)),
    attachmentCleanup,
  };
};

const publicPlan = plan => ({ fingerprint: plan.fingerprint, count: plan.count, blockedCount: plan.blockedCount });

export const getTrashPurgePlan = (actorUserId, scope) => db.transaction(() => {
  const plan = buildTrashPurgePlan(db, actorUserId, scope, { getAccess: getBoardAccess });
  return publicPlan(plan);
})();

const commitTrashPurge = (actorUserId, makePlan) => {
  const committed = db.transaction(() => {
    const plan = makePlan();
    const changedBoards = new Set();
    const removedBoards = new Set();
    const visibleChangedBoards = new Set();
    const visibleRemovedBoards = new Set();
    const cleanupResults = [];
    for (const ownerPlan of plan.owners || []) {
      const result = purgeOwner(actorUserId, ownerPlan);
      result.internalAffectedBoardIds.forEach(id => changedBoards.add(id));
      result.internalRemovedBoardIds.forEach(id => removedBoards.add(id));
      result.affectedBoardIds.forEach(id => visibleChangedBoards.add(id));
      result.removedBoardIds.forEach(id => visibleRemovedBoards.add(id));
      cleanupResults.push(result.attachmentCleanup);
    }
    return {
      purgedCount: plan.count,
      blockedCount: plan.blockedCount,
      affectedBoardIds: [...visibleChangedBoards],
      removedBoardIds: [...visibleRemovedBoards],
      publishBoardIds: [...changedBoards, ...removedBoards],
      cleanupResults,
    };
  }).immediate();

  publishBoardChanges(committed.publishBoardIds);
  void processAttachmentCleanupQueue(db).catch(() => {});
  return {
    purgedCount: committed.purgedCount,
    blockedCount: committed.blockedCount,
    affectedBoardIds: committed.affectedBoardIds,
    removedBoardIds: committed.removedBoardIds,
  };
};

export const emptyTrash = (actorUserId, scope, fingerprint) => {
  if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    fail('Invalid trash review fingerprint.', 400);
  }
  return commitTrashPurge(actorUserId, () => {
    const plan = buildTrashPurgePlan(db, actorUserId, scope, { getAccess: getBoardAccess });
    if (plan.fingerprint !== fingerprint) fail('Trash changed. Review it again.', 409);
    return plan;
  });
};

export const purgeExpiredTrash = (ownerId, now = Date.now()) =>
  commitTrashPurge(ownerId, () => buildExpiredTrashPurgePlan(db, ownerId, now));
