import { sameOperationList } from './operations/dedup';
import {
  fail, object, requireEditor, entityIdPattern, validateOperationBatch, resolveRoot,
  validatePreviewBatch, validateMutationEpoch, isLocalSingleBoardBatch, validatePreviewTargets, logger,
  integer
} from './operations/operationGuards';
import { isValidMutationUndoGroup, sameMutationUndoGroup } from '../../shared/domain/undoGroup';
import { getBoardAccess, sanitizeSharedPayload, resolveBoardForUser } from './access.service';
import { getBoardReferenceMetadata } from './content-counts.repository';
import { db } from '../database/connection';
import { collectBoardReferenceIds } from '../../shared/domain/boardReferences';
import { assertNoRetiredHistoryReferences, assertHistoryRevisionAvailable } from './history-protection';
import { getQuickNoteForTransfer, markQuickNoteMoved, applyQuickNoteTransferEffect } from '../quick-notes/quick-notes.service';
import { NOTE_DEFAULT_WIDTH_GU, getNoteWidthFromGridUnits } from '../../shared/domain/itemGeometry';
import { MAX_OPERATION_RESULT_BYTES } from '../../shared/domain/limits';
import { validateOwnerPreviewFeedbackContext } from './operations/preview-feedback';
import { loadContext } from './operations/operationGraph';
import { applyRequestedOperations } from './operations/operationHandlers';
import { validateFinal } from './operations/operationValidation';
import {
  validateMentionCloneIntents, attachedCommentMentionMoves, attachedCommentMessageChanges,
  newMentionOccurrences, collectMovedNotificationLinks
} from './operations/operationMentions';
import { collectTaskAssignmentNotificationChanges } from './task-assignments';
import {
  publishOperationChanges, captureSearchAccessChanges, collectSemanticBoardChanges, collectBoardDeltas,
  buildMutationBoardPayloads, buildMutationInverse, buildMutationResult, compactNotePatchResult
} from './operations/operationProjection';
import { persistContext } from './operations/operationPersistence';
import {
  recordMentionNotifications, recordTaskAssignmentNotifications, retargetMentionNotifications,
  retargetAttachedCommentMentionNotifications, retargetTaskAssignmentNotifications,
  recordBoardChangeNotifications
} from './board-notifications';
import { retargetDeliveredTaskReminderNotifications, reconcileChangedTaskReminders } from './task-reminder-notifications';
import { collectAttachmentIdsFromSavedJson, queueUnreferencedTrashAttachments } from '../files/trash-attachment-cleanup';
import { processAttachmentCleanupQueue } from '../files/file-storage';
import { formatError } from '../utils/logger';
import type { OperationPublication } from './operations/operationTypes';
import { hasValidItemSection } from '../../shared/domain/itemSections';
import { randomUUID } from 'node:crypto';

function validateSavedOperations(operations: any[], storedOperations: unknown, undoGroupOperation: any, transfer: any) {
  const savedOperations = Array.isArray(storedOperations) ? storedOperations : [];
  if (!transfer && !sameOperationList(operations, savedOperations)) {
    fail('This mutation ID was already used for another request.', 409);
  }
  const storedUndoGroupOperation = savedOperations.find((operation: any) => operation?.type === 'mutation.undoGroup');
  const storedUndoGroup = savedOperations.length === 1 && isValidMutationUndoGroup(savedOperations[0])
    ? savedOperations[0] : null;
  if ((undoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))
      || (storedUndoGroupOperation && !sameMutationUndoGroup(storedUndoGroup, undoGroupOperation))) {
    fail('This mutation ID was already used for another undo request.', 409);
  }
}

function validateSavedMutationRequest(result: any, body: any, requested: any, shared: boolean, undoGroupOperation: any, transfer: any, preview: any) {
  if (!object(result) || !Array.isArray(result.boards)
      || result.operationNamespace !== (shared ? 'shared' : 'owner')) fail('The saved mutation result is invalid.', 409);
  validateSavedOperations(body.operations, result.operations, undoGroupOperation, transfer);
  if (transfer) {
    if (result._quickNoteTransferIdentity !== transfer.identity
        || result.quickNoteTransfer?.sourceNoteId !== transfer.noteId) fail('This mutation ID was already used for another request.', 409);
  }
  if (preview && (!object(result._ownerPreviewFeedbackIdentity)
      || result._ownerPreviewFeedbackIdentity.rootBoardId !== preview.rootBoardId
      || result._ownerPreviewFeedbackIdentity.targetBoardId !== requested
      || result._ownerPreviewFeedbackIdentity.baseRevision !== body.baseRevision)) {
    fail('This mutation ID was already used for another request.', 409);
  }
  if (preview) delete result._ownerPreviewFeedbackIdentity;
  delete result._quickNoteTransferIdentity;
}

function visibleSavedMutationBoards(actor: any, boards: any[], inverseJson: string) {
  let storedInverse: Record<string, any> = {};
  try { storedInverse = JSON.parse(inverseJson || '{}'); } catch { fail('The saved mutation inverse is invalid.', 409); }
  const passiveBoardIds = new Set<any>(Array.isArray(storedInverse.syncedOnlyBoardIds) ? storedInverse.syncedOnlyBoardIds : []);
  const visibleBoards: any[] = [];
  for (const board of boards) {
    if (typeof board?.boardId !== 'string') fail('The saved mutation result is invalid.', 409);
    const currentAccess = getBoardAccess(actor, board.boardId);
    if (!currentAccess) continue;
    if (!passiveBoardIds.has(board.boardId)) requireEditor(actor, board.boardId, { allowReadOnly: true });
    if ((board.containerMode ?? 'board') !== currentAccess.containerMode) {
      fail('The container type changed after this operation. Reload the saved board.');
    }
    board.trashed = Boolean(currentAccess.trashed);
    board.readOnly = Boolean(currentAccess.readOnly);
    board.containerMode = currentAccess.containerMode;
    if (Object.prototype.hasOwnProperty.call(board, 'accessRole')) board.accessRole = currentAccess.role;
    Object.assign(board, getBoardReferenceMetadata(db, collectBoardReferenceIds(board.items), currentAccess.ownerId));
    visibleBoards.push(board);
  }
  return visibleBoards;
}

function validateSavedEntityCloneSources(actor: any, sourceIds: unknown, kind: 'Link' | 'To-do', ownDestination: boolean) {
  if (sourceIds === undefined) return;
  if (!Array.isArray(sourceIds)
      || sourceIds.some((id: any) => typeof id !== 'string' || !entityIdPattern.test(id))
      || new Set(sourceIds).size !== sourceIds.length) {
    fail(`The saved ${kind} copy result is invalid.`, 409);
  }
  if (ownDestination) return;
  for (const sourceBoardId of sourceIds) {
    const sourceAccess = getBoardAccess(actor, sourceBoardId);
    if (!sourceAccess || sourceAccess.trashed) fail(`A ${kind} source board is no longer available.`, 403);
  }
}

function validateSavedCommentCloneSources(actor: any, result: any, ownerId: any) {
  if (result.commentCloneSourceBoardIds !== undefined) {
    if (!Array.isArray(result.commentCloneSourceBoardIds)
        || result.commentCloneSourceBoardIds.some((id: any) => typeof id !== 'string')
        || new Set<any>(result.commentCloneSourceBoardIds).size !== result.commentCloneSourceBoardIds.length) {
      fail('The saved comment copy result is invalid.', 409);
    }
    for (const sourceBoardId of result.commentCloneSourceBoardIds) {
      const sourceAccess = getBoardAccess(actor, sourceBoardId);
      if (!sourceAccess || sourceAccess.ownerId !== ownerId || sourceAccess.trashed) {
        fail('A comment source board is no longer available.', 403);
      }
    }
  }
}

function replaySavedMutation(actor: any, requested: any, body: any, shared: boolean, access: any, duplicate: any, undoGroupOperation: any, transfer: any, preview: any) {
  const result = JSON.parse(duplicate.result_json);
  validateSavedMutationRequest(result, body, requested, shared, undoGroupOperation, transfer, preview);
  result.boards = visibleSavedMutationBoards(actor, result.boards, duplicate.inverse_json);
  assertNoRetiredHistoryReferences(db, access.ownerId, {
    boards: result.boards.map((board: any) => board.boardId),
    items: Object.fromEntries(result.boards.map((board: any) => [board.boardId, board.items])),
    structures: [result]
  });
  for (const board of result.boards) assertHistoryRevisionAvailable(db, access.ownerId, board.boardId, board.revision);
  for (const sourceBoardId of result.cloneSourceBoardIds || []) {
    const sourceAccess = getBoardAccess(actor, sourceBoardId);
    if (!sourceAccess || sourceAccess.readOnly || sourceAccess.trashed) fail('A source board is no longer available.', 403);
  }
  const ownDestination = !shared && access.ownerId === actor && result.ownerUserId === actor;
  validateSavedEntityCloneSources(actor, result.labelCloneSourceBoardIds, 'Link', ownDestination);
  validateSavedEntityCloneSources(actor, result.todoCloneSourceBoardIds, 'To-do', ownDestination);
  validateSavedCommentCloneSources(actor, result, access.ownerId);
  if (shared) result.boards = result.boards.map((board: any) => sanitizeSharedPayload(actor, board));
  return result;
}

function prepareQuickNoteTransfer(actor: any, body: any, transfer: any) {
  const source = getQuickNoteForTransfer(actor, transfer.noteId);
  if (!source || source.state !== 'active' || source.revision !== transfer.sourceRevision) {
    fail('This Quick Note changed or is no longer available.', 409);
  }
  if (!Array.isArray(body.operations) || body.operations.length !== 1
      || body.operations[0]?.type !== 'item.create' || body.operations[0]?.item?.type !== 'note') {
    fail('Invalid Quick Note transfer.', 400);
  }
  body.operations[0].item.data = {
    content: source.content,
    widthGU: NOTE_DEFAULT_WIDTH_GU,
    width: getNoteWidthFromGridUnits(NOTE_DEFAULT_WIDTH_GU),
    autoHeight: true
  };
  transfer.source = source;
}

function applyQuickNoteEffects(ctx: any, actor: any, transfer: any) {
  if (transfer) {
    const moved = markQuickNoteMoved(actor, transfer.noteId, transfer.sourceRevision);
    ctx.quickNoteInverseEffects = [{ noteId: transfer.noteId, expectedRevision: moved.revision,
      state: 'active', content: transfer.source.content }];
  }
  if (ctx.quickNoteEffects?.length) {
    ctx.quickNoteInverseEffects = ctx.quickNoteEffects.map((effect: any) => {
      const current = applyQuickNoteTransferEffect(actor, effect.noteId, effect.expectedRevision, effect.state, effect.content);
      return { noteId: effect.noteId, expectedRevision: current.revision,
        state: effect.state === 'active' ? 'moved' : 'active',
        content: effect.state === 'active' ? null : effect.restoreContent,
        ...(effect.state === 'active' ? { restoreContent: effect.content } : {}) };
    });
  }
}

function storeMutationResult(actor: any, root: any, requested: any, body: any, result: any, inverse: any, transfer: any, preview: any) {
  const storedResult = {
    ...result,
    ...(transfer ? { _quickNoteTransferIdentity: transfer.identity } : {}),
    ...(preview ? { _ownerPreviewFeedbackIdentity: {
      rootBoardId: preview.rootBoardId,
      targetBoardId: requested,
      baseRevision: body.baseRevision
    } } : {})
  };
  const resultJson = JSON.stringify(storedResult);
  if (Buffer.byteLength(resultJson, 'utf8') > MAX_OPERATION_RESULT_BYTES) fail('The operation result is too large.', 413);
  db.query(`INSERT INTO mutation_dedup(actor_user_id,board_id,mutation_id,result_json,inverse_json,expires_at)
    VALUES(?,?,?,?,?,datetime('now','+7 days'))`).run(actor, root, body.mutationId, resultJson, JSON.stringify(inverse));
}

function apply(actor: any, requested: any, body: any, shared = false, publication: OperationPublication = {}, transfer: any = null, preview: any = null, compactNotePatch = false) {
  const undoGroupOperation = validateOperationBatch(body);
  const root = resolveRoot(actor, requested, shared);
  const access: any = requireEditor(actor, root, { allowReadOnly: true });
  if (!shared && access.ownerId !== actor) fail('Use the shared board operation route.', 403);
  validatePreviewBatch(actor, requested, body, shared, preview);
  const epoch = validateMutationEpoch(body.mutationId);
  const duplicate = db.query("SELECT result_json, inverse_json FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) > datetime('now')").get(actor, root, body.mutationId);
  if (duplicate) return replaySavedMutation(actor, requested, body, shared, access, duplicate, undoGroupOperation, transfer, preview);
  if (db.query("SELECT 1 FROM mutation_expired WHERE actor_user_id=? AND board_id=? AND mutation_id=? UNION ALL SELECT 1 FROM mutation_dedup WHERE actor_user_id=? AND board_id=? AND mutation_id=? AND datetime(expires_at) <= datetime('now')").get(actor, root, body.mutationId, actor, root, body.mutationId)) {
    fail('The mutation result has expired. Reload saved boards before making another change.', 410);
  }
  if (preview) validateOwnerPreviewFeedbackContext(actor, requested, preview, true);
  if (access.readOnly) fail('This container is read-only.', 403);
  if (transfer) prepareQuickNoteTransfer(actor, body, transfer);
  const ctx: any = loadContext(actor, root, access.ownerId, shared, isLocalSingleBoardBatch(body, root, transfer));
  if (preview) validatePreviewTargets(ctx, actor, requested, root, body, preview);
  applyRequestedOperations(ctx, body, shared);
  const { beforeIndex, nextIndex } = validateFinal(ctx);
  validateMentionCloneIntents(ctx, body.operations, beforeIndex, nextIndex);
  const attachedCommentMoves = attachedCommentMentionMoves(beforeIndex, nextIndex);
  const attachedCommentMessageChangesList = attachedCommentMessageChanges(beforeIndex, nextIndex);
  const mentionOccurrences = newMentionOccurrences(ctx, beforeIndex, nextIndex, attachedCommentMoves.suppressCounts);
  const taskAssignmentNotificationChanges = collectTaskAssignmentNotificationChanges(ctx);
  const { movedTaskReminderLinks, movedTaskAssignmentLinks, movedMentionLinks } = collectMovedNotificationLinks(beforeIndex, nextIndex);
  applyQuickNoteEffects(ctx, actor, transfer);
  captureSearchAccessChanges(ctx, publication);
  const semanticChanges = collectSemanticBoardChanges(ctx);
  const changedBoards = persistContext(ctx, beforeIndex);
  recordMentionNotifications(actor, body.mutationId, mentionOccurrences.filter(occurrence => changedBoards.has(occurrence.boardId)));
  recordTaskAssignmentNotifications(actor, body.mutationId, taskAssignmentNotificationChanges);
  retargetMentionNotifications(movedMentionLinks);
  retargetAttachedCommentMentionNotifications(attachedCommentMessageChangesList);
  retargetDeliveredTaskReminderNotifications(movedTaskReminderLinks);
  retargetTaskAssignmentNotifications(movedTaskAssignmentLinks);
  const reminderBoards = new Set<string>([...changedBoards, ...publication.referenceAccessChangedBoardIds]);
  // Trash inherited through a parent can change without a child revision.
  if (ctx.trashFlagChangedBoards.size) {
    for (const [boardId, board] of ctx.boards) {
      const visited = new Set<string>();
      for (let current = board; current && !visited.has(current.id); current = ctx.boards.get(current.parentBoardId)) {
        if (ctx.trashFlagChangedBoards.has(current.id)) { reminderBoards.add(boardId); break; }
        visited.add(current.id);
      }
    }
  }
  for (const boardId of reminderBoards) {
    reconcileChangedTaskReminders(boardId, ctx.beforeBoards, ctx.boards, ctx.before.get(boardId), ctx.items.get(boardId));
  }
  recordBoardChangeNotifications(actor, semanticChanges.filter(boardId => changedBoards.has(boardId)));
  publication.changedBoardIds = [...changedBoards];
  if (!publication.referenceAccessChangedBoardIds.length && !preview && !transfer) {
    publication.deltas = collectBoardDeltas(ctx, body, epoch, changedBoards);
  }
  publication.boardEvents = [...changedBoards].flatMap(boardId => {
    const before = ctx.beforeBoards.get(boardId);
    const board = ctx.boards.get(boardId);
    if (!board) return [];
    if (!before) return [{ boardId, message: ctx.cloneSourceBoardIds ? 'Board cloned' : 'Board created' }];
    if (Boolean(before.trashed_at) !== Boolean(board.trashed_at)) {
      return [{ boardId, message: board.trashed_at ? 'Board trashed' : 'Board restored' }];
    }
    return [];
  });
  const payloads = buildMutationBoardPayloads(ctx, actor, body, shared, epoch, changedBoards);
  const inverse = buildMutationInverse(ctx, body, changedBoards);
  const result = buildMutationResult(ctx, body, root, shared, payloads, transfer);
  storeMutationResult(actor, root, requested, body, result, inverse, transfer, preview);
  return compactNotePatch ? compactNotePatchResult(ctx, body, result) || result : result;
}

// Cleanup has its own transaction so a rejected old retry cannot roll back its
// expiry marker. Markers are retained for the lifetime of the actor and board.
function cleanupExpiredMutations() {
  const cleanup = db.transaction(() => {
    const expired = db.query(`SELECT m.actor_user_id, m.board_id, m.mutation_id,
        m.result_json, m.inverse_json, b.owner_user_id
      FROM mutation_dedup m JOIN boards_v2 b ON b.id = m.board_id
      WHERE datetime(m.expires_at)<=datetime('now')`).all();
    const candidatesByOwner = new Map<any, any>();
    const unsafeOwners = new Set<any>();
    for (const row of expired) {
      if (!candidatesByOwner.has(row.owner_user_id)) candidatesByOwner.set(row.owner_user_id, new Set<any>());
      for (const raw of [row.result_json, row.inverse_json]) {
        if (raw === null) continue;
        const collected = collectAttachmentIdsFromSavedJson(raw);
        if (collected.malformed) {
          unsafeOwners.add(row.owner_user_id);
          continue;
        }
        for (const id of collected.ids) candidatesByOwner.get(row.owner_user_id).add(id);
      }
    }
    db.exec(`INSERT OR IGNORE INTO mutation_expired(actor_user_id,board_id,mutation_id)
      SELECT actor_user_id,board_id,mutation_id FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');
      DELETE FROM mutation_dedup WHERE datetime(expires_at)<=datetime('now');`);
    let queuedCount = 0;
    db.exec('SAVEPOINT attachment_gc');
    try {
      for (const [ownerId, attachmentIds] of candidatesByOwner) {
        if (unsafeOwners.has(ownerId) || attachmentIds.size === 0) continue;
        queuedCount += queueUnreferencedTrashAttachments(db, ownerId, attachmentIds).queuedCount;
      }
      db.exec('RELEASE SAVEPOINT attachment_gc');
    } catch (error: any) {
      // Keep expiry markers durable even if attachment collection fails.
      db.exec('ROLLBACK TO SAVEPOINT attachment_gc; RELEASE SAVEPOINT attachment_gc');
      if (typeof error?.code !== 'string' || !error.code.startsWith('SQLITE_CONSTRAINT')) throw error;
      logger.warn('Attachment cleanup queue rejected mutation retention changes');
      queuedCount = 0;
    }
    return queuedCount;
  }).immediate();
  if (cleanup > 0) void processAttachmentCleanupQueue(db).catch(error => {
    logger.warn('Mutation attachment cleanup failed', formatError(error, 'Could not process cleanup queue'));
  });
}

export function startMutationRetention() {
  const timer = setInterval(() => {
    try { cleanupExpiredMutations(); }
    catch (error) { logger.warn('Mutation retention failed', formatError(error, 'Could not expire old mutations')); }
  }, 60 * 60 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}

function commitOperationBatch(commit: () => any, publication: OperationPublication, imported = false) {
  let result;
  try {
    result = db.transaction(commit).immediate();
  } catch (error: any) {
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
      logger.warn('Operation batch rejected', { status: error.status });
    }
    throw error;
  }
  if (publication.changedBoardIds) {
    for (const { boardId, message } of publication.boardEvents!) logger.info(message, { boardId });
    if (imported) logger.info('Board archive changes imported', { boardId: result.boardId });
    logger.debug('Operation batch committed', {
      boardId: result.boardId, revision: result.revision, changedBoards: publication.changedBoardIds.length,
      operations: result.operations.length
    });
  }
  return result;
}

export function applyBoardOperations(actor: any, boardId: any, body: any, { shared = false, compactNotePatch = false }: any = {}) {
  const publication: OperationPublication = {};
  const result = commitOperationBatch(() => apply(actor, boardId, body, shared, publication, null, null, compactNotePatch), publication,
    body?.source === 'board-archive-import');
  publishOperationChanges(publication, result);
  return result;
}

export function applyOwnerPreviewFeedbackOperations(actor: any, rootBoardId: any, targetBoardId: any, body: any, currentSession: any) {
  const publication: OperationPublication = {};
  const preview = { rootBoardId, targetBoardId, currentSession };
  const result = commitOperationBatch(() => apply(actor, targetBoardId, body, false, publication, null, preview), publication);
  publishOperationChanges(publication, result);
  return result;
}

export function transferQuickNoteToBoard(actor: any, sourceNoteId: any, body: any) {
  const section = body?.section ?? 'canvas';
  const safeId = (value: any) => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);
  if (typeof actor !== 'string' || typeof sourceNoteId !== 'string' || !object(body)
      || Object.keys(body).some(key => !['sourceRevision', 'targetBoardId', 'baseRevision', 'mutationId', 'x', 'y', 'section'].includes(key))
      || !safeId(sourceNoteId) || !integer(body.sourceRevision) || body.sourceRevision < 1 || !safeId(body.targetBoardId)
      || !integer(body.baseRevision) || typeof body.mutationId !== 'string'
      || !Number.isFinite(body.x) || !Number.isFinite(body.y)
      || !hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x: body.x, y: body.y, section, data: {} })) {
    fail('Invalid Quick Note transfer.', 400);
  }
  const ownerAccess = resolveBoardForUser(actor, body.targetBoardId);
  const ownerTarget = ownerAccess?.role === 'owner' ? ownerAccess.boardId : body.targetBoardId;
  const access: any = ownerAccess?.role === 'owner' ? ownerAccess : getBoardAccess(actor, body.targetBoardId);
  if (!access || !['owner', 'editor'].includes(access.role)) fail('You cannot change this board.', access ? 403 : 404);
  const shared = access.role !== 'owner';
  const destinationItemId = randomUUID();
  const transfer = {
    noteId: sourceNoteId,
    sourceRevision: body.sourceRevision,
    identity: JSON.stringify([sourceNoteId, body.sourceRevision, body.targetBoardId, body.baseRevision,
      body.x, body.y, section, shared])
  };
  const operationBody = {
    mutationId: body.mutationId,
    baseRevision: body.baseRevision,
    operations: [{ type: 'item.create', boardId: ownerTarget,
      item: { id: destinationItemId, type: 'note', x: body.x, y: body.y,
        section, data: { content: { type: 'doc', content: [{ type: 'paragraph' }] } } } }]
  };
  const publication: OperationPublication = {};
  const result = commitOperationBatch(() => apply(actor, body.targetBoardId, operationBody, shared, publication, transfer), publication);
  publishOperationChanges(publication, result);
  return result;
}

export function ensureOperationEpoch() {
  const epoch = db.query('SELECT value FROM operation_epoch WHERE id=1').get()?.value;
  if (typeof epoch !== 'string' || !epoch) throw new Error('The current database has no operation epoch.');
  return epoch;
}
