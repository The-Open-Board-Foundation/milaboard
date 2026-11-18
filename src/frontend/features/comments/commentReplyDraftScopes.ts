import { validCommentReplyDraftScope } from '../notes/editorDraftRecovery';
import { supportsAttachedComments } from '../../../shared/domain/itemTypes';

type CommentReplyDraftScopeInput = {boardScope:string,rootItemId:string,hostItemId:string,threadId:string,taskId?:string|null,container?:string|null};
type CommentReplyDraftScope = {boardScope:string,rootItemId:string,hostItemId:string,threadId:string,taskId:string|null,container:string|null,scopeKind:'attached'|'standalone'};

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Treat missing live editor state as active so scope changes fail closed. */

export const hasActiveCommentEditor = (state: any) => !isObject(state) || state.activeCommentEditor !== false;


export function createAttachedCommentReplyDraftScope({ boardScope, rootItemId, hostItemId, threadId, taskId = null, container = null }: Partial<CommentReplyDraftScopeInput>|undefined = {}): CommentReplyDraftScope|null {
  
  const scope: CommentReplyDraftScope = { scopeKind: 'attached', boardScope, rootItemId, hostItemId, threadId, taskId, container } as CommentReplyDraftScope;
  return validCommentReplyDraftScope(scope) ? scope : null;
}

export function createStandaloneCommentReplyDraftScope(boardScope: string, threadId: string, { rootItemId = threadId, hostItemId = threadId, container = null }: any = {}): CommentReplyDraftScope|null {
  
  const scope: CommentReplyDraftScope = { scopeKind: 'standalone', boardScope, rootItemId, hostItemId,
    threadId, taskId: null, container };
  return validCommentReplyDraftScope(scope) ? scope : null;
}


export function getAttachedCommentReplyDraftScope({ boardScope, target }: {boardScope?:string,target?:any}|undefined = {}): CommentReplyDraftScope|null {
  if (!isObject(target) || !target.rootItemId || !target.hostItemId || !target.threadId
      || (target.cardId != null
        ? target.cardId !== target.hostItemId || target.rootItemId === target.hostItemId
        : target.rootItemId !== target.hostItemId)) return null;
  return createAttachedCommentReplyDraftScope({ boardScope, rootItemId: target.rootItemId,
    hostItemId: target.hostItemId, threadId: target.threadId, taskId: target.taskId ?? null,
    container: target.cardId != null ? target.rootItemId : null });
}

export const commentReplyDraftScopeKey = (scope: any) => JSON.stringify(scope.scopeKind === 'standalone'
  ? ['standalone', scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]
  : [scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]);

/** Check whether moving comment scopes can change their reply-draft identity. */

export function checkCommentDraftScopeChange(state: any, sourceScopes: CommentReplyDraftScope[]|null|undefined, destinationScopes: CommentReplyDraftScope[]|null|undefined, recovery: any): {safe:boolean,reason:null|'invalid-scope'|'active-editor'|'draft-unavailable'|'unresolved-draft'} {
  if (!Array.isArray(sourceScopes) || !Array.isArray(destinationScopes)
      || [...sourceScopes, ...destinationScopes].some(scope => !validCommentReplyDraftScope(scope))) {
    return { safe: false, reason: 'invalid-scope' };
  }
  if (sourceScopes.length === 0 && destinationScopes.length === 0) return { safe: true, reason: null };

  const sourceKeys = [...new Set<any>(sourceScopes.map(commentReplyDraftScopeKey))].sort();
  const destinationKeys = [...new Set<any>(destinationScopes.map(commentReplyDraftScopeKey))].sort();
  const changesScope = sourceKeys.length !== destinationKeys.length
    || sourceKeys.some((key, index) => key !== destinationKeys[index]);
  if (!changesScope) return { safe: true, reason: null };
  if (hasActiveCommentEditor(state)) return { safe: false, reason: 'active-editor' };
  if (!recovery?.actor || typeof recovery.hasUnresolvedCommentReplyDraft !== 'function') {
    return { safe: false, reason: 'draft-unavailable' };
  }
  try {
    if ([...sourceScopes, ...destinationScopes].some(scope => recovery.hasUnresolvedCommentReplyDraft(scope))) {
      return { safe: false, reason: 'unresolved-draft' };
    }
  } catch {
    return { safe: false, reason: 'draft-unavailable' };
  }
  return { safe: true, reason: null };
}

/** Enumerate reply-draft scopes for one moved item and its known children. */
export function enumerateCommentReplyDraftScopesForItem(item: any, { boardScope, rootItemId = item?.id, container = null, maxScopes = Number.POSITIVE_INFINITY }: any = {}): CommentReplyDraftScope[]|null {
  if (!(maxScopes === Number.POSITIVE_INFINITY || Number.isSafeInteger(maxScopes) && maxScopes >= 0)) return null;
  if (!isObject(item) || typeof item.id !== 'string' || !item.id.trim() || typeof item.type !== 'string'
      || !isObject(item.data) || !rootItemId || container !== null && container !== rootItemId) return null;
  const scopes: any[] = [];
  const appendScope = (scope: any) => {
    if (scopes.length >= maxScopes) return false;
    scopes.push(scope);
    return true;
  };
  const visit = (current: any, currentRootId: any, currentContainer: any, seen: any) => {
    if (!isObject(current) || typeof current.id !== 'string' || !current.id.trim()
        || typeof current.type !== 'string' || !isObject(current.data) || seen.has(current)) return false;
    seen.add(current);
    if (current.type === 'comment') {
      const standalone = createStandaloneCommentReplyDraftScope(boardScope, current.id, {
        rootItemId: currentRootId, hostItemId: current.id, container: currentContainer
      });
      if (!standalone || !appendScope(standalone)) return false;
      return true;
    }
    if (Object.hasOwn(current.data, 'attachedComments')) {
      if (!supportsAttachedComments(current) || !Array.isArray(current.data.attachedComments)) return false;
      for (const thread of current.data.attachedComments) {
        if (!isObject(thread) || thread.type !== 'comment' || typeof thread.id !== 'string'
            || !isObject(thread.data) || thread.taskId !== undefined && thread.taskId !== null
              && (typeof thread.taskId !== 'string' || !thread.taskId.trim())) return false;
        const scope = createAttachedCommentReplyDraftScope({ boardScope, rootItemId: currentRootId,
          hostItemId: current.id, threadId: thread.id, taskId: thread.taskId ?? null, container: currentContainer });
        if (!scope) return false;
        if (!appendScope(scope)) return false;
      }
    }
    if (current.type === 'column') {
      if (current.data.cards !== undefined && !Array.isArray(current.data.cards)) return false;
      for (const card of current.data.cards || []) {
        if (!isObject(card) || card.type === 'column'
            || !visit(card, currentRootId, current.id, seen)) return false;
      }
    }
    return true;
  };

  if (!visit(item, rootItemId, container, new WeakSet())) return null;
  const unique = new Map<any, any>();
  for (const scope of scopes) unique.set(commentReplyDraftScopeKey(scope), scope);
  return [...unique.values()];
}

/** Enumerate reply-draft scopes across a board payload. */
export function enumerateCommentReplyDraftScopes(items: any[], { boardScope, maxScopes = Number.POSITIVE_INFINITY }: any = {}): CommentReplyDraftScope[]|null {
  if (!(maxScopes === Number.POSITIVE_INFINITY || Number.isSafeInteger(maxScopes) && maxScopes >= 0)) return null;
  if (!Array.isArray(items)) return null;
  const scopes: any[] = [];
  const ids = new Set<any>();
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string' || ids.has(item.id)) return null;
    ids.add(item.id);
    const found = enumerateCommentReplyDraftScopesForItem(item, { boardScope, maxScopes: maxScopes - scopes.length });
    if (!found) return null;
    scopes.push(...found);
  }
  const unique = new Map<any, any>();
  for (const scope of scopes) unique.set(commentReplyDraftScopeKey(scope), scope);
  return [...unique.values()];
}
