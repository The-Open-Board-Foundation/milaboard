import { useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { CommentComposer } from '../comments/CommentParts';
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
import { claimOwnerPreviewFeedbackWriter, inspectOwnerPreviewFeedbackSlot, prepareOwnerPreviewFeedbackWriter,
  persistOwnerPreviewFeedbackSnapshot, isOwnerPreviewFeedbackLeaseCurrent,
  subscribeOwnerPreviewFeedbackCoordination } from './ownerPreviewFeedbackCoordination';
import useOwnerPreviewArchiveWarning from './useOwnerPreviewArchiveWarning';
import { publishPreviewFeedbackOperationsPath } from '../../../shared/api/routes';

const clone = (value: any) => JSON.parse(JSON.stringify(value));
const sameContent = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
const initial = { open: false, draft: null as any, flight: null as any, raw: null as any, error: '', invalidRaw: null as any, canRecover: false, storageBlocked: false };

export default function OwnerPreviewEditControl({ actorId, rootId, boardId, operationEpoch, revision, item, message, target = null, canWrite, onSaved }: any) {
  const messageId = message?.id;
  const threadId = item?.id;
  const locator = target?.locator || { itemId: threadId };
  const targetScope = ownerPreviewCommentTargetScope(locator, threadId);
  const legacyScope = typeof targetScope === 'string';
  const locatorKey = ownerPreviewCommentTargetKey(locator);
  const storageTarget = useMemo(() => {
    if (legacyScope) return null;
    try {
      const [itemId, cardId, targetThreadId, taskId] = JSON.parse(locatorKey);
      return { itemId, ...(cardId ? { cardId } : {}), ...(targetThreadId ? { threadId: targetThreadId } : {}),
        ...(taskId ? { taskId } : {}) };
    } catch { return null; }
  }, [legacyScope, locatorKey]);
  const scope = `${actorId || ''}\u0000${rootId || ''}\u0000${boardId || ''}\u0000${locatorKey}\u0000${threadId || ''}\u0000${messageId || ''}`;
  const archiveWarning = useOwnerPreviewArchiveWarning({ actorId, rootId, boardId, kind: 'edit',
    scopeId: storageTarget, threadId, messageId });
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [coordination, setCoordination] = useState<any>({ status: 'idle', message: '' });
  const [hydratedScope, setHydratedScope] = useState<any>(null);
  const scopeRef = useRef(scope);
  const mountedRef = useRef(true);
  const flightRef = useRef<any>(null);
  const writerRef = useRef<any>({ scope: null, lease: null, sequence: 0 });
  const persistQueueRef = useRef(Promise.resolve());
  const isHydrated = hydratedScope === scope;
  const canEdit = Boolean(isHydrated && ['idle', 'ready'].includes(coordination.status) && canWrite && message?.ownerPreviewCanEdit === true);

  useEffect(() => {
    scopeRef.current = scope;
    mountedRef.current = true;
    setHydratedScope(null);
    if (!actorId || !rootId || !boardId || !threadId || !messageId) {
      setState(initial);
      return () => { mountedRef.current = false; };
    }
    const saved = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
    flightRef.current = saved?.request ? { scope, request: saved.request, rejected: saved.rejected === true,
      outcomeUnknown: saved.outcomeUnknown === true } : null;
    writerRef.current = { scope, lease: null, sequence: 0 };
    setCoordination(saved && !saved.invalid ? { status: 'preparing', message: '' } : { status: 'idle', message: '' });
    setState({ open: Boolean(saved?.invalid || saved?.request || saved?.draft),
      draft: saved?.draft || null, flight: !saved?.invalid && saved?.request ? saved : null, raw: saved?.raw || null,
      error: saved?.invalid ? saved.error : '', invalidRaw: saved?.invalid ? saved.raw : null,
      canRecover: Boolean(saved?.invalid && saved.draft), storageBlocked: Boolean(saved?.invalid) });
    setHydratedScope(scope);
    let active = true;
    if (saved && !saved.invalid) {
      void prepareOwnerPreviewFeedbackWriter({ actorId, rootId, boardId, kind: 'edit', scopeId: storageTarget,
        threadId, messageId, raw: saved.raw, snapshotSequence: 1 }).then(result => {
        if (!active || scopeRef.current !== scope || !mountedRef.current) return;
        if (!result.ready) {
          const message = 'Shared Edit storage is not ready. The saved edit remains unchanged and read-only.';
          setCoordination({ status: 'blocked', message, reason: result.reason });
          setState(current => ({ ...current, open: true, error: message }));
          return;
        }
        writerRef.current = { scope, lease: result.lease, sequence: result.snapshotSequence };
        setCoordination({ status: 'ready', message: '' });
      }).catch(() => {
        if (active && scopeRef.current === scope && mountedRef.current) setCoordination({ status: 'blocked', message: 'Shared Edit storage is unavailable. The saved edit remains unchanged.' });
      });
    }
    return () => { active = false; mountedRef.current = false; };
  }, [actorId, boardId, messageId, rootId, scope, storageTarget, threadId]);

  useEffect(() => subscribeOwnerPreviewFeedbackCoordination((changedActor: any) => {
    if (changedActor !== actorId) return;
    const writer = writerRef.current;
    if (writer.scope !== scope || !writer.lease) return;
    const observed = writer.lease;
    void isOwnerPreviewFeedbackLeaseCurrent(observed).then(current => {
      const latest = writerRef.current;
      if (latest.scope !== scope || latest.lease?.id !== observed.id
          || latest.lease?.token !== observed.token || latest.lease?.generation !== observed.generation) return;
      if (!current && scopeRef.current === scope && mountedRef.current) {
        const message = 'Another Edit recovery action took over. This tab is read-only.';
        setCoordination({ status: 'blocked', reason: 'lease-lost', message });
        setState(value => ({ ...value, error: message }));
      }
    }).catch(() => {});
  }), [actorId, scope]);

  if (!threadId || !messageId || !actorId || !rootId || !boardId) return null;
  if (!isHydrated) return null;
  if (!canEdit && !state.draft && !state.flight?.request && !state.invalidRaw) return null;

  const persistSnapshot = (raw: any) => {
    const task = async () => {
      const writer = writerRef.current;
      if (writer.scope !== scope || !writer.lease) throw new Error('The Edit writer is not ready.');
      const latest = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
      if (!latest || latest.invalid || latest.raw !== raw) throw new Error('The saved edit changed before storage.');
      const sequence = writer.sequence + 1;
      const saved = await persistOwnerPreviewFeedbackSnapshot({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId, raw, snapshotSequence: sequence }, writer.lease);
      const currentWriter = writerRef.current;
      if (currentWriter.scope !== scope || currentWriter.lease?.id !== writer.lease.id
          || currentWriter.lease?.token !== writer.lease.token) throw new Error('Another Edit recovery action took over.');
      writerRef.current = { ...currentWriter, lease: saved.lease, archive: saved.record, sequence };
      const current = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
      if (!current || current.invalid || current.raw !== raw) throw new Error('The saved edit changed before storage completed.');
      if (!await isOwnerPreviewFeedbackLeaseCurrent(saved.lease)) throw new Error('Another Edit recovery action took over. This tab is read-only.');
      return saved;
    };
    const pending = persistQueueRef.current.catch(() => {}).then(task);
    persistQueueRef.current = pending;
    return pending;
  };

  const saveDraft = async (draft: any) => {
    if (state.storageBlocked || !canEdit) return false;
    const pendingFlight: any = flightRef.current;
    // A stored request may have committed even when its response was lost. Keep
    // its payload and mutation ID unchanged until the server confirms the result.
    if (pendingFlight?.scope === scope && pendingFlight.request && !pendingFlight.rejected) return false;
    const stored = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
    if (stored?.invalid) {
      setState(current => ({ ...current, storageBlocked: true, invalidRaw: stored.raw,
        error: stored.error || 'The saved edit is invalid and was left unchanged.' }));
      return false;
    }
    if (stored?.request && !stored.rejected) {
      flightRef.current = { scope, request: stored.request, rejected: false };
      return false;
    }
    const rejectedRequest = pendingFlight?.scope === scope && pendingFlight.rejected
      ? pendingFlight.request : state.flight?.rejected ? state.flight.request : stored?.rejected ? stored.request : null;
    const request = rejectedRequest;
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
      const latest = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
      if (!latest || latest.invalid || latest.raw !== raw) return false;
      setCoordination({ status: 'blocked', reason: 'writer-save-failed', message: error?.message || 'Shared Edit storage could not confirm this edit.' });
      setState(current => ({ ...current, error: error?.message || 'Shared Edit storage could not confirm this edit.' }));
      return false;
    }
  };

  const send = async (request: any, flight: any) => {
    if (busy) return;
    const raw = flight?.request ? flight.raw
      : storeOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, request, flight.draft,
        { target: storageTarget, mirror: false });
    if (!raw) {
      setState(current => ({ ...current, error: 'Browser storage is unavailable. The edit was not sent.' }));
      return;
    }
    const exact = { raw, request, draft: flight.draft,
      ...(flight.outcomeUnknown === true ? { outcomeUnknown: true } : {}) };
    flightRef.current = { scope, request, rejected: false,
      ...(flight.outcomeUnknown === true ? { outcomeUnknown: true } : {}) };
    setState(current => ({ ...current, raw, flight: exact, error: '' }));
    setBusy(true);
    let accepted = false;
    let requestDispatched = false;
    let archiveRecord;
    try {
      await persistSnapshot(raw);
      archiveRecord = writerRef.current.archive;
      if (scopeRef.current !== scope || !mountedRef.current) return;
      const latest = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
      if (latest?.invalid || latest?.raw !== raw) {
        setState(current => ({ ...current, error: 'The saved edit changed before the shared recovery copy was confirmed. It was not sent.' }));
        return;
      }
      requestDispatched = true;
      const response = await fetch(publishPreviewFeedbackOperationsPath(rootId, boardId), {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) },
        body: JSON.stringify(request)
      });
      const data = await response.json().catch((): any => null);
      if (scopeRef.current !== scope || !mountedRef.current) return;
      if (!response.ok) throw Object.assign(new Error(data?.error || 'The edit could not be confirmed.'), { status: response.status, code: data?.code });
      accepted = true;
      const refreshed = await onSaved?.();
      if (scopeRef.current !== scope || !mountedRef.current) return;
      if (refreshed !== true) throw new Error('Preview changed before the saved edit could refresh.');
      if (!clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, raw, storageTarget)) {
        throw new Error('The saved edit changed before it could be cleared. Reload Preview to confirm it.');
      }
      if (flightRef.current?.scope === scope && flightRef.current.request?.mutationId === request.mutationId) flightRef.current = null;
      let archiveCleared = false;
      try { archiveCleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: archiveRecord,
        lease: writerRef.current.lease, raw, snapshotSequence: writerRef.current.sequence,
        confirmation: { mutationId: request.mutationId, outcome: 'server-accepted', refreshConfirmed: true } }); }
      catch { archiveCleared = false; }
      if (archiveCleared) writerRef.current = { scope, lease: null, archive: null, sequence: 0 };
      setState(archiveCleared ? initial : { ...initial, open: true, draft: exact.draft,
        error: 'The edit was saved. A shared recovery copy remains because it could not be cleared safely. Inspect it before you remove it.' });
    } catch (error: any) {
      if (scopeRef.current !== scope || !mountedRef.current) return;
      if (!accepted && error?.status === 410) {
        try {
          const current = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
          const sameRequest = current?.request && JSON.stringify(current.request) === JSON.stringify(request);
          const markedRaw = markOwnerPreviewEditFlightUnknown(actorId, rootId, boardId,
            threadId, messageId, raw, storageTarget, { mirror: false });
          const unknownRaw = markedRaw || (sameRequest && current.outcomeUnknown === true ? current.raw : null);
          if (unknownRaw) {
            flightRef.current = { scope, request, rejected: false, outcomeUnknown: true };
            setState(current => ({ ...current, raw: unknownRaw,
              flight: { ...exact, raw: unknownRaw, outcomeUnknown: true } }));
            await persistSnapshot(unknownRaw);
          }
          if (scopeRef.current !== scope || !mountedRef.current) return;
          const refreshed = await onSaved?.();
          if (scopeRef.current !== scope || !mountedRef.current) return;
          setState(current => ({ ...current, error: unknownRaw && refreshed === true
            ? 'The server no longer has this request result. The edit may already be saved. The exact request remains in recovery. Inspect the board and retry only to check its saved result.'
            : 'The edit result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.' }));
        } catch {
          if (scopeRef.current === scope && mountedRef.current) setState(current => ({ ...current, error:
            'The edit result is unknown or its recovery copy could not be updated. The exact request remains saved. Retry only to check its saved result.' }));
        }
      } else if (!accepted && ([400, 409, 413].includes(error?.status)
          || (error?.status === 404 && error?.code === 'OWNER_PREVIEW_COMMENT_TARGET_GONE'))) {
        try {
          const refreshed = await onSaved?.();
          if (scopeRef.current !== scope || !mountedRef.current) return;
          if (refreshed !== true) {
            setState(current => ({ ...current, error: 'The route changed before the edit could refresh. The exact request remains saved.' }));
            return;
          }
          const rejectedRaw = markOwnerPreviewEditFlightRejected(actorId, rootId, boardId, threadId, messageId, raw, storageTarget, { mirror: false });
          if (!rejectedRaw) {
            setState(current => ({ ...current, error: 'The saved edit changed before recovery. It was left unchanged.' }));
            return;
          }
          await persistSnapshot(rejectedRaw);
          flightRef.current = { scope, request, rejected: true };
          setState(current => ({ ...current, raw: rejectedRaw, flight: { ...exact, raw: rejectedRaw, rejected: true },
            error: 'The edit was rejected. Your draft is saved. You can send it again only if the original message is unchanged.' }));
        } catch (refreshError: any) {
          setState(current => ({ ...current, error: refreshError?.message || 'The edit was rejected. The exact request remains saved.' }));
        }
      } else if (!requestDispatched) {
        setState(current => ({ ...current, error: 'Shared recovery storage could not confirm this edit. It remains saved in this tab and was not sent.' }));
      } else if (accepted) {
        setState(current => ({ ...current, error: 'The server accepted this edit, but Preview could not confirm the refresh. Retry the exact saved request.' }));
      } else {
        setState(current => ({ ...current, error: error?.message || 'The edit could not be confirmed. Retry the exact saved request.' }));
      }
    } finally {
      if (scopeRef.current === scope && mountedRef.current) setBusy(false);
    }
  };

  const begin = async () => {
    if (state.storageBlocked) return;
    if (state.flight?.request) {
      setState(current => ({ ...current, open: true }));
      return;
    }
    const draft = state.draft || { threadId, messageId, originalContent: clone(message.content), content: clone(message.content),
      baseItemRevision: Number.isSafeInteger(target?.expectedItemRevision) ? target.expectedItemRevision : item.revision };
    if (state.draft) {
      if (!await saveDraft(draft)) return;
    } else {
      setCoordination({ status: 'preparing', message: '' });
      try {
        const slot = await inspectOwnerPreviewFeedbackSlot({ actorId, rootId, boardId, kind: 'edit',
          scopeId: storageTarget, threadId, messageId });
        if (scopeRef.current !== scope || !mountedRef.current) return;
        if (!slot.complete || slot.conflict || slot.archive || slot.lease) {
          const error = 'A shared Edit recovery record already exists or storage has a conflict. It remains unchanged.';
          setCoordination({ status: 'blocked', message: error, reason: slot.reason || 'unresolved-record' });
          setState(current => ({ ...current, open: true, error }));
          return;
        }
        const raw = storeOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, null, draft,
          { target: storageTarget, mirror: false });
        if (!raw) {
          setCoordination({ status: 'idle', message: '' });
          setState(current => ({ ...current, draft, error: 'Browser storage could not save this edit.' }));
          return;
        }
        const prepared = await prepareOwnerPreviewFeedbackWriter({ actorId, rootId, boardId, kind: 'edit',
          scopeId: storageTarget, threadId, messageId, raw, snapshotSequence: 1 });
        if (scopeRef.current !== scope || !mountedRef.current) return;
        if (!prepared.ready) {
          const error = 'Shared Edit storage could not reserve this edit. The saved draft remains in this tab.';
          setCoordination({ status: 'blocked', message: error, reason: prepared.reason });
          setState(current => ({ ...current, draft, raw, open: true, error }));
          return;
        }
        writerRef.current = { scope, lease: prepared.lease, archive: prepared.archive, sequence: prepared.snapshotSequence };
        setCoordination({ status: 'ready', message: '' });
        setState(current => ({ ...current, draft, raw, open: true, error: '' }));
        return;
      } catch {
        setCoordination({ status: 'blocked', message: 'Shared Edit storage is unavailable. The draft remains saved in this tab.' });
        setState(current => ({ ...current, draft, open: true, error: 'Shared Edit storage is unavailable. The draft remains saved in this tab.' }));
        return;
      }
    }
    setState(current => ({ ...current, open: true, draft, error: '' }));
  };

  const submit = async (event: any) => {
    event?.preventDefault?.();
    if (busy || state.storageBlocked || !state.draft) return;
    if (state.flight?.request && !state.flight.rejected) {
      void send(state.flight.request, state.flight);
      return;
    }
    if (!canEdit) return;
    if (!sameContent(message.content, state.draft.originalContent)) {
      setState(current => ({ ...current, error: 'The original message changed. Your edit remains saved and was not applied.' }));
      return;
    }
    const expectedItemRevision = Number.isSafeInteger(target?.expectedItemRevision) ? target.expectedItemRevision : item.revision;
    if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0 || !Number.isSafeInteger(revision) || revision < 0) {
      setState(current => ({ ...current, error: 'The message revision is not available. Reload Preview before editing.' }));
      return;
    }
    const draft = { ...state.draft, baseItemRevision: expectedItemRevision };
    const request = makeOwnerPreviewEditRequest({ operationEpoch, baseRevision: revision, threadId, messageId,
      itemRevision: expectedItemRevision, content: draft.content, target: locator });
    if (!request) {
      setState(current => ({ ...current, error: 'Preview cannot create an edit request for this message.' }));
      return;
    }
    if (!await saveDraft(draft)) return;
    void send(request, { request: null, draft });
  };

  const takeOverSavedEdit = async () => {
    if (coordination.status !== 'blocked' || typeof state.raw !== 'string') return;
    if (typeof window !== 'undefined' && typeof window.confirm === 'function'
        && !window.confirm('Take over this exact saved edit? This will fence other coordinated tabs from saving this message.')) return;
    const current = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
    if (!current || current.invalid || current.raw !== state.raw) {
      setState(value => ({ ...value, error: 'The saved edit changed. It remains unchanged.' }));
      return;
    }
    setCoordination({ status: 'preparing', message: 'Checking the exact saved edit.' });
    try {
      const result = await claimOwnerPreviewFeedbackWriter({ actorId, rootId, boardId, kind: 'edit',
        scopeId: storageTarget, threadId, messageId, raw: state.raw, snapshotSequence: 1 });
      if (scopeRef.current !== scope || !mountedRef.current) return;
      if (!result.ready) {
        setCoordination({ status: 'blocked', reason: result.reason, message: 'The exact saved edit could not be taken over. Its copies remain unchanged.' });
        return;
      }
      writerRef.current = { scope, lease: result.lease, archive: result.archive, sequence: result.snapshotSequence };
      setCoordination({ status: 'ready', message: '' });
      setState(value => ({ ...value, error: '' }));
    } catch {
      setCoordination({ status: 'blocked', message: 'Shared Edit storage is unavailable. The saved copies remain unchanged.' });
    }
  };

  const close = () => {
    if (busy || state.flight?.request && !state.flight.rejected) return;
    setState(current => ({ ...current, open: false, error: '' }));
  };

  const discardChangedDraft = async () => {
    if (state.flight?.request && !state.flight.rejected) return;
    if (typeof state.raw !== 'string') {
      setState(current => ({ ...current, error: 'The saved edit changed before it could be discarded. It was left unchanged.' }));
      return;
    }
    try {
      await persistSnapshot(state.raw);
    } catch {
      setState(current => ({ ...current, error: 'The shared recovery copy could not be checked. The edit was left unchanged.' }));
      return;
    }
    if (scopeRef.current !== scope || !mountedRef.current) return;
    const latest = readOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, storageTarget);
    if (latest?.raw !== state.raw || !clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.raw, storageTarget)) {
      setState(current => ({ ...current, error: 'The saved edit changed before it could be discarded. It was left unchanged.' }));
      return;
    }
    try {
      if (!await discardOwnerPreviewFeedbackDraft({ archive: writerRef.current.archive, lease: writerRef.current.lease,
        raw: state.raw, snapshotSequence: writerRef.current.sequence,
        confirmation: { action: 'discard-draft' } })) {
        setState({ ...initial, open: true, draft: state.draft,
          error: 'The edit draft was removed from this tab. A shared recovery copy remains because it could not be cleared safely.' });
        return;
      }
    } catch {
      setState({ ...initial, open: true, draft: state.draft,
        error: 'The edit draft was removed from this tab. A shared recovery copy remains because storage could not clear it.' });
      return;
    }
    if (scopeRef.current === scope && mountedRef.current) {
      writerRef.current = { scope, lease: null, archive: null, sequence: 0 };
      setState(initial);
    }
  };

  return <div className="mt-1" data-owner-preview-edit={`${threadId}:${messageId}`}>
    {!state.open && canEdit && <button type="button" className="rounded px-1.5 py-0.5 text-xs underline-offset-2 hover:underline" onPointerDown={event => event.stopPropagation()} onClick={begin}>{state.draft ? 'Continue edit' : 'Edit'}</button>}
    {state.open && <div className="rounded border p-2" onPointerDown={event => event.stopPropagation()}>
      <div className="mb-2 flex items-center justify-between"><span className="text-xs font-semibold">Edit message</span><button type="button" className="text-xs underline" disabled={busy || Boolean(state.flight?.request && !state.flight.rejected)} onClick={close}>Close</button></div>
      {state.invalidRaw && <details><summary className="cursor-pointer text-xs">Saved edit needs attention</summary><textarea readOnly rows={3} value={state.invalidRaw} className="mt-1 w-full rounded border p-2 font-mono text-ui-2xs" /></details>}
      {state.flight?.outcomeUnknown && <p role="status" className="mb-2 text-xs">The edit may already be saved. Keep the exact request and retry only to check its saved result.</p>}
      {!canEdit && state.draft && <div className="mb-2">
        <p role="status" className="mb-1 text-xs">Editing is no longer available for this message. The saved draft is unchanged.</p>
        <textarea aria-label="Saved rich edit content" readOnly rows={4} value={JSON.stringify(state.draft.content, null, 2)} className="w-full rounded border p-2 font-mono text-ui-2xs" />
      </div>}
      {state.draft && canEdit && <CommentComposer session={{ content: state.draft.content }} authorName="You" pending={busy || state.storageBlocked || Boolean(state.flight?.request && !state.flight.rejected)} error={state.error}
        onChange={(content: any) => saveDraft({ ...state.draft, content })} onSubmit={submit} submitLabel="Save" autoFocus={false} />}
      {state.error && <p role="status" className="mt-2 text-xs">{state.error}</p>}
      {coordination.status === 'blocked' && state.raw && <button type="button" className="mt-2 rounded border px-2 py-1 text-xs"
        disabled={busy} onClick={() => void takeOverSavedEdit()}>Take over exact saved edit</button>}
      {archiveWarning && <p role="alert" className="mt-2 text-xs text-danger-text">{archiveWarning}</p>}
      {state.draft && ( !canEdit || !sameContent(message.content, state.draft.originalContent))
        && !(state.flight?.request && !state.flight.rejected) && <button type="button" className="mt-2 rounded border px-2 py-1 text-xs"
          onClick={discardChangedDraft}>Discard saved edit</button>}
      <div className="mt-2 flex justify-end gap-2">
        {state.flight?.request && <button type="button" disabled={busy} className="rounded border px-2 py-1 text-xs" onClick={() => {
          if (!state.flight.rejected) void send(state.flight.request, state.flight);
          else if (canEdit) submit({ preventDefault() {} });
        }}>{state.flight.rejected ? (canEdit ? 'Send as new edit' : 'Rejected edit saved') : 'Retry exact edit'}</button>}
        {state.invalidRaw && state.canRecover && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => {
          const draft = state.draft;
          const recoveredRaw = draft
            ? recoverOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.invalidRaw, draft, storageTarget)
            : null;
          if (!recoveredRaw) {
            setState(current => ({ ...current, error: 'The saved edit changed or could not be recovered. It was left unchanged.' }));
            return;
          }
          setState(current => ({ ...current, raw: recoveredRaw, invalidRaw: null, canRecover: false, storageBlocked: false, error: '' }));
        }}>Recover valid draft</button>}
        {state.invalidRaw && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => {
          if (!clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, state.invalidRaw, storageTarget)) return;
          setState(initial);
        }}>Remove invalid record</button>}
      </div>
    </div>}
  </div>;
}
