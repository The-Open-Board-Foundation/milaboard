import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { MessageCircle, Pen, Save, Trash2, X } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { appendDrawingPoint, createDrawingStroke } from '../../../shared/domain/drawingStrokes';
import { createAnnotationData, groupAnnotationStrokes } from '../../lib/annotationGeometry';
import { createId } from '../../../shared/id';
import { placeItemsAtCenter, placeItemsAtPoint } from '../boards/itemPlacement';
import { clientToWorld, getItemSize } from '../canvas/interactions/geometry';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { hasOwnerPreviewFeedbackArchiveFailure, OWNER_PREVIEW_FEEDBACK_ARCHIVE_STATUS_EVENT,
  clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft } from './ownerPreviewFeedbackArchive';
import {
  clearOwnerPreviewFeedbackFlight,
  listOwnerPreviewFeedbackFlights,
  markOwnerPreviewFeedbackFlightUnknown,
  markOwnerPreviewFeedbackFlightRejected,
  makeOwnerPreviewFeedbackRequest,
  readOwnerPreviewFeedbackFlight,
  storeOwnerPreviewFeedbackFlight
} from './ownerPreviewFeedback';
import { normalizeOwnerPreviewReactionTarget } from './ownerPreviewFeedback';
import {
  listOwnerPreviewEditFlights
} from './ownerPreviewEditRecovery';
import MissingOwnerPreviewEditRecovery from './MissingOwnerPreviewEditRecovery';
import OwnerPreviewFeedbackRecovery from './OwnerPreviewFeedbackRecovery';
import { normalizeOwnerPreviewCommentTarget } from './ownerPreviewCommentTarget';
import { supportsItemReactions } from '../../../shared/domain/itemTypes';
import { isOwnerPreviewFeedbackLeaseCurrent, persistOwnerPreviewFeedbackSnapshot,
  prepareOwnerPreviewFeedbackWriter, subscribeOwnerPreviewFeedbackCoordination } from './ownerPreviewFeedbackCoordination';
import { publishPreviewFeedbackOperationsPath } from '../../../shared/api/routes';
import { ICON_SIZE } from '../../lib/uiScale';
import { COMMENT_DRAG_TYPE } from '../../../shared/domain/clipboardTypes';
import { Banner, Button, Textarea } from '@the-open-board-foundation/milaboard-design/react';

const textForError = (error: any) => error?.status === 401
  ? 'Preview sign in expired. Sign in again, then retry the saved request.'
  : error?.status === 403
    ? 'Preview feedback is disabled. The saved request is still available for an exact retry.'
    : error?.status === 409
      ? 'The board changed before this request was accepted. Reload Preview before you start a new request.'
      : error?.message || 'The request could not be confirmed. Retry the saved request.';

const initialState = Object.freeze({ commentOpen: false, commentText: '', commentFlight: null,
  commentPosition: null,
  drawStrokes: [], drawActive: false, drawFlight: null, busyKind: null, notice: '', scopeKey: null,
  commentStorageError: '', commentInvalidRaw: null, commentCanRecover: false,
  drawStorageError: '', drawInvalidRaw: null, drawCanRecover: false });

const hasCommentMessage = (thread: any, messageId: any) => thread?.type === 'comment'
  && Array.isArray(thread.data?.messages) && thread.data.messages.some((message: any) => message?.id === messageId);

const ownerPreviewCommentTargetThread = (items: any, targetValue: any, threadId: any) => {
  const target = targetValue ? normalizeOwnerPreviewCommentTarget(targetValue) : { itemId: threadId };
  if (!target) return false;
  const rootItem = items.find((item: any) => item?.id === target.itemId);
  const host = target.threadId
    ? target.cardId
      ? rootItem?.type === 'column' ? rootItem.data?.cards?.find((card: any) => card?.id === target.cardId) : null
      : rootItem
    : null;
  const thread = target.threadId
    ? Array.isArray(host?.data?.attachedComments)
      ? host.data.attachedComments.find((comment: any) => comment?.id === target.threadId) : null
    : target.cardId
      ? rootItem?.type === 'column'
        ? rootItem.data?.cards?.find((card: any) => card?.id === target.cardId && card?.type === 'comment') : null
      : rootItem?.type === 'comment' ? rootItem : null;
  if (thread?.id !== threadId || thread.taskId !== target.taskId) return null;
  if (target.taskId !== undefined && (host?.type !== 'todo'
      || !host.data?.tasks?.some((task: any) => task?.id === target.taskId))) return null;
  return thread;
};

const ownerPreviewEditTargetExists = (items: any, record: any) => {
  const thread = ownerPreviewCommentTargetThread(items, record.target, record.threadId);
  return hasCommentMessage(thread, record.messageId);
};
const ownerPreviewReactionTargetExists = (items: any, targetValue: any) => {
  const target = normalizeOwnerPreviewReactionTarget(targetValue);
  if (!target) return false;
  const host = items.find((item: any) => item?.id === target.itemId);
  if (!host) return false;
  if (!target.cardId) return supportsItemReactions(host.type);
  const card = host.type === 'column' ? host.data?.cards?.find((value: any) => value?.id === target.cardId) : null;
  return Boolean(card && supportsItemReactions(card.type));
};
const feedbackReducer = (state: any, action: any) => {
  if (action.type === 'hydrate') return { ...initialState, ...action.value };
  if (action.type === 'set') {
    const current = state.scopeKey === action.scopeKey ? state : { ...initialState, scopeKey: action.scopeKey };
    return { ...current, [action.key]: typeof action.value === 'function'
      ? action.value(current[action.key]) : action.value };
  }
  return state;
};

const worldPoint = (event: any, boardRef: any, transform: any) => {
  const rect = boardRef.current?.getBoundingClientRect();
  if (!rect || !Number.isFinite(transform?.scale) || transform.scale <= 0) return null;
  return {
    x: (event.clientX - rect.left - transform.x) / transform.scale,
    y: (event.clientY - rect.top - transform.y) / transform.scale,
    pressure: event.pointerType === 'pen' ? event.pressure : 0
  };
};


export default function useOwnerPreviewFeedback({ actorId, route, payload, boardRef, transform, onSaved }: any) {
  const [state, dispatch] = useReducer(feedbackReducer, initialState);
  const scope = `${actorId || ''}\u0000${route?.rootId || ''}\u0000${payload?.boardId || ''}`;
  const rootId = route?.rootId;
  const boardId = payload?.boardId;
  const scopedState = state.scopeKey === scope ? state : { ...initialState, scopeKey: scope };
  const { commentOpen, commentText, commentFlight, commentPosition, drawStrokes, drawActive, drawFlight, busyKind, notice,
    commentStorageError, commentInvalidRaw, commentCanRecover, drawStorageError, drawInvalidRaw, drawCanRecover } = scopedState;
  const setValue = (key: any, value: any) => dispatch({ type: 'set', key, value, scopeKey: scope });
  const setCommentOpen = (value: any) => setValue('commentOpen', value);
  const setCommentText = (value: any) => setValue('commentText', value);
  const setCommentFlight = (value: any) => setValue('commentFlight', value);
  const setCommentPosition = (value: any) => setValue('commentPosition', value);
  const setDrawStrokes = (value: any) => setValue('drawStrokes', value);
  const setDrawActive = (value: any) => setValue('drawActive', value);
  const setDrawFlight = (value: any) => setValue('drawFlight', value);
  const setBusyKind = (value: any) => setValue('busyKind', value);
  const setNotice = useCallback((value: any) => dispatch({ type: 'set', key: 'notice', value, scopeKey: scope }), [scope]);
  useEffect(() => {
    const identity = { actorId, rootId: route?.rootId, boardId: payload?.boardId, kind: 'comment' };
    const drawIdentity = { ...identity, kind: 'draw' };
    const failed = hasOwnerPreviewFeedbackArchiveFailure(identity) || hasOwnerPreviewFeedbackArchiveFailure(drawIdentity);
    if (failed) dispatch({ type: 'set', key: 'notice', value: 'Shared recovery storage is unavailable. This draft is saved in this tab. New requests are blocked until the archive is available.', scopeKey: scope });
    const onArchiveStatus = (event: any) => {
      const detail = event.detail;
      if (detail?.actorId !== identity.actorId || detail.rootId !== identity.rootId || detail.boardId !== identity.boardId
          || !['comment', 'draw'].includes(detail.kind)) return;
      if (detail.phase === 'failed') dispatch({ type: 'set', key: 'notice', value: 'Shared recovery storage is unavailable. This draft is saved in this tab. New requests are blocked until the archive is available.', scopeKey: scope });
      else if (!hasOwnerPreviewFeedbackArchiveFailure(identity) && !hasOwnerPreviewFeedbackArchiveFailure(drawIdentity)) dispatch({ type: 'set', key: 'notice', value: '', scopeKey: scope });
    };
    window.addEventListener(OWNER_PREVIEW_FEEDBACK_ARCHIVE_STATUS_EVENT, onArchiveStatus);
    return () => window.removeEventListener(OWNER_PREVIEW_FEEDBACK_ARCHIVE_STATUS_EVENT, onArchiveStatus);
  }, [actorId, route?.rootId, payload?.boardId, scope]);
  const liveDrawRef = useRef<any>(null);
  const drawStrokesRef = useRef(drawStrokes);
  const drawStrokesScopeRef = useRef(scope);
  const scopeRef = useRef(scope);
  const sendLockRef = useRef(false);
  const flightRefs = useRef<any>({ comment: { scope, flight: null }, draw: { scope, flight: null } });
  const writerRefs = useRef({ comment: null, draw: null });
  const persistQueuesRef = useRef({ comment: Promise.resolve(), draw: Promise.resolve() });
  const volatileDrawDraftsRef = useRef(new Map<any, any>());
  const commentDragRef = useRef<any>(null);
  const suppressCommentClickRef = useRef(false);
  const persistDrawDraftForScope = ({ scope: draftScope, actor: draftActor, rootId: draftRootId, boardId: draftBoardId, strokes }: any) => {
    if (!draftActor || !draftRootId || !draftBoardId || !Array.isArray(strokes) || strokes.length === 0) return true;
    const current = readOwnerPreviewFeedbackFlight(draftActor, draftRootId, draftBoardId, 'draw');
    if (current?.invalid) {
      volatileDrawDraftsRef.current.set(draftScope, { actor: draftActor, rootId: draftRootId, boardId: draftBoardId, draft: { strokes } });
      return true;
    }
    if (current?.request) return true;
    const raw = storeOwnerPreviewFeedbackFlight(draftActor, draftRootId, draftBoardId, 'draw', null, { strokes }, { mirror: false });
    if (raw) volatileDrawDraftsRef.current.delete(draftScope);
    else volatileDrawDraftsRef.current.set(draftScope, { actor: draftActor, rootId: draftRootId, boardId: draftBoardId,
      draft: { strokes } });
    return true;
  };
  const persistCoordinatedSnapshot = useCallback((kind: any, raw: any, snapshotScope = scope) => {
    const task = async () => {
      const identity = { actorId, rootId, boardId, kind, raw };
      let writer = (writerRefs.current as any)[kind];
      if (writer?.scope !== snapshotScope || !writer.lease) {
        const prepared = await prepareOwnerPreviewFeedbackWriter({ ...identity, snapshotSequence: 1 });
        if (!prepared.ready) throw new Error('Shared recovery storage could not reserve this exact draft. It remains saved in this tab and was not sent.');
        writer = { scope: snapshotScope, lease: prepared.lease, archive: prepared.archive, sequence: prepared.snapshotSequence };
        (writerRefs.current as any)[kind] = writer;
      }
      const current = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, kind);
      if (!current || current.invalid || current.raw !== raw) throw new Error('The saved draft changed before shared storage could confirm it.');
      const sequence = writer.sequence + 1;
      const saved = await persistOwnerPreviewFeedbackSnapshot({ ...identity, snapshotSequence: sequence }, writer.lease);
      const latestWriter = (writerRefs.current as any)[kind];
      if (latestWriter !== writer || latestWriter.scope !== snapshotScope) throw new Error('Another feedback writer took over this draft.');
      latestWriter.lease = saved.lease;
      latestWriter.archive = saved.record;
      latestWriter.sequence = sequence;
      const after = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, kind);
      if (!after || after.invalid || after.raw !== raw || !await isOwnerPreviewFeedbackLeaseCurrent(latestWriter.lease)) {
        throw new Error('The exact draft is not durably saved under its current writer.');
      }
      return { ...latestWriter };
    };
    const previous = (persistQueuesRef.current as any)[kind] || Promise.resolve();
    const pending = previous.catch(() => {}).then(task);
    (persistQueuesRef.current as any)[kind] = pending;
    return pending;
  }, [actorId, rootId, boardId, scope]);
  useLayoutEffect(() => {
    scopeRef.current = scope;
    return () => {
      const strokes = drawStrokesScopeRef.current === scope ? drawStrokesRef.current : [];
      persistDrawDraftForScope({ scope, actor: actorId, rootId: route?.rootId, boardId: payload?.boardId, strokes });
      if (liveDrawRef.current?.scope === scope) liveDrawRef.current = null;
    };
  }, [scope, actorId, route?.rootId, payload?.boardId]);
  useEffect(() => subscribeOwnerPreviewFeedbackCoordination((changedActor: any) => {
    if (changedActor !== actorId) return;
    for (const kind of ['comment', 'draw']) {
      const observed = (writerRefs.current as any)[kind];
      if (observed?.scope !== scope || !observed.lease) continue;
      void isOwnerPreviewFeedbackLeaseCurrent(observed.lease).then(current => {
        if (!current && scopeRef.current === scope) setNotice('Another recovery action took over this feedback scope. The saved copy remains and this tab will not send it.');
      }).catch(() => {
        if (scopeRef.current === scope) setNotice('Shared recovery storage could not confirm the active writer. No request was sent.');
      });
    }
  }), [actorId, scope, setNotice]);
  const canWrite = Boolean(actorId && route?.mode === 'preview' && payload?.previewFeedbackEnabled === true
    && typeof payload?.operationEpoch === 'string' && Number.isSafeInteger(payload?.revision));
  const feedbackRecords = actorId && route?.mode === 'preview' && route?.rootId
    ? listOwnerPreviewFeedbackFlights(actorId, route.rootId) : [];
  const availableCommentItems = Array.isArray(payload?.items) ? payload.items : [];
  const recoveryRecords = feedbackRecords.filter(record => !canWrite
    || record.kind === 'reply' && !ownerPreviewCommentTargetThread(availableCommentItems,
      record.target || record.scopeId, record.draft?.threadId)
    || record.kind === 'reaction' && !ownerPreviewReactionTargetExists(availableCommentItems, record.target || record.scopeId));
  const savedEditFlights = actorId && route?.mode === 'preview' && route.rootId && payload?.boardId
    ? listOwnerPreviewEditFlights(actorId, route.rootId, payload.boardId) : [];
  const missingEditFlights = savedEditFlights.filter(record =>
    !ownerPreviewEditTargetExists(availableCommentItems, record));

  useEffect(() => {
    if (state.scopeKey !== scope) return;
    if (liveDrawRef.current?.scope !== scope) liveDrawRef.current = null;
    drawStrokesRef.current = drawStrokes;
    drawStrokesScopeRef.current = scope;
  }, [drawStrokes, scope, state.scopeKey]);

  useEffect(() => {
    if (!actorId || !route?.rootId || !payload?.boardId) {
      dispatch({ type: 'hydrate', value: { ...initialState, scopeKey: scope } });
      return;
    }
    const comment = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'comment');
    const draw = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'draw');
    writerRefs.current = { comment: null, draw: null };
    if (comment && !comment.invalid) void persistCoordinatedSnapshot('comment', comment.raw, scope).catch((error: any) => {
      if (scopeRef.current === scope) setNotice(error?.message || 'Shared Comment recovery storage is unavailable.');
    });
    if (draw && !draw.invalid) void persistCoordinatedSnapshot('draw', draw.raw, scope).catch((error: any) => {
      if (scopeRef.current === scope) setNotice(error?.message || 'Shared drawing recovery storage is unavailable.');
    });
    flightRefs.current = {
      comment: { scope, flight: !comment?.invalid && comment?.request ? comment : null },
      draw: { scope, flight: !draw?.invalid && draw?.request ? draw : null }
    };
    const savedCommentPosition = comment?.draft?.position
      || (Number.isFinite(comment?.request?.operations?.[0]?.item?.x)
        && Number.isFinite(comment?.request?.operations?.[0]?.item?.y)
        ? { x: comment.request.operations[0].item.x, y: comment.request.operations[0].item.y } : null);
    const volatileDraw = volatileDrawDraftsRef.current.get(scope) || null;
    dispatch({ type: 'hydrate', value: {
      scopeKey: scope,
      commentText: typeof comment?.draft?.text === 'string' ? comment.draft.text : '',
      commentPosition: savedCommentPosition,
      commentFlight: !comment?.invalid && comment?.request ? comment : null,
      drawStrokes: Array.isArray(draw?.draft?.strokes) ? draw.draft.strokes
        : Array.isArray(volatileDraw?.draft?.strokes) ? volatileDraw.draft.strokes : [],
      drawFlight: !draw?.invalid && draw?.request ? draw
        : volatileDraw?.request ? { request: volatileDraw.request, draft: volatileDraw.draft, rejected: true } : null,
      drawActive: Boolean(!draw?.invalid && draw?.request || draw?.draft?.strokes?.length || volatileDraw?.draft?.strokes?.length),
      commentOpen: Boolean(!comment?.invalid && comment?.request || comment?.draft?.text || comment?.draft?.position),
      commentStorageError: comment?.invalid ? comment.error : '',
      commentInvalidRaw: comment?.invalid ? comment.raw : null,
      commentCanRecover: Boolean(comment?.invalid && comment.draft),
      drawStorageError: draw?.invalid ? draw.error : '',
      drawInvalidRaw: draw?.invalid ? draw.raw : null,
      drawCanRecover: Boolean(draw?.invalid && draw.draft)
    } });
  }, [actorId, route?.rootId, payload?.boardId, scope, persistCoordinatedSnapshot, setNotice]);

  const saveDraft = (kind: any, draft: any) => {
    if (!actorId || !route?.rootId || !payload?.boardId) return false;
    if ((kind === 'comment' && commentStorageError) || (kind === 'draw' && drawStorageError)) {
      setNotice('The saved record is invalid and was left unchanged. Copy or recover it before saving new data.');
      return false;
    }
    const stored = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind);
    if (stored?.invalid) {
      setNotice('The saved record is invalid and was left unchanged. Copy or recover it before saving new data.');
      return false;
    }
    const refState = (flightRefs.current as any)[kind];
    const currentFlight = refState?.scope === scope ? refState.flight
      : kind === 'comment' ? commentFlight : drawFlight;
    if (currentFlight?.request && !currentFlight.rejected) return false;
    if (stored?.request && !stored.rejected) {
      (flightRefs.current as any)[kind] = { scope, flight: stored };
      return false;
    }
    const preserveRejectedRequest = Boolean(currentFlight?.request && currentFlight.rejected);
    const request = preserveRejectedRequest ? currentFlight.request
      : stored?.request && stored.rejected ? stored.request : null;
    const rejected = Boolean(request);
    const raw = storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind, request, draft,
      { rejected, mirror: false });
    if (!raw) {
      setNotice('Browser storage is not available. The draft was not sent.');
      return false;
    }
    const flight = { raw, request, draft, rejected };
    (flightRefs.current as any)[kind] = { scope, flight };
    if (kind === 'comment') setCommentFlight(flight);
    else setDrawFlight(flight);
    void persistCoordinatedSnapshot(kind, raw).catch((error: any) => {
      if (scopeRef.current === scope) setNotice(error?.message || 'The shared draft could not be confirmed. It was not sent.');
    });
    return true;
  };

  const canBeginFeedbackRequest = (kind: any) => {
    const stored = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind);
    const current = (flightRefs.current as any)[kind];
    const scopedFlight = current?.scope === scope ? current.flight : null;
    if (stored?.invalid) {
      setNotice('The saved record is invalid and was left unchanged. Recover or remove it before starting a request.');
      return false;
    }
    if (!stored?.request) {
      if (scopedFlight?.request && !scopedFlight.rejected) {
        setNotice('The exact request remains in memory. Restore browser storage before starting another request.');
        return false;
      }
      return true;
    }
    if (!stored.rejected) {
      (flightRefs.current as any)[kind] = { scope, flight: stored };
      setNotice('An exact request is still unresolved. Retry or recover it before starting another request.');
      return false;
    }
    if (current?.scope !== scope || !current.flight?.rejected || current.flight.raw !== stored.raw) {
      setNotice('The rejected request changed in storage. It was left unchanged.');
      return false;
    }
    return true;
  };

  const send = async (kind: any, request: any, currentFlight: any) => {
    const stored = actorId && route?.rootId && payload?.boardId
      ? readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind)
      : null;
    const exactStoredRetry = Boolean(currentFlight?.request && !currentFlight.rejected && stored?.request
      && stored.raw === currentFlight.raw && JSON.stringify(stored.request) === JSON.stringify(request));
    if ((!canWrite && !exactStoredRetry) || busyKind || sendLockRef.current) return;
    if (stored?.invalid || stored?.request && !stored.rejected && !exactStoredRetry) {
      setNotice(stored?.invalid ? 'The saved request is invalid and was left unchanged.'
        : 'A different exact request is still unresolved. It was left unchanged.');
      return;
    }
    const raw = currentFlight?.request ? currentFlight.raw
      : storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind, request, currentFlight?.draft,
        { mirror: false });
    if (!raw) {
      setNotice('Browser storage is not available. The request was not sent.');
      return;
    }
    const flight = { raw, request, draft: currentFlight?.draft,
      ...(currentFlight?.outcomeUnknown === true ? { outcomeUnknown: true } : {}) };
    (flightRefs.current as any)[kind] = { scope, flight };
    if (kind === 'comment') setCommentFlight(flight);
    else setDrawFlight(flight);
    setBusyKind(kind);
    sendLockRef.current = true;
    setNotice('');
    let accepted = false;
    let requestDispatched = false;
    let archiveRecord;
    try {
      const persisted = await persistCoordinatedSnapshot(kind, raw);
      archiveRecord = persisted.archive;
      if (scopeRef.current !== scope) return;
      const current = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind);
      if (current?.invalid || current?.raw !== raw) {
        setNotice('The saved request changed before the shared recovery copy was confirmed. It was not sent.');
        return;
      }
      const writer = (writerRefs.current as any)[kind];
      if (!writer?.lease || !await isOwnerPreviewFeedbackLeaseCurrent(writer.lease)) {
        setNotice('Another feedback recovery action took over this scope. The saved request remains unchanged and was not sent.');
        return;
      }
      requestDispatched = true;
      const response = await fetch(publishPreviewFeedbackOperationsPath(route.rootId, payload.boardId), {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) },
        body: JSON.stringify(request)
      });
      const data = await response.json().catch((): any => null);
      if (scopeRef.current !== scope) return;
      if (!response.ok) throw Object.assign(new Error(data?.error || 'The request could not be confirmed.'), { status: response.status, code: data?.code });
      accepted = true;
      const refreshed = await onSaved?.();
      if (scopeRef.current !== scope) return;
      if (refreshed !== true) throw new Error('Preview changed before the saved board could refresh.');
      const archiveCleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: archiveRecord,
        lease: writer.lease, raw, snapshotSequence: writer.sequence, confirmation: {
          mutationId: request.mutationId, outcome: 'server-accepted', refreshConfirmed: true
        } });
      if (!archiveCleared) throw new Error('The save was confirmed, but the shared recovery copy remains. Inspect it before you remove it.');
      if (!clearOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind, raw)) {
        throw new Error('The shared copy was cleared, but the tab copy changed. Keep this Preview open and inspect both copies.');
      }
      (writerRefs.current as any)[kind] = null;
      if (kind === 'comment') {
        flightRefs.current.comment = { scope, flight: null };
        setCommentFlight(null); setCommentText(''); setCommentPosition(null); setCommentOpen(false);
      } else {
        flightRefs.current.draw = { scope, flight: null };
        setDrawFlight(null); setDrawStrokes([]); drawStrokesRef.current = []; setDrawActive(false);
      }
    } catch (error: any) {
      if (scopeRef.current !== scope) return;
      if (!requestDispatched) {
        setNotice('Shared recovery storage could not confirm this request. It remains saved in this tab and was not sent.');
      } else if (accepted) {
        setNotice('The server accepted this save, but Preview could not confirm the refreshed board. Retry the exact saved request.');
      } else if (error?.status === 410) {
        try {
          const current = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind);
          const sameRequest = current?.request && JSON.stringify(current.request) === JSON.stringify(request);
          const markedRaw = markOwnerPreviewFeedbackFlightUnknown(actorId, route.rootId, payload.boardId, kind, raw, null, { mirror: false });
          const unknownRaw = markedRaw || (sameRequest && current.outcomeUnknown === true ? current.raw : null);
          if (unknownRaw) {
            if (scopeRef.current !== scope) return;
            const currentFlight = { ...flight, raw: unknownRaw, outcomeUnknown: true };
            (flightRefs.current as any)[kind] = { scope, flight: currentFlight };
            if (kind === 'comment') setCommentFlight(currentFlight);
            else setDrawFlight(currentFlight);
            await persistCoordinatedSnapshot(kind, unknownRaw);
          }
          if (scopeRef.current !== scope) return;
          const refreshed = await onSaved?.();
          if (scopeRef.current !== scope) return;
          setNotice(unknownRaw && refreshed === true
            ? 'The server no longer has this request result. The Comment or drawing may already be saved. The exact request remains in recovery. Inspect the board and retry only to check its saved result.'
            : 'The request result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.');
        } catch {
          if (scopeRef.current === scope) setNotice('The request result is unknown or its recovery copy could not be updated. The exact request remains saved. Retry only to check its saved result.');
        }
      } else if ([400, 409, 413].includes(error?.status)
          || (error?.status === 404 && error?.code === 'OWNER_PREVIEW_COMMENT_TARGET_GONE')) {
        try {
          const refreshed = await onSaved?.();
          if (scopeRef.current !== scope) return;
          if (refreshed !== true) {
            setNotice('The server rejected this request, but the board route changed before it could be rebased.');
            return;
          }
          const rejectedRaw = markOwnerPreviewFeedbackFlightRejected(actorId, route.rootId, payload.boardId, kind, flight.raw, null, { mirror: false });
          if (!rejectedRaw) {
            setNotice('The server rejected this request, but the saved request changed before it could be rebased.');
            return;
          }
          const rejectedFlight = { ...flight, raw: rejectedRaw, rejected: true };
          (flightRefs.current as any)[kind] = { scope, flight: rejectedFlight };
          if (kind === 'comment') setCommentFlight(rejectedFlight);
          else setDrawFlight(rejectedFlight);
          await persistCoordinatedSnapshot(kind, rejectedRaw);
          setNotice('The server rejected this request. Your draft is saved. Use the new request action to rebase it.');
        } catch {
          setNotice('The server rejected this request, but it could not be safely rebased. The exact request remains saved.');
        }
      } else setNotice(textForError(error));
    } finally {
      sendLockRef.current = false;
      if (scopeRef.current === scope) setBusyKind(null);
    }
  };

  const getCenterCommentPosition = () => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(transform?.scale) || transform.scale <= 0) return null;
    const center = { x: (rect.width / 2 - transform.x) / transform.scale,
      y: (rect.height / 2 - transform.y) / transform.scale };
    const placeholder = { id: 'owner-preview-comment-placement', type: 'comment', x: 0, y: 0,
      data: getDefaultItemDimensions('comment') };
    const [placed] = placeItemsAtCenter([placeholder], center.x, center.y, 24,
      (item: any) => getItemSize(item, 24));
    return { x: placed.x, y: placed.y };
  };

  const openComment = () => {
    if (!canWrite) return;
    if (commentStorageError) return;
    if (commentFlight?.request && !commentFlight.rejected) {
      setCommentOpen(true);
      return;
    }
    const position = commentPosition || getCenterCommentPosition();
    if (!position) { setNotice('The board position is not available. Try again.'); return; }
    if (!saveDraft('comment', { text: commentText, position })) return;
    setCommentPosition(position);
    setCommentOpen(true);
    setNotice('');
  };

  const onCommentDragStart = (event: any) => {
    if (!canWrite || commentStorageError || commentText.trim() || commentFlight?.request) {
      event.preventDefault();
      if (commentText.trim() || commentFlight?.request) setNotice('Send or resolve the saved Comment before placing another one.');
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const grabOffset = { x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)) };
    const token = createId();
    commentDragRef.current = { token, scope, grabOffset };
    suppressCommentClickRef.current = true;
    event.dataTransfer.setData(COMMENT_DRAG_TYPE, token);
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setDragImage?.(event.currentTarget, grabOffset.x, grabOffset.y);
    setNotice('');
  };

  const clearCommentDrag = () => {
    commentDragRef.current = null;
    window.setTimeout(() => { suppressCommentClickRef.current = false; }, 0);
  };

  const onCommentClick = (event: any) => {
    if (suppressCommentClickRef.current) {
      event.preventDefault();
      suppressCommentClickRef.current = false;
      return;
    }
    openComment();
  };

  const onCommentDragOver = (event: any) => {
    const drag: any = commentDragRef.current;
    if (!canWrite || !drag || drag.scope !== scope
        || !Array.from(event.dataTransfer?.types || []).includes(COMMENT_DRAG_TYPE)) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    return true;
  };

  const onCommentDrop = (event: any) => {
    const drag: any = commentDragRef.current;
    const token = event.dataTransfer?.getData(COMMENT_DRAG_TYPE);
    const currentFlight = flightRefs.current.comment?.scope === scope
      ? flightRefs.current.comment.flight : commentFlight;
    if (!canWrite || !drag || drag.scope !== scope || token !== drag.token
        || commentStorageError || commentText.trim() || currentFlight?.request && !currentFlight.rejected) return false;
    event.preventDefault();
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !Number.isFinite(transform?.scale) || transform.scale <= 0) {
      clearCommentDrag();
      setNotice('The board position is not available. The Comment was not placed.');
      return true;
    }
    const release = clientToWorld({ clientX: event.clientX, clientY: event.clientY }, rect, transform);
    const position = placeItemsAtPoint([{ id: 'owner-preview-comment-placement', type: 'comment', x: 0, y: 0,
      data: getDefaultItemDimensions('comment') }], {
      x: release.x - drag.grabOffset.x / transform.scale,
      y: release.y - drag.grabOffset.y / transform.scale
    }, value => value, 24)[0];
    const plannedPosition = { x: position.x, y: position.y };
    const draft = { text: commentText, position: plannedPosition };
    const stored = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'comment');
    if (stored?.invalid || stored?.request && !stored.rejected) {
      clearCommentDrag();
      setNotice('The saved Comment request is unresolved or invalid. It was left unchanged.');
      return true;
    }
    const rejectedRequest = currentFlight?.rejected ? currentFlight.request
      : stored?.request && stored.rejected ? stored.request : null;
    const raw = storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'comment',
      rejectedRequest, draft, { rejected: Boolean(rejectedRequest), mirror: false });
    clearCommentDrag();
    if (!raw) {
      setNotice('Browser storage is not available. The Comment was not placed.');
      return true;
    }
    setCommentPosition(plannedPosition);
    const flight = { raw, request: rejectedRequest, draft, rejected: Boolean(rejectedRequest) };
    flightRefs.current.comment = { scope, flight };
    setCommentFlight(flight);
    void persistCoordinatedSnapshot('comment', raw).catch((error: any) => {
      if (scopeRef.current === scope) setNotice(error?.message || 'The shared Comment draft could not be confirmed.');
    });
    setCommentOpen(true);
    setNotice('');
    return true;
  };

  const updateComment = (event: any) => {
    if (commentStorageError || (commentFlight?.request && !commentFlight.rejected) || busyKind === 'comment') return;
    const next = event.target.value;
    setCommentText(next);
    saveDraft('comment', { text: next, ...(commentPosition ? { position: commentPosition } : {}) });
  };

  const submitComment = (event: any) => {
    event.preventDefault();
    if (!canWrite || busyKind || commentStorageError) return;
    if (commentFlight?.request && !commentFlight.rejected) {
      void send('comment', commentFlight.request, commentFlight);
      return;
    }
    if (!commentText.trim()) {
      setNotice('Enter a comment before you send it.');
      return;
    }
    const dimensions = getDefaultItemDimensions('comment');
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const position = commentPosition || getCenterCommentPosition();
    if (!position) { setNotice('The board position is not available. Try again.'); return; }
    const threadId = createId();
    const messageId = createId();
    const operations = [
      { type: 'item.create', item: { id: threadId, type: 'comment', x: position.x, y: position.y,
        data: { messages: [] as any, width: dimensions.width, height: dimensions.height } } },
      { type: 'comment.post', itemId: threadId, messageId, content: createNoteContent(commentText) }
    ];
    const request = makeOwnerPreviewFeedbackRequest({ operationEpoch: payload.operationEpoch, baseRevision: payload.revision, operations });
    if (!request) { setNotice('Preview cannot create a request for this board version.'); return; }
    if (!canBeginFeedbackRequest('comment')) return;
    const draft = { text: commentText, position };
    const raw = storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'comment', request, draft, { mirror: false });
    if (!raw) { setNotice('Browser storage is not available. The request was not sent.'); return; }
    void send('comment', request, { raw, request, draft });
  };

  const onDrawPointerDown = (event: any) => {
    if (!canWrite || drawStorageError || !drawActive || (drawFlight?.request && !drawFlight.rejected)
        || event.button !== 0 || event.target.closest('button, input, textarea, a')) return;
    const point = worldPoint(event, boardRef, transform);
    if (!point) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (drawStrokesScopeRef.current !== scope) {
      drawStrokesScopeRef.current = scope;
      drawStrokesRef.current = [];
      liveDrawRef.current = null;
    }
    liveDrawRef.current = { pointerId: event.pointerId, scope, stroke: createDrawingStroke({
      id: createId(), point, color: 'var(--mila-c-800)', strokeSize: 8, inkEffect: true
    }) };
    const next = [...drawStrokesRef.current, liveDrawRef.current.stroke];
    drawStrokesRef.current = next;
    setDrawStrokes(next);
  };

  const onDrawPointerMove = (event: any) => {
    if (!canWrite || drawStorageError || !drawActive || (drawFlight?.request && !drawFlight.rejected) || liveDrawRef.current?.scope !== scope
        || liveDrawRef.current?.pointerId !== event.pointerId) return;
    const point = worldPoint(event, boardRef, transform);
    if (!point) return;
    const stroke = appendDrawingPoint(liveDrawRef.current.stroke, point);
    if (stroke === liveDrawRef.current.stroke) return;
    liveDrawRef.current.stroke = stroke;
    const prior = drawStrokesScopeRef.current === scope ? drawStrokesRef.current : [];
    const next = [...prior.slice(0, -1), stroke];
    drawStrokesRef.current = next;
    setDrawStrokes(next);
  };

  const onDrawPointerUp = (event: any) => {
    if (liveDrawRef.current?.scope !== scope || liveDrawRef.current?.pointerId !== event.pointerId) return;
    liveDrawRef.current = null;
    if (drawStrokesScopeRef.current !== scope) return;
    saveDraft('draw', { strokes: drawStrokesRef.current });
  };

  const flushActiveDrawing = useCallback(() => {
    const live: any = liveDrawRef.current;
    if (!live || live.scope !== scope) return;
    persistDrawDraftForScope({ scope, actor: actorId, rootId: route?.rootId, boardId: payload?.boardId,
      strokes: drawStrokesRef.current });
  }, [scope, actorId, route?.rootId, payload?.boardId]);

  const saveDrawing = () => {
    if (!canWrite || drawStorageError || busyKind || (drawFlight?.request && !drawFlight.rejected)) {
      if (drawFlight?.request && !drawFlight.rejected) void send('draw', drawFlight.request, drawFlight);
      return;
    }
    const strokesForScope = drawStrokesScopeRef.current === scope ? drawStrokesRef.current : [];
    const operations = groupAnnotationStrokes(strokesForScope, 24).map(({ strokes, crop }: any) => ({
      type: 'item.create', item: {
        id: createId(), type: 'draw', x: crop.left, y: crop.top,
        data: createAnnotationData(strokes, crop)
      }
    }));
    if (!operations.length) { setNotice('Draw a stroke before you save.'); return; }
    if (operations.length > 100) { setNotice('This drawing has too many separate strokes. Reduce the number of disconnected groups, then save again.'); return; }
    const request = makeOwnerPreviewFeedbackRequest({ operationEpoch: payload.operationEpoch, baseRevision: payload.revision, operations });
    if (!request) { setNotice('Preview cannot create a request for this board version.'); return; }
    if (!canBeginFeedbackRequest('draw')) return;
    const draft = { strokes: strokesForScope };
    const raw = storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'draw', request, draft, { mirror: false });
    if (!raw) { setNotice('Browser storage is not available. The drawing was not sent.'); return; }
    void send('draw', request, { raw, request, draft });
  };

  const discardDrawing = async () => {
    if (drawStorageError || busyKind === 'draw' || (drawFlight?.request && !drawFlight.rejected)) return;
    const current = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'draw');
    if (current?.raw) {
      try {
        const writer = await persistCoordinatedSnapshot('draw', current.raw);
        const latest = readOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'draw');
        if (!latest || latest.invalid || latest.raw !== current.raw
            || !clearOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, 'draw', current.raw)) {
          setNotice('The saved drawing changed in browser storage. It was left unchanged.');
          return;
        }
        const discarded = await discardOwnerPreviewFeedbackDraft({ archive: writer.archive, lease: writer.lease,
          raw: current.raw, snapshotSequence: writer.sequence, confirmation: { action: 'discard-draft' } });
        if (!discarded) {
          setNotice('The tab copy was cleared, but the shared drawing copy remains available for recovery.');
          return;
        }
        writerRefs.current.draw = null;
      } catch {
        setNotice('The shared recovery copy could not be checked. The saved drawing was left unchanged.');
        return;
      }
    }
    drawStrokesScopeRef.current = scope; drawStrokesRef.current = []; setDrawStrokes([]); setDrawFlight(null); setDrawActive(false); setNotice('');
  };

  const recoverInvalidRecord = (kind: any) => {
    const recoverable = kind === 'comment' ? commentCanRecover : drawCanRecover;
    const draft: any = kind === 'comment' ? { text: commentText, ...(commentPosition ? { position: commentPosition } : {}) } : { strokes: drawStrokes };
    if (!recoverable) return;
    const raw = storeOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind, null, draft, { mirror: false });
    if (!raw) { setNotice('The saved draft could not be copied to a clean record. The original was left unchanged.'); return; }
    if (kind === 'comment') {
      setValue('commentStorageError', ''); setValue('commentInvalidRaw', null); setValue('commentCanRecover', false);
      setCommentPosition(draft.position || null); setCommentFlight({ raw, request: null, draft }); setCommentOpen(true);
    } else {
      setValue('drawStorageError', ''); setValue('drawInvalidRaw', null); setValue('drawCanRecover', false);
      setDrawFlight({ raw, request: null, draft }); setDrawActive(drawStrokes.length > 0);
    }
    void persistCoordinatedSnapshot(kind, raw).catch((error: any) => {
      if (scopeRef.current === scope) setNotice(error?.message || 'The recovered draft could not be confirmed in shared storage.');
    });
    setNotice('The valid draft was copied to a new saved record. The invalid record was replaced.');
  };

  const removeInvalidRecord = (kind: any) => {
    const raw = kind === 'comment' ? commentInvalidRaw : drawInvalidRaw;
    if (typeof raw !== 'string' || !clearOwnerPreviewFeedbackFlight(actorId, route.rootId, payload.boardId, kind, raw)) {
      setNotice('The saved record could not be removed. It was left unchanged.');
      return;
    }
    if (kind === 'comment') {
      setValue('commentStorageError', ''); setValue('commentInvalidRaw', null); setValue('commentCanRecover', false);
      setCommentText(''); setCommentFlight(null); setCommentPosition(null); setCommentOpen(false);
    } else {
      setValue('drawStorageError', ''); setValue('drawInvalidRaw', null); setValue('drawCanRecover', false);
      setDrawStrokes([]); drawStrokesRef.current = []; drawStrokesScopeRef.current = scope;
      setDrawFlight(null); setDrawActive(false);
    }
    setNotice('The invalid saved record was removed.');
  };

  const storageRecoveryPanel = (kind: any, error: any, raw: any, canRecover: any) => error && <Banner key={kind} variant="err" role="alert" className="fixed bottom-16 left-1/2 z-banner-top w-[min(92vw,620px)] -translate-x-1/2 rounded border p-3 text-xs shadow" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>
    <p className="font-semibold">Saved {kind === 'draw' ? 'drawing' : kind} data could not be loaded: {error}</p>
    <p className="mt-1">The original record remains in browser storage. Copy it before you remove it.</p>
    {typeof raw === 'string' && <details className="mt-2"><summary>View saved record</summary><Textarea readOnly rows={4} value={raw} className="mt-2 w-full select-text rounded border p-2 font-mono text-ui-2xs" style={{ backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} /></details>}
    <div className="mt-2 flex justify-end gap-2">
      {canRecover && <Button type="button" variant="secondary" size="small" onClick={() => recoverInvalidRecord(kind)} className="rounded border px-2 py-1">Recover valid draft</Button>}
      {typeof raw === 'string' && <Button type="button" variant="secondary" size="small" onClick={() => removeInvalidRecord(kind)} className="rounded border px-2 py-1">Remove invalid record</Button>}
    </div>
  </Banner>;

  const toolbar = canWrite ? <>
    <div className="ml-auto flex items-center gap-1">
      <Button type="button" variant="secondary" size="small" draggable={!commentStorageError} onDragStart={onCommentDragStart} onDragEnd={clearCommentDrag}
        onClick={onCommentClick} className="flex h-7 items-center gap-1 rounded border px-2 text-xs hover:bg-black/5" style={{ borderColor: 'var(--mila-edge)' }}><MessageCircle size={ICON_SIZE.sm} />Comment</Button>
      <Button type="button" variant={drawActive ? 'primary' : 'secondary'} size="small" disabled={Boolean(drawStorageError)} onClick={() => { setDrawActive((value: any) => !value); setNotice(''); }} aria-pressed={drawActive} className="flex h-7 items-center gap-1 rounded border px-2 text-xs hover:bg-black/5 disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}><Pen size={ICON_SIZE.sm} />Draw</Button>
      {(drawActive || drawStrokes.length > 0 || drawFlight?.request) && <>
        <Button type="button" variant="secondary" size="small" onClick={saveDrawing} disabled={busyKind === 'draw' || (!drawFlight?.request && drawStrokes.length === 0)} className="flex h-7 items-center gap-1 rounded border px-2 text-xs disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}><Save size={ICON_SIZE.sm} />{busyKind === 'draw' ? 'Saving…' : drawFlight?.request ? 'Retry drawing' : 'Save drawing'}</Button>
        <Button type="button" variant="ghost" size="small" onClick={discardDrawing} disabled={busyKind === 'draw' || Boolean(drawFlight?.request && !drawFlight.rejected)} aria-label="Discard drawing draft" className="flex h-7 items-center rounded border px-2 text-xs disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}><Trash2 size={ICON_SIZE.sm} /></Button>
      </>}
    </div>
    {commentFlight?.outcomeUnknown && <p role="status" className="fixed bottom-16 left-1/2 z-banner max-w-[min(90vw,620px)] -translate-x-1/2 rounded border px-3 py-2 text-xs shadow" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>The Comment may already be saved. Keep the exact request and retry only to check its saved result.</p>}
    {drawFlight?.outcomeUnknown && <p role="status" className="fixed bottom-16 left-1/2 z-banner max-w-[min(90vw,620px)] -translate-x-1/2 rounded border px-3 py-2 text-xs shadow" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>The drawing may already be saved. Keep the exact request and retry only to check its saved result.</p>}
    {notice && <div role="status" className="fixed bottom-4 left-1/2 z-banner max-w-[min(90vw,620px)] -translate-x-1/2 rounded border px-3 py-2 text-xs shadow" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>{notice}</div>}
    {storageRecoveryPanel('comment', commentStorageError, commentInvalidRaw, commentCanRecover)}
    {storageRecoveryPanel('draw', drawStorageError, drawInvalidRaw, drawCanRecover)}
    {commentOpen && <div className="fixed inset-0 z-banner flex items-center justify-center bg-black/40 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && (!commentFlight?.request || commentFlight.rejected) && busyKind !== 'comment') setCommentOpen(false); }}>
      <form onSubmit={submitComment} className="w-full max-w-md rounded border p-4 shadow-xl" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>
        <div className="mb-3 flex items-center"><h2 className="flex-1 text-sm font-semibold">New Comment</h2><button type="button" aria-label="Close comment composer" disabled={busyKind === 'comment' || Boolean(commentFlight?.request && !commentFlight.rejected)} onClick={() => setCommentOpen(false)}><X size={ICON_SIZE.md} /></button></div>
        <label className="sr-only" htmlFor="owner-preview-comment">Comment</label>
        <Textarea id="owner-preview-comment" autoFocus rows={5} value={commentText} onChange={updateComment} disabled={Boolean(commentStorageError) || busyKind === 'comment' || Boolean(commentFlight?.request && !commentFlight.rejected)} className="w-full resize-y rounded border p-2 text-sm disabled:opacity-75" style={{ backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} placeholder="Write a comment…" />
        {commentFlight?.request && <p className="mt-2 text-xs">{commentFlight.outcomeUnknown
          ? 'This request may already be saved. Keep it unchanged. Retry only to check the saved result.'
          : 'This exact request is saved. Retry sends the same request again.'}</p>}
        <div className="mt-3 flex justify-end gap-2"><Button type="button" variant="ghost" size="small" disabled={busyKind === 'comment' || Boolean(commentFlight?.request && !commentFlight.rejected)} onClick={() => setCommentOpen(false)} className="rounded px-3 py-1.5 text-xs">Cancel</Button><Button type="submit" variant="primary" size="small" disabled={Boolean(commentStorageError) || busyKind === 'comment' || (!commentFlight?.request && !commentText.trim())} className="rounded px-3 py-1.5 text-xs font-semibold">{busyKind === 'comment' ? 'Sending…' : commentFlight?.rejected ? 'Send as new request' : commentFlight?.request ? 'Retry exact request' : 'Send comment'}</Button></div>
      </form>
    </div>}
    <span className="sr-only" aria-live="polite">{drawActive ? 'Draw mode active. Draw on the canvas, then save.' : ''}</span>
    <div hidden data-owner-preview-drawing-state={drawActive ? 'active' : 'inactive'} />
  </> : null;
  const missingEditRecovery = missingEditFlights.length > 0 ? <MissingOwnerPreviewEditRecovery
    actorId={actorId} rootId={route.rootId} boardId={payload.boardId} records={missingEditFlights} onSaved={onSaved} /> : null;
  const feedbackRecovery = actorId && route?.mode === 'preview' && route?.rootId ? <OwnerPreviewFeedbackRecovery
    actorId={actorId} rootId={route?.rootId} records={recoveryRecords}
    retryBoardId={payload?.boardId || null} onSaved={onSaved} /> : null;
  return {
    canWrite,
    replyActions: actorId && route?.mode === 'preview' && route.rootId && payload?.boardId
      ? { canWrite, actorId, rootId: route.rootId, boardId: payload.boardId,
      operationEpoch: payload.operationEpoch, revision: payload.revision, onSaved } : null,
    reactionActions: actorId && route?.mode === 'preview' && route.rootId && payload?.boardId
      ? { canWrite, actorId, rootId: route.rootId, boardId: payload.boardId,
      operationEpoch: payload.operationEpoch, revision: payload.revision, items: availableCommentItems, onSaved } : null,
    editActions: actorId && route?.mode === 'preview' && route.rootId && payload?.boardId
      ? { canWrite, actorId, rootId: route.rootId, boardId: payload.boardId,
      operationEpoch: payload.operationEpoch, revision: payload.revision, onSaved } : null,
    drawActive: canWrite && drawActive && !drawStorageError,
    drawStrokes,
    onDrawPointerDown,
    onDrawPointerMove,
    onDrawPointerUp,
    onDrawPointerCancel: onDrawPointerUp,
    onCommentDragOver,
    onCommentDrop,
    flushActiveDrawing,
    toolbar: toolbar || missingEditRecovery ? <>{toolbar}{missingEditRecovery}</> : null,
    recoveryToolbar: feedbackRecovery
  };
}
