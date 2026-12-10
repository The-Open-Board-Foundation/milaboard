import { readOwnerPreviewFeedbackFlight } from './ownerPreviewFeedback';
import { normalizeOwnerPreviewReactionTarget } from './ownerPreviewFeedback';
import { readOwnerPreviewEditFlight } from './ownerPreviewEditRecovery';
import { normalizeOwnerPreviewCommentTarget } from './ownerPreviewCommentTarget';

const RECORD_PREFIX = 'milaboard.owner-preview-feedback.v1:';
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const FEEDBACK_KINDS = new Set<any>(['comment', 'draw', 'reply', 'reaction']);
const isSafeId = (value: any) => typeof value === 'string' && ID_PATTERN.test(value);

const decodeId = (value: any) => {
  const decoded = decodeURIComponent(value);
  return isSafeId(decoded) ? decoded : null;
};

const parseReplyScope = (value: any) => {
  const decoded = decodeURIComponent(value);
  if (!decoded.startsWith('target-')) return isSafeId(decoded) ? decoded : null;
  try { return normalizeOwnerPreviewCommentTarget(JSON.parse(decodeURIComponent(decoded.slice(7)))); }
  catch { return null; }
};

const parseReactionScope = (value: any) => {
  const decoded = decodeURIComponent(value);
  if (!decoded.startsWith('target-')) return null;
  try { return normalizeOwnerPreviewReactionTarget(JSON.parse(decodeURIComponent(decoded.slice(7)))); }
  catch { return null; }
};

const parseFeedbackScope = (kind: string, value: any) => {
  if (kind === 'reply') return parseReplyScope(value);
  if (kind === 'reaction') return parseReactionScope(value);
  return null;
};

function feedbackCreatedItemIds(request: any) {
  const operations = request?.operations;
  if (request && !Array.isArray(operations)) return null;
  const createdItemIds = (operations || []).filter((operation: any) => operation?.type === 'item.create')
    .map((operation: any) => operation.item?.id);
  return createdItemIds.some((id: any) => !isSafeId(id)) ? null : createdItemIds;
}

function feedbackRecordTarget(kind: string, scopeId: any, record: any) {
  if (kind === 'reply') return typeof scopeId === 'string' ? { itemId: record.draft?.threadId || scopeId } : scopeId;
  return kind === 'reaction' ? scopeId : null;
}

function readTrashFeedbackRecord(actor: string, rootId: string, boardId: string, kind: string, parts: string[]) {
  const scoped = kind === 'reply' || kind === 'reaction';
  const expectedLength = scoped ? 4 : 3;
  if (parts.length !== expectedLength) return null;
  const scopeId = parseFeedbackScope(kind, parts[3]);
  if (scoped && !scopeId) return null;
  const record = readOwnerPreviewFeedbackFlight(actor, rootId, boardId, kind, scopeId);
  if (!record || record.invalid) return null;
  const createdItemIds = feedbackCreatedItemIds(record.request);
  if (!createdItemIds) return null;
  return { rootId, boardId, kind, target: feedbackRecordTarget(kind, scopeId, record), createdItemIds };
}

function readTrashEditRecord(actor: string, rootId: string, boardId: string, kind: string, parts: string[]) {
  if (parts.length < 5 || parts.length > 6) return null;
  const threadId = decodeId(parts[3]);
  const messageId = decodeId(parts[4]);
  if (!threadId || !messageId) return null;
  let target = null;
  if (parts.length === 6) {
    try { target = normalizeOwnerPreviewCommentTarget(JSON.parse(decodeURIComponent(parts[5]))); }
    catch { return null; }
    if (!target) return null;
  }
  const record = readOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, target);
  if (!record || record.invalid) return null;
  return { rootId, boardId, kind, target: target || { itemId: threadId }, createdItemIds: [] };
}

/** Read the current actor's Preview feedback records across all root and target Boards. */
export const getOwnerPreviewTrashDraftInventory = (actor: any) => {
  if (typeof actor !== 'string' || !actor) return { complete: false, records: [] };
  const prefix = `${RECORD_PREFIX}${encodeURIComponent(actor)}:`;
  const records: any[] = [];
  try {
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const parts = key.slice(prefix.length).split(':');
      const rootId = parts.length > 0 ? decodeId(parts[0]) : null;
      const boardId = parts.length > 1 ? decodeId(parts[1]) : null;
      const kind = parts[2];
      if (!rootId || !boardId) return { complete: false, records };

      if (FEEDBACK_KINDS.has(kind)) {
        const record = readTrashFeedbackRecord(actor, rootId, boardId, kind, parts);
        if (!record) return { complete: false, records };
        records.push(record);
        continue;
      }

      if (kind === 'edit') {
        const record = readTrashEditRecord(actor, rootId, boardId, kind, parts);
        if (!record) return { complete: false, records };
        records.push(record);
        continue;
      }

      return { complete: false, records };
    }
    return { complete: true, records };
  } catch {
    return { complete: false, records };
  }
};

export const ownerPreviewRecordAffectedByPurge = (record: any, targets: any) => {
  if (!record || !targets || targets.complete !== true
      || !Array.isArray(targets.roots) || !Array.isArray(targets.boardScopes)) return false;
  const boardScopes = new Set<any>([record.boardId, `shared:${record.boardId}`]);
  if (targets.boardScopes.some((scope: any) => boardScopes.has(scope))) return true;
  const targetIds = new Set<any>([record.target?.itemId, record.target?.cardId, record.target?.threadId,
    ...(Array.isArray(record.createdItemIds) ? record.createdItemIds : [])].filter(isSafeId));
  if (!targetIds.size) return false;
  return targets.roots.some((root: any) => boardScopes.has(root.boardScope) && targetIds.has(root.itemId));
};
