import { integrationsStore } from '../integrations/integrations-instance';
import { createLogger, formatError } from '../utils/logger';
import { db } from '../database/connection';
import { queueUnreferencedTrashAttachments } from '../files/trash-attachment-cleanup';
import { processAttachmentCleanupQueue } from '../files/file-storage';
import { buildTrashPurgePlan, buildExpiredTrashPurgePlan } from './trash-purge-plan';
import { getBoardAccess } from './access.service';
import { publishBoardChanges } from './realtime';
import { retireEntityIds } from './entity-ids.repository';
import { invalidateTrashHistory } from './trash-history';

const logger = createLogger('boards');

const fail = (message: any, status: any) => { throw Object.assign(new Error(message), { status }); };
const validIntentId = (value: any) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const canonicalPurgeScope = (scope: any) => {
  if (scope?.kind === 'mine') return { kind: 'mine' };
  if (scope?.kind === 'others' && typeof scope.boardId === 'string' && scope.boardId
      && typeof scope.shared === 'boolean') {
    return { kind: 'others', boardId: scope.boardId, shared: scope.shared };
  }
  fail('Invalid trash scope.', 400);
};
const parseReceiptResult = (value: any) => {
  let result;
  try { result = JSON.parse(value); } catch { fail('The saved Trash purge result is invalid.', 409); }
  if (!result || !Number.isSafeInteger(result.purgedCount) || result.purgedCount < 0
      || !Number.isSafeInteger(result.blockedCount) || result.blockedCount < 0
      || !Array.isArray(result.affectedBoardIds) || result.affectedBoardIds.some((id: any) => typeof id !== 'string')
      || !Array.isArray(result.removedBoardIds) || result.removedBoardIds.some((id: any) => typeof id !== 'string')) {
    fail('The saved Trash purge result is invalid.', 409);
  }
  return result;
};
const authorizeManualPurge = (actorUserId: any, scope: any) => {
  if (scope.kind === 'mine') return;
  const access: any = getBoardAccess(actorUserId, scope.boardId);
  if (!access || (!scope.shared && access.role !== 'owner')) fail('Board was not found.', 404);
  if (!['owner', 'editor'].includes(access.role)) fail('Forbidden', 403);
  if (access.readOnly) fail('This board is read-only.', 403);
};
const childFirst = (ownerId: any, boardIds: any) => {
  const remaining = new Set<any>(boardIds);
  const rows = db.query('SELECT id, parent_board_id FROM boards_v2 WHERE owner_user_id = ?').all(ownerId);
  const parents = new Map<any, any>(rows.map(row => [row.id, row.parent_board_id]));
  const depth = (id: any) => {
    let value = 0;
    let parent = parents.get(id);
    const seen = new Set<any>([id]);
    while (parent && remaining.has(parent) && !seen.has(parent)) {
      value += 1;
      seen.add(parent);
      parent = parents.get(parent);
    }
    return value;
  };
  return [...remaining].sort((a, b) => depth(b) - depth(a));
};

function deleteRetiredTrashRows(ownerId: any, retiredEntries: any[], retiredIds: string[], ownerPlan: any) {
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
}

const purgeOwner = (actorUserId: any, ownerPlan: any) => {
  const ownerId = ownerPlan.ownerId;
  const retiredEntries = ownerPlan.retiredEntries || [];
  const removedBoardIds = ownerPlan.removedBoardIds || [];
  const retiredIds = retiredEntries.map((entry: any) => entry.id).filter((id: any): boolean => typeof id === 'string');
  const beforeAccess = new Map<any, any>();
  for (const boardId of [...(ownerPlan.affectedBoardIds || []), ...removedBoardIds]) {
    if (!beforeAccess.has(boardId)) beforeAccess.set(boardId, getBoardAccess(actorUserId, boardId));
  }
  const affected = invalidateTrashHistory(db, ownerId, retiredIds, ownerPlan.affectedBoardIds || [], removedBoardIds);
  const finalAffected = affected.affectedBoardIds;
  for (const boardId of finalAffected) {
    if (!beforeAccess.has(boardId)) beforeAccess.set(boardId, getBoardAccess(actorUserId, boardId));
  }

  deleteRetiredTrashRows(ownerId, retiredEntries, retiredIds, ownerPlan);
  const sortedRemovedBoards = childFirst(ownerId, removedBoardIds);
  for (const boardId of sortedRemovedBoards) {
    const board = db.query('SELECT kind FROM boards_v2 WHERE id = ? AND owner_user_id = ?').get(boardId, ownerId);
    if (board?.kind === 'home') fail('The home board cannot be permanently deleted.', 409);
    if (db.query('DELETE FROM boards_v2 WHERE id = ? AND owner_user_id = ?').run(boardId, ownerId).changes) {
      integrationsStore().publicLinkPresentation.remove(boardId);
    }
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

const publicPlan = (plan: any) => ({ fingerprint: plan.fingerprint, count: plan.count, blockedCount: plan.blockedCount,
  draftScopeTargets: plan.draftScopeTargets || { complete: false, roots: [], boardScopes: [] } });

export const getTrashPurgePlan = (actorUserId: any, scope: any) => db.transaction(() => {
  const plan = buildTrashPurgePlan(db, actorUserId, scope, { getAccess: getBoardAccess });
  return publicPlan(plan);
})();

const commitTrashPurge = (actorUserId: any, makePlan: any, receipt: any = null) => {
  const committed = db.transaction(() => {
    if (receipt) {
      authorizeManualPurge(actorUserId, receipt.scope);
      const existing = db.query(`SELECT scope_key AS scopeKey, fingerprint, result_json AS resultJson
        FROM trash_purge_receipts WHERE actor_user_id=? AND intent_id=?`).get(actorUserId, receipt.intentId);
      if (existing) {
        if (existing.scopeKey !== receipt.scopeKey || existing.fingerprint !== receipt.fingerprint) {
          fail('This purge intent cannot be used for this Trash request.', 409);
        }
        return { ...parseReceiptResult(existing.resultJson), replayed: true, publishBoardIds: [], cleanupResults: [] };
      }
    }
    const plan = makePlan();
    const changedBoards = new Set<any>();
    const removedBoards = new Set<any>();
    const visibleChangedBoards = new Set<any>();
    const visibleRemovedBoards = new Set<any>();
    const cleanupResults: any[] = [];
    for (const ownerPlan of plan.owners || []) {
      const result = purgeOwner(actorUserId, ownerPlan);
      result.internalAffectedBoardIds.forEach(id => changedBoards.add(id));
      result.internalRemovedBoardIds.forEach(id => removedBoards.add(id));
      result.affectedBoardIds.forEach(id => visibleChangedBoards.add(id));
      result.removedBoardIds.forEach(id => visibleRemovedBoards.add(id));
      cleanupResults.push(result.attachmentCleanup);
    }
    const result = {
      purgedCount: plan.count,
      blockedCount: plan.blockedCount,
      affectedBoardIds: [...visibleChangedBoards],
      removedBoardIds: [...visibleRemovedBoards],
      publishBoardIds: [...changedBoards, ...removedBoards],
      deletedBoardIds: [...removedBoards],
      cleanupResults,
      replayed: false,
    };
    if (receipt) {
      const resultJson = JSON.stringify({ purgedCount: result.purgedCount, blockedCount: result.blockedCount,
        affectedBoardIds: result.affectedBoardIds, removedBoardIds: result.removedBoardIds });
      db.query(`INSERT INTO trash_purge_receipts
        (actor_user_id, intent_id, scope_key, fingerprint, result_json)
        VALUES (?, ?, ?, ?, ?)`).run(actorUserId, receipt.intentId, receipt.scopeKey, receipt.fingerprint, resultJson);
    }
    return result;
  }).immediate();

  if (!committed.replayed) {
    for (const boardId of committed.deletedBoardIds) logger.info('Board deleted', { boardId });
    publishBoardChanges(committed.publishBoardIds);
    void processAttachmentCleanupQueue(db).catch(error => {
      logger.warn('Trash attachment cleanup failed', formatError(error, 'Could not process cleanup queue'));
    });
  }
  return {
    purgedCount: committed.purgedCount,
    blockedCount: committed.blockedCount,
    affectedBoardIds: committed.affectedBoardIds,
    removedBoardIds: committed.removedBoardIds,
    ...(receipt ? { intentId: receipt.intentId, replayed: committed.replayed } : {}),
  };
};

export const emptyTrash = (actorUserId: any, scope: any, fingerprint: any, intentId: any = null) => {
  if (typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) {
    fail('Invalid trash review fingerprint.', 400);
  }
  const canonicalScope = canonicalPurgeScope(scope);
  const receipt = intentId === null ? null : (() => {
    if (!validIntentId(intentId)) fail('Invalid Trash purge intent.', 400);
    return { intentId, scope: canonicalScope, scopeKey: JSON.stringify(canonicalScope), fingerprint };
  })();
  return commitTrashPurge(actorUserId, () => {
    const plan = buildTrashPurgePlan(db, actorUserId, scope, { getAccess: getBoardAccess });
    if (plan.fingerprint !== fingerprint) fail('Trash changed. Review it again.', 409);
    return plan;
  }, receipt);
};

export const purgeExpiredTrash = (ownerId: any, now = Date.now()) =>
  commitTrashPurge(ownerId, () => buildExpiredTrashPurgePlan(db, ownerId, now));
