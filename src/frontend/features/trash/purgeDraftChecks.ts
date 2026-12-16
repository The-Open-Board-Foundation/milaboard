import { parseRecoveryEnvelope } from '../boards/recovery';
import { getOwnerPreviewTrashDraftInventory, ownerPreviewRecordAffectedByPurge } from '../public-sharing/ownerPreviewTrashRecovery';
import { createdItemIdsFromRequest, listOwnerPreviewFeedbackArchives, parseArchivedRaw } from '../public-sharing/ownerPreviewFeedbackArchive';
import { itemSection } from '../../../shared/domain/itemSections';

const recoveryItemContent = (item: any) => ({
  id: item.id,
  type: item.type,
  x: item.x,
  y: item.y,
  section: itemSection({ section: item.section }),
  data: item.data
});
const recoveryBoardHasPendingChanges = (envelope: any, boardKey: any, board: any) => {
  if (JSON.stringify(board.baseline.map(recoveryItemContent))
      !== JSON.stringify(board.desired.map(recoveryItemContent))) return true;
  const flight = envelope.flight;
  return Boolean(flight && (Object.hasOwn(flight.captured, boardKey)
    || Object.hasOwn(flight.body?.boardRevisions || {}, board.stableId)));
};
const archiveTouchesPurgeTargets = (envelope: any, affectedBoardIds: any) => envelope.boards.some(([boardKey, board]: any) => (
  affectedBoardIds.has(board.stableId) && recoveryBoardHasPendingChanges(envelope, boardKey, board)
));
const recoveryArchiveBlockMessage = 'Saved board recovery could not be checked safely. Review or export the recovery archive before emptying Trash.';
const stableBoardIdForScope = (scope: any) => {
  const stableBoardId = scope.startsWith('shared:') ? scope.slice('shared:'.length) : scope;
  return /^[0-9A-Za-z_-]{1,128}$/.test(stableBoardId) ? stableBoardId : null;
};
const PREVIEW_ARCHIVE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const PREVIEW_ARCHIVE_KINDS = new Set<any>(['comment', 'draw', 'reply', 'reaction', 'edit']);
const validPurgeArchiveRecord = (record: any, actorId: any) => Boolean(record) && record.invalid === false
  && record.actorId === actorId
  && PREVIEW_ARCHIVE_ID_PATTERN.test(record.rootId || '') && PREVIEW_ARCHIVE_ID_PATTERN.test(record.boardId || '')
  && PREVIEW_ARCHIVE_KINDS.has(record.kind) && typeof record.raw === 'string'
  && typeof record.runtimeId === 'string' && Boolean(record.runtimeId)
  && Number.isSafeInteger(record.generation) && record.generation >= 1;
const purgeArchiveTarget = (record: any, parsed: any) => {
  if (record.kind === 'reply') {
    return typeof record.scopeId === 'string' ? { itemId: parsed.draft?.threadId || record.scopeId } : record.scopeId;
  }
  if (record.kind === 'reaction') return record.scopeId;
  if (record.kind === 'edit') return record.scopeId || { itemId: record.threadId };
  return null;
};
const readPurgeArchiveRecord = (record: any, actorId: any) => {
  if (!validPurgeArchiveRecord(record, actorId)) return null;
  const parsed = parseArchivedRaw(record.raw, actorId, record.rootId, record.boardId, record.kind,
    record.kind === 'edit' ? record.scopeId : record.scopeId ?? null, record.threadId, record.messageId);
  if (parsed.invalid) return null;
  const createdItemIds = createdItemIdsFromRequest(parsed.request);
  if (createdItemIds.some((id: any) => !PREVIEW_ARCHIVE_ID_PATTERN.test(id || ''))) return null;
  return { rootId: record.rootId, boardId: record.boardId, kind: record.kind,
    target: purgeArchiveTarget(record, parsed), createdItemIds };
};
const getOwnerPreviewArchivePurgeRecords = (records: any, actorId: any) => {
  if (!Array.isArray(records)) return null;
  const output: any[] = [];
  for (const record of records) {
    const entry = readPurgeArchiveRecord(record, actorId);
    if (!entry) return null;
    output.push(entry);
  }
  return output;
};
const COMMENT_DRAFTS_UNREADABLE = 'Saved comment reply drafts could not be checked. Restore browser storage before emptying Trash.';
const COMMENT_DRAFTS_UNSAFE = 'Saved comment reply drafts could not be checked safely. Restore browser storage before emptying Trash.';
const COMMENT_DRAFTS_INVALID = 'Saved comment reply drafts could not be checked safely. Restore browser storage or resolve the invalid draft before emptying Trash.';
const PREVIEW_ACTOR_MISSING = 'Saved Preview feedback could not be checked because the authenticated user ID is unavailable.';
const PREVIEW_DRAFTS_INVALID = 'Saved Preview feedback could not be checked safely. Restore browser storage or resolve the invalid feedback record before emptying Trash.';
const PREVIEW_ARCHIVE_UNREADABLE = 'Saved Preview feedback archive could not be checked safely. Restore browser storage before emptying Trash.';
const PREVIEW_ARCHIVE_INVALID = 'Saved Preview feedback archive could not be checked safely. Restore browser storage or resolve the invalid feedback record before emptying Trash.';
const RECOVERY_COPY_BLOCK = 'Empty Trash is blocked because a board recovery copy may contain changes for an entry selected for deletion. Open Board recovery archives, inspect the copy, and compare it with the current board. The check covers supported text changes only. Download the copy if you are unsure. Delete it only after you confirm you do not need its contents.';

const commentEditorBusy = (isCommentEditorActive: any) => typeof isCommentEditorActive !== 'function' || isCommentEditorActive();
const commentDraftReaderAvailable = (commentDraftActor: any, editorDraftRecovery: any) => Boolean(commentDraftActor)
  && editorDraftRecovery?.actor === commentDraftActor
  && typeof editorDraftRecovery?.canReadCommentReplyDraftStorage === 'function'
  && typeof editorDraftRecovery?.getCommentReplyDraftInventory === 'function'
  && editorDraftRecovery.canReadCommentReplyDraftStorage();
const readCommentDraftInventory = (editorDraftRecovery: any, readFailure: string): any => {
  let inventory;
  try { inventory = editorDraftRecovery.getCommentReplyDraftInventory(); }
  catch { return { block: readFailure }; }
  if (!inventory || inventory.complete !== true || !Array.isArray(inventory.scopes)) return { block: COMMENT_DRAFTS_INVALID };
  return { inventory };
};
const recheckCommentDraftInventory = (isCommentEditorActive: any, editorDraftRecovery: any) => {
  if (commentEditorBusy(isCommentEditorActive) || !editorDraftRecovery.canReadCommentReplyDraftStorage()) {
    return { block: COMMENT_DRAFTS_UNSAFE };
  }
  return readCommentDraftInventory(editorDraftRecovery, COMMENT_DRAFTS_UNSAFE);
};
const readPreviewDraftInventory = (previewActorId: any) => {
  const inventory = getOwnerPreviewTrashDraftInventory(previewActorId);
  return inventory.complete && Array.isArray(inventory.records) ? inventory : null;
};
const readPreviewArchiveRecords = async (previewActorId: any): Promise<any> => {
  let previewArchives;
  try { previewArchives = await listOwnerPreviewFeedbackArchives(previewActorId); }
  catch { return { block: PREVIEW_ARCHIVE_UNREADABLE }; }
  const records = getOwnerPreviewArchivePurgeRecords(previewArchives, previewActorId);
  return records ? { records } : { block: PREVIEW_ARCHIVE_INVALID };
};
const readRecoveryArchiveList = async (operationCoordinator: any) => {
  if (typeof operationCoordinator?.listRecoveryArchives !== 'function') return null;
  let recoveryArchives;
  try { recoveryArchives = await operationCoordinator.listRecoveryArchives(); }
  catch { return null; }
  return Array.isArray(recoveryArchives) ? recoveryArchives : null;
};
const readInitialPurgeDraftSources = async ({ commentDraftActor, editorDraftRecovery, isCommentEditorActive, previewActorId }: any): Promise<any> => {
  if (commentEditorBusy(isCommentEditorActive)) return { block: 'Finish or save the active comment reply before emptying Trash.' };
  if (!commentDraftReaderAvailable(commentDraftActor, editorDraftRecovery)) return { block: COMMENT_DRAFTS_UNREADABLE };
  const comments = readCommentDraftInventory(editorDraftRecovery, COMMENT_DRAFTS_UNREADABLE);
  if (comments.block) return comments;
  if (typeof previewActorId !== 'string' || !previewActorId) return { block: PREVIEW_ACTOR_MISSING };
  if (!readPreviewDraftInventory(previewActorId)) return { block: PREVIEW_DRAFTS_INVALID };
  const archives = await readPreviewArchiveRecords(previewActorId);
  return archives.block ? archives : {};
};
/** Read every saved draft source twice around the async archive reads so late writes still block the purge. */
const readPurgeDraftSources = async (context: any): Promise<any> => {
  const { editorDraftRecovery, isCommentEditorActive, operationCoordinator, previewActorId } = context;
  const initial = await readInitialPurgeDraftSources(context);
  if (initial.block) return initial;
  const recoveryArchives = await readRecoveryArchiveList(operationCoordinator);
  if (!recoveryArchives) return { block: recoveryArchiveBlockMessage };
  const freshComments = recheckCommentDraftInventory(isCommentEditorActive, editorDraftRecovery);
  if (freshComments.block) return freshComments;
  if (!readPreviewDraftInventory(previewActorId)) return { block: PREVIEW_DRAFTS_INVALID };
  const archives = await readPreviewArchiveRecords(previewActorId);
  if (archives.block) return archives;
  const latestComments = recheckCommentDraftInventory(isCommentEditorActive, editorDraftRecovery);
  if (latestComments.block) return latestComments;
  const previewInventory = readPreviewDraftInventory(previewActorId);
  if (!previewInventory) return { block: PREVIEW_DRAFTS_INVALID };
  return { recoveryArchives, inventory: latestComments.inventory, previewRecords: previewInventory.records,
    previewArchiveRecords: archives.records };
};
const validPurgeRoot = (root: any) => Boolean(root) && typeof root.boardScope === 'string' && Boolean(root.boardScope)
  && typeof root.itemId === 'string' && Boolean(root.itemId)
  && (root.containerId === null || typeof root.containerId === 'string' && Boolean(root.containerId));
const validPurgeDraftTargets = (targets: any) => Boolean(targets) && targets.complete === true
  && Array.isArray(targets.roots) && Array.isArray(targets.boardScopes)
  && targets.roots.every(validPurgeRoot)
  && targets.boardScopes.every((scope: any) => typeof scope === 'string' && Boolean(scope));
const purgeAffectedBoardIds = (targets: any) => {
  const affectedBoardIds = new Set<any>();
  for (const scope of [...targets.boardScopes, ...targets.roots.map((root: any) => root.boardScope)]) {
    const stableBoardId = stableBoardIdForScope(scope);
    if (!stableBoardId) return null;
    affectedBoardIds.add(stableBoardId);
  }
  return affectedBoardIds;
};
const validRecoveryArchiveRecord = (record: any, commentDraftActor: any) => Boolean(record)
  && record.actorId === commentDraftActor && typeof record.runtimeId === 'string'
  && Boolean(record.runtimeId) && Number.isSafeInteger(record.generation) && record.generation >= 1
  && record.id === JSON.stringify([record.actorId, record.runtimeId])
  && typeof record.updatedAt === 'string' && typeof record.raw === 'string';
const recoveryArchivesBlock = (recoveryArchives: any[], commentDraftActor: any, affectedBoardIds: any) => {
  for (const record of recoveryArchives) {
    if (!validRecoveryArchiveRecord(record, commentDraftActor)) return recoveryArchiveBlockMessage;
    const parsed = parseRecoveryEnvelope(record.raw);
    if (parsed.error || !parsed.envelope) return recoveryArchiveBlockMessage;
    if (archiveTouchesPurgeTargets(parsed.envelope, affectedBoardIds)) return RECOVERY_COPY_BLOCK;
  }
  return '';
};
const affectedCommentDraftScopes = (inventory: any, targets: any) => {
  const rootKey = (root: any) => `${root.boardScope}\u0000${root.itemId}`;
  const topLevelRootKeys = new Set<any>(targets.roots.filter((root: any) => root.containerId === null).map(rootKey));
  const nestedHostKeys = new Set<any>(targets.roots.filter((root: any) => root.containerId !== null).map(rootKey));
  const removedBoards = new Set<any>(targets.boardScopes);
  return inventory.scopes.filter((scope: any) => removedBoards.has(scope.boardScope)
    || topLevelRootKeys.has(`${scope.boardScope}\u0000${scope.rootItemId}`)
    || nestedHostKeys.has(`${scope.boardScope}\u0000${scope.hostItemId}`));
};
const purgeTargetDraftBlock = (targets: any, sources: any, commentDraftActor: any) => {
  const { recoveryArchives, inventory, previewRecords, previewArchiveRecords } = sources;
  if (!validPurgeDraftTargets(targets)) {
    const hasSavedWork = recoveryArchives.length || inventory.scopes.length || previewRecords.length
      || previewArchiveRecords.length;
    return hasSavedWork ? recoveryArchiveBlockMessage : '';
  }
  const affectedBoardIds = purgeAffectedBoardIds(targets);
  if (!affectedBoardIds) return recoveryArchiveBlockMessage;
  const recoveryBlock = recoveryArchivesBlock(recoveryArchives, commentDraftActor, affectedBoardIds);
  if (recoveryBlock) return recoveryBlock;
  const affected = affectedCommentDraftScopes(inventory, targets);
  const affectsPreviewPurge = (record: any) => ownerPreviewRecordAffectedByPurge(record, targets)
    || targets.boardScopes.includes(record.rootId);
  const affectedPreview = [...previewRecords.filter(affectsPreviewPurge), ...previewArchiveRecords.filter(affectsPreviewPurge)];
  if (affected.length) {
    return `Empty Trash is blocked because ${affected.length} saved comment reply ${affected.length === 1 ? 'draft belongs' : 'drafts belong'} to an entry selected for permanent deletion. Cancel, restore each affected entry or board, open it, and resolve the draft. The saved drafts are unchanged.`;
  }
  if (affectedPreview.length) {
    return `Empty Trash is blocked because ${affectedPreview.length} saved Preview feedback ${affectedPreview.length === 1 ? 'draft or request affects' : 'drafts or requests affect'} an entry selected for permanent deletion. Cancel, restore the item or board, return to Preview, and resolve its saved feedback. The saved records are unchanged.`;
  }
  return '';
};

export async function getPurgeDraftBlock(targets: any, context: any) {
  const sources = await readPurgeDraftSources(context);
  if (sources.block) return sources.block;
  return purgeTargetDraftBlock(targets, sources, context.commentDraftActor);
}
