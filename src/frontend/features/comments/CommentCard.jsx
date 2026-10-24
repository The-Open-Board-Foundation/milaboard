import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pin, Reply, X } from 'lucide-react';
import { createId } from '../../../shared/id.js';
import { COMMENT_COLLAPSED_DIMENSIONS, getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry.js';
import { validateCommentMessageContent } from '../../../shared/domain/commentContent.js';
import { createNoteContent, getNoteText } from '../../../shared/domain/noteContent.js';
import { getItemAccentColor, getNoteForegroundColor, isItemAccentColor } from '../../../shared/domain/itemColor.js';
import { itemPresentationKey as makeItemPresentationKey, nestedItemPresentationKey } from '../items/itemPresentationKeys.js';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext.js';
import { ResizeGrabber } from '../../tools/shared.jsx';
import { CommentComposer, CommentMessage } from './CommentParts.jsx';
const EMPTY_ACTIONS = Object.freeze({});
const EMPTY_MESSAGES = Object.freeze([]);

function AttachedCommentPinVisual({ count, accent }) {
  const fill = accent || '#2F63F7';
  const stroke = accent || '#ffffff';
  const countColor = accent ? (getNoteForegroundColor(accent) || '#ffffff') : '#ffffff';
  return (
    <span className="relative block h-full w-full" aria-hidden="true">
      <svg viewBox="0 0 30 35" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"
        style={{ filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.25))' }}>
        <path d="M15 2.5C8.2 2.5 3.5 7.7 3.5 14.1c0 6.8 7.1 15.1 11.5 18.4 4.4-3.3 11.5-11.6 11.5-18.4C26.5 7.7 21.8 2.5 15 2.5Z"
          fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <span className="absolute left-0 top-0 flex w-full items-center justify-center font-semibold leading-none"
        style={{ height: 'calc(100% - 5px)', color: countColor, fontSize: '11px', fontWeight: 600 }}>
        {Math.min(count, 99)}
      </span>
    </span>
  );
}

export default function CommentCard({ item, ctx }) {
  const { isSelected, isEditing, setEditing, updateItemData, onResizeStart, isColumnCard, isUnsorted, readOnly } = ctx;
  const attachedTarget = ctx.attachedCommentTarget || null;
  const attachedMode = Boolean(attachedTarget);
  const [attachedIsEditing, setAttachedIsEditing] = useState(false);
  const threadIsEditing = attachedMode ? attachedIsEditing : isEditing;
  const setThreadEditing = attachedMode ? setAttachedIsEditing : setEditing;
  const actions = ctx.commentActions || EMPTY_ACTIONS;
  const messages = Array.isArray(item?.data?.messages) ? item.data.messages : EMPTY_MESSAGES;
  const canWrite = !readOnly && actions.canWrite === true;
  const scopeKey = String(actions.scopeKey || '');
  const itemActions = useOptionalItemPresentationActions();
  const presentationKey = ctx.itemPresentationKey || (attachedMode
    ? `attached-comment:${scopeKey}:${attachedTarget.rootItemId}:${attachedTarget.hostItemId}:${item.id}`
    : ctx.columnId
    ? nestedItemPresentationKey(ctx.itemPresentationScope || scopeKey, ctx.columnId, item.id)
    : makeItemPresentationKey(ctx.itemPresentationScope || scopeKey, item.id));
  const scopeIdentity = JSON.stringify([scopeKey, item.id, attachedTarget?.rootItemId || null, attachedTarget?.hostItemId || null]);
  const [scopeState, setScopeState] = useState(() => ({ scopeKey: scopeIdentity, session: null, error: '', submitted: null }));
  /** @type {{scopeKey: string, sessionToken: string | null, visible: boolean}} */
  const initialComposerState = { scopeKey: scopeIdentity, sessionToken: null, visible: false };
  const [composerState, setComposerState] = useState(initialComposerState);
  const [isPopupOpen, setPopupOpen] = useState(false);
  const [popupStyle, setPopupStyle] = useState({ left: 8, top: 8, width: 270 });
  const [isSending, setSending] = useState(false);
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const closePopupRef = useRef(null);
  const pinGestureRef = useRef(null);
  const pinCleanupRef = useRef(null);
  const suppressPinClickUntilRef = useRef(0);
  const callbacksRef = useRef(null);
  const editingRef = useRef({ isEditing: threadIsEditing, setEditing: setThreadEditing });
  const replyDraftRef = useRef(null);
  const submitInFlightRef = useRef(null);
  const acceptedSubmissionsRef = useRef([]);
  const activeComposerTokenRef = useRef(null);
  const handledAttachedRequestRef = useRef(null);
  const processingAttachedRequestRef = useRef(null);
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

  const handlePinPointerDown = event => {
    if (event.button !== 0) return;
    pinCleanupRef.current?.();
    const gesture = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    pinGestureRef.current = gesture;
    const move = moveEvent => {
      if (moveEvent.pointerId === gesture.pointerId && Math.hypot(moveEvent.clientX - gesture.x, moveEvent.clientY - gesture.y) > 4) gesture.moved = true;
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      if (pinCleanupRef.current === cleanup) pinCleanupRef.current = null;
    };
    const finish = finalEvent => {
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

  const session = scopeState.scopeKey === scopeIdentity ? scopeState.session : null;
  const submitted = scopeState.scopeKey === scopeIdentity ? scopeState.submitted : null;
  const error = scopeState.scopeKey === scopeIdentity ? scopeState.error : '';
  const composerVisible = composerState.scopeKey === scopeIdentity
    && composerState.visible
    && composerState.sessionToken === session?.sessionToken;
  const setComposerVisible = useCallback((visible, sessionToken = null) => {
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
  const finishEditingForSession = useCallback(sessionToken => {
    if (!sessionToken || activeComposerTokenRef.current !== sessionToken) return false;
    if (!setComposerVisible(false, sessionToken)) return false;
    editingRef.current.setEditing?.(false);
    return true;
  }, [setComposerVisible]);
  const collapsed = attachedMode || (!isColumnCard && item.data?.collapsed === true);
  const attachedInterfaceScale = Number.isFinite(ctx.interfaceScale) && ctx.interfaceScale > 0 ? ctx.interfaceScale : 1;
  const attachedCanvasScale = Number.isFinite(ctx.transform?.scale) && ctx.transform.scale > 0 ? ctx.transform.scale : attachedInterfaceScale;
  const attachedTransformX = Number.isFinite(ctx.transform?.x) ? ctx.transform.x : 0;
  const attachedTransformY = Number.isFinite(ctx.transform?.y) ? ctx.transform.y : 0;
  const attachedVisualZoom = attachedInterfaceScale / attachedCanvasScale;
  const attachedPhysicalPin = attachedInterfaceScale <= 0.85
    ? { width: 19, height: 23, left: -10 }
    : attachedInterfaceScale <= 0.95
      ? { width: 20, height: 23, left: -11 }
      : { width: 24, height: 29, left: -12 };
  /** @type {import('react').CSSProperties | undefined} */
  const attachedVisualStyle = attachedMode ? {
    position: 'absolute',
    left: `${attachedPhysicalPin.left / attachedCanvasScale}px`,
    top: `${(2 - attachedPhysicalPin.height) / attachedCanvasScale}px`,
    width: `${attachedPhysicalPin.width / attachedInterfaceScale}px`,
    height: `${attachedPhysicalPin.height / attachedInterfaceScale}px`,
    transform: `scale(${attachedVisualZoom})`,
    transformOrigin: 'top left'
  } : undefined;
  const accent = getItemAccentColor(item.data?.color);
  const dimensionsItem = (isColumnCard || collapsed) && item.data?.collapsed === true
    ? { ...item, data: { ...item.data, collapsed: false } }
    : item;
  const dimensions = getItemDimensions(dimensionsItem);
  const pending = isSending || actions.hasPending === true;

  const setSession = useCallback(next => {
    const sessionToken = typeof next === 'function' ? null : next?.sessionToken;
    setScopeState(current => {
      const currentSession = current.scopeKey === scopeIdentity ? current.session : null;
      const nextSession = typeof next === 'function' ? next(currentSession) : next;
      const unchanged = currentSession?.sessionToken === nextSession?.sessionToken
        && currentSession?.messageId === nextSession?.messageId
        && JSON.stringify(currentSession?.content) === JSON.stringify(nextSession?.content);
      return { scopeKey: scopeIdentity, session: nextSession, error: '', submitted: unchanged ? current.submitted : null };
    });
    if (sessionToken) setComposerVisible(true, sessionToken);
  }, [scopeIdentity, setComposerVisible]);

  const setCollapsed = useCallback(value => {
    if (!canWrite || attachedMode || isColumnCard || typeof value !== 'boolean') return;
    updateItemData?.(item.id, current => current.collapsed === value ? current : { ...current, collapsed: value });
  }, [attachedMode, canWrite, isColumnCard, item.id, updateItemData]);
  const setAccent = useCallback(value => {
    if (!canWrite || value !== null && !isItemAccentColor(value)) return;
    updateItemData?.(item.id, current => current.color === value ? current : { ...current, color: value });
  }, [canWrite, item.id, updateItemData]);

  const entry = useMemo(() => ({
    type: 'comment', itemId: item.id, containerId: ctx.columnId || null,
    accentColor: item.data?.color || null,
    ...(!isColumnCard ? { collapsed: item.data?.collapsed === true, setCollapsed: value => callbacksRef.current?.setCollapsed?.(value) } : {}),
    setAccent: value => callbacksRef.current?.setAccent?.(value),
  }), [ctx.columnId, isColumnCard, item.data?.collapsed, item.data?.color, item.id]);

  useLayoutEffect(() => { callbacksRef.current = { setAccent, setCollapsed }; }, [setAccent, setCollapsed]);
  useLayoutEffect(() => {
    if (attachedMode || !itemActions || !canWrite || !presentationKey) return undefined;
    itemActions.registerItemPresentation(presentationKey, entry);
    return () => itemActions.unregisterItemPresentation(presentationKey, entry);
  }, [attachedMode, canWrite, entry, itemActions, presentationKey]);

  useEffect(() => {
    setScopeState({ scopeKey: scopeIdentity, session: null, error: '', submitted: null });
    replyDraftRef.current = null;
    submitInFlightRef.current = null;
    acceptedSubmissionsRef.current = [];
    activeComposerTokenRef.current = null;
    setComposerVisible(false);
    setPopupOpen(false);
    setSending(false);
  }, [scopeIdentity, setComposerVisible]);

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
    const saved = messages.find(message => message.id === submitted.messageId);
    if (!saved) return;
    const acknowledged = submitted.type === 'comment.post'
      || JSON.stringify(saved.content) === JSON.stringify(submitted.content);
    if (acknowledged) {
      if (session?.messageId === submitted.messageId && session.sessionToken === submitted.sessionToken && submitted.type === 'comment.post') replyDraftRef.current = null;
      if (session?.messageId === submitted.messageId && session.sessionToken === submitted.sessionToken) finishEditingForSession(submitted.sessionToken);
      setScopeState(current => {
        if (current.scopeKey !== scopeIdentity
          || current.submitted?.messageId !== submitted.messageId
          || current.submitted?.sessionToken !== submitted.sessionToken) return current;
        const matchingSession = current.session?.messageId === submitted.messageId
          && current.session?.sessionToken === submitted.sessionToken;
        return { ...current, ...(matchingSession ? { session: null } : {}), submitted: null, error: '' };
      });
    }
  }, [finishEditingForSession, messages, scopeIdentity, session, submitted]);

  const submit = useCallback(() => {
    if (submitInFlightRef.current?.scopeKey === scopeIdentity) return submitInFlightRef.current.promise;
    const currentSession = session;
    if (!canWrite || !currentSession || pending || typeof actions.send !== 'function') return Promise.resolve(false);
    const commandType = currentSession.kind === 'edit' ? 'comment.edit' : 'comment.post';
    const acceptedKey = JSON.stringify([
      scopeIdentity,
      currentSession.sessionToken || currentSession.messageId,
      commandType,
      currentSession.messageId,
      currentSession.content
    ]);
    if (acceptedSubmissionsRef.current.includes(acceptedKey)) return Promise.resolve(true);
    const validationError = validateCommentMessageContent(currentSession.content);
    if (validationError) {
      setScopeState(current => current.scopeKey === scopeIdentity ? { ...current, error: validationError } : current);
      return Promise.resolve(false);
    }
    if (currentSession.kind === 'edit' && JSON.stringify(currentSession.content) === JSON.stringify(currentSession.originalContent)) {
      finishEditingForSession(currentSession.sessionToken);
      setScopeState(current => current.scopeKey === scopeIdentity && current.session?.sessionToken === currentSession.sessionToken
        ? { ...current, session: null, submitted: null, error: '' }
        : current);
      return Promise.resolve(true);
    }
    setSending(true);
    setScopeState(current => current.scopeKey === scopeIdentity
      ? { ...current, error: '', submitted: { type: commandType, sessionToken: currentSession.sessionToken, messageId: currentSession.messageId, content: currentSession.content } }
      : current);
    const command = {
      type: commandType,
      itemId: attachedTarget?.rootItemId || ctx.columnId || item.id,
      ...(attachedTarget?.cardId ? { cardId: attachedTarget.cardId } : ctx.columnId ? { cardId: item.id } : {}),
      ...(attachedTarget ? { threadId: item.id } : {}),
      messageId: currentSession.messageId,
      content: currentSession.content
    };
    const requestScope = scopeIdentity;
    const promise = (async () => {
      try {
        const accepted = await actions.send(command);
        if (!mountedRef.current || latestScopeRef.current !== requestScope) return false;
        if (accepted) {
          acceptedSubmissionsRef.current = [...acceptedSubmissionsRef.current.filter(key => key !== acceptedKey), acceptedKey].slice(-4);
          finishEditingForSession(currentSession.sessionToken);
          setScopeState(current => current.scopeKey === requestScope
            ? { ...current, ...(current.session?.messageId === currentSession.messageId && current.session?.sessionToken === currentSession.sessionToken ? { session: null } : {}), error: '' }
            : current);
          if (currentSession.kind === 'post' || currentSession.kind === 'initial') replyDraftRef.current = null;
          return true;
        }
        setScopeState(current => current.scopeKey === requestScope
          ? { ...current, error: 'The comment was not confirmed. Retry to send the same message.' }
          : current);
        return false;
      } catch (sendError) {
        if (mountedRef.current && latestScopeRef.current === requestScope) {
          setScopeState(current => current.scopeKey === requestScope
            ? { ...current, error: sendError?.message || 'The comment could not be sent. Retry to send the same message.' }
            : current);
        }
        return false;
      } finally {
        if (mountedRef.current && latestScopeRef.current === requestScope) setSending(false);
        if (submitInFlightRef.current?.promise === promise) submitInFlightRef.current = null;
      }
    })();
    submitInFlightRef.current = { scopeKey: scopeIdentity, messageId: currentSession.messageId, promise };
    return promise;
  }, [actions, attachedTarget, canWrite, ctx.columnId, finishEditingForSession, item.id, pending, scopeIdentity, session]);

  const finishComposer = useCallback(() => {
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
    finishEditingForSession(session.sessionToken);
    return Promise.resolve(true);
  }, [finishEditingForSession, pending, scopeIdentity, session, submit]);

  const finishPopupSession = useCallback(() => {
    if (!attachedMode || session?.kind === 'edit' || !session) return finishComposer();
    if (getNoteText({ content: session.content }).trim()) return submit();
    return finishComposer();
  }, [attachedMode, finishComposer, session, submit]);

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
    if (canRemove && ctx.removeAttachedThread()) setPopupOpen(false);
    finishEditingForSession(session.sessionToken);
    return true;
  }, [actions.actorId, attachedMode, canWrite, ctx, finishEditingForSession, item.data?.creatorId, messages.length, pending, session]);

  const deleteEditedMessage = useCallback(message => {
    if (!attachedMode || !canWrite || pending || !session || session.kind !== 'edit'
      || session.messageId !== message.id || getNoteText({ content: session.content }).trim()
      || typeof actions.send !== 'function') return Promise.resolve(false);
    if (submitInFlightRef.current?.scopeKey === scopeIdentity) return submitInFlightRef.current.promise;
    const command = {
      type: 'comment.delete',
      itemId: attachedTarget.rootItemId,
      ...(attachedTarget.cardId ? { cardId: attachedTarget.cardId } : {}),
      threadId: item.id,
      messageId: message.id
    };
    const requestScope = scopeIdentity;
    const sessionToken = session.sessionToken;
    setSending(true);
    const promise = (async () => {
      try {
        const accepted = await actions.send(command);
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
            ? { ...current, error: deleteError?.message || 'The comment could not be deleted. Retry to delete it.' }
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

  const handleEmptyMessageBackspace = useCallback(message => {
    if (!attachedMode || !canWrite || pending || !session || session.kind !== 'edit'
      || session.messageId !== message.id || typeof actions.send !== 'function') return false;
    void deleteEditedMessage(message);
    return true;
  }, [actions.send, attachedMode, canWrite, deleteEditedMessage, pending, session]);

  const beginReply = useCallback(async () => {
    const expectedScope = scopeIdentity;
    const finishedEdit = session?.kind === 'edit';
    if (finishedEdit && !(await finishComposer())) return false;
    if (!mountedRef.current || latestScopeRef.current !== expectedScope || !latestCanWriteRef.current) return false;
    if (pending && !finishedEdit) return false;
    const draft = replyDraftRef.current;
    const nextSession = session?.kind !== 'edit' && session
      ? { ...session, kind: 'post' }
      : draft || { kind: 'post', sessionToken: createId(), messageId: createId(), content: createNoteContent() };
    replyDraftRef.current = nextSession;
    setThreadEditing?.(true);
    setSession(nextSession);
    return true;
  }, [finishComposer, pending, scopeIdentity, session, setSession, setThreadEditing]);
  const beginEdit = async message => {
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
    if (!attachedMode || !canWrite) return;
    const request = actions.attachedOpenRequest;
    if (!request || request.scopeKey !== scopeKey || request.scopeToken !== actions.scopeToken || request.threadId !== item.id
      || request.rootItemId !== attachedTarget.rootItemId || request.hostItemId !== attachedTarget.hostItemId
      || handledAttachedRequestRef.current === request.token
      || processingAttachedRequestRef.current === request.token) return;
    setPopupOpen(true);
    if (request.reply) {
      processingAttachedRequestRef.current = request.token;
      void beginReply().then(started => {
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

  const positionPopup = useCallback(() => {
    const anchor = triggerRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const attachedPopupWidth = 340 * attachedInterfaceScale - 2;
    const width = Math.max(1, Math.min(attachedMode ? attachedPopupWidth : dimensions.width, window.innerWidth - 16));
    const height = popupRef.current?.getBoundingClientRect().height || 300;
    const mobile = window.innerWidth < 640;
    const left = Math.max(8, Math.min(attachedMode && !mobile ? anchor.right + 15 : anchor.left, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(attachedMode && mobile ? anchor.bottom + 15 : attachedMode ? anchor.top : anchor.bottom + 6, window.innerHeight - height - 8));
    setPopupStyle({ left, top, width });
  }, [attachedInterfaceScale, attachedMode, dimensions.width]);

  useLayoutEffect(() => {
    if (!isPopupOpen) return undefined;
    positionPopup();
    const observer = typeof ResizeObserver === 'function' && popupRef.current
      ? new ResizeObserver(positionPopup) : null;
    if (observer && popupRef.current) observer.observe(popupRef.current);
    window.addEventListener('resize', positionPopup);
    window.addEventListener('scroll', positionPopup, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', positionPopup);
      window.removeEventListener('scroll', positionPopup, true);
    };
  }, [attachedCanvasScale, attachedTransformX, attachedTransformY, isPopupOpen, positionPopup, session, messages.length]);

  const closePopup = useCallback(async (restoreFocus = true) => {
    const expectedScope = scopeIdentity;
    const finished = await finishPopupSession();
    if (!finished) return false;
    if (!mountedRef.current || latestScopeRef.current !== expectedScope) return false;
    setPopupOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
    return true;
  }, [finishPopupSession, scopeIdentity]);
  useLayoutEffect(() => { closePopupRef.current = closePopup; }, [closePopup]);

  useEffect(() => {
    if (!isPopupOpen) return undefined;
    const outside = event => {
      const inTrigger = Boolean(triggerRef.current?.contains(event.target));
      const inPopup = Boolean(popupRef.current?.contains(event.target));
      const target = event.target instanceof Element ? event.target : null;
      const mentionListbox = target?.closest('[data-note-mention-listbox]');
      const editorListboxId = popupRef.current?.querySelector('.note-rich-editor[aria-controls]')
        ?.getAttribute('aria-controls');
      const inPopupMentionListbox = Boolean(mentionListbox && editorListboxId
        && mentionListbox.id === editorListboxId);
      if (inTrigger || inPopup || inPopupMentionListbox) return;
      void closePopupRef.current?.(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [isPopupOpen]);

  useEffect(() => {
    if (!isPopupOpen || session) return undefined;
    const frame = requestAnimationFrame(() => popupRef.current?.querySelector('button:not(:disabled)')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isPopupOpen, session]);

  const renderThread = () => (
    <div className="flex min-w-0 flex-col gap-3">
      {messages.map(message => (
        <CommentMessage
          key={message.id}
          message={message}
          actorId={actions.actorId}
          canWrite={canWrite}
          pending={pending}
          editing={composerVisible && session?.kind === 'edit' && session.messageId === message.id}
          content={session?.kind === 'edit' && session.messageId === message.id ? session.content : message.content}
          error={error}
          presentationKey={presentationKey}
          onEdit={beginEdit}
          onChange={content => setSession(current => current?.kind === 'edit' && current.messageId === message.id ? { ...current, content } : current)}
          onSave={finishComposer}
          onEscape={attachedMode ? handleAttachedEscape : undefined}
          onEmptyBackspace={attachedMode ? () => handleEmptyMessageBackspace(message) : undefined}
          emptyBackspaceBehavior={attachedMode ? 'native-comment' : undefined}
        />
      ))}
      {canWrite && !pending && messages.length > 0 && (!composerVisible || session?.kind === 'edit') && (
        <button type="button" data-note-toolbar className="inline-flex w-fit items-center gap-1 rounded px-2 py-1 text-xs hover:bg-black/5" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={beginReply}>
          <Reply size={13} aria-hidden="true" />Reply
        </button>
      )}
      {canWrite && !pending && messages.length === 0 && !composerVisible && (
        <button type="button" data-note-toolbar className="rounded px-2 py-1 text-sm hover:bg-black/5" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={beginReply}>{session ? 'Continue draft' : 'Add a comment'}</button>
      )}
      {canWrite && composerVisible && session?.kind !== 'edit' && (
        <CommentComposer
          session={session}
          authorName={actions.authorName}
          pending={pending}
          error={error}
          onChange={content => setSession(current => current && current.kind !== 'edit' ? { ...current, content } : current)}
          onSubmit={submit}
          onFinish={finishComposer}
          onEscape={attachedMode ? handleAttachedEscape : undefined}
          onEmptyBackspace={attachedMode ? handleEmptyReplyBackspace : undefined}
          emptyBackspaceBehavior={attachedMode ? 'native-comment' : undefined}
          presentationKey={presentationKey}
        />
      )}
    </div>
  );

  const style = collapsed ? { width: COMMENT_COLLAPSED_DIMENSIONS.width, height: COMMENT_COLLAPSED_DIMENSIONS.height, minHeight: COMMENT_COLLAPSED_DIMENSIONS.height, background: 'transparent', border: 0, boxShadow: 'none' }
    : { ...(isUnsorted ? { width: '100%' } : { width: dimensions.width }), height: 'auto', minHeight: Math.max(getDefaultItemDimensions('comment').height, dimensions.height), background: 'var(--mila-board-unsorted-bg)', borderColor: 'var(--mila-card-border)' };

  return (
    <div data-comment-thread data-item-presentation-owner-id={item.id} className={`relative box-border ${collapsed ? '' : 'rounded border shadow-sm'} ${isSelected && !collapsed ? 'ring-2 ring-white shadow-lg' : ''}`}
      style={style} onFocusCapture={() => { if (canWrite) itemActions?.setActiveItemPresentation(presentationKey); }}>
      {collapsed ? (
        <button ref={triggerRef} type="button" aria-label={`Open ${messages.length} comment${messages.length === 1 ? '' : 's'}`} aria-haspopup="dialog" aria-expanded={isPopupOpen}
          data-comment-pin-trigger className={`${attachedMode ? 'absolute inline-flex items-center justify-center' : 'flex h-full w-full items-center justify-center'} rounded-sm focus-visible:outline focus-visible:outline-2`}
          style={attachedVisualStyle}
          onPointerDown={handlePinPointerDown}
          onClick={event => {
            if (event.detail !== 0 && Date.now() < suppressPinClickUntilRef.current) return;
            if (attachedMode) {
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
              <Pin size={18} aria-hidden="true" />
              {messages.length > 0 && <span className="absolute -right-2 -top-2 min-w-4 rounded-full px-1 text-[9px]" style={{ background: 'var(--mila-topbar-bg)', color: 'var(--mila-topbar-text)' }}>{messages.length}</span>}
            </span>
          )}
        </button>
      ) : (
        <>
          {accent && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: accent }} />}
          <div className="min-w-0 p-3">
            {messages.length ? renderThread() : canWrite ? (composerVisible
              ? (session?.kind === 'edit' ? renderThread() : <CommentComposer session={session} authorName={actions.authorName} pending={pending} error={error}
                onChange={content => setSession(current => current && current.kind !== 'edit' ? { ...current, content } : current)} onSubmit={submit} onFinish={finishComposer} onEscape={attachedMode ? handleAttachedEscape : undefined} onEmptyBackspace={attachedMode ? handleEmptyReplyBackspace : undefined} emptyBackspaceBehavior={attachedMode ? 'native-comment' : undefined} presentationKey={presentationKey} />)
              : <button type="button" data-note-toolbar className="rounded px-2 py-1 text-sm hover:bg-black/5" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={beginReply} disabled={pending}>{session ? 'Continue draft' : 'Add a comment'}</button>)
              : <p className="text-sm" style={{ color: 'var(--mila-sidebar-label)' }}>No comments yet.</p>}
          </div>
          {!readOnly && !isColumnCard && !isUnsorted && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => onResizeStart(event, item)} />}
        </>
      )}
      {isPopupOpen && collapsed && createPortal(
        <section ref={popupRef} role="dialog" aria-label="Comments" data-note-toolbar tabIndex={-1}
          className="fixed z-[120] max-h-[min(80vh,520px)] overflow-y-auto rounded-md border p-3 shadow-xl focus-visible:outline focus-visible:outline-2"
          style={{ ...popupStyle, width: popupStyle.width || dimensions.width, background: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
          onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              if (event.target instanceof Element && event.target.closest('.note-rich-editor')) return;
              void closePopup();
            }
            else if (event.key === 'Tab') {
              event.stopPropagation();
              const focusable = [...(popupRef.current?.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])') || [])];
              if (!focusable.length) { event.preventDefault(); popupRef.current?.focus(); }
              else if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); }
              else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0]?.focus(); }
            } else event.stopPropagation();
          }}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">Comments</h2>
            <button type="button" aria-label="Close comments" className="rounded p-1 hover:bg-black/5" onClick={() => { void closePopup(); }}><X size={15} /></button>
          </div>
          {renderThread()}
        </section>, document.body
      )}
    </div>
  );
}
