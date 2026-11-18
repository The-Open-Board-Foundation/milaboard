import { createContext, useContext } from 'react';
import { MAX_COMMENT_MESSAGE_TEXT_BYTES } from '../../../shared/domain/commentContent';
import { getNoteText, validateNoteContent } from '../../../shared/domain/noteContent';

export const EditorDraftRecoveryContext = createContext<any>(null);

export const COMMENT_REPLY_DRAFT_STORAGE_PREFIX = 'milaboard.comment-reply-draft.v1:';
export const COMMENT_REPLY_DRAFT_VERSION = 1;
export const COMMENT_REPLY_DRAFT_MAX_BYTES = 64 * 1024;

const identifier = (value: any) => typeof value === 'string' && value.length > 0 && value.trim() === value
  && value.length <= 512;

export function validCommentReplyDraftScope(scope: any) {
  const baseKeys = ['boardScope', 'rootItemId', 'hostItemId', 'threadId', 'taskId', 'container'];
  const allowedKeys = [...baseKeys, 'scopeKind'];
  const scopeKeys = Object.keys(scope || {});
  return Boolean(scope && typeof scope === 'object'
    && !Array.isArray(scope) && (scopeKeys.length === baseKeys.length || scopeKeys.length === allowedKeys.length)
    && scopeKeys.every(key => allowedKeys.includes(key))
    && (scope.scopeKind === undefined || scope.scopeKind === 'attached' || scope.scopeKind === 'standalone')
    && identifier(scope.boardScope) && identifier(scope.rootItemId)
    && identifier(scope.hostItemId) && identifier(scope.threadId)
    && (scope.taskId === null || identifier(scope.taskId))
    && (scope.container === null || identifier(scope.container)));
}

export function validCommentReplyDraftMessageId(messageId: any) {
  return typeof messageId === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(messageId);
}

export function validCommentReplyDraftOrigin(value: any) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === 3
    && value.kind === 'archive-comment-post'
    && typeof value.archiveId === 'string' && value.archiveId.length > 0 && value.archiveId.length <= 512
    && Number.isSafeInteger(value.generation) && value.generation >= 1);
}

export function validCommentReplyContent(content: any): any {
  if (!content || typeof content !== 'object' || Array.isArray(content) || validateNoteContent(content)) return false;
  if (new TextEncoder().encode(getNoteText({ content })).length > MAX_COMMENT_MESSAGE_TEXT_BYTES) return false;
  try {
    const serialized = JSON.stringify(content);
    if (!serialized || new TextEncoder().encode(serialized).length > COMMENT_REPLY_DRAFT_MAX_BYTES) return false;
  } catch { return false; }
  let count = 0;
  const visit = (value: any, depth: any): any => {
    if (depth > 32 || ++count > 10000) return false;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(child => visit(child, depth + 1));
    if (typeof value !== 'object') return false;
    return Object.entries<any>(value).every(([key, child]) => key.length <= 256 && visit(child, depth + 1));
  };
  return visit(content, 0);
}

export function hasReadableCommentReplyText(content: any) {
  return Boolean(content && typeof content === 'object' && !Array.isArray(content)
    && !validateNoteContent(content) && getNoteText({ content }).trim());
}

export function useEditorDraftRecovery() {
  return useContext(EditorDraftRecoveryContext);
}
