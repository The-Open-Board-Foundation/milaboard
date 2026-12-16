import { validateCommentMessageContent } from '../../../shared/domain/commentContent';
import { normalizeOwnerPreviewCommentTarget, ownerPreviewCommentTargetMatchesOperation } from './ownerPreviewCommentTarget';

export const VERSION = 1;
export const MAX_RECORD_BYTES = 1024 * 1024;
export const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: any, allowed: any) => isObject(value) && Object.keys(value).every(key => allowed.includes(key));
export const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;

const targetKey = (target: any) => {
  const normalized = normalizeOwnerPreviewCommentTarget(target);
  if (!normalized) return '';
  return `:${encodeURIComponent(JSON.stringify(normalized))}`;
};
export const recordKey = (actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) =>
  `milaboard.owner-preview-feedback.v1:${encodeURIComponent(actor)}:${encodeURIComponent(rootId)}:${encodeURIComponent(boardId)}:edit:${encodeURIComponent(threadId)}:${encodeURIComponent(messageId)}${target ? targetKey(target) : ''}`;

export const validContent = (content: any) => !validateCommentMessageContent(content)
  && byteLength(JSON.stringify(content)) <= MAX_RECORD_BYTES;

export const validOwnerPreviewEditDraft = (draft: any, threadId: any, messageId: any) => onlyKeys(draft,
  ['threadId', 'messageId', 'originalContent', 'content', 'baseItemRevision'])
  && draft.threadId === threadId && draft.messageId === messageId
  && validContent(draft.originalContent) && validContent(draft.content)
  && Number.isSafeInteger(draft.baseItemRevision) && draft.baseItemRevision >= 0;

const validEditOperation = (operation: any, threadId: any, messageId: any, target: any) => onlyKeys(operation, ['type', 'itemId', 'cardId', 'threadId', 'taskId', 'messageId', 'expectedItemRevision', 'content'])
  && operation.type === 'comment.edit'
  && ownerPreviewCommentTargetMatchesOperation(target || { itemId: threadId }, operation)
  && operation.messageId === messageId
  && Number.isSafeInteger(operation.expectedItemRevision)
  && operation.expectedItemRevision >= 0
  && validContent(operation.content);

export const validOwnerPreviewEditRequest = (request: any, threadId: any, messageId: any, target: any = null) => onlyKeys(request,
  ['mutationId', 'baseRevision', 'operations'])
  && typeof request.mutationId === 'string' && request.mutationId.length > 0 && request.mutationId.length <= 200
  && Number.isSafeInteger(request.baseRevision) && request.baseRevision >= 0
  && Array.isArray(request.operations) && request.operations.length === 1
  && byteLength(JSON.stringify(request)) <= MAX_RECORD_BYTES
  && validEditOperation(request.operations[0], threadId, messageId, target);

const validEditRecordState = (value: any) => typeof value.timestamp === 'string' && Number.isFinite(Date.parse(value.timestamp))
  && (value.rejected === undefined || value.rejected === true)
  && (value.outcomeUnknown === undefined || value.outcomeUnknown === true)
  && (value.outcomeUnknown !== true || value.request !== null)
  && !(value.rejected === true && value.outcomeUnknown === true)
  && (value.request !== null || value.rejected === undefined);

const matchesEditRecord = (value: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any) =>
  value.version === VERSION && value.actor === actor && value.rootId === rootId && value.boardId === boardId
  && value.threadId === threadId && value.messageId === messageId && value.kind === 'edit';

export const validRecord = (value: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) => onlyKeys(value,
  ['version', 'actor', 'rootId', 'boardId', 'threadId', 'messageId', 'kind', 'request', 'draft', 'timestamp', 'rejected', 'outcomeUnknown', 'target'])
  && matchesEditRecord(value, actor, rootId, boardId, threadId, messageId)
  && (value.request === null || validOwnerPreviewEditRequest(value.request, threadId, messageId, target || { itemId: threadId }))
  && (target ? JSON.stringify(value.target) === JSON.stringify(normalizeOwnerPreviewCommentTarget(target)) : value.target === undefined)
  && validOwnerPreviewEditDraft(value.draft, threadId, messageId)
  && validEditRecordState(value);

const invalidRecord = (raw: any, error: any, value: any, threadId: any, messageId: any) => ({ raw, invalid: true, error,
  draft: validOwnerPreviewEditDraft(value?.draft, threadId, messageId) ? value.draft : null, request: null as any });

export function validEditFlightScope(actor: unknown, ids: string[]) {
  return typeof actor === 'string' && Boolean(actor) && ids.every(id => ID_PATTERN.test(id || ''));
}

export function parseOwnerPreviewEditRaw(raw: any, actor: any, rootId: any, boardId: any, threadId: any, messageId: any, target: any = null) {
  if (!validEditFlightScope(actor, [rootId, boardId, threadId, messageId])) {
    return invalidRecord(raw, 'The saved edit record has an invalid identity.', null, threadId, messageId);
  }
  if (typeof raw !== 'string') {
    return invalidRecord(raw, 'The saved edit record is not text.', null, threadId, messageId);
  }
  let value;
  try { value = JSON.parse(raw); }
  catch { return invalidRecord(raw, 'The saved edit record is not valid JSON.', null, threadId, messageId); }
  if (!validRecord(value, actor, rootId, boardId, threadId, messageId, target)) {
    return invalidRecord(raw, 'The saved edit record does not match this message or its data format.', value, threadId, messageId);
  }
  return { ...value, raw };
}
