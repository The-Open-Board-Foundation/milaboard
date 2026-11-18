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
        const scoped = kind === 'reply' || kind === 'reaction';
        const expectedLength = scoped ? 4 : 3;
        if (parts.length !== expectedLength) return { complete: false, records };
        const scopeId = kind === 'reply' ? parseReplyScope(parts[3])
          : kind === 'reaction' ? parseReactionScope(parts[3]) : null;
        if (scoped && !scopeId) return { complete: false, records };
        const record = readOwnerPreviewFeedbackFlight(actor, rootId, boardId, kind, scopeId);
        if (!record || record.invalid) return { complete: false, records };
        const operations = record.request?.operations;
        if (record.request && !Array.isArray(operations)) return { complete: false, records };
        const createdItemIds = (operations || []).filter((operation: any) => operation?.type === 'item.create')
          .map((operation: any) => operation.item?.id);
        if (createdItemIds.some((id: any) => !isSafeId(id))) return { complete: false, records };
        records.push({ rootId, boardId, kind, target: kind === 'reply'
          ? typeof scopeId === 'string' ? { itemId: record.draft?.threadId || scopeId } : scopeId
          : kind === 'reaction' ? scopeId
          : null, createdItemIds });
        continue;
      }

      if (kind === 'edit') {
        if (parts.length < 5 || parts.length > 6) return { complete: false, records };
        const threadId = decodeId(parts[3]);
        const messageId = decodeId(parts[4]);
        if (!threadId || !messageId) return { complete: false, records };
        let target = null;
        if (parts.length === 6) {
          try { target = normalizeOwnerPreviewCommentTarget(JSON.parse(decodeURIComponent(parts[5]))); }
          catch { return { complete: false, records }; }
          if (!target) return { complete: false, records };
        }
        const record = readOwnerPreviewEditFlight(actor, rootId, boardId, threadId, messageId, target);
        if (!record || record.invalid) return { complete: false, records };
        records.push({ rootId, boardId, kind, target: target || { itemId: threadId }, createdItemIds: [] });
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
