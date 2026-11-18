import {
  deleteOwnerPreviewFeedbackArchive,
  getOwnerPreviewFeedbackArchiveRuntimeId,
  listOwnerPreviewFeedbackArchives,
  writeExactOwnerPreviewFeedbackArchive
} from './ownerPreviewFeedbackArchive';

const sameScope = (left: any, right: any) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

export const ensureCurrentOwnerPreviewFeedbackArchive = async ({
  actorId, rootId, boardId, kind, scopeId = null, threadId = null, messageId = null, raw
}: any) => {
  const runtimeId = getOwnerPreviewFeedbackArchiveRuntimeId();
  const records: any = await listOwnerPreviewFeedbackArchives(actorId);
  const existing = records.find((record: any) => !record.invalid
    && record.actorId === actorId && record.runtimeId === runtimeId
    && record.rootId === rootId && record.boardId === boardId && record.kind === kind
    && sameScope(record.scopeId, scopeId)
    && (kind !== 'edit' || record.threadId === threadId && record.messageId === messageId)
    && record.raw === raw);
  if (existing) return existing;
  return writeExactOwnerPreviewFeedbackArchive({ actorId, rootId, boardId, kind, scopeId, threadId, messageId, raw });
};

export const deleteCurrentOwnerPreviewFeedbackArchive = async (record: any) => {
  if (!record || record.runtimeId !== getOwnerPreviewFeedbackArchiveRuntimeId()) return false;
  return deleteOwnerPreviewFeedbackArchive(record);
};
