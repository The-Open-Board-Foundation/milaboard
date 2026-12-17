import { useEffect, useMemo, useRef, useState } from 'react';
import { CommentComposer } from '../../../cards/comment/CommentParts';
import { ownerPreviewCommentTargetKey, ownerPreviewCommentTargetScope } from './ownerPreviewCommentTarget';
import {
  clearOwnerPreviewEditFlight,
  makeOwnerPreviewEditRequest,
  markOwnerPreviewEditFlightRejected,
  markOwnerPreviewEditFlightUnknown,
  recoverOwnerPreviewEditFlight,
  readOwnerPreviewEditFlight,
  storeOwnerPreviewEditFlight
} from './ownerPreviewEditRecovery';
import { clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft } from './ownerPreviewFeedbackArchive';
import { claimOwnerPreviewFeedbackWriter, inspectOwnerPreviewFeedbackSlot,
  persistOwnerPreviewFeedbackSnapshot, isOwnerPreviewFeedbackLeaseCurrent,
  subscribeOwnerPreviewFeedbackCoordination } from './ownerPreviewFeedbackCoordination';
import { isRejectedOwnerPreviewFeedback, ownerPreviewFeedbackError, postOwnerPreviewFeedback } from './ownerPreviewFeedbackRequest';
import { confirmOwnerPreviewAction, expectedItemRevisionFor, hasAllValues, isUnresolvedFlight, sameLease,
  validOwnerPreviewRevisions } from './ownerPreviewControlState';
import useOwnerPreviewFeedbackMutation from './useOwnerPreviewFeedbackMutation';
import useOwnerPreviewArchiveWarning from './useOwnerPreviewArchiveWarning';

const clone = (value: any) => JSON.parse(JSON.stringify(value));
const sameContent = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
const initial = { open: false, draft: null as any, flight: null as any, raw: null as any, error: '', invalidRaw: null as any, canRecover: false, storageBlocked: false };
const storageUnavailable = 'Shared Edit storage is unavailable. The draft remains saved in this tab.';

const isExactRaw = (flight: any, raw: any) => Boolean(flight) && !flight.invalid && flight.raw === raw;
const scopePart = (value: any) => value || '';
const editScopeKey = (actorId: any, rootId: any, boardId: any, locatorKey: any, threadId: any, messageId: any) =>
  `${scopePart(actorId)}\u0000${scopePart(rootId)}\u0000${scopePart(boardId)}\u0000${locatorKey}\u0000${scopePart(threadId)}\u0000${scopePart(messageId)}`;
const canEditMessage = (isHydrated: boolean, status: any, canWrite: any, message: any) =>
  Boolean(isHydrated && ['idle', 'ready'].includes(status) && canWrite && message?.ownerPreviewCanEdit === true);
const hasEditContent = (canEdit: boolean, state: any) =>
  Boolean(canEdit || state.draft || state.flight?.request || state.invalidRaw);

const storageTargetFor = (legacyScope: boolean, locatorKey: any) => {
  if (legacyScope) return null;
  try {
    const [itemId, cardId, targetThreadId, taskId] = JSON.parse(locatorKey);
    return { itemId, ...(cardId ? { cardId } : {}), ...(targetThreadId ? { threadId: targetThreadId } : {}),
      ...(taskId ? { taskId } : {}) };
  } catch { return null; }
};

const savedFlightRef = (scope: any, saved: any) => saved?.request ? { scope, request: saved.request,
  rejected: saved.rejected === true, outcomeUnknown: saved.outcomeUnknown === true } : null;

const hydratedState = (saved: any) => {
  if (!saved) return initial;
  return { open: Boolean(saved.invalid || saved.request || saved.draft),
    draft: saved.draft || null, flight: !saved.invalid && saved.request ? saved : null, raw: saved.raw || null,
    error: saved.invalid ? saved.error : '', invalidRaw: saved.invalid ? saved.raw : null,
    canRecover: Boolean(saved.invalid && saved.draft), storageBlocked: Boolean(saved.invalid) };
};

const rejectedRequestFor = (scope: any, pendingFlight: any, flight: any, stored: any) => {
  if (pendingFlight?.scope === scope && pendingFlight.rejected) return pendingFlight.request;
  if (flight?.rejected) return flight.request;
  return stored?.rejected ? stored.request : null;
};

const newEditDraft = (threadId: any, messageId: any, message: any, target: any, item: any) => ({ threadId, messageId,
  originalContent: clone(message.content), content: clone(message.content),
  baseItemRevision: expectedItemRevisionFor(target, item) });

const slotBlocked = (slot: any) => !slot.complete || slot.conflict || slot.archive || slot.lease;

const sendFailureMessage = (error: any, progress: any) => {
  if (!progress.requestDispatched) return 'Shared recovery storage could not confirm this edit. It remains saved in this tab and was not sent.';
  if (progress.accepted) return 'The server accepted this edit, but Preview could not confirm the refresh. Retry the exact saved request.';
  return error?.message || 'The edit could not be confirmed. Retry the exact saved request.';
};

function EditSavedNotices({ state, canEdit }: any) {
  return <>
    {state.invalidRaw && <details><summary className="cursor-pointer text-xs">Saved edit needs attention</summary><textarea readOnly rows={3} value={state.invalidRaw} className="mt-1 w-full rounded border p-2 font-mono text-ui-2xs" /></details>}
    {state.flight?.outcomeUnknown && <p role="status" className="mb-2 text-xs">The edit may already be saved. Keep the exact request and retry only to check its saved result.</p>}
    {!canEdit && state.draft && <div className="mb-2">
      <p role="status" className="mb-1 text-xs">Editing is no longer available for this message. The saved draft is unchanged.</p>
      <textarea aria-label="Saved rich edit content" readOnly rows={4} value={JSON.stringify(state.draft.content, null, 2)} className="w-full rounded border p-2 font-mono text-ui-2xs" />
    </div>}
  </>;
}

function EditActions({ state, canEdit, busy, onRetry, onRecover, onRemoveInvalid }: any) {
  return <div className="mt-2 flex justify-end gap-2">
    {state.flight?.request && <button type="button" disabled={busy} className="rounded border px-2 py-1 text-xs" onClick={onRetry}>{state.flight.rejected ? (canEdit ? 'Send as new edit' : 'Rejected edit saved') : 'Retry exact edit'}</button>}
    {state.invalidRaw && state.canRecover && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={onRecover}>Recover valid draft</button>}
    {state.invalidRaw && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={onRemoveInvalid}>Remove invalid record</button>}
  </div>;
}

function EditPanel({ state, canEdit, busy, coordination, archiveWarning, message, onClose, onSaveDraft, onSubmit,
  onTakeOver, onDiscard, ...actions }: any) {
  const pending = isUnresolvedFlight(state.flight);
  const showDiscard = state.draft && (!canEdit || !sameContent(message.content, state.draft.originalContent)) && !pending;
  return <div className="rounded border p-2" onPointerDown={event => event.stopPropagation()}>
    <div className="mb-2 flex items-center justify-between"><span className="text-xs font-semibold">Edit message</span><button type="button" className="text-xs underline" disabled={busy || pending} onClick={onClose}>Close</button></div>
    <EditSavedNotices state={state} canEdit={canEdit} />
    {state.draft && canEdit && <CommentComposer session={{ content: state.draft.content }} authorName="You" pending={busy || state.storageBlocked || pending} error={state.error}
      onChange={(content: any) => onSaveDraft({ ...state.draft, content })} onSubmit={onSubmit} submitLabel="Save" autoFocus={false} />}
    {state.error && <p role="status" className="mt-2 text-xs">{state.error}</p>}
    {coordination.status === 'blocked' && state.raw && <button type="button" className="mt-2 rounded border px-2 py-1 text-xs"
      disabled={busy} onClick={() => void onTakeOver()}>Take over exact saved edit</button>}
    {archiveWarning && <p role="alert" className="mt-2 text-xs text-danger-text">{archiveWarning}</p>}
    {showDiscard && <button type="button" className="mt-2 rounded border px-2 py-1 text-xs"
      onClick={onDiscard}>Discard saved edit</button>}
    <EditActions state={state} canEdit={canEdit} busy={busy} {...actions} />
  </div>;
}

export default function OwnerPreviewEditControl({ actorId, rootId, boardId, operationEpoch, revision, item, message, target = null, canWrite, onSaved }: any) {
  const messageId = message?.id;
  const threadId = item?.id;
  const locator = target?.locator || { itemId: threadId };
  const targetScope = ownerPreviewCommentTargetScope(locator, threadId);
  const legacyScope = typeof targetScope === 'string';
  const locatorKey = ownerPreviewCommentTargetKey(locator);
  const storageTarget = useMemo(() => storageTargetFor(legacyScope, locatorKey), [legacyScope, locatorKey]);
  const scope = editScopeKey(actorId, rootId, boardId, locatorKey, threadId, messageId);
  const archiveWarning = useOwnerPreviewArchiveWarning({ actorId, rootId, boardId, kind: 'edit',
    scopeId: storageTarget, threadId, messageId });
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const { coordination, setCoordination, scopeRef, mountedRef, writerRef, prepareWriter } =
    useOwnerPreviewFeedbackMutation(scope, { guard: busy, writer: { scope: null, lease: null, sequence: 0 } });
  const [hydratedScope, setHydratedScope] = useState<any>(null);
  const flightRef = useRef<any>(null);
  const persistQueueRef = useRef(Promise.resolve());
  const isHydrated = hydratedScope === scope;
  const canEdit = canEditMessage(isHydrated, coordination.status, canWrite, message);

  useEffect(() => {
    scopeRef.current = scope;
    mountedRef.current = true;
    // Hydration reads browser storage, so the scope resets before the saved state loads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydratedScope(null);
    if (!hasAllValues(actorId, rootId, boardId, threadId, messageId)) {
      setState(initial);
      return () => { mountedRef.current = false; };
    }
    const saved = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
    flightRef.current = savedFlightRef(scope, saved);
    writerRef.current = { scope, lease: null, sequence: 0 };
    setCoordination(saved && !saved.invalid ? { status: 'preparing', message: '' } : { status: 'idle', message: '' });
    setState(hydratedState(saved));
    setHydratedScope(scope);
    let active = true;
    const isActive = () => active && scopeRef.current === scope && mountedRef.current;
    const applyPrepared = (result: any) => {
      if (!isActive()) return;
      if (!result.ready) {
        const message = 'Shared Edit storage is not ready. The saved edit remains unchanged and read-only.';
        setCoordination({ status: 'blocked', message, reason: result.reason });
        setState(current => ({ ...current, open: true, error: message }));
        return;
      }
      writerRef.current = { scope, lease: result.lease, sequence: result.snapshotSequence };
      setCoordination({ status: 'ready', message: '' });
    };
    if (saved && !saved.invalid) {
      void prepareWriter({ actorId, rootId, boardId, kind: 'edit', scopeId: storageTarget,
        threadId, messageId, raw: saved.raw, snapshotSequence: 1 }).then(applyPrepared).catch(() => {
        if (isActive()) setCoordination({ status: 'blocked', message: 'Shared Edit storage is unavailable. The saved edit remains unchanged.' });
      });
    }
    return () => { active = false; mountedRef.current = false; };
  }, [actorId, boardId, messageId, rootId, scope, storageTarget, threadId, mountedRef, scopeRef, writerRef, setCoordination, prepareWriter]);

  useEffect(() => subscribeOwnerPreviewFeedbackCoordination((changedActor: any) => {
    if (changedActor !== actorId) return;
    const writer = writerRef.current;
    if (writer.scope !== scope || !writer.lease) return;
    const observed = writer.lease;
    void isOwnerPreviewFeedbackLeaseCurrent(observed).then(current => {
      const latest = writerRef.current;
      if (latest.scope !== scope || !sameLease(latest.lease, observed)) return;
      if (!current && scopeRef.current === scope && mountedRef.current) {
        const message = 'Another Edit recovery action took over. This tab is read-only.';
        setCoordination({ status: 'blocked', reason: 'lease-lost', message });
        setState(value => ({ ...value, error: message }));
      }
    }).catch(() => {});
  }), [actorId, scope, mountedRef, scopeRef, writerRef, setCoordination]);

  if (!hasAllValues(threadId, messageId, actorId, rootId, boardId)) return null;
  if (!isHydrated) return null;
  if (!hasEditContent(canEdit, state)) return null;

  const isScopeCurrent = () => scopeRef.current === scope && mountedRef.current;
  const readStored = () => readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
  const setError = (error: any) => setState(current => ({ ...current, error }));

  const persistSnapshot = (raw: any) => {
    const task = async () => {
      const writer = writerRef.current;
      if (writer.scope !== scope || !writer.lease) throw new Error('The Edit writer is not ready.');
      if (!isExactRaw(readStored(), raw)) throw new Error('The saved edit changed before storage.');
      const sequence = writer.sequence + 1;
      const saved = await persistOwnerPreviewFeedbackSnapshot({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId, raw, snapshotSequence: sequence }, writer.lease);
      const currentWriter = writerRef.current;
      if (currentWriter.scope !== scope || currentWriter.lease?.id !== writer.lease.id
          || currentWriter.lease?.token !== writer.lease.token) throw new Error('Another Edit recovery action took over.');
      writerRef.current = { ...currentWriter, lease: saved.lease, archive: saved.record, sequence };
      if (!isExactRaw(readStored(), raw)) throw new Error('The saved edit changed before storage completed.');
      if (!await isOwnerPreviewFeedbackLeaseCurrent(saved.lease)) throw new Error('Another Edit recovery action took over. This tab is read-only.');
      return saved;
    };
    const pending = persistQueueRef.current.catch(() => {}).then(task);
    persistQueueRef.current = pending;
    return pending;
  };

  const handleDraftPersistFailure = (raw: any, error: any) => {
    if (!isExactRaw(readStored(), raw)) return false;
    const message = error?.message || 'Shared Edit storage could not confirm this edit.';
    setCoordination({ status: 'blocked', reason: 'writer-save-failed', message });
    setError(message);
    return false;
  };

  const saveDraft = async (draft: any) => {
    if (state.storageBlocked || !canEdit) return false;
    const pendingFlight: any = flightRef.current;
    // A stored request may have committed even when its response was lost. Keep
    // its payload and mutation ID unchanged until the server confirms the result.
    if (pendingFlight?.scope === scope && isUnresolvedFlight(pendingFlight)) return false;
    const stored = readStored();
    if (stored?.invalid) {
      setState(current => ({ ...current, storageBlocked: true, invalidRaw: stored.raw,
        error: stored.error || 'The saved edit is invalid and was left unchanged.' }));
      return false;
    }
    if (isUnresolvedFlight(stored)) {
      flightRef.current = { scope, request: stored.request, rejected: false };
      return false;
    }
    const request = rejectedRequestFor(scope, pendingFlight, state.flight, stored);
    const raw = storeOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, request, draft,
      { rejected: Boolean(request), target: storageTarget, mirror: false });
    if (!raw) {
      setState(current => ({ ...current, draft, error: 'Browser storage could not save this edit. The current content is kept in this tab.' }));
      return false;
    }
    if (request) flightRef.current = { scope, request, rejected: true };
    setState(current => ({ ...current, draft, raw, error: '', flight: request ? { ...current.flight, raw } : null }));
    try {
      await persistSnapshot(raw);
      return true;
    } catch (error: any) {
      return handleDraftPersistFailure(raw, error);
    }
  };

  const finishAcceptedEdit = async (request: any, raw: any, exact: any, archiveRecord: any) => {
    if (flightRef.current?.scope === scope && flightRef.current.request?.mutationId === request.mutationId) flightRef.current = null;
    let archiveCleared;
    try { archiveCleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: archiveRecord,
      lease: writerRef.current.lease, raw, snapshotSequence: writerRef.current.sequence,
      confirmation: { mutationId: request.mutationId, outcome: 'server-accepted', refreshConfirmed: true } }); }
    catch { archiveCleared = false; }
    if (archiveCleared) writerRef.current = { scope, lease: null, archive: null, sequence: 0 };
    setState(archiveCleared ? initial : { ...initial, open: true, draft: exact.draft,
      error: 'The edit was saved. A shared recovery copy remains because it could not be cleared safely. Inspect it before you remove it.' });
  };

  const dispatchEdit = async (request: any, raw: any, exact: any, progress: any) => {
    await persistSnapshot(raw);
    const archiveRecord = writerRef.current.archive;
    if (!isScopeCurrent()) return;
    const latest = readStored();
    if (latest?.invalid || latest?.raw !== raw) {
      setError('The saved edit changed before the shared recovery copy was confirmed. It was not sent.');
      return;
    }
    progress.requestDispatched = true;
    const { response, data } = await postOwnerPreviewFeedback(rootId, boardId, request);
    if (!isScopeCurrent()) return;
    if (!response.ok) throw ownerPreviewFeedbackError(response, data, 'The edit could not be confirmed.');
    progress.accepted = true;
    const refreshed = await onSaved?.();
    if (!isScopeCurrent()) return;
    if (refreshed !== true) throw new Error('Preview changed before the saved edit could refresh.');
    if (!clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, raw, storageTarget)) {
      throw new Error('The saved edit changed before it could be cleared. Reload Preview to confirm it.');
    }
    await finishAcceptedEdit(request, raw, exact, archiveRecord);
  };

  const recordUnknownEdit = async (request: any, raw: any, exact: any) => {
    try {
      const current = readStored();
      const sameRequest = current?.request && JSON.stringify(current.request) === JSON.stringify(request);
      const markedRaw = markOwnerPreviewEditFlightUnknown(actorId, rootId, boardId,
        threadId, messageId, raw, storageTarget, { mirror: false });
      const unknownRaw = markedRaw || (sameRequest && current.outcomeUnknown === true ? current.raw : null);
      if (unknownRaw) {
        flightRef.current = { scope, request, rejected: false, outcomeUnknown: true };
        setState(value => ({ ...value, raw: unknownRaw,
          flight: { ...exact, raw: unknownRaw, outcomeUnknown: true } }));
        await persistSnapshot(unknownRaw);
      }
      if (!isScopeCurrent()) return;
      const refreshed = await onSaved?.();
      if (!isScopeCurrent()) return;
      setError(unknownRaw && refreshed === true
        ? 'The server no longer has this request result. The edit may already be saved. The exact request remains in recovery. Inspect the board and retry only to check its saved result.'
        : 'The edit result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.');
    } catch {
      if (isScopeCurrent()) setError('The edit result is unknown or its recovery copy could not be updated. The exact request remains saved. Retry only to check its saved result.');
    }
  };

  const recordRejectedEdit = async (request: any, raw: any, exact: any) => {
    try {
      const refreshed = await onSaved?.();
      if (!isScopeCurrent()) return;
      if (refreshed !== true) {
        setError('The route changed before the edit could refresh. The exact request remains saved.');
        return;
      }
      const rejectedRaw = markOwnerPreviewEditFlightRejected(actorId, rootId, boardId, threadId, messageId, raw, storageTarget, { mirror: false });
      if (!rejectedRaw) {
        setError('The saved edit changed before recovery. It was left unchanged.');
        return;
      }
      await persistSnapshot(rejectedRaw);
      flightRef.current = { scope, request, rejected: true };
      setState(current => ({ ...current, raw: rejectedRaw, flight: { ...exact, raw: rejectedRaw, rejected: true },
        error: 'The edit was rejected. Your draft is saved. You can send it again only if the original message is unchanged.' }));
    } catch (refreshError: any) {
      setError(refreshError?.message || 'The edit was rejected. The exact request remains saved.');
    }
  };

  const handleSendFailure = async (error: any, request: any, raw: any, exact: any, progress: any) => {
    if (!isScopeCurrent()) return;
    if (!progress.accepted && error?.status === 410) {
      await recordUnknownEdit(request, raw, exact);
    } else if (!progress.accepted && isRejectedOwnerPreviewFeedback(error)) {
      await recordRejectedEdit(request, raw, exact);
    } else {
      setError(sendFailureMessage(error, progress));
    }
  };

  const send = async (request: any, flight: any) => {
    if (busy) return;
    const raw = flight?.request ? flight.raw
      : storeOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, request, flight.draft,
        { target: storageTarget, mirror: false });
    if (!raw) {
      setError('Browser storage is unavailable. The edit was not sent.');
      return;
    }
    const unknownMark = flight.outcomeUnknown === true ? { outcomeUnknown: true } : {};
    const exact = { raw, request, draft: flight.draft, ...unknownMark };
    flightRef.current = { scope, request, rejected: false, ...unknownMark };
    setState(current => ({ ...current, raw, flight: exact, error: '' }));
    setBusy(true);
    const progress = { accepted: false, requestDispatched: false };
    try {
      await dispatchEdit(request, raw, exact, progress);
    } catch (error: any) {
      await handleSendFailure(error, request, raw, exact, progress);
    } finally {
      if (isScopeCurrent()) setBusy(false);
    }
  };

  const blockReservation = (error: string, reason: any, nextState: any) => {
    setCoordination({ status: 'blocked', message: error, reason });
    setState(current => ({ ...current, ...nextState, open: true, error }));
  };

  const reserveNewDraft = async (draft: any) => {
    setCoordination({ status: 'preparing', message: '' });
    try {
      const slot = await inspectOwnerPreviewFeedbackSlot({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId });
      if (!isScopeCurrent()) return;
      if (slotBlocked(slot)) {
        blockReservation('A shared Edit recovery record already exists or storage has a conflict. It remains unchanged.',
          slot.reason || 'unresolved-record', {});
        return;
      }
      const raw = storeOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, null, draft,
        { target: storageTarget, mirror: false });
      if (!raw) {
        setCoordination({ status: 'idle', message: '' });
        setState(current => ({ ...current, draft, error: 'Browser storage could not save this edit.' }));
        return;
      }
      const prepared = await prepareWriter({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId, raw, snapshotSequence: 1 });
      if (!isScopeCurrent()) return;
      if (!prepared.ready) {
        blockReservation('Shared Edit storage could not reserve this edit. The saved draft remains in this tab.',
          prepared.reason, { draft, raw });
        return;
      }
      writerRef.current = { scope, lease: prepared.lease, archive: prepared.archive, sequence: prepared.snapshotSequence };
      setCoordination({ status: 'ready', message: '' });
      setState(current => ({ ...current, draft, raw, open: true, error: '' }));
    } catch {
      setCoordination({ status: 'blocked', message: storageUnavailable });
      setState(current => ({ ...current, draft, open: true, error: storageUnavailable }));
    }
  };

  const begin = async () => {
    if (state.storageBlocked) return;
    if (state.flight?.request) {
      setState(current => ({ ...current, open: true }));
      return;
    }
    if (!state.draft) {
      await reserveNewDraft(newEditDraft(threadId, messageId, message, target, item));
      return;
    }
    const draft = state.draft;
    if (!await saveDraft(draft)) return;
    setState(current => ({ ...current, open: true, draft, error: '' }));
  };

  const submit = async (event: any) => {
    event?.preventDefault?.();
    if (busy || state.storageBlocked || !state.draft) return;
    if (isUnresolvedFlight(state.flight)) {
      void send(state.flight.request, state.flight);
      return;
    }
    if (!canEdit) return;
    if (!sameContent(message.content, state.draft.originalContent)) {
      setError('The original message changed. Your edit remains saved and was not applied.');
      return;
    }
    const expectedItemRevision = expectedItemRevisionFor(target, item);
    if (!validOwnerPreviewRevisions(expectedItemRevision, revision)) {
      setError('The message revision is not available. Reload Preview before editing.');
      return;
    }
    const draft = { ...state.draft, baseItemRevision: expectedItemRevision };
    const request = makeOwnerPreviewEditRequest({ operationEpoch, baseRevision: revision, threadId, messageId,
      itemRevision: expectedItemRevision, content: draft.content, target: locator });
    if (!request) {
      setError('Preview cannot create an edit request for this message.');
      return;
    }
    if (!await saveDraft(draft)) return;
    void send(request, { request: null, draft });
  };

  const takeOverSavedEdit = async () => {
    if (coordination.status !== 'blocked' || typeof state.raw !== 'string') return;
    if (!confirmOwnerPreviewAction('Take over this exact saved edit? This will fence other coordinated tabs from saving this message.')) return;
    if (!isExactRaw(readStored(), state.raw)) {
      setError('The saved edit changed. It remains unchanged.');
      return;
    }
    setCoordination({ status: 'preparing', message: 'Checking the exact saved edit.' });
    try {
      const result = await claimOwnerPreviewFeedbackWriter({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId, raw: state.raw, snapshotSequence: 1 });
      if (!isScopeCurrent()) return;
      if (!result.ready) {
        setCoordination({ status: 'blocked', reason: result.reason, message: 'The exact saved edit could not be taken over. Its copies remain unchanged.' });
        return;
      }
      writerRef.current = { scope, lease: result.lease, archive: result.archive, sequence: result.snapshotSequence };
      setCoordination({ status: 'ready', message: '' });
      setError('');
    } catch {
      setCoordination({ status: 'blocked', message: 'Shared Edit storage is unavailable. The saved copies remain unchanged.' });
    }
  };

  const close = () => {
    if (busy || isUnresolvedFlight(state.flight)) return;
    setState(current => ({ ...current, open: false, error: '' }));
  };

  const clearSharedDraftCopy = async () => {
    try {
      if (!await discardOwnerPreviewFeedbackDraft({ archive: writerRef.current.archive, lease: writerRef.current.lease,
        raw: state.raw, snapshotSequence: writerRef.current.sequence,
        confirmation: { action: 'discard-draft' } })) {
        setState({ ...initial, open: true, draft: state.draft,
          error: 'The edit draft was removed from this tab. A shared recovery copy remains because it could not be cleared safely.' });
        return false;
      }
      return true;
    } catch {
      setState({ ...initial, open: true, draft: state.draft,
        error: 'The edit draft was removed from this tab. A shared recovery copy remains because storage could not clear it.' });
      return false;
    }
  };

  const discardChangedDraft = async () => {
    if (isUnresolvedFlight(state.flight)) return;
    const changedError = 'The saved edit changed before it could be discarded. It was left unchanged.';
    if (typeof state.raw !== 'string') {
      setError(changedError);
      return;
    }
    try {
      await persistSnapshot(state.raw);
    } catch {
      setError('The shared recovery copy could not be checked. The edit was left unchanged.');
      return;
    }
    if (!isScopeCurrent()) return;
    if (readStored()?.raw !== state.raw || !clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.raw, storageTarget)) {
      setError(changedError);
      return;
    }
    if (!await clearSharedDraftCopy()) return;
    if (isScopeCurrent()) {
      writerRef.current = { scope, lease: null, archive: null, sequence: 0 };
      setState(initial);
    }
  };

  const retryFlight = () => {
    if (!state.flight.rejected) void send(state.flight.request, state.flight);
    else if (canEdit) submit({ preventDefault() {} });
  };

  const recoverDraft = () => {
    const draft = state.draft;
    const recoveredRaw = draft
      ? recoverOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.invalidRaw, draft, storageTarget)
      : null;
    if (!recoveredRaw) {
      setError('The saved edit changed or could not be recovered. It was left unchanged.');
      return;
    }
    setState(current => ({ ...current, raw: recoveredRaw, invalidRaw: null, canRecover: false, storageBlocked: false, error: '' }));
  };

  const removeInvalid = () => {
    if (!clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.invalidRaw, storageTarget)) return;
    setState(initial);
  };

  return <div className="mt-1" data-owner-preview-edit={`${threadId}:${messageId}`}>
    {!state.open && canEdit && <button type="button" className="rounded px-1.5 py-0.5 text-xs underline-offset-2 hover:underline" onPointerDown={event => event.stopPropagation()} onClick={begin}>{state.draft ? 'Continue edit' : 'Edit'}</button>}
    {state.open && <EditPanel state={state} canEdit={canEdit} busy={busy} coordination={coordination}
      archiveWarning={archiveWarning} message={message} onClose={close} onSaveDraft={saveDraft} onSubmit={submit}
      onTakeOver={takeOverSavedEdit} onDiscard={discardChangedDraft} onRetry={retryFlight}
      onRecover={recoverDraft} onRemoveInvalid={removeInvalid} />}
  </div>;
}
