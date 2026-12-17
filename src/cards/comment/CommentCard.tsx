import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { CardProps, CommentActions, ItemData } from '../../frontend/tools/cardConfiguration';
import { getInterfaceScale, getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import type { AcceptedReplySnapshot, AttachedTarget, CapturedReplyCopy, CommentData, ObservedReplyDraft, PinGesture, PopupCloseOptions, PreservedReplyCopy, RichContent, SubmittedComment, ThreadMessage, CommentSession, DraftRecoveryApi, ReplyDraft, ReplyDraftOrigin, ReplyDraftRekeySource, SavedReplyDraftState } from './commentTypes';
import { createPortal } from 'react-dom';
import { Pin, X } from 'lucide-react';
import { createId } from '../../shared/id';
import { COMMENT_COLLAPSED_DIMENSIONS, getDefaultItemDimensions, getItemDimensions } from '../../shared/domain/itemGeometry';
import { validateCommentMessageContent } from '../../shared/domain/commentContent';
import { createNoteContent, getNoteText } from '../../shared/domain/noteContent';
import { hasReadableCommentReplyText, useEditorDraftRecovery, validCommentReplyContent, validCommentReplyDraftMessageId, validCommentReplyDraftOrigin } from '../../frontend/features/notes/editorDraftRecovery';
import { getItemAccentColor, getNoteForegroundColor, isItemAccentColor } from '../../shared/domain/itemColor';
import { itemPresentationKey as makeItemPresentationKey, nestedItemPresentationKey } from '../../frontend/features/items/itemPresentationKeys';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import { ResizeGrabber } from '../../frontend/tools/shared';
import { CommentComposer, CommentMessage } from './CommentParts';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import { commentReplyDraftScopeKey, type CommentReplyDraftScope } from './commentReplyDraftScopes';
import { sameCommentReplyContent } from '../../frontend/features/boards/recoveryCommentDraft';
import { OwnerPreviewReplyControl, OwnerPreviewEditControl } from '../../frontend/features/public-sharing/OwnerPreviewControls';
import { ownerPreviewCommentTargetKey } from '../../frontend/features/public-sharing/ownerPreviewCommentTarget';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
const EMPTY_ACTIONS: Partial<CommentActions> = Object.freeze({});
const EMPTY_MESSAGES: ThreadMessage[] = [];

export function AttachedCommentPinVisual({ count, accent }: { count: number; accent?: string | null }) {
  const fill = accent || 'var(--mila-accent)';
  const stroke = accent || 'var(--mila-white)';
  const countColor = accent ? (getNoteForegroundColor(accent) || '#ffffff') : '#ffffff';
  return (
    <span className="relative block h-full w-full" aria-hidden="true">
      <svg viewBox="0 0 30 35" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"
        style={{ filter: 'drop-shadow(0 1px 2px color-mix(in srgb, var(--mila-black) 25%, transparent))' }}>
        <path d="M15 2.5C8.2 2.5 3.5 7.7 3.5 14.1c0 6.8 7.1 15.1 11.5 18.4 4.4-3.3 11.5-11.6 11.5-18.4C26.5 7.7 21.8 2.5 15 2.5Z"
          fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <span className="absolute left-0 top-0 flex w-full items-center justify-center font-semibold leading-none"
        style={{ height: 'calc(100% - 5px)', color: countColor, fontSize: count > 99 ? '8px' : '11px', fontWeight: 600 }}>
        {count > 99 ? '99+' : count}
      </span>
    </span>
  );
}

function commentCommandTarget(itemId: string, columnId: string | null | undefined, target: AttachedTarget | null) {
  return {
    itemId: target?.rootItemId || columnId || itemId,
    ...(target?.cardId ? { cardId: target.cardId } : columnId ? { cardId: itemId } : {}),
    ...(target ? { threadId: itemId } : {})
  };
}

function isReplyPost(session: CommentSession) {
  return session.kind === 'post' || session.kind === 'initial';
}

function matchesAcceptedSnapshot(snapshot: AcceptedReplySnapshot | undefined, stored: ReplyDraft, confirmed: ThreadMessage) {
  return snapshot?.raw === stored.storageRaw && JSON.stringify(snapshot?.content) === JSON.stringify(stored.content)
    && JSON.stringify(confirmed.content) === JSON.stringify(stored.content);
}

function resumeSavedReply(stored: Extract<ReplyDraft, { messageId: string }>, content: RichContent): CommentSession {
  return {
    kind: 'post', sessionToken: createId(), messageId: stored.messageId, content,
    ...(validCommentReplyDraftOrigin(stored.recoverySource) ? { recoverySource: stored.recoverySource } : {})
  };
}

function makeReplySession(session: CommentSession | null, draft: CommentSession | null): CommentSession {
  if (session && session.kind !== 'edit') return { ...session, kind: 'post' };
  return draft || { kind: 'post', sessionToken: createId(), messageId: createId(), content: createNoteContent() };
}

function emptyReplyLabel(isEmpty: boolean) {
  return isEmpty ? 'Add a comment' : 'Reply';
}

function getReplyActionLabel(session: CommentSession | null, status: SavedReplyDraftState, isEmpty: boolean, reviewChanged: boolean) {
  if (session) return 'Continue draft';
  switch (status) {
    case 'accepted': return isEmpty ? 'Sent comment pending cleanup' : 'Sent reply pending cleanup';
    case 'invalid': return isEmpty ? 'Saved comment needs attention' : 'Saved reply needs attention';
    case 'conflict': return isEmpty ? 'Recover tab comment copy' : 'Recover tab reply copy';
    case 'unavailable': return isEmpty ? 'Comment storage unavailable' : 'Reply storage unavailable';
    case 'changed': return reviewChanged ? 'Review saved reply' : 'Continue saved draft';
    case 'empty': return 'Continue empty draft';
    case 'volatile': return 'Continue tab draft';
    case false: return emptyReplyLabel(isEmpty);
    default: return 'Continue saved draft';
  }
}

function isSubmissionForScope<T extends { scopeKey: string }>(submission: T | null, scope: string): submission is T {
  return submission?.scopeKey === scope;
}

function replyDraftOrigin(scopeIdentity: string, scope: CommentReplyDraftScope, recovery: DraftRecoveryApi): ReplyDraftOrigin {
  return {
    scopeIdentity, scope, actor: recovery?.actor || null,
    listDrafts: recovery?.listCommentReplyDrafts,
    listAllDrafts: recovery?.listAllCommentReplyDrafts,
    preserveCopy: recovery?.preserveCommentReplyDraftCopy,
    updateCopy: recovery?.updateCommentReplyDraftCopy,
    clearCopy: recovery?.clearCommentReplyDraftCopy
  };
}

function getActiveRecoveryScopeKey(actor: string | null | undefined, scope: CommentReplyDraftScope) {
  return actor && scope ? JSON.stringify([actor, commentReplyDraftScopeKey(scope)]) : null;
}

function readScopedCommentState<T extends { scopeKey: string; session: CommentSession | null; submitted: SubmittedComment | null; error: string }>(state: T, scopeIdentity: string) {
  if (state.scopeKey !== scopeIdentity) return { session: null, submitted: null, error: '' };
  return { session: state.session ?? null, submitted: state.submitted ?? null, error: state.error ?? '' };
}

function replySessionMatches(session: CommentSession | null, message: SubmittedComment) {
  return session?.messageId === message.messageId && session?.sessionToken === message.sessionToken;
}

function isEmptyReplyDocument(content: RichContent) {
  return validCommentReplyContent(content) && content.type === 'doc' && content.content?.length === 1
    && content.content[0].type === 'paragraph' && !content.content[0].content?.length;
}

function shouldPreserveReplyOnOutsidePress(target: Element | null, attachedMode: boolean) {
  return attachedMode && Boolean(target?.closest('[data-attached-comment-thread-cluster], [data-attached-comment-thread-cluster-dialog], [data-attached-comment-placement], [data-attached-comment-request]'));
}

function isPopupMentionTarget(popup: HTMLElement | null, target: Element | null) {
  const listbox = target?.closest('[data-note-mention-listbox]');
  const id = popup?.querySelector('.note-rich-editor[aria-controls]')?.getAttribute('aria-controls');
  return Boolean(listbox && id && listbox.id === id);
}

function getCommentTransform(ctx: CardProps['ctx'], attachedInterfaceScale: number) {
  const attachedCanvasScale = ctx.transform && Number.isFinite(ctx.transform.scale) && ctx.transform.scale > 0 ? ctx.transform.scale : attachedInterfaceScale;
  const attachedTransformX = ctx.transform && Number.isFinite(ctx.transform.x) ? ctx.transform.x : 0;
  const attachedTransformY = ctx.transform && Number.isFinite(ctx.transform.y) ? ctx.transform.y : 0;
  return { attachedCanvasScale, attachedTransformX, attachedTransformY };
}

function getAttachedPinStyle(ctx: CardProps['ctx'], attachedMode: boolean, attachedInterfaceScale: number, attachedCanvasScale: number) {
  const attachedVisualZoom = attachedInterfaceScale / attachedCanvasScale;
  const attachedPhysicalPin = attachedInterfaceScale <= 0.85
    ? { width: 19, height: 23, left: -10 }
    : attachedInterfaceScale <= 0.95
      ? { width: 20, height: 23, left: -11 }
      : { width: 24, height: 29, left: -12 };

  const style: import('react').CSSProperties | undefined = attachedMode ? {
    position: 'absolute',
    left: ctx.attachedPlacementMode ? '0px' : `${attachedPhysicalPin.left / attachedCanvasScale}px`,
    top: ctx.attachedPlacementMode ? `${2 / attachedInterfaceScale}px` : `${(2 - attachedPhysicalPin.height) / attachedCanvasScale}px`,
    width: `${attachedPhysicalPin.width / attachedInterfaceScale}px`,
    height: `${attachedPhysicalPin.height / attachedInterfaceScale}px`,
    transform: `scale(${attachedVisualZoom})`,
    transformOrigin: 'top left'
  } : undefined;
  return style;
}

function expectedDraftRaw(observed: ObservedReplyDraft | null, scopeIdentity: string, messageId: string) {
  return observed?.scopeIdentity === scopeIdentity && observed.messageId === messageId ? observed.raw : undefined;
}

function readRelatedReplyDraft(recovery: DraftRecoveryApi, scope: CommentReplyDraftScope, messageId: string) {
  return recovery.listCommentReplyDrafts?.(scope)
    .find(draft => draft.messageId === messageId || draft.invalid || draft.accepted || draft.unavailable);
}

function isReadableStoredDraft(stored: ReplyDraft | undefined): stored is Extract<ReplyDraft, { messageId: string }> {
  return Boolean(stored && !stored.invalid && !stored.unavailable && !stored.accepted);
}

function isDifferentReply(stored: ReplyDraft, messageId: string, content: RichContent) {
  return stored.messageId !== messageId || JSON.stringify(stored.content) !== JSON.stringify(content);
}

function recoveryDraftStatus(stored: ReplyDraft, content = stored.content): SavedReplyDraftState {
  if (stored.invalid) return 'invalid';
  if (stored.conflict) return 'conflict';
  if (!hasReadableCommentReplyText(content)) return 'empty';
  return stored.volatile ? 'volatile' : 'available';
}

function matchesReplyOrigin(origin: ReplyDraftOrigin | null, scope: string, actor: string | null | undefined) {
  return origin?.scopeIdentity === scope && origin.actor === actor;
}

function getDiscardReplySession(session: CommentSession | null, originMatches: boolean, draft: CommentSession | null) {
  return session?.kind === 'edit' ? (originMatches ? draft : null) : session;
}

function matchesDiscardDraft(stored: ReplyDraft | undefined, observed: ObservedReplyDraft | null, session: CommentSession | null, scopeIdentity: string) {
  const expectedMessageId = stored?.invalid ? null : stored?.messageId;
  const sessionMatches = matchesDiscardSession(session, stored);
  return !stored?.foreignActor && observed && observed.scopeIdentity === scopeIdentity
    && observed.messageId === expectedMessageId && observed.raw === stored?.storageRaw
    && sessionMatches;
}

function matchesDiscardSession(session: CommentSession | null, stored: ReplyDraft | undefined) {
  return !session || (session.kind !== 'edit' && session.messageId === stored?.messageId
    && JSON.stringify(session.content) === JSON.stringify(stored?.content));
}

function keepChangedReplyOpen(status: SavedReplyDraftState, draft: CommentSession | null, origin: ReplyDraftOrigin | null, scope: string, actor: string | null | undefined) {
  return status === 'changed' && draft && draft.kind !== 'edit' && matchesReplyOrigin(origin, scope, actor);
}

function sameDraftSession(current: CommentSession | null, next: CommentSession | null) {
  return current?.sessionToken === next?.sessionToken && current?.messageId === next?.messageId
    && JSON.stringify(current?.content) === JSON.stringify(next?.content);
}

export default function CommentCard({ item, ctx }: CardProps) {
  const { isSelected, isEditing, onResizeStart, isColumnCard, isUnsorted, readOnly } = ctx;
  const setEditing = getSetEditing(ctx);
  const updateItemData = getUpdateItemData(ctx);
  const attachedTarget: AttachedTarget | null = ctx.attachedCommentTarget || null;
  const attachedCommentFocusTarget = ctx.attachedCommentFocusTarget;
  const attachedMode = Boolean(attachedTarget);
  const [attachedIsEditing, setAttachedIsEditing] = useState(false);
  const threadIsEditing = attachedMode ? attachedIsEditing : isEditing;
  const setThreadEditing = attachedMode ? setAttachedIsEditing : setEditing;
  const actions: Partial<CommentActions> = ctx.commentActions || EMPTY_ACTIONS;
  const editorDraftRecovery: DraftRecoveryApi = useEditorDraftRecovery();
  const noteEditing = useNoteEditing();
  const commentData: CommentData = item.data;
  const messages = Array.isArray(commentData.messages) ? commentData.messages : EMPTY_MESSAGES;
  const canWrite = !readOnly && actions.canWrite === true;
  const getPreviewCommentControls = () => {
    const previewCommentLocator = attachedTarget
      ? { itemId: attachedTarget.rootItemId, ...(attachedTarget.cardId ? { cardId: attachedTarget.cardId } : {}),
        threadId: item.id, ...(attachedTarget.taskId ? { taskId: attachedTarget.taskId } : {}) }
      : ctx.columnId ? { itemId: ctx.columnId, cardId: item.id } : { itemId: item.id };
    const previewCommentTarget = {
      locator: previewCommentLocator,
      expectedItemRevision: attachedTarget
        ? (Number.isSafeInteger(ctx.ownerPreviewTargetRevision) ? ctx.ownerPreviewTargetRevision : undefined)
        : ctx.columnId ? ctx.ownerPreviewParentRevision : item.revision
    };
    const previewCommentTargetKey = ownerPreviewCommentTargetKey(previewCommentLocator);
    const canOwnerPreviewReply = Boolean(ctx.ownerPreviewReply?.actorId && item.type === 'comment'
      && messages.length > 0);
    const canOwnerPreviewEdit = Boolean(ctx.ownerPreviewEdit?.actorId && item.type === 'comment'
      && messages.length > 0);
    return { previewCommentTarget, previewCommentTargetKey, canOwnerPreviewReply, canOwnerPreviewEdit };
  };
  const { previewCommentTarget, previewCommentTargetKey, canOwnerPreviewReply, canOwnerPreviewEdit } = getPreviewCommentControls();
  const isCommentRecoveryScopeComposing = noteEditing.isCommentRecoveryScopeComposing;
  const scopeKey = String(actions.scopeKey || '');
  const itemActions = useOptionalItemPresentationActions();
  const registerCommentRecoverySession = noteEditing.registerCommentRecoverySession;
  const getPresentationKey = () => {
    return ctx.itemPresentationKey || (attachedMode
      ? `attached-comment:${scopeKey}:${attachedTarget?.rootItemId}:${attachedTarget?.hostItemId}:${item.id}`
      : ctx.columnId
      ? nestedItemPresentationKey(ctx.itemPresentationScope || scopeKey, ctx.columnId, item.id)
      : makeItemPresentationKey(ctx.itemPresentationScope || scopeKey, item.id));
  };
  const getScopeIdentity = () => JSON.stringify([editorDraftRecovery?.actor || null, scopeKey, item.id, ctx.columnId || null,
    attachedTarget?.rootItemId || null, attachedTarget?.cardId || null, attachedTarget?.hostItemId || null, attachedTarget?.taskId || null]);
  const presentationKey = getPresentationKey();
  const scopeIdentity = getScopeIdentity();
  const commentReplyDraftScope = useMemo((): CommentReplyDraftScope => attachedTarget ? ({
    scopeKind: 'attached',
    boardScope: scopeKey,
    rootItemId: attachedTarget.rootItemId,
    hostItemId: attachedTarget.hostItemId ?? '',
    threadId: item.id,
    taskId: attachedTarget.taskId || null,
    container: attachedTarget.cardId ? attachedTarget.rootItemId : null
  }) : ({
    scopeKind: 'standalone',
    boardScope: scopeKey,
    rootItemId: ctx.columnId || item.id,
    hostItemId: item.id,
    threadId: item.id,
    taskId: null,
    container: ctx.columnId || null
  }), [attachedTarget, ctx.columnId, item.id, scopeKey]);
  const recoveryActor = editorDraftRecovery?.actor;
  const activeRecoveryScopeKey = getActiveRecoveryScopeKey(recoveryActor, commentReplyDraftScope);
  const [savedReplyDraft, setSavedReplyDraftState] = useState<SavedReplyDraftState>(false);
  const savedReplyDraftRef = useRef(false);
  const replyDraftStorageRef = useRef<ObservedReplyDraft | null>(null);
  const preservedTabReplyCopyRef = useRef<PreservedReplyCopy | null>(null);
  const replyDraftRekeySourceRef = useRef<ReplyDraftRekeySource | null>(null);
  const replyDraftOriginRef = useRef<ReplyDraftOrigin | null>(replyDraftOrigin(scopeIdentity, commentReplyDraftScope, editorDraftRecovery));
  const setSavedReplyDraft = useCallback((value: SavedReplyDraftState) => {
    savedReplyDraftRef.current = Boolean(value);
    setSavedReplyDraftState(value);
  }, []);
  const preserveReplyForOrigin = useCallback((origin: ReplyDraftOrigin, draft: Pick<CommentSession, 'content' | 'messageId'> | null | undefined) => {
    if (!draft) return false;
    const content = draft.content;
    if (isEmptyReplyDocument(content)) return true;
    if (!origin?.actor || !origin.scope || !validCommentReplyContent(draft.content)
        || !validCommentReplyDraftMessageId(draft.messageId) || !origin.preserveCopy) return false;
    const actor = origin.actor;
    const current = preservedTabReplyCopyRef.current;
    const updatePreservedCopy = () => {
      if (current && current.scopeIdentity === origin.scopeIdentity && current.actor === actor && current.messageId === draft.messageId
          && origin.updateCopy) {
        const updated = origin.updateCopy(origin.scope,
          current.copyId, draft.content, draft.messageId, current.raw);
        if (updated) {
          preservedTabReplyCopyRef.current = { ...updated, scopeIdentity: origin.scopeIdentity, actor };
          return true;
        }
      }
      return false;
    };
    const matchesExistingDraft = () => {
      if (actor === editorDraftRecovery.actor) {
        const existing = origin.listDrafts?.(origin.scope)?.[0];
        if (existing && !existing.invalid && !existing.unavailable && existing.messageId === draft.messageId
            && JSON.stringify(existing.content) === JSON.stringify(draft.content)) return true;
      }
      return false;
    };
    const restoreExistingTabCopy = () => {
      const existingCopy = origin.listAllDrafts?.().records?.find((entry: ReplyDraft) => entry.preservedCopy === true
        && entry.actor === actor && commentReplyDraftScopeKey(entry) === commentReplyDraftScopeKey(origin.scope)
        && entry.messageId === draft.messageId && JSON.stringify(entry.content) === JSON.stringify(draft.content));
      if (existingCopy && typeof existingCopy.copyId === 'string' && typeof existingCopy.storageRaw === 'string'
          && typeof existingCopy.messageId === 'string') {
        preservedTabReplyCopyRef.current = { copyId: existingCopy.copyId, raw: existingCopy.storageRaw,
          messageId: existingCopy.messageId, scopeIdentity: origin.scopeIdentity, actor };
        return true;
      }
      return false;
    };
    if (updatePreservedCopy() || matchesExistingDraft() || restoreExistingTabCopy()) return true;
    const copy = origin.preserveCopy(origin.scope, draft.content, draft.messageId);
    if (!copy) return false;
    preservedTabReplyCopyRef.current = { ...copy, scopeIdentity: origin.scopeIdentity, actor };
    return true;
  }, [editorDraftRecovery]);
  const preserveTabReplyCopy = useCallback((content: RichContent, messageId: string) => {
    const origin = replyDraftOriginRef.current;
    if (!origin || origin.scopeIdentity !== scopeIdentity || origin.actor !== recoveryActor) return false;
    return preserveReplyForOrigin(origin, { content, messageId });
  }, [recoveryActor, preserveReplyForOrigin, scopeIdentity]);
  const reconcileAcceptedReplyCopy = useCallback((expectedScope: string, messageId: string, content: RichContent, captured: CapturedReplyCopy | null = null) => {
    const origin = captured ? captured.origin : replyDraftOriginRef.current;
    const copy = captured ? captured.copy : preservedTabReplyCopyRef.current;
    if (!origin || origin.scopeIdentity !== expectedScope || !copy
        || copy.scopeIdentity !== expectedScope || copy.actor !== origin.actor || copy.messageId !== messageId
        || !origin.clearCopy) return false;
    const cleared = origin.clearCopy(origin.scope, copy.copyId, messageId, copy.raw, content);
    if (cleared && preservedTabReplyCopyRef.current?.copyId === copy.copyId) preservedTabReplyCopyRef.current = null;
    return cleared;
  }, []);
  const [scopeState, setScopeState] = useState(() => ({ scopeKey: scopeIdentity, session: null as CommentSession | null, error: '', submitted: null as SubmittedComment | null }));
  
  const initialComposerState: {scopeKey: string, sessionToken: string | null, visible: boolean} = { scopeKey: scopeIdentity, sessionToken: null, visible: false };
  const [composerState, setComposerState] = useState(initialComposerState);
  const [isPopupOpen, setPopupOpen] = useState(false);
  const [isSending, setSending] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const closePopupRef = useRef<((restoreFocus?: boolean, options?: PopupCloseOptions) => unknown) | null>(null);
  const pinGestureRef = useRef<PinGesture | null>(null);
  const pinCleanupRef = useRef<(() => void) | null>(null);
  const suppressPinClickUntilRef = useRef(0);
  const callbacksRef = useRef<{ setCollapsed: (value: boolean) => void; setAccent: (value: unknown) => void } | null>(null);
  const editingRef = useRef({ isEditing: threadIsEditing, setEditing: setThreadEditing });
  const replyDraftRef = useRef<CommentSession | null>(null);
  const submitInFlightRef = useRef<{ scopeKey: string; messageId?: string; promise: Promise<boolean> } | null>(null);
  const acceptedSubmissionsRef = useRef<string[]>([]);
  const acceptedReplyDraftSnapshotsRef = useRef(new Map<string, AcceptedReplySnapshot>());
  const activeComposerTokenRef = useRef<string | null>(null);
  const handledAttachedRequestRef = useRef(null);
  const processingAttachedRequestRef = useRef(null);
  const scopeIdentityRef = useRef(scopeIdentity);
  const replyRecoverySessionTokenRef = useRef({});
  const attachedCommentsHiddenRef = useRef(ctx.attachedCommentsHidden === true);
  useLayoutEffect(() => { editingRef.current = { isEditing: threadIsEditing, setEditing: setThreadEditing }; }, [threadIsEditing, setThreadEditing]);
  const latestScopeRef = useRef(scopeIdentity);
  latestScopeRef.current = scopeIdentity;
  const latestCanWriteRef = useRef(canWrite);
  latestCanWriteRef.current = canWrite;
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pinCleanupRef.current?.();
    };
  }, []);

  const handlePinPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    pinCleanupRef.current?.();
    const gesture = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    pinGestureRef.current = gesture;
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId === gesture.pointerId && Math.hypot(moveEvent.clientX - gesture.x, moveEvent.clientY - gesture.y) > 4) gesture.moved = true;
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      if (pinCleanupRef.current === cleanup) pinCleanupRef.current = null;
    };
    const finish = (finalEvent: PointerEvent) => {
      if (finalEvent.pointerId !== gesture.pointerId) return;
      if (Math.hypot(finalEvent.clientX - gesture.x, finalEvent.clientY - gesture.y) > 4) gesture.moved = true;
      if (gesture.moved) suppressPinClickUntilRef.current = Date.now() + 350;
      pinGestureRef.current = null;
      cleanup();
    };
    pinCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
  };

  const { session, submitted, error } = readScopedCommentState(scopeState, scopeIdentity);
  const getRecoverySessionScope = () => {
    const scopeTransitionHasReply = scopeState.scopeKey !== scopeIdentity
      && ((scopeState.session && scopeState.session.kind !== 'edit') || replyDraftRef.current);
    const replyRecoverySessionActive = Boolean(
      (session && session.kind !== 'edit')
      || (session?.kind === 'edit' && replyDraftRef.current)
      || scopeTransitionHasReply
    );
    const replyRecoverySessionScopeKey = scopeTransitionHasReply ? null : activeRecoveryScopeKey;
    const replyRecoveryBoardScope = scopeTransitionHasReply
      ? replyDraftOriginRef.current?.scope?.boardScope || null : scopeKey;
    return { replyRecoverySessionActive, replyRecoverySessionScopeKey, replyRecoveryBoardScope };
  };
  const { replyRecoverySessionActive, replyRecoverySessionScopeKey, replyRecoveryBoardScope } = getRecoverySessionScope();
  const guardReplyScopeExit = useCallback(() => {
    const draft = replyDraftRef.current;
    if (!draft || draft.kind === 'edit') return true;
    const origin = replyDraftOriginRef.current;
    if (!origin || !origin.scope || !origin.actor) return false;
    return preserveReplyForOrigin(origin, draft);
  }, [preserveReplyForOrigin]);
  useLayoutEffect(() => {
    if (!replyRecoverySessionActive) return undefined;
    return registerCommentRecoverySession(
      replyRecoverySessionScopeKey,
      replyRecoverySessionTokenRef.current,
      { canWrite, boardScope: replyRecoveryBoardScope, onScopeExitGuard: guardReplyScopeExit }
    );
  }, [canWrite, guardReplyScopeExit, registerCommentRecoverySession, replyRecoveryBoardScope, replyRecoverySessionActive, replyRecoverySessionScopeKey]);
  const isComposerVisible = () => composerState.scopeKey === scopeIdentity
    && composerState.visible
    && composerState.sessionToken === session?.sessionToken;
  const composerVisible = isComposerVisible();
  const setComposerVisible = useCallback((visible: boolean, sessionToken: string | null = null) => {
    if (visible) {
      if (!sessionToken) return false;
      activeComposerTokenRef.current = sessionToken;
      setComposerState({ scopeKey: scopeIdentity, sessionToken, visible: true });
      return true;
    }
    if (sessionToken && activeComposerTokenRef.current !== sessionToken) return false;
    if (!sessionToken || activeComposerTokenRef.current === sessionToken) activeComposerTokenRef.current = null;
    setComposerState(current => {
      if (sessionToken && current.scopeKey === scopeIdentity && current.sessionToken !== sessionToken) return current;
      return { scopeKey: scopeIdentity, sessionToken: null, visible: false };
    });
    return true;
  }, [scopeIdentity]);
  useEffect(() => {
    const hidden = ctx.attachedCommentsHidden === true;
    const wasHidden = attachedCommentsHiddenRef.current;
    attachedCommentsHiddenRef.current = hidden;
    if (wasHidden && !hidden && attachedMode && canWrite && session?.kind !== 'edit'
        && session && replyDraftRef.current?.sessionToken === session.sessionToken) {
      setComposerVisible(true, session.sessionToken);
    }
  }, [attachedMode, canWrite, ctx.attachedCommentsHidden, session, setComposerVisible]);
  const finishEditingForSession = useCallback((sessionToken: string | null) => {
    if (!sessionToken || activeComposerTokenRef.current !== sessionToken) return false;
    if (!setComposerVisible(false, sessionToken)) return false;
    editingRef.current.setEditing?.(false);
    return true;
  }, [setComposerVisible]);
  const getCommentLayout = () => {
    const collapsed = attachedMode || (!isColumnCard && item.data?.collapsed === true);
    const attachedInterfaceScale = getInterfaceScale(ctx);
    const { attachedCanvasScale, attachedTransformX, attachedTransformY } = getCommentTransform(ctx, attachedInterfaceScale);
    const attachedVisualStyle = getAttachedPinStyle(ctx, attachedMode, attachedInterfaceScale, attachedCanvasScale);
    const accent = getItemAccentColor(item.data?.color);
    const dimensionsItem = (isColumnCard || collapsed) && item.data?.collapsed === true
      ? { ...item, data: { ...item.data, collapsed: false } }
      : item;
    const dimensions = getItemDimensions(dimensionsItem);
    const pending = isSending || actions.hasPending === true;
    return { collapsed, attachedInterfaceScale, attachedVisualStyle, attachedCanvasScale, attachedTransformX, attachedTransformY, accent, dimensions, pending };
  };
  const { collapsed, attachedInterfaceScale, attachedVisualStyle, attachedCanvasScale, attachedTransformX, attachedTransformY, accent, dimensions, pending } = getCommentLayout();
  const latestPendingRef = useRef(pending);
  latestPendingRef.current = pending;

  const setSession = useCallback((next: CommentSession | null | ((current: CommentSession | null) => CommentSession | null)) => {
    const rememberReplyOrigin = (nextSession: CommentSession | null) => {
      if (nextSession && nextSession.kind !== 'edit') {
        replyDraftRef.current = nextSession;
        replyDraftOriginRef.current = replyDraftOrigin(scopeIdentity, commentReplyDraftScope, editorDraftRecovery);
      } else if (!nextSession) {
        replyDraftRef.current = null;
        replyDraftOriginRef.current = null;
      }
    };
    const updateStoredReplyState = (stored: ReplyDraft | undefined, draft: CommentSession, upserted: boolean) => {
      const divergentStored = upserted !== true && isReadableStoredDraft(stored)
        && isDifferentReply(stored, draft.messageId, draft.content);
      if (divergentStored) {
        replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
        preserveTabReplyCopy(draft.content, draft.messageId);
        setSavedReplyDraft('changed');
      } else if (stored?.invalid) setSavedReplyDraft('invalid');
      else if (stored?.unavailable) {
        if (replyDraftStorageRef.current?.scopeIdentity !== scopeIdentity) replyDraftStorageRef.current = null;
        setSavedReplyDraft('unavailable');
      }
      else if (stored?.accepted) {
        replyDraftStorageRef.current = null;
        setSavedReplyDraft('accepted');
      } else if (stored) {
        replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
        setSavedReplyDraft(recoveryDraftStatus(stored));
      }
    };
    const persistReply = (nextSession: CommentSession | null) => {
      if (!canWrite || actions.isCurrent?.() !== true || nextSession?.kind === 'edit' || !nextSession
        || !(getNoteText({ content: nextSession.content }).trim() || savedReplyDraftRef.current)
        || !commentReplyDraftScope || !editorDraftRecovery?.upsertCommentReplyDraft) return;
      if (savedReplyDraft === 'changed') {
        preserveTabReplyCopy(nextSession.content, nextSession.messageId);
      } else {
        const expectedRaw = expectedDraftRaw(replyDraftStorageRef.current, scopeIdentity, nextSession.messageId);
        const upserted = editorDraftRecovery.upsertCommentReplyDraft(commentReplyDraftScope, nextSession.content, nextSession.messageId, expectedRaw);
        const stored = readRelatedReplyDraft(editorDraftRecovery, commentReplyDraftScope, nextSession.messageId);
        updateStoredReplyState(stored, nextSession, upserted);
      }
    };
    const nextSession = typeof next === 'function' ? next(session) : next;
    rememberReplyOrigin(nextSession);
    persistReply(nextSession);
    if (nextSession?.sessionToken) setComposerVisible(true, nextSession.sessionToken);
    setScopeState(current => ({
      scopeKey: scopeIdentity,
      session: nextSession,
      error: '',
      submitted: current.scopeKey === scopeIdentity && sameDraftSession(current.session, nextSession) ? current.submitted : null
    }));
  }, [actions, canWrite, commentReplyDraftScope, editorDraftRecovery, preserveTabReplyCopy, savedReplyDraft, scopeIdentity, session, setComposerVisible, setSavedReplyDraft]);

  useEffect(() => {
    const canReadStoredDraft = () => canWrite && actions.isCurrent?.() === true;
    if (!canReadStoredDraft() || !commentReplyDraftScope || !editorDraftRecovery?.listCommentReplyDrafts) {
      replyDraftStorageRef.current = null;
      setSavedReplyDraft(false);
      return;
    }
    const checkConfirmedDraft = (stored: ReplyDraft) => {
      const confirmedId = stored.messageId;
      const confirmedMessage = messages.find((message: ThreadMessage) => message.id === confirmedId);
      if (confirmedMessage && typeof confirmedId === 'string') {
        const acceptedSnapshot = acceptedReplyDraftSnapshotsRef.current.get(confirmedId);
        if (acceptedSnapshot && acceptedSnapshot.raw === stored.storageRaw
            && JSON.stringify(acceptedSnapshot.content) === JSON.stringify(stored.content)
            && JSON.stringify(confirmedMessage.content) === JSON.stringify(stored.content)) {
          const cleared = editorDraftRecovery.clearCommentReplyDraft?.(commentReplyDraftScope, stored.storageRaw,
            { acceptedMessageId: confirmedId, acceptedContent: stored.content });
          if (cleared) {
            acceptedReplyDraftSnapshotsRef.current.delete(confirmedId);
            replyDraftStorageRef.current = null;
            setSavedReplyDraft(false);
          } else {
            replyDraftStorageRef.current = { scopeIdentity, messageId: confirmedId, raw: stored.storageRaw };
            setSavedReplyDraft('changed');
          }
        } else {
          replyDraftStorageRef.current = { scopeIdentity, messageId: confirmedId, raw: stored.storageRaw };
          setSavedReplyDraft('changed');
          setScopeState(current => current.scopeKey === scopeIdentity
            ? { ...current, error: 'A saved reply uses an ID that is already on the thread. Its saved version was kept. Resume it to send as a new reply.' }
            : current);
        }
        return true;
      }
      return false;
    };
    const preserveDivergentDraft = (stored: ReplyDraft, activeDraft: CommentSession | null) => {
      if (activeDraft && activeDraft.kind !== 'edit' && isReadableStoredDraft(stored)
          && isDifferentReply(stored, activeDraft.messageId, activeDraft.content)) {
        replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
        preserveTabReplyCopy(activeDraft.content, activeDraft.messageId);
        setSavedReplyDraft('changed');
        setScopeState(current => current.scopeKey === scopeIdentity
          ? { ...current, error: 'This reply changed while another version was open. It was not sent. Download or resolve the open copy before leaving.' }
          : current);
        return true;
      }
      return false;
    };
    const handleStorageState = (stored: ReplyDraft) => {
      if (stored.unavailable) {
        if (replyDraftStorageRef.current?.scopeIdentity !== scopeIdentity) replyDraftStorageRef.current = null;
        setSavedReplyDraft('unavailable');
        return true;
      }
      if (stored.accepted) {
        replyDraftStorageRef.current = null;
        setSavedReplyDraft('accepted');
        return true;
      }
      return false;
    };
    const observeMissingDraft = () => {
      replyDraftStorageRef.current = { scopeIdentity, messageId: null, raw: null };
      setSavedReplyDraft(false);
    };
    const activeReply = session?.kind === 'edit' ? replyDraftRef.current : session;
    const activeOrigin = replyDraftOriginRef.current;
    if (keepChangedReplyOpen(savedReplyDraft, activeReply, activeOrigin, scopeIdentity, editorDraftRecovery.actor)) return;
    const stored = editorDraftRecovery.listCommentReplyDrafts(commentReplyDraftScope)[0];
    if (!stored || handleStorageState(stored)) {
      if (!stored) observeMissingDraft();
      return;
    }
    if (preserveDivergentDraft(stored, activeReply)) return;
    if (checkConfirmedDraft(stored)) return;
    if (stored.invalid) replyDraftStorageRef.current = { scopeIdentity, messageId: null, raw: stored.storageRaw };
    else replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
    setSavedReplyDraft(recoveryDraftStatus(stored));
  }, [actions, canWrite, commentReplyDraftScope, editorDraftRecovery, isPopupOpen, messages, preserveTabReplyCopy, savedReplyDraft, scopeIdentity, session, setSavedReplyDraft]);

  const discardSavedReplyDraft = useCallback(() => {
    const canDiscard = () => canWrite && actions.isCurrent?.() === true && latestCanWriteRef.current
      && latestScopeRef.current === scopeIdentity && !pending && !latestPendingRef.current
      && submitInFlightRef.current?.scopeKey !== scopeIdentity;
    if (!canDiscard() || !commentReplyDraftScope || !editorDraftRecovery?.listCommentReplyDrafts) return false;
    const stored = editorDraftRecovery.listCommentReplyDrafts(commentReplyDraftScope)[0];
    if (stored?.accepted || stored?.unavailable) {
      if (stored.unavailable) setSavedReplyDraft('unavailable');
      return false;
    }
    const originMatches = matchesReplyOrigin(replyDraftOriginRef.current, scopeIdentity, editorDraftRecovery?.actor);
    const liveReplySession = getDiscardReplySession(session, originMatches, replyDraftRef.current);
    const observed = replyDraftStorageRef.current;
    const preserveChangedDiscard = () => {
      if (stored?.volatile && liveReplySession && isDifferentReply(stored, liveReplySession.messageId, liveReplySession.content)) {
        preserveTabReplyCopy(liveReplySession.content, liveReplySession.messageId);
      } else if (preserveStaleDiscard()) {
        return;
      }
      setSavedReplyDraft('changed');
    };
    const preserveStaleDiscard = () => {
      if (!liveReplySession || liveReplySession.kind === 'edit' || stored?.volatile
          || !commentReplyDraftScope || !editorDraftRecovery.upsertCommentReplyDraft) return false;
      const forcedStaleRaw = `stale:${createId()}`;
      editorDraftRecovery.upsertCommentReplyDraft(commentReplyDraftScope, liveReplySession.content,
        liveReplySession.messageId, forcedStaleRaw);
      const preserved = editorDraftRecovery.listCommentReplyDrafts?.(commentReplyDraftScope)[0];
      if (!preserved?.volatile) return false;
      replyDraftStorageRef.current = { scopeIdentity, messageId: preserved.messageId, raw: preserved.storageRaw };
      setSavedReplyDraft(preserved.conflict ? 'conflict' : 'volatile');
      return true;
    };
    if (!matchesDiscardDraft(stored, observed, liveReplySession, scopeIdentity)) {
      preserveChangedDiscard();
      return false;
    }
    const finishDiscardedReply = (stored: ReplyDraft) => {
      if (session && session.kind !== 'edit') {
        finishEditingForSession(session.sessionToken);
        setScopeState(current => current.scopeKey === scopeIdentity && current.session?.sessionToken === session.sessionToken
          ? { ...current, session: null, error: '', submitted: null } : current);
        replyDraftRef.current = null;
        replyDraftOriginRef.current = null;
      } else if (replyDraftRef.current?.messageId === stored.messageId
          && JSON.stringify(replyDraftRef?.current?.content) === JSON.stringify(stored.content)) {
        replyDraftRef.current = null;
        replyDraftOriginRef.current = null;
      }
    };
    const storeRemainingDraft = (remaining: ReplyDraft | null | undefined) => {
      if (remaining?.unavailable) {
        replyDraftStorageRef.current = null;
        setSavedReplyDraft('unavailable');
      } else if (remaining?.accepted) {
        replyDraftStorageRef.current = null;
        setSavedReplyDraft('accepted');
      } else if (remaining) {
        replyDraftStorageRef.current = { scopeIdentity, messageId: remaining.invalid ? null : remaining.messageId, raw: remaining.storageRaw };
        setSavedReplyDraft(remaining.invalid ? 'invalid' : !hasReadableCommentReplyText(remaining.content) ? 'empty' : 'available');
      } else {
        setSavedReplyDraft(false);
        replyDraftStorageRef.current = null;
      }
    };
    const clearStoredReply = (stored: ReplyDraft | undefined) => {
      const cleared = stored && editorDraftRecovery.clearCommentReplyDraft?.(commentReplyDraftScope, stored.storageRaw,
        stored.conflict ? { discardVolatileOnly: true, expectedMessageId: stored.messageId } : undefined);
      if (!cleared) return false;
      finishDiscardedReply(stored);
      const remaining = stored.conflict ? editorDraftRecovery.listCommentReplyDrafts?.(commentReplyDraftScope)?.[0] : null;
      storeRemainingDraft(remaining);
      return true;
    };
    return clearStoredReply(stored);
  }, [actions, canWrite, commentReplyDraftScope, editorDraftRecovery, finishEditingForSession, pending, preserveTabReplyCopy, scopeIdentity, session, setSavedReplyDraft]);

  const downloadTabReplyCopy = useCallback(() => {
    const origin = replyDraftOriginRef.current;
    const draft = session?.kind === 'edit' ? replyDraftRef.current : session || replyDraftRef.current;
    if (!draft || draft.kind === 'edit' || !validCommentReplyContent(draft.content)
        || !origin?.scope || origin.actor !== editorDraftRecovery?.actor) return;
    const payload = JSON.stringify({
      type: 'milaboard-comment-reply-draft', version: 1,
      scope: origin.scope, messageId: draft.messageId,
      capturedAt: new Date().toISOString(), storageStatus: 'current tab copy', content: draft.content
    }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `milaboard-comment-reply-draft-${draft.messageId}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [editorDraftRecovery?.actor, session]);

  const captureReplyComposition = useCallback(({ content }: { content: RichContent }) => {
    const getCaptureSession = () => {
      const expectedScope = scopeIdentity;
      const originMatches = matchesReplyOrigin(replyDraftOriginRef.current, scopeIdentity, editorDraftRecovery?.actor);
      const currentSession = originMatches ? (replyDraftRef.current || session) : null;
      if (!latestCanWriteRef.current || actions.isCurrent?.() !== true || latestScopeRef.current !== expectedScope
          || !commentReplyDraftScope || !currentSession || !['post', 'initial'].includes(currentSession.kind)
          || !editorDraftRecovery?.upsertCommentReplyDraft) return null;
      return currentSession;
    };
    const currentSession = getCaptureSession();
    if (!currentSession || !editorDraftRecovery?.upsertCommentReplyDraft) return false;
    if (savedReplyDraft === 'changed') {
      preserveTabReplyCopy(content, currentSession.messageId);
      // A changed reply is held in this tab only. The first unload guard may be
      // installed while this beforeunload event is already running.
      return false;
    }
    const handleUnavailableCapture = (stored: ReplyDraft | undefined) => {
      if (stored?.unavailable) {
        if (replyDraftStorageRef.current?.scopeIdentity !== scopeIdentity) replyDraftStorageRef.current = null;
        if (mountedRef.current) setSavedReplyDraft('unavailable');
        return true;
      }
      if (stored?.invalid) {
        replyDraftStorageRef.current = null;
        if (mountedRef.current) setSavedReplyDraft('invalid');
        return true;
      }
      if (stored?.accepted) {
        replyDraftStorageRef.current = null;
        if (mountedRef.current) setSavedReplyDraft('accepted');
        return true;
      }
      return false;
    };
    const expectedRaw = expectedDraftRaw(replyDraftStorageRef.current, scopeIdentity, currentSession.messageId);
    const upserted = editorDraftRecovery.upsertCommentReplyDraft(commentReplyDraftScope, content, currentSession.messageId, expectedRaw);
    const stored = readRelatedReplyDraft(editorDraftRecovery, commentReplyDraftScope, currentSession.messageId);
    if (handleUnavailableCapture(stored)) return false;
    const divergentStored = upserted !== true && isReadableStoredDraft(stored)
      && isDifferentReply(stored, currentSession.messageId, content);
    if (divergentStored) {
      replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
      preserveTabReplyCopy(content, currentSession.messageId);
      if (mountedRef.current) setSavedReplyDraft('changed');
      return false;
    }
    if (stored) {
      replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
      if (mountedRef.current) setSavedReplyDraft(recoveryDraftStatus(stored, content));
      return !stored.volatile;
    }
    return false;
  }, [actions, commentReplyDraftScope, editorDraftRecovery, preserveTabReplyCopy, savedReplyDraft, scopeIdentity, session, setSavedReplyDraft]);

  const setCollapsed = useCallback((value: boolean) => {
    if (!canWrite || attachedMode || isColumnCard || typeof value !== 'boolean') return;
    updateItemData?.(item.id, (current: ItemData) => current.collapsed === value ? current : { ...current, collapsed: value });
  }, [attachedMode, canWrite, isColumnCard, item.id, updateItemData]);
  const setAccent = useCallback((value: unknown) => {
    if (!canWrite || value !== null && !isItemAccentColor(value)) return;
    updateItemData?.(item.id, (current: ItemData) => current.color === value ? current : { ...current, color: value });
  }, [canWrite, item.id, updateItemData]);

  const entry = useMemo(() => ({
    type: 'comment', itemId: item.id, containerId: ctx.columnId || null,
    accentColor: item.data?.color || null,
    ...(!isColumnCard ? { collapsed: item.data?.collapsed === true, setCollapsed: (value: boolean) => callbacksRef.current?.setCollapsed?.(value) } : {}),
    setAccent: (value: unknown) => callbacksRef.current?.setAccent?.(value),
  }), [ctx.columnId, isColumnCard, item.data?.collapsed, item.data?.color, item.id]);

  useLayoutEffect(() => { callbacksRef.current = { setAccent, setCollapsed }; }, [setAccent, setCollapsed]);
  useLayoutEffect(() => {
    if (attachedMode || !itemActions || !canWrite || !presentationKey) return undefined;
    itemActions.registerItemPresentation(presentationKey, entry);
    return () => itemActions.unregisterItemPresentation(presentationKey, entry);
  }, [attachedMode, canWrite, entry, itemActions, presentationKey]);

  useEffect(() => {
    if (scopeIdentityRef.current === scopeIdentity) return;
    const oldOrigin = replyDraftOriginRef.current;
    const oldReply = replyDraftRef.current;
    if (oldReply && oldReply.kind !== 'edit' && oldOrigin?.scopeIdentity === scopeIdentityRef.current) {
      preserveReplyForOrigin(oldOrigin, oldReply);
    }
    scopeIdentityRef.current = scopeIdentity;
    setScopeState({ scopeKey: scopeIdentity, session: null, error: '', submitted: null });
    replyDraftRef.current = null;
    replyDraftOriginRef.current = null;
    replyDraftStorageRef.current = null;
    preservedTabReplyCopyRef.current = null;
    replyDraftRekeySourceRef.current = null;
    setSavedReplyDraft(false);
    submitInFlightRef.current = null;
    acceptedSubmissionsRef.current = [];
    activeComposerTokenRef.current = null;
    setComposerVisible(false);
    setPopupOpen(false);
    setSending(false);
  }, [preserveReplyForOrigin, scopeIdentity, setComposerVisible, setSavedReplyDraft]);

  useEffect(() => {
    if (!collapsed) setPopupOpen(false);
  }, [collapsed]);

  useEffect(() => {
    if (!canWrite || !threadIsEditing || collapsed || messages.length) return;
    if (session) {
      if (!composerVisible) setComposerVisible(true, session.sessionToken);
      return;
    }
    const initialSession = { kind: 'initial', sessionToken: createId(), messageId: createId(), content: createNoteContent() };
    setScopeState(current => current.scopeKey === scopeIdentity && !current.session
      ? { ...current, session: initialSession }
      : current);
    setComposerVisible(true, initialSession.sessionToken);
  }, [canWrite, collapsed, composerVisible, item.id, messages.length, scopeIdentity, session, setComposerVisible, threadIsEditing]);

  useEffect(() => {
    if (!submitted) return;
    const saved = messages.find((message: ThreadMessage) => message.id === submitted.messageId);
    if (!saved) return;
    const acknowledged = submitted.type === 'comment.post'
      ? saved.authorId === actions.actorId && sameCommentReplyContent(saved.content, submitted.content)
      : JSON.stringify(saved.content) === JSON.stringify(submitted.content);
    if (!acknowledged) {
      setScopeState(current => current.scopeKey === scopeIdentity
        && current.submitted?.messageId === submitted.messageId
        ? { ...current, submitted: null, error: 'This message ID is already used by a different comment. The draft was kept.' }
        : current);
      return;
    }
    if (acknowledged) {
      if (submitted.type === 'comment.post') reconcileAcceptedReplyCopy(scopeIdentity, submitted.messageId, submitted.content);
      if (replySessionMatches(session, submitted) && submitted.type === 'comment.post') {
        replyDraftRef.current = null;
        replyDraftOriginRef.current = null;
      }
      if (replySessionMatches(session, submitted)) finishEditingForSession(submitted.sessionToken);
      setScopeState(current => {
        if (current.scopeKey !== scopeIdentity
          || current.submitted?.messageId !== submitted.messageId
          || current.submitted?.sessionToken !== submitted.sessionToken) return current;
        const matchingSession = replySessionMatches(current.session, submitted);
        return { ...current, ...(matchingSession ? { session: null } : {}), submitted: null, error: '' };
      });
    }
  }, [actions.actorId, finishEditingForSession, messages, reconcileAcceptedReplyCopy, scopeIdentity, session, setScopeState, submitted]);

  const submit = useCallback(() => {
    if (isCommentRecoveryScopeComposing?.(activeRecoveryScopeKey)) return Promise.resolve(false);
    const runningSubmission = submitInFlightRef.current;
    if (isSubmissionForScope(runningSubmission, scopeIdentity)) return runningSubmission.promise;
    const currentSession = session;
    if (!canWrite || !currentSession || pending || typeof actions.send !== 'function') return Promise.resolve(false);
    const handleArchivedSubmission = () => {
      if (validCommentReplyDraftOrigin(currentSession.recoverySource)) {
        const existing = messages.find((message: ThreadMessage) => message.id === currentSession.messageId);
        if (existing) {
          const samePost = existing.authorId === actions.actorId
            && sameCommentReplyContent(existing.content, currentSession.content);
          if (samePost) {
            const stored = replyDraftStorageRef.current;
            const cleared = typeof stored?.raw === 'string'
              && editorDraftRecovery.clearCommentReplyDraft?.(commentReplyDraftScope, stored.raw,
                { acceptedMessageId: currentSession.messageId, acceptedContent: currentSession.content }) === true;
            replyDraftRef.current = null;
            if (cleared) {
              replyDraftStorageRef.current = null;
              setSavedReplyDraft(false);
            } else setSavedReplyDraft('accepted');
            finishEditingForSession(currentSession.sessionToken);
            setScopeState(current => current.scopeKey === scopeIdentity
              ? { ...current, session: null, submitted: null, error: 'This archived comment is already on the thread. No new message was sent.' }
              : current);
            return true;
          }
          setSavedReplyDraft('conflict');
          setScopeState(current => current.scopeKey === scopeIdentity
            ? { ...current, submitted: null, error: 'This archived message ID is already used by a different comment. The draft was kept.' }
            : current);
          return false;
        }
      }
    };
    const archivedResult = handleArchivedSubmission();
    if (archivedResult !== undefined) return Promise.resolve(archivedResult);
    const commandType = currentSession.kind === 'edit' ? 'comment.edit' : 'comment.post';
    const acceptedKey = JSON.stringify([
      scopeIdentity,
      currentSession.sessionToken || currentSession.messageId,
      commandType,
      currentSession.messageId,
      currentSession.content
    ]);
    const acceptedReplyCopy = currentSession.kind === 'edit' ? null : {
      origin: replyDraftOriginRef.current,
      copy: preservedTabReplyCopyRef.current
    };
    const captureCanonicalDraft = () => {
      if (currentSession.kind === 'edit' || !commentReplyDraftScope || !editorDraftRecovery?.listCommentReplyDrafts) return null;
        const stored = editorDraftRecovery.listCommentReplyDrafts(commentReplyDraftScope)
          .find((draft: ReplyDraft) => !draft.invalid && !draft.unavailable && !draft.accepted && draft.messageId === currentSession.messageId);
        const lastObserved = replyDraftStorageRef.current;
        const matchingRaw = expectedDraftRaw(lastObserved, scopeIdentity, currentSession.messageId);
        const observed = stored || (typeof matchingRaw === 'string' ? lastObserved : null);
        return observed ? {
          scope: commentReplyDraftScope,
          raw: stored?.storageRaw ?? observed.raw,
          volatile: stored?.volatile === true,
          clear: editorDraftRecovery.clearCommentReplyDraft
        } : null;
    };
    const acceptedCanonicalDraft = captureCanonicalDraft();
    if (acceptedSubmissionsRef.current.includes(acceptedKey)) return Promise.resolve(true);
    const validationError = validateCommentMessageContent(currentSession.content);
    if (validationError) {
      setScopeState(current => current.scopeKey === scopeIdentity ? { ...current, error: validationError } : current);
      return Promise.resolve(false);
    }
    const finishUnchangedEdit = () => {
      if (currentSession.kind === 'edit' && JSON.stringify(currentSession.content) === JSON.stringify(currentSession.originalContent)) {
        finishEditingForSession(currentSession.sessionToken);
        setScopeState(current => current.scopeKey === scopeIdentity && current.session?.sessionToken === currentSession.sessionToken
          ? { ...current, session: null, submitted: null, error: '' }
          : current);
        return true;
      }
      return false;
    };
    if (finishUnchangedEdit()) return Promise.resolve(true);
    setSending(true);
    setScopeState(current => current.scopeKey === scopeIdentity
      ? { ...current, error: '', submitted: { type: commandType, sessionToken: currentSession.sessionToken, messageId: currentSession.messageId, content: currentSession.content } }
      : current);
    const command = {
      type: commandType,
      ...commentCommandTarget(item.id, ctx.columnId, attachedTarget),
      messageId: currentSession.messageId,
      content: currentSession.content
    };
    const requestScope = scopeIdentity;
    const clearRekeySource = () => {
      let canonicalDraftCleared = true;
      const rekeySource = replyDraftRekeySourceRef.current;
      if (rekeySource?.scopeIdentity === requestScope
          && rekeySource.actor === editorDraftRecovery?.actor
          && rekeySource.resumedMessageId === currentSession.messageId
          && isReplyPost(currentSession)) {
        if (JSON.stringify(rekeySource.content) === JSON.stringify(currentSession.content)) {
          canonicalDraftCleared = rekeySource.clear?.(rekeySource.scope, rekeySource.raw,
            rekeySource.volatile
              ? { discardVolatileOnly: true, expectedMessageId: rekeySource.messageId }
              : {}) === true;
          if (canonicalDraftCleared && replyDraftRekeySourceRef.current === rekeySource) replyDraftRekeySourceRef.current = null;
        } else {
          canonicalDraftCleared = false;
        }
      }
      return canonicalDraftCleared;
    };
    const clearAcceptedReplyDrafts = () => {
      let canonicalDraftCleared = clearRekeySource();
      if (acceptedCanonicalDraft && isReplyPost(currentSession)) {
        const cleared = acceptedCanonicalDraft.clear?.(acceptedCanonicalDraft.scope, acceptedCanonicalDraft.raw,
          { acceptedMessageId: currentSession.messageId, acceptedContent: currentSession.content }) === true;
        canonicalDraftCleared = canonicalDraftCleared && cleared;
      }
      return canonicalDraftCleared;
    };
    const rememberAcceptedReply = () => {
      if (acceptedCanonicalDraft) {
        acceptedReplyDraftSnapshotsRef.current.set(currentSession.messageId, {
          raw: acceptedCanonicalDraft.raw,
          content: currentSession.content
        });
        while (acceptedReplyDraftSnapshotsRef.current.size > 20) {
          acceptedReplyDraftSnapshotsRef.current.delete(String(acceptedReplyDraftSnapshotsRef.current.keys().next().value));
        }
      }
      reconcileAcceptedReplyCopy(requestScope, currentSession.messageId, currentSession.content, acceptedReplyCopy);
    };
    const finishSuccessfulSubmission = (canonicalDraftCleared: boolean) => {
      acceptedSubmissionsRef.current = [...acceptedSubmissionsRef.current.filter((key: string) => key !== acceptedKey), acceptedKey].slice(-4);
      finishEditingForSession(currentSession.sessionToken);
      if (isReplyPost(currentSession) && canonicalDraftCleared) replyDraftStorageRef.current = null;
      if (isReplyPost(currentSession)
          && commentReplyDraftScope && editorDraftRecovery?.listCommentReplyDrafts) {
        setSavedReplyDraft(canonicalDraftCleared ? false : 'changed');
      }
      setScopeState(current => current.scopeKey === requestScope
        ? { ...current, ...(current.session?.messageId === currentSession.messageId && current.session?.sessionToken === currentSession.sessionToken ? { session: null } : {}),
          error: canonicalDraftCleared ? '' : 'The reply was sent. A changed saved draft was left in place for recovery.' }
        : current);
      if (isReplyPost(currentSession)) {
        replyDraftRef.current = null;
        replyDraftOriginRef.current = null;
      }
    };
    const isSubmissionCurrent = () => mountedRef.current && latestScopeRef.current === requestScope;
    const showSubmissionError = (sendError: unknown) => {
      if (!isSubmissionCurrent()) return;
      setScopeState(current => current.scopeKey === requestScope
        ? { ...current, error: (sendError as Error | undefined)?.message || 'The comment could not be sent. Retry to send the same message.' }
        : current);
    };
    let promise!: Promise<boolean>;
    promise = (async () => { // eslint-disable-line prefer-const
      try {
        const accepted = await actions.send?.(command);
        const canonicalDraftCleared = accepted ? clearAcceptedReplyDrafts() : true;
        if (accepted && isReplyPost(currentSession)) rememberAcceptedReply();
        if (!isSubmissionCurrent()) return false;
        if (accepted) {
          finishSuccessfulSubmission(canonicalDraftCleared);
          return true;
        }
        setScopeState(current => current.scopeKey === requestScope
          ? { ...current, error: 'The comment was not confirmed. Retry to send the same message.' }
          : current);
        return false;
      } catch (sendError) {
        showSubmissionError(sendError);
        return false;
      } finally {
        if (isSubmissionCurrent()) setSending(false);
        if (submitInFlightRef.current?.promise === promise) submitInFlightRef.current = null;
      }
    })();
    submitInFlightRef.current = { scopeKey: scopeIdentity, messageId: currentSession.messageId, promise };
    return promise;
  }, [actions, attachedTarget, canWrite, commentReplyDraftScope, ctx.columnId, editorDraftRecovery, finishEditingForSession, item.id, isCommentRecoveryScopeComposing, messages, pending, reconcileAcceptedReplyCopy, scopeIdentity, session, setSavedReplyDraft, activeRecoveryScopeKey]);

  const finishComposer = useCallback(() => {
    if (isCommentRecoveryScopeComposing?.(activeRecoveryScopeKey)) return Promise.resolve(false);
    if (submitInFlightRef.current?.scopeKey === scopeIdentity) return submitInFlightRef.current.promise;
    if (!session) return Promise.resolve(true);
    if (session.kind === 'edit') {
      if (pending) {
        return Promise.resolve(false);
      }
      if (!getNoteText({ content: session.content }).trim()) {
        finishEditingForSession(session.sessionToken);
        setScopeState(current => current.scopeKey === scopeIdentity && current.session?.messageId === session.messageId && current.session?.sessionToken === session.sessionToken
          ? { ...current, session: null, error: '', submitted: null }
          : current);
        return Promise.resolve(true);
      }
      return submit();
    }
    if (savedReplyDraft === 'changed' && !preserveTabReplyCopy(session.content, session.messageId)) {
      return Promise.resolve(false);
    }
    finishEditingForSession(session.sessionToken);
    return Promise.resolve(true);
  }, [activeRecoveryScopeKey, finishEditingForSession, isCommentRecoveryScopeComposing, pending, preserveTabReplyCopy, savedReplyDraft, scopeIdentity, session, submit]);

  useLayoutEffect(() => {
    if (attachedMode || collapsed || (!composerVisible && !threadIsEditing)) return;
    const finishOnCanvasPress = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element) || !event.target.matches('[data-board-surface]')) return;
      if (session) void finishComposer();
      else setThreadEditing?.(false);
    };
    document.addEventListener('pointerdown', finishOnCanvasPress, true);
    return () => document.removeEventListener('pointerdown', finishOnCanvasPress, true);
  }, [attachedMode, collapsed, composerVisible, finishComposer, session, setThreadEditing, threadIsEditing]);

  const finishPopupSession = useCallback(({ preserveReply = false }: { preserveReply?: boolean } = {}) => {
    if (attachedMode && session && session.kind !== 'edit') {
      if (!preserveReply && savedReplyDraft !== 'changed' && savedReplyDraft !== 'conflict'
          && getNoteText({ content: session.content }).trim()) return submit();
    }
    return finishComposer();
  }, [attachedMode, finishComposer, savedReplyDraft, session, submit]);

  const handleAttachedEscape = useCallback(() => {
    if (!attachedMode) return finishComposer();
    if (session?.kind === 'edit') return finishComposer();
    if (session) finishEditingForSession(session.sessionToken);
    setPopupOpen(false);
    return true;
  }, [attachedMode, finishComposer, finishEditingForSession, session]);

  const handleEmptyReplyBackspace = useCallback(() => {
    if (!attachedMode || !canWrite || pending || !session || session.kind === 'edit'
      || getNoteText({ content: session.content }).trim()) return false;
    const isCreator = item.data?.creatorId && item.data.creatorId === actions.actorId;
    const canRemove = messages.length === 0 && isCreator && typeof ctx.removeAttachedThread === 'function';
    if (canRemove) {
      Promise.resolve(ctx.removeAttachedThread?.()).then(removed => {
        if (removed && mountedRef.current) setPopupOpen(false);
      }).catch(deleteError => {
        if (mountedRef.current) setScopeState(current => current.scopeKey === scopeIdentity
          // A thrown value is usually an Error. The message shows only when it exists.
          ? { ...current, error: (deleteError as Error | undefined)?.message || 'The comment thread could not be deleted.' } : current);
      });
    }
    finishEditingForSession(session.sessionToken);
    return true;
  }, [actions.actorId, attachedMode, canWrite, ctx, finishEditingForSession, item.data?.creatorId, messages.length, pending, scopeIdentity, session]);

  const deleteEditedMessage = useCallback((message: ThreadMessage) => {
    if (!attachedMode || !canWrite || pending || !session || session.kind !== 'edit'
      || session.messageId !== message.id || getNoteText({ content: session.content }).trim()
      || typeof actions.send !== 'function') return Promise.resolve(false);
    if (submitInFlightRef.current?.scopeKey === scopeIdentity) return submitInFlightRef.current.promise;
    const command = {
      type: 'comment.delete',
      itemId: attachedTarget?.rootItemId,
      ...(attachedTarget?.cardId ? { cardId: attachedTarget?.cardId } : {}),
      threadId: item.id,
      messageId: message.id
    };
    const requestScope = scopeIdentity;
    const sessionToken = session.sessionToken;
    setSending(true);
    let promise!: Promise<boolean>;
    promise = (async () => { // eslint-disable-line prefer-const
      try {
        const accepted = await actions.send?.(command);
        if (!mountedRef.current || latestScopeRef.current !== requestScope) return false;
        if (!accepted) {
          setScopeState(current => current.scopeKey === requestScope ? { ...current, error: 'The comment was not confirmed. Retry to delete it.' } : current);
          return false;
        }
        finishEditingForSession(sessionToken);
        setScopeState(current => current.scopeKey === requestScope && current.session?.sessionToken === sessionToken
          ? { ...current, session: null, submitted: null, error: '' }
          : current);
        return true;
      } catch (deleteError) {
        if (mountedRef.current && latestScopeRef.current === requestScope) {
          setScopeState(current => current.scopeKey === requestScope
            // A thrown value is usually an Error. The message shows only when it exists.
            ? { ...current, error: (deleteError as Error | undefined)?.message || 'The comment could not be deleted. Retry to delete it.' }
            : current);
        }
        return false;
      } finally {
        if (mountedRef.current && latestScopeRef.current === requestScope) setSending(false);
        if (submitInFlightRef.current?.promise === promise) submitInFlightRef.current = null;
      }
    })();
    submitInFlightRef.current = { scopeKey: scopeIdentity, messageId: message.id, promise };
    return promise;
  }, [actions, attachedMode, attachedTarget, canWrite, finishEditingForSession, item.id, pending, scopeIdentity, session]);

  const handleEmptyMessageBackspace = useCallback((message: ThreadMessage) => {
    if (!attachedMode || !canWrite || pending || !session || session.kind !== 'edit'
      || session.messageId !== message.id || typeof actions.send !== 'function') return false;
    void deleteEditedMessage(message);
    return true;
  }, [actions.send, attachedMode, canWrite, deleteEditedMessage, pending, session]);

  const beginReply = useCallback(async ({ allowPending = false }: { allowPending?: boolean } = {}) => {
    const expectedScope = scopeIdentity;
    const finishedEdit = session?.kind === 'edit';
    if (finishedEdit && !(await finishComposer())) return false;
    const canBegin = () => mountedRef.current && latestScopeRef.current === expectedScope
      && latestCanWriteRef.current && actions.isCurrent?.() === true && (!pending || finishedEdit || allowPending);
    if (!canBegin()) return false;
    let draft: CommentSession | null = matchesReplyOrigin(replyDraftOriginRef.current, scopeIdentity, editorDraftRecovery?.actor)
      ? replyDraftRef.current : null;
    let knownEmptyBaseline = false;
    const readStoredReply = (recovery: DraftRecoveryApi, scope: CommentReplyDraftScope, stored: ReplyDraft | undefined) => {
      if (!stored) {
        knownEmptyBaseline = true;
        return true;
      }
      if (!canResumeStoredReply(stored)) return false;
      const confirmed = messages.find(message => message.id === stored.messageId);
      if (!confirmed) {
        if (validCommentReplyContent(stored.content)) {
          draft = resumeSavedReply(stored, stored.content);
          replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
          setSavedReplyDraft(recoveryDraftStatus(stored));
        }
        return true;
      }
      if (matchesAcceptedSnapshot(acceptedReplyDraftSnapshotsRef.current.get(stored.messageId), stored, confirmed)) {
        return removeConfirmedReply(recovery, scope, stored);
      }
      if (validCommentReplyDraftOrigin(stored.recoverySource)) {
        resolveArchivedReply(recovery, scope, stored, confirmed);
        return false;
      }
      if (validCommentReplyContent(stored.content)) resumeWithNewId(recovery, scope, stored, stored.content);
      return true;
    };
    const canResumeStoredReply = (stored: ReplyDraft): stored is Extract<ReplyDraft, { messageId: string }> => {
      if (stored.unavailable) {
        if (replyDraftStorageRef.current?.scopeIdentity !== scopeIdentity) replyDraftStorageRef.current = null;
        setSavedReplyDraft('unavailable');
        return false;
      }
      if (stored.invalid) {
        replyDraftStorageRef.current = { scopeIdentity, messageId: null, raw: stored.storageRaw };
        setSavedReplyDraft('invalid');
        return false;
      }
      if (stored.accepted) {
        replyDraftStorageRef.current = null;
        setSavedReplyDraft('accepted');
        return false;
      }
      return true;
    };
    const removeConfirmedReply = (recovery: DraftRecoveryApi, scope: CommentReplyDraftScope, stored: Extract<ReplyDraft, { messageId: string }>) => {
      const cleared = recovery.clearCommentReplyDraft?.(scope, stored.storageRaw,
        { acceptedMessageId: stored.messageId, acceptedContent: stored.content });
      if (!cleared) {
        setSavedReplyDraft('accepted');
        return false;
      }
      acceptedReplyDraftSnapshotsRef.current.delete(stored.messageId);
      replyDraftStorageRef.current = null;
      setSavedReplyDraft(false);
      knownEmptyBaseline = true;
      return true;
    };
    const resolveArchivedReply = (recovery: DraftRecoveryApi, scope: CommentReplyDraftScope, stored: Extract<ReplyDraft, { messageId: string }>, confirmed: ThreadMessage) => {
      const sameAcceptedPost = confirmed.authorId === actions.actorId
        && sameCommentReplyContent(confirmed.content, stored.content);
      if (sameAcceptedPost) {
        const cleared = recovery.clearCommentReplyDraft?.(scope, stored.storageRaw,
          { acceptedMessageId: stored.messageId, acceptedContent: stored.content });
        if (cleared) {
          replyDraftStorageRef.current = null;
          setSavedReplyDraft(false);
          setScopeState(current => current.scopeKey === scopeIdentity
            ? { ...current, error: 'This archived comment is already on the thread. No new draft was opened.' }
            : current);
        } else setSavedReplyDraft('accepted');
      } else {
        setSavedReplyDraft('conflict');
        setScopeState(current => current.scopeKey === scopeIdentity
          ? { ...current, error: 'This archived message ID is already used by a different comment. The draft was kept.' }
          : current);
      }
    };
    const resumeWithNewId = (recovery: DraftRecoveryApi, scope: CommentReplyDraftScope, stored: Extract<ReplyDraft, { messageId: string }>, content: RichContent) => {
      draft = { kind: 'post', sessionToken: createId(), messageId: createId(), content };
      replyDraftRekeySourceRef.current = {
        scopeIdentity,
        actor: recovery.actor || null,
        resumedMessageId: draft.messageId,
        messageId: stored.messageId,
        content,
        scope,
        raw: stored.storageRaw,
        volatile: stored.volatile === true,
        clear: recovery.clearCommentReplyDraft
      };
      replyDraftStorageRef.current = { scopeIdentity, messageId: stored.messageId, raw: stored.storageRaw };
      setSavedReplyDraft('changed');
      setScopeState(current => current.scopeKey === scopeIdentity
        ? { ...current, error: 'This saved reply uses an ID already on the thread. It was kept and resumed with a new reply ID.' }
        : current);
    };
    const loadSavedReply = () => {
      if (!draft && !session && commentReplyDraftScope && editorDraftRecovery?.listCommentReplyDrafts) {
        const stored = editorDraftRecovery.listCommentReplyDrafts(commentReplyDraftScope)[0];
        return readStoredReply(editorDraftRecovery, commentReplyDraftScope, stored);
      }
      return true;
    };
    if (!loadSavedReply()) return false;
    const nextSession = makeReplySession(session, draft);
    if (knownEmptyBaseline && nextSession.kind === 'post') {
      replyDraftStorageRef.current = { scopeIdentity, messageId: nextSession.messageId, raw: null };
    }
    replyDraftRef.current = nextSession;
    setThreadEditing?.(true);
    setSession(nextSession);
    return true;
  }, [actions, commentReplyDraftScope, editorDraftRecovery, finishComposer, messages, pending, scopeIdentity, session, setSavedReplyDraft, setSession, setThreadEditing]);
  const beginEdit = async (message: ThreadMessage) => {
    const expectedScope = scopeIdentity;
    const finishingOtherEdit = session?.kind === 'edit' && session.messageId !== message.id;
    if (finishingOtherEdit && !(await finishComposer())) return;
    if (!mountedRef.current || latestScopeRef.current !== expectedScope || !latestCanWriteRef.current) return;
    if (pending && !finishingOtherEdit) return;
    if (session && session.kind !== 'edit') replyDraftRef.current = session;
    setThreadEditing?.(true);
    setSession({ kind: 'edit', sessionToken: createId(), messageId: message.id, content: message.content, originalContent: message.content });
  };

  useEffect(() => {
    if (!attachedMode) return;
    const request = actions.attachedOpenRequest;
    if (!request || request.scopeKey !== scopeKey || request.scopeToken !== actions.scopeToken || request.threadId !== item.id
      || request.rootItemId !== attachedTarget?.rootItemId || request.hostItemId !== attachedTarget?.hostItemId
      || handledAttachedRequestRef.current === request.token
      || processingAttachedRequestRef.current === request.token) return;
    setPopupOpen(true);
    if (request.reply && canWrite) {
      processingAttachedRequestRef.current = request.token;
      // Creating an attached thread starts a pending board-item save. The
      // toolbar request must still open its first composer while that save is
      // in flight. The comment command remains guarded by the normal send path.
      void beginReply({ allowPending: true }).then(started => {
        if (processingAttachedRequestRef.current === request.token) processingAttachedRequestRef.current = null;
        if (started) {
          handledAttachedRequestRef.current = request.token;
          actions.consumeAttachedThreadRequest?.(request.token);
        }
      });
    } else {
      handledAttachedRequestRef.current = request.token;
      actions.consumeAttachedThreadRequest?.(request.token);
    }
  }, [actions, attachedMode, attachedTarget?.hostItemId, attachedTarget?.rootItemId, beginReply, canWrite, item.id, pending, scopeKey]);

  usePopupPosition({
    open: isPopupOpen && collapsed && !ctx.attachedCommentsHidden,
    popupRef, anchorRef: triggerRef, placement: attachedMode ? 'right-start' : 'bottom-start',
    narrowPlacement: 'bottom-start', gap: attachedMode ? 15 : 6,
    positionKey: `${attachedCanvasScale}:${attachedTransformX}:${attachedTransformY}:${item.x}:${item.y}`
  });

  const closePopup = useCallback(async (restoreFocus = true, options: PopupCloseOptions = {}) => {
    const expectedScope = scopeIdentity;
    const finished = await finishPopupSession(options);
    if (!finished) return false;
    if (!mountedRef.current || latestScopeRef.current !== expectedScope) return false;
    setPopupOpen(false);
    if (restoreFocus) requestAnimationFrame(() => {
      if (attachedMode && typeof attachedCommentFocusTarget === 'function') attachedCommentFocusTarget();
      else triggerRef.current?.focus();
    });
    return true;
  }, [attachedCommentFocusTarget, attachedMode, finishPopupSession, scopeIdentity]);
  useLayoutEffect(() => { closePopupRef.current = closePopup; }, [closePopup]);

  useEffect(() => {
    if (!isPopupOpen) return undefined;
    const outside = (event: Event) => {
      // Document pointer events always target a DOM node.
      const inTrigger = Boolean(triggerRef.current?.contains(event.target as Node | null));
      const inPopup = Boolean(popupRef.current?.contains(event.target as Node | null));
      const target = event.target instanceof Element ? event.target : null;
      if (ctx.attachedCommentsHidden || attachedMode && target?.closest('[data-document-mode-toggle]')) return;
      const inPopupMentionListbox = isPopupMentionTarget(popupRef.current, target);
      const inReactionPicker = Boolean(target?.closest('[role="dialog"][aria-label="Add a reaction"]'));
      if (inTrigger || inPopup || inPopupMentionListbox || inReactionPicker) return;
      const preserveReply = shouldPreserveReplyOnOutsidePress(target, attachedMode);
      void closePopupRef.current?.(false, { preserveReply });
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [attachedMode, ctx.attachedCommentsHidden, isPopupOpen]);

  useEffect(() => {
    if (!isPopupOpen || session) return undefined;
    const openingReply = attachedMode && actions.attachedOpenRequest?.reply === true
      && actions.attachedOpenRequest.threadId === item.id
      && actions.attachedOpenRequest.scopeKey === scopeKey;
    if (openingReply) return undefined;
    const frame = requestAnimationFrame(() => popupRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [actions.attachedOpenRequest, attachedMode, isPopupOpen, item.id, scopeKey, session]);

  const renderSavedReplyDiscardButton = () => canWrite && savedReplyDraft && savedReplyDraft !== 'accepted'
    && savedReplyDraft !== 'unavailable' && savedReplyDraft !== 'changed' ? (
    <button type="button" data-note-toolbar className="w-fit rounded px-2 py-1 text-xs underline underline-offset-2 hover:bg-black/5"
      disabled={pending || submitInFlightRef.current?.scopeKey === scopeIdentity}
      onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
      onClick={discardSavedReplyDraft}>{savedReplyDraft === 'conflict' ? 'Discard tab copy only' : savedReplyDraft === 'invalid' ? 'Discard invalid saved reply' : 'Discard saved reply'}</button>
  ) : null;

  const isFirstDraft = attachedMode
    ? session?.kind === 'post' && item.data?.creatorId === actions.actorId
    : session?.kind === 'initial' && threadIsEditing;
  const canEditPendingDraft = isFirstDraft && canWrite && actions.isCurrent?.() === true
    && messages.length === 0 && !isSending && !submitted
    && !isSubmissionForScope(submitInFlightRef.current, scopeIdentity);

  const renderReplyComposer = () => (
    <CommentComposer
      session={session}
      authorName={actions.authorName}
      pending={pending}
      editDraftWhilePending={canEditPendingDraft}
      error={error}
      onChange={(content: RichContent) => setSession((current: CommentSession | null) => current && current.kind !== 'edit' ? { ...current, content } : current)}
      onCompositionDraft={captureReplyComposition}
      onSubmit={submit}
      onFinish={finishComposer}
      onEscape={attachedMode ? handleAttachedEscape : undefined}
      onEmptyBackspace={attachedMode ? handleEmptyReplyBackspace : undefined}
      emptyBackspaceBehavior={attachedMode ? 'native-comment' : undefined}
      presentationKey={presentationKey}
      activeRecoveryScopeKey={activeRecoveryScopeKey}
    />
  );

  const renderThreadMessage = (message: ThreadMessage) => {
    const isEditingMessage = session?.kind === 'edit' && session.messageId === message.id;
    const previewEdit = ctx.ownerPreviewEdit;
    return (
      <div key={message.id} className="min-w-0">
        <CommentMessage
          message={message}
          threadId={item.id}
          actorId={actions.actorId}
          canWrite={canWrite}
          canReact={canWrite}
          reactionScope={actions.scopeToken || scopeKey}
          pending={pending}
          editing={composerVisible && isEditingMessage}
          content={isEditingMessage ? session.content : message.content}
          error={error}
          presentationKey={presentationKey}
          activeRecoveryScopeKey={activeRecoveryScopeKey}
          onEdit={beginEdit}
          onReact={(targetMessage: ThreadMessage, emoji: string) => actions.send?.({
            type: 'comment.react',
            ...commentCommandTarget(item.id, ctx.columnId, attachedTarget),
            messageId: targetMessage.id,
            emoji
          })}
          onChange={(content: RichContent) => setSession((current: CommentSession | null) => current?.kind === 'edit' && current.messageId === message.id ? { ...current, content } : current)}
          onSave={finishComposer}
          onEscape={attachedMode ? handleAttachedEscape : undefined}
          onEmptyBackspace={attachedMode ? () => handleEmptyMessageBackspace(message) : undefined}
          emptyBackspaceBehavior={attachedMode ? 'native-comment' : undefined}
        />
        {canOwnerPreviewEdit && <OwnerPreviewEditControl
          key={`${previewEdit?.actorId}:${previewEdit?.rootId}:${previewEdit?.boardId}:${previewCommentTargetKey}:${item.id}:${message.id}`}
          {...previewEdit} target={previewCommentTarget} item={item} message={message} />}
      </div>
    );
  };

  const renderContinueReply = () => (
    canWrite && !pending && messages.length > 0 && (!composerVisible || session?.kind === 'edit') && (
      <button type="button" data-note-toolbar data-comment-editor-focus-trigger className="inline-flex w-fit items-center gap-1 rounded px-6 py-2 text-xs text-accent hover:underline disabled:opacity-60" disabled={savedReplyDraft === 'accepted'} onPointerDown={event => event.stopPropagation()} onClick={() => beginReply()}>
        {getReplyActionLabel(session, savedReplyDraft, false, true)}
      </button>
    )
  );

  const renderReplyStorageNotice = () => {
    if (!canWrite) return null;
    return <>
      {savedReplyDraft === 'conflict' && (
        <p role="status" className="text-xs">This tab has a reply copy. The stored value was left unchanged.</p>
      )}
      {savedReplyDraft === 'changed' && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
          <span>{session || replyDraftRef.current
            ? 'The stored reply changed while this thread was open. This tab still has its reply copy. Continue draft to keep it; nothing was discarded.'
            : 'The saved reply changed while this thread was open. Review the saved reply to load the current value. Nothing was discarded.'}</span>
          {(session || replyDraftRef.current) && <button type="button" data-note-toolbar className="underline underline-offset-2" onPointerDown={event => event.stopPropagation()} onClick={downloadTabReplyCopy}>Download tab reply copy</button>}
        </div>
      )}
      {savedReplyDraft === 'unavailable' && (
        <p role="status" className="text-xs">Browser storage is unavailable. The reply was left unchanged. Restore storage before you discard it.</p>
      )}
    </>;
  };

  const renderEmptyThreadReply = () => (
    canWrite && !pending && messages.length === 0 && !composerVisible && (
      <button type="button" data-note-toolbar data-comment-editor-focus-trigger className="rounded px-2 py-1 text-sm hover:bg-black/5" onPointerDown={event => event.stopPropagation()} onClick={() => beginReply()}>{getReplyActionLabel(session, savedReplyDraft, true, true)}</button>
    )
  );

  const renderThread = () => (
    <div className="flex min-w-0 flex-col">
      {messages.map(renderThreadMessage)}
      {renderContinueReply()}
      {renderEmptyThreadReply()}
      {canWrite && composerVisible && session?.kind !== 'edit' && (
        <div className="px-6 py-4">{renderReplyComposer()}</div>
      )}
    </div>
  );

  const getThreadStyle = () => collapsed ? { width: COMMENT_COLLAPSED_DIMENSIONS.width, height: COMMENT_COLLAPSED_DIMENSIONS.height, minHeight: COMMENT_COLLAPSED_DIMENSIONS.height, background: 'transparent', border: 0, boxShadow: 'none' }
    : { ...(isUnsorted ? { width: '100%' } : { width: dimensions.width }), height: 'auto', minHeight: Math.max(getDefaultItemDimensions('comment').height, dimensions.height), background: 'var(--mila-comment-bg)' };

  const renderOwnerPreviewReply = () => canOwnerPreviewReply && <OwnerPreviewReplyControl key={`${ctx?.ownerPreviewReply?.actorId}:${ctx?.ownerPreviewReply?.rootId}:${ctx?.ownerPreviewReply?.boardId}:${previewCommentTargetKey}:${item.id}`}
    {...ctx.ownerPreviewReply} target={previewCommentTarget} item={item} />;

  const renderInlineMessages = () => {
    if (messages.length) return renderThread();
    if (!canWrite) return <p className="text-sm" style={{ color: 'var(--mila-sidebar-label)' }}>No comments yet.</p>;
    if (!composerVisible) return <button type="button" data-note-toolbar data-comment-editor-focus-trigger
      className="rounded px-2 py-1 text-sm hover:bg-black/5" onPointerDown={event => event.stopPropagation()}
      onClick={() => beginReply()} disabled={pending || savedReplyDraft === 'accepted'}>{getReplyActionLabel(session, savedReplyDraft, true, false)}</button>;
    if (session?.kind === 'edit') return renderThread();
    return renderReplyComposer();
  };

  const renderThreadContent = (inline: boolean) => (
    <>
      {inline ? renderInlineMessages() : renderThread()}
      {renderReplyStorageNotice()}
      {renderSavedReplyDiscardButton()}
    </>
  );

  const renderPin = () => (
    <button ref={triggerRef} type="button" aria-label={`Open ${messages.length} comment${messages.length === 1 ? '' : 's'}`} aria-haspopup="dialog" aria-expanded={isPopupOpen}
      data-comment-pin-trigger aria-pressed={attachedMode ? Boolean(ctx.attachedThreadSelected) : undefined}
      className={`${attachedMode ? 'absolute inline-flex items-center justify-center' : 'flex h-full w-full items-center justify-center'} rounded-sm focus-visible:outline focus-visible:outline-2 ${attachedMode && ctx.attachedThreadSelected ? 'outline outline-2 outline-accent' : ''}`}
      style={attachedVisualStyle}
      onPointerDown={handlePinPointerDown}
      onClick={event => {
        if (event.detail !== 0 && Date.now() < suppressPinClickUntilRef.current) return;
        if (attachedMode) {
          actions.selectAttachedThread?.(attachedTarget);
          setPopupOpen(true);
          return;
        }
        if (isPopupOpen) void closePopup(false);
        else setPopupOpen(true);
      }}>
      {attachedMode ? (
        <AttachedCommentPinVisual count={messages.length} accent={accent} />
      ) : (
        <span className="relative inline-flex items-center justify-center">
          <Pin size={ICON_SIZE.lg} aria-hidden="true" />
          {messages.length > 0 && <span className="absolute -right-2 -top-2 min-w-4 rounded-full px-1 text-ui-2xs" style={{ background: 'var(--mila-topbar-bg)', color: 'var(--mila-topbar-text)' }}>{messages.length}</span>}
        </span>
      )}
    </button>
  );

  const renderInlineThread = () => (
    <>
      {accent && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: accent }} />}
      <div className={`min-w-0 ${messages.length ? 'py-1' : 'px-6 py-5'}`}>
        {renderThreadContent(true)}
        {renderOwnerPreviewReply()}
      </div>
      {!readOnly && !isColumnCard && !isUnsorted && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => onResizeStart?.(event, item)} />}
    </>
  );

  const renderPopup = () => isPopupOpen && collapsed && createPortal(
    <section ref={popupRef} hidden={ctx.attachedCommentsHidden === true} role="dialog" aria-label="Comments" data-comment-thread-popup-id={item.id} data-note-toolbar tabIndex={-1}
      className="fixed z-menu max-h-[min(80vh,520px)] overflow-y-auto rounded-md border p-3 shadow-xl focus-visible:outline focus-visible:outline-2"
      style={{ width: attachedMode ? 340 * attachedInterfaceScale - 2 : dimensions.width,
        maxWidth: 'var(--mila-popup-max-width, calc(100vw - 16px))',
        maxHeight: 'min(80vh, 520px, var(--mila-popup-max-height, calc(100vh - 16px)))', background: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          if (event.target instanceof Element && event.target.closest('.note-rich-editor')) return;
          void closePopup();
        }
        else if (event.key === 'Tab') {
          event.stopPropagation();
          const focusable = [...(popupRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])') || [])];
          if (!focusable.length) { event.preventDefault(); popupRef.current?.focus(); }
          else if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0]?.focus(); }
        } else event.stopPropagation();
      }}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-medium">Comments</h2>
        <button type="button" aria-label="Close comments" className="rounded p-1 hover:bg-black/5" onClick={() => { void closePopup(); }}><X size={ICON_SIZE.md} /></button>
      </div>
      {renderThreadContent(false)}
      {renderOwnerPreviewReply()}
    </section>, document.body
  );

  const renderBody = () => collapsed ? renderPin() : renderInlineThread();
  const threadClassName = () => `relative box-border ${collapsed ? '' : isColumnCard ? 'mila-card-inset' : 'mila-card-raised'} ${isSelected && !collapsed ? 'mila-card-selected' : ''}`;
  return (
    <div data-comment-thread data-comment-thread-id={item.id} data-item-presentation-owner-id={item.id} className={threadClassName()}
      style={getThreadStyle()} onFocusCapture={() => { if (canWrite) itemActions?.setActiveItemPresentation(presentationKey); }}>
      {renderBody()}
      {renderPopup()}
    </div>
  );
}
