import { validCommentReplyDraftScope } from '../../frontend/features/notes/editorDraftRecovery';
import { supportsAttachedComments } from '../../shared/domain/itemTypes';
import type { DraftRecoveryApi } from './commentTypes';

type CommentReplyDraftScopeInput = {boardScope:string,rootItemId:string,hostItemId:string,threadId:string,taskId?:string|null,container?:string|null};
export type CommentReplyDraftScope = {boardScope:string,rootItemId:string,hostItemId:string,threadId:string,taskId:string|null,container:string|null,scopeKind:'attached'|'standalone'};

type UnknownRecord = Record<string, unknown>;

const isObject = (value: unknown): value is UnknownRecord => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Options for scope enumeration. */
interface EnumerateOptions {
  boardScope?: string;
  rootItemId?: string;
  container?: string | null;
  maxScopes?: number;
}

/** Treat missing live editor state as active so scope changes fail closed. */

export const hasActiveCommentEditor = (state: unknown) => !isObject(state) || state.activeCommentEditor !== false;


export function createAttachedCommentReplyDraftScope({ boardScope, rootItemId, hostItemId, threadId, taskId = null, container = null }: Partial<CommentReplyDraftScopeInput>|undefined = {}): CommentReplyDraftScope|null {
  if (typeof boardScope !== 'string' || typeof rootItemId !== 'string'
      || typeof hostItemId !== 'string' || typeof threadId !== 'string') return null;
  const scope: CommentReplyDraftScope = { scopeKind: 'attached', boardScope, rootItemId, hostItemId, threadId, taskId, container };
  return validCommentReplyDraftScope(scope) ? scope : null;
}

export function createStandaloneCommentReplyDraftScope(boardScope: string | undefined, threadId: string, { rootItemId = threadId, hostItemId = threadId, container = null }: { rootItemId?: string; hostItemId?: string; container?: string | null } = {}): CommentReplyDraftScope|null {
  if (typeof boardScope !== 'string') return null;
  const scope: CommentReplyDraftScope = { scopeKind: 'standalone', boardScope, rootItemId, hostItemId,
    threadId, taskId: null, container };
  return validCommentReplyDraftScope(scope) ? scope : null;
}


export function getAttachedCommentReplyDraftScope({ boardScope, target }: {boardScope?:string,target?:unknown}|undefined = {}): CommentReplyDraftScope|null {
  if (!isObject(target) || typeof target.rootItemId !== 'string' || !target.rootItemId || typeof target.hostItemId !== 'string' || !target.hostItemId
      || typeof target.threadId !== 'string' || !target.threadId
      || (target.cardId != null
        ? target.cardId !== target.hostItemId || target.rootItemId === target.hostItemId
        : target.rootItemId !== target.hostItemId)) return null;
  return createAttachedCommentReplyDraftScope({ boardScope, rootItemId: target.rootItemId,
    hostItemId: target.hostItemId, threadId: target.threadId, taskId: typeof target.taskId === 'string' ? target.taskId : null,
    container: target.cardId != null ? target.rootItemId : null });
}

export const commentReplyDraftScopeKey = (scope: Partial<CommentReplyDraftScope>) => JSON.stringify(scope.scopeKind === 'standalone'
  ? ['standalone', scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]
  : [scope.boardScope, scope.rootItemId, scope.hostItemId, scope.threadId, scope.taskId, scope.container]);

/** Check whether moving comment scopes can change their reply-draft identity. */

export function checkCommentDraftScopeChange(state: unknown, sourceScopes: CommentReplyDraftScope[]|null|undefined, destinationScopes: CommentReplyDraftScope[]|null|undefined, recovery: DraftRecoveryApi | null | undefined): {safe:boolean,reason:null|'invalid-scope'|'active-editor'|'draft-unavailable'|'unresolved-draft'} {
  if (!Array.isArray(sourceScopes) || !Array.isArray(destinationScopes)
      || [...sourceScopes, ...destinationScopes].some(scope => !validCommentReplyDraftScope(scope))) {
    return { safe: false, reason: 'invalid-scope' };
  }
  if (sourceScopes.length === 0 && destinationScopes.length === 0) return { safe: true, reason: null };

  const sourceKeys = [...new Set<string>(sourceScopes.map(commentReplyDraftScopeKey))].sort();
  const destinationKeys = [...new Set<string>(destinationScopes.map(commentReplyDraftScopeKey))].sort();
  const changesScope = sourceKeys.length !== destinationKeys.length
    || sourceKeys.some((key, index) => key !== destinationKeys[index]);
  if (!changesScope) return { safe: true, reason: null };
  if (hasActiveCommentEditor(state)) return { safe: false, reason: 'active-editor' };
  if (!recovery?.actor || typeof recovery.hasUnresolvedCommentReplyDraft !== 'function') {
    return { safe: false, reason: 'draft-unavailable' };
  }
  const hasUnresolvedDraft = recovery.hasUnresolvedCommentReplyDraft;
  try {
    if ([...sourceScopes, ...destinationScopes].some(scope => hasUnresolvedDraft.call(recovery, scope))) {
      return { safe: false, reason: 'unresolved-draft' };
    }
  } catch {
    return { safe: false, reason: 'draft-unavailable' };
  }
  return { safe: true, reason: null };
}

/** Enumerate reply-draft scopes for one moved item and its known children. */
const isScopeItem = (current: unknown): current is { id: string; type: string; data: Record<string, unknown> } => (
  isObject(current) && typeof current.id === 'string' && Boolean(current.id.trim())
    && typeof current.type === 'string' && isObject(current.data)
);

const isAttachedScopeThread = (thread: unknown): thread is { id: string; taskId?: string | null } => isObject(thread)
  && thread.type === 'comment' && typeof thread.id === 'string' && isObject(thread.data)
  && (thread.taskId === undefined || thread.taskId === null
    || (typeof thread.taskId === 'string' && Boolean(thread.taskId.trim())));

const isValidMaxScopes = (maxScopes: number) => maxScopes === Number.POSITIVE_INFINITY
  || (Number.isSafeInteger(maxScopes) && maxScopes >= 0);

const isValidScopeRoot = (item: unknown, rootItemId: string | undefined, container: string | null): rootItemId is string => isObject(item)
  && typeof item.id === 'string' && Boolean(item.id.trim()) && typeof item.type === 'string'
  && isObject(item.data) && Boolean(rootItemId) && (container === null || container === rootItemId);

export function enumerateCommentReplyDraftScopesForItem(item: unknown, { boardScope, rootItemId = isObject(item) ? String(item.id) : undefined, container = null, maxScopes = Number.POSITIVE_INFINITY }: EnumerateOptions = {}): CommentReplyDraftScope[]|null {
  if (!isValidMaxScopes(maxScopes)) return null;
  if (!isValidScopeRoot(item, rootItemId, container)) return null;
  const scopes: CommentReplyDraftScope[] = [];
  const appendScope = (scope: CommentReplyDraftScope) => {
    if (scopes.length >= maxScopes) return false;
    scopes.push(scope);
    return true;
  };
  const appendAttachedScopes = (current: { id: string; data: Record<string, unknown> }, currentRootId: string, currentContainer: string | null) => {
    if (Object.hasOwn(current.data, 'attachedComments')) {
      if (!supportsAttachedComments(current) || !Array.isArray(current.data.attachedComments)) return false;
      for (const thread of current.data.attachedComments) {
        if (!isAttachedScopeThread(thread)) return false;
        const scope = createAttachedCommentReplyDraftScope({ boardScope, rootItemId: currentRootId,
          hostItemId: current.id, threadId: thread.id, taskId: thread.taskId ?? null, container: currentContainer });
        if (!scope) return false;
        if (!appendScope(scope)) return false;
      }
    }
    return true;
  };
  const visit = (current: unknown, currentRootId: string, currentContainer: string | null, seen: WeakSet<object>): boolean => {
    if (!isScopeItem(current) || seen.has(current)) return false;
    seen.add(current);
    if (current.type === 'comment') {
      const standalone = createStandaloneCommentReplyDraftScope(boardScope, current.id, {
        rootItemId: currentRootId, hostItemId: current.id, container: currentContainer
      });
      if (!standalone || !appendScope(standalone)) return false;
      return true;
    }
    if (!appendAttachedScopes(current as { id: string; data: Record<string, unknown> }, currentRootId, currentContainer)) return false;
    return current.type !== 'column' || visitColumnCards(current, currentRootId, seen);
  };
  const visitColumnCards = (column: { id: string; data: Record<string, unknown> }, currentRootId: string, seen: WeakSet<object>) => {
    if (column.data.cards !== undefined && !Array.isArray(column.data.cards)) return false;
    for (const card of (column.data.cards as unknown[] | undefined) || []) {
      if (!isObject(card) || card.type === 'column'
          || !visit(card, currentRootId, column.id, seen)) return false;
    }
    return true;
  };

  if (!visit(item, rootItemId, container, new WeakSet())) return null;
  const unique = new Map<string, CommentReplyDraftScope>();
  for (const scope of scopes) unique.set(commentReplyDraftScopeKey(scope), scope);
  return [...unique.values()];
}

/** Enumerate reply-draft scopes across a board payload. */
export function enumerateCommentReplyDraftScopes(items: unknown[], { boardScope, maxScopes = Number.POSITIVE_INFINITY }: EnumerateOptions = {}): CommentReplyDraftScope[]|null {
  if (!isValidMaxScopes(maxScopes)) return null;
  if (!Array.isArray(items)) return null;
  const scopes: CommentReplyDraftScope[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string' || ids.has(item.id)) return null;
    ids.add(item.id);
    const found = enumerateCommentReplyDraftScopesForItem(item, { boardScope, maxScopes: maxScopes - scopes.length });
    if (!found) return null;
    scopes.push(...found);
  }
  const unique = new Map<string, CommentReplyDraftScope>();
  for (const scope of scopes) unique.set(commentReplyDraftScopeKey(scope), scope);
  return [...unique.values()];
}
