import { useEffect, useMemo, useRef, useState } from 'react';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { createId } from '../../../shared/id';
import { ownerPreviewCommentTargetKey, ownerPreviewCommentTargetScope } from './ownerPreviewCommentTarget';
import {
  clearOwnerPreviewFeedbackFlight,
  makeOwnerPreviewFeedbackRequest,
  markOwnerPreviewFeedbackFlightUnknown,
  markOwnerPreviewFeedbackFlightRejected,
  readOwnerPreviewFeedbackFlight,
  parseOwnerPreviewFeedbackRaw,
  restoreOwnerPreviewFeedbackFlight,
  storeOwnerPreviewFeedbackFlight
} from './ownerPreviewFeedback';
import { clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft } from './ownerPreviewFeedbackArchive';
import { claimOwnerPreviewReplyWriter, persistOwnerPreviewReplySnapshot,
  inspectOwnerPreviewReplySlot, isOwnerPreviewReplyLeaseCurrent,
  subscribeOwnerPreviewReplyCoordination } from './ownerPreviewReplyCoordination';
import { confirmOwnerPreviewAction, expectedItemRevisionFor, hasAllValues, isRejectedFlight, isUnresolvedFlight, matchesFeedbackRequest, sameLease, validOwnerPreviewRevisions } from './ownerPreviewControlState';
import { isRejectedOwnerPreviewFeedback, ownerPreviewFeedbackError, postOwnerPreviewFeedback } from './ownerPreviewFeedbackRequest';
import useOwnerPreviewFeedbackMutation from './useOwnerPreviewFeedbackMutation';
import useOwnerPreviewArchiveWarning from './useOwnerPreviewArchiveWarning';

const emptyState = { open: false, text: '', flight: null as any, error: '', invalidRaw: null as any, canRecover: false, storageBlocked: false };
const volatileReplyDrafts = new Map<any, any>();

const hasSavedReply = (state: any) => Boolean(state.invalidRaw || state.flight?.request || state.text || state.open);

const validReplyRequest = (saved: any) => saved?.request;

const hydrateReply = (saved: any, volatileDraft: any) => {
  const invalid = saved?.invalid;
  const draftText = saved?.draft?.text;
  const volatileText = volatileDraft?.text;
  return {
    open: Boolean(invalid || draftText || volatileDraft || validReplyRequest(saved)),
    text: typeof volatileText === 'string' ? volatileText
      : typeof draftText === 'string' ? draftText : '',
    flight: invalid ? null : saved,
    error: invalid ? saved.error : volatileDraft
      ? 'Browser storage could not save this draft. The current text is kept in this tab. Copy it before leaving or restore storage.' : '',
    invalidRaw: invalid ? saved.raw : null,
    canRecover: Boolean(invalid && saved.draft),
    storageBlocked: Boolean(invalid)
  };
};

export default function OwnerPreviewReplyControl({ actorId, rootId, boardId, operationEpoch, revision, item, target = null, canWrite, onSaved }: any) {
  const threadId = item?.id;
  const locator = target?.locator || { itemId: threadId };
  const locatorKey = ownerPreviewCommentTargetKey(locator);
  const targetScope = useMemo(() => {
    try {
      const [itemId, cardId, attachedThreadId, taskId] = JSON.parse(locatorKey);
      return ownerPreviewCommentTargetScope({ itemId, ...(cardId ? { cardId } : {}),
        ...(attachedThreadId ? { threadId: attachedThreadId } : {}), ...(taskId ? { taskId } : {}) }, threadId);
    } catch { return null; }
  }, [locatorKey, threadId]);
  const scopeId = targetScope;
  const archiveWarning = useOwnerPreviewArchiveWarning({ actorId, rootId, boardId, kind: 'reply', scopeId });
  const scope = `${actorId || ''}\u0000${rootId || ''}\u0000${boardId || ''}\u0000${locatorKey}`;
  const [state, setState] = useState({ ...emptyState });
  const [busy, setBusy] = useState(false);
  const { coordination, setCoordination, scopeRef, mountedRef, writerRef, prepareReplyWriter } =
    useOwnerPreviewFeedbackMutation(scope, { guard: busy || Boolean(state.error && volatileReplyDrafts.has(scope)) });
  const flightRef = useRef<any>({ scope, flight: null });
  const persistQueueRef = useRef(Promise.resolve());
  const openingRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    scopeRef.current = scope;
    if (!hasAllValues(actorId, rootId, boardId, scopeId, threadId)) {
      setState({ ...emptyState });
      return () => { mountedRef.current = false; };
    }
    const saved = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', scopeId);
    writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: false };
    setCoordination(saved && !saved.invalid ? { status: 'preparing', message: '' } : { status: 'idle', message: '' });
    flightRef.current = { scope, flight: !saved?.invalid ? saved : null };
    const volatileDraft = volatileReplyDrafts.get(scope);
    setState(hydrateReply(saved, volatileDraft));
    let active = true;
    if (saved && !saved.invalid) {
      void prepareReplyWriter({ actorId, rootId, boardId, kind: 'reply', scopeId,
        raw: saved.raw, snapshotSequence: 1 }).then(result => {
        if (!active || scopeRef.current !== scope || !mountedRef.current) return;
        if (!result.ready) {
          const message = result.reason === 'legacy-or-conflicting-record'
            ? 'A saved Reply archive belongs to another or older writer. It remains unchanged and read-only here.'
            : 'Shared Reply storage is not ready. The saved draft remains unchanged.';
          setCoordination({ status: 'blocked', message, reason: result.reason });
          setState(current => ({ ...current, open: true, error: message }));
          return;
        }
        writerRef.current = { scope, lease: result.lease, archive: result.archive,
          sequence: result.snapshotSequence, starting: false };
        setCoordination({ status: 'ready', message: '' });
      }).catch(() => {
        if (active && scopeRef.current === scope && mountedRef.current) {
          const message = 'Shared Reply storage is unavailable. The saved draft remains unchanged.';
          setCoordination({ status: 'blocked', message });
          setState(current => ({ ...current, open: true, error: message }));
        }
      });
    }
    return () => { active = false; mountedRef.current = false; };
  }, [actorId, boardId, rootId, scope, scopeId, threadId, mountedRef, scopeRef, writerRef, setCoordination, prepareReplyWriter]);

  useEffect(() => subscribeOwnerPreviewReplyCoordination((changedActor: any) => {
    if (changedActor !== actorId) return;
    const checkTimer = setTimeout(async () => {
      const writer = writerRef.current;
      if (writer.scope !== scope || !writer.lease) return;
      const observedLease = { ...writer.lease };
      const observedSequence = writer.sequence;
      const current = await isOwnerPreviewReplyLeaseCurrent(observedLease).catch(() => false);
      const latestWriter: any = writerRef.current;
      if (latestWriter.scope !== scope || latestWriter.sequence !== observedSequence
          || latestWriter.lease?.id !== observedLease.id
          || latestWriter.lease?.token !== observedLease.token
          || latestWriter.lease?.generation !== observedLease.generation) return;
      if (!current && scopeRef.current === scope && mountedRef.current) {
        const message = 'Another Reply recovery action changed the writer. This tab is read-only. Copy any text shown here before you continue.';
        setCoordination({ status: 'blocked', reason: 'lease-lost', message });
        setState(value => ({ ...value, error: message }));
      }
    }, 0);
    return () => clearTimeout(checkTimer);
  }), [actorId, scope, mountedRef, scopeRef, writerRef, setCoordination]);

  const isCurrent = () => scopeRef.current === scope && mountedRef.current;
  const readReply = () => readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', scopeId);
  const writerReady = () => coordination.status === 'ready' && Boolean(writerRef.current.lease);

  const persistSnapshot = (raw: any) => {
    const task = async () => {
      const writer = writerRef.current;
      if (writer.scope !== scope || !writer.lease) throw new Error('The Reply writer is not ready.');
      const sequence = writer.sequence + 1;
      writer.sequence = sequence;
      const saved = await persistOwnerPreviewReplySnapshot({ actorId, rootId, boardId, kind: 'reply', scopeId,
        raw, snapshotSequence: sequence }, writer.lease);
      if (!isCurrent()) throw new Error('The Reply scope changed before storage completed.');
      const latest = readReply();
      if (!latest || latest.invalid || latest.raw !== raw) throw new Error('The saved Reply changed before storage completed.');
      const currentWriter: any = writerRef.current;
      const isNewer = !currentWriter.archive || saved.record.snapshotSequence >= currentWriter.archive.snapshotSequence;
      writerRef.current = { ...currentWriter,
        ...(isNewer ? { lease: saved.lease, archive: saved.record } : {}),
        sequence: Math.max(currentWriter.sequence, sequence) };
      const leaseToCheck: any = writerRef.current.lease;
      const sequenceToCheck = writerRef.current.sequence;
      const leaseIsCurrent = await isOwnerPreviewReplyLeaseCurrent(leaseToCheck);
      const afterCheck: any = writerRef.current;
      if (afterCheck.sequence !== sequenceToCheck || !sameLease(afterCheck.lease, leaseToCheck)) return saved;
      if (!leaseIsCurrent) {
        throw new Error('Another Reply recovery action took over this scope. This draft remains in the tab and was not sent.');
      }
      return saved;
    };
    const pending = persistQueueRef.current.catch(() => {}).then(task);
    persistQueueRef.current = pending;
    return pending;
  };

  const prepareWriter = async (raw: any, text: any) => {
    if (writerRef.current.scope === scope && writerRef.current.lease) return true;
    if (writerRef.current.scope === scope && writerRef.current.starting) return false;
    writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: true };
    setCoordination({ status: 'preparing', message: '' });
    try {
      const result = await prepareReplyWriter({ actorId, rootId, boardId, kind: 'reply', scopeId,
        raw, snapshotSequence: 1 });
      if (!isCurrent()) return false;
      if (!result.ready) {
        const message = result.reason === 'legacy-or-conflicting-record'
          ? 'A saved Reply archive belongs to another or older writer. It remains unchanged and read-only here.'
          : 'Shared Reply storage is not ready. The draft remains unchanged.';
        writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: false };
        setCoordination({ status: 'blocked', message, reason: result.reason });
        setState(current => ({ ...current, open: true, text, error: message }));
        return false;
      }
      writerRef.current = { scope, lease: result.lease, archive: result.archive,
        sequence: result.snapshotSequence, starting: false };
      setCoordination({ status: 'ready', message: '' });
      return true;
    } catch {
      if (scopeRef.current === scope && mountedRef.current) {
        const message = 'Shared Reply storage is unavailable. The draft remains saved in this tab.';
        writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: false };
        setCoordination({ status: 'blocked', message });
        setState(current => ({ ...current, open: true, text, error: message }));
      }
      return false;
    }
  };

  const openReply = async () => {
    if (openingRef.current) return;
    if (coordination.status === 'ready') {
      setState(current => ({ ...current, open: true, error: '' }));
      return;
    }
    if (coordination.status === 'preparing' || coordination.status === 'blocked' || state.storageBlocked) return;
    openingRef.current = true;
    try {
    setCoordination({ status: 'preparing', message: '' });
    try {
      const existing = await inspectOwnerPreviewReplySlot({ actorId, rootId, boardId, kind: 'reply', scopeId });
      if (!isCurrent()) return;
      if (!existing.complete || existing.conflict) {
        const message = 'Reply shared storage has a conflict. Saved rows remain unchanged and read-only.';
        setCoordination({ status: 'blocked', reason: existing.reason || 'storage-invalid', message });
        setState(current => ({ ...current, open: true, error: message }));
        return;
      }
      if (existing.archive) {
        const archived = parseOwnerPreviewFeedbackRaw(existing.archive.raw, actorId, rootId, boardId, 'reply', scopeId);
        if (archived.invalid) {
          const message = 'The shared Reply record is invalid. Copy its saved content before you use a separate recovery action.';
          setCoordination({ status: 'blocked', reason: 'storage-invalid', message });
          setState(current => ({ ...current, open: true, text: archived.draft?.text || '', flight: null,
            invalidRaw: existing.archive.raw, storageBlocked: true, error: message }));
          return;
        }
        const message = 'A saved Reply exists in shared storage. Review it, then take over the exact saved record to continue.';
        setCoordination({ status: 'blocked', reason: 'legacy-or-conflicting-record', message });
        flightRef.current = { scope, flight: archived };
        setState(current => ({ ...current, open: true, text: archived.draft?.text || '', flight: archived,
          error: message }));
        return;
      }
    } catch {
      const message = 'Shared Reply storage is unavailable. No new session record was created.';
      setCoordination({ status: 'blocked', reason: 'storage-invalid', message });
      setState(current => ({ ...current, open: true, error: message }));
      return;
    }
    const raw = storeOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', null,
      { threadId, text: '' }, { scopeId, mirror: false });
    if (!raw) {
      setState(current => ({ ...current, open: true, error: 'Browser storage could not save this Reply draft.' }));
      return;
    }
    const flight = { raw, request: null as any, draft: { threadId, text: '' } };
    flightRef.current = { scope, flight };
    setState(current => ({ ...current, open: true, text: '', flight, error: '' }));
    const ready = await prepareWriter(raw, '');
    if (!ready) return;
    setState(current => ({ ...current, open: true, text: '', flight, error: '' }));
    } finally {
      openingRef.current = false;
    }
  };

  const hasReplyConflict = (raw: string) => {
    const current = readReply();
    return current?.invalid || current?.raw && current.raw !== raw;
  };

  const takeOverReply = async () => {
    if (coordination.status !== 'blocked' || state.storageBlocked || !state.flight?.raw) return;
    if (!confirmOwnerPreviewAction('Take over this exact saved Reply? This fences other coordinated tabs from saving this scope. Keep any unsaved text in those tabs before you continue.')) return;
    setCoordination({ status: 'preparing', message: 'Checking the exact saved Reply…' });
    try {
      if (hasReplyConflict(state.flight.raw)) {
        setCoordination({ status: 'blocked', reason: 'session-conflict',
          message: 'The session Reply differs from the archive. Both copies remain unchanged. Copy or compare them before recovery.' });
        return;
      }
      const claimed = await claimOwnerPreviewReplyWriter({ actorId, rootId, boardId, kind: 'reply', scopeId,
        raw: state.flight.raw, snapshotSequence: 1 });
      if (!isCurrent()) return;
      if (!claimed.ready) {
        setCoordination({ status: 'blocked', reason: claimed.reason,
          message: 'The exact saved Reply could not be claimed. Its session and archive copies remain unchanged.' });
        return;
      }
      if (!restoreOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', scopeId, state.flight.raw)) {
        writerRef.current = { scope, lease: claimed.lease, archive: claimed.archive,
          sequence: claimed.snapshotSequence, starting: false };
        setCoordination({ status: 'blocked', reason: 'session-restore-failed',
          message: 'The archive was claimed, but browser session storage could not restore its exact bytes. The archive remains saved.' });
        return;
      }
      writerRef.current = { scope, lease: claimed.lease, archive: claimed.archive,
        sequence: claimed.snapshotSequence, starting: false };
      setCoordination({ status: 'ready', message: '' });
      setState(current => ({ ...current, open: true, error: '', flight: state.flight }));
    } catch {
      if (scopeRef.current === scope && mountedRef.current) setCoordination({ status: 'blocked',
        reason: 'claim-failed', message: 'Shared Reply storage is unavailable. The saved copies remain unchanged.' });
    }
  };

  const saveDraft = async (text: any) => {
    if (state.storageBlocked) return false;
    if (!writerReady()) {
      setState(current => ({ ...current, error: coordination.message || 'Shared Reply storage is preparing. The draft was not changed.' }));
      return false;
    }
    const stored = readReply();
    if (stored?.invalid) {
      setState(current => ({ ...current, error: stored.error || 'The saved reply is invalid and was left unchanged.' }));
      return false;
    }
    const currentFlight = flightRef.current.scope === scope ? flightRef.current.flight : state.flight;
    if (isUnresolvedFlight(currentFlight)) return false;
    if (isUnresolvedFlight(stored)) {
      flightRef.current = { scope, flight: stored };
      return false;
    }
    const keepRejectedFlight = isRejectedFlight(currentFlight);
    const request = keepRejectedFlight ? currentFlight.request
      : isRejectedFlight(stored) ? stored?.request : null;
    const rejected = Boolean(request);
    const raw = storeOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', request,
      { threadId, text }, { rejected, scopeId, mirror: false });
    if (!raw) {
      volatileReplyDrafts.set(scope, { text });
      setState(current => ({ ...current, text, error: 'Browser storage could not save this draft. The current text is kept in this tab. Copy it before leaving or restore storage.' }));
      return false;
    }
    volatileReplyDrafts.delete(scope);
    const flight = { raw, request, draft: { threadId, text }, rejected };
    flightRef.current = { scope, flight };
    setState(current => ({ ...current, text, flight }));
    try {
      await persistSnapshot(raw);
      return true;
    } catch (error: any) {
      const message = error?.message || 'Shared Reply storage could not confirm the draft.';
      setCoordination({ status: 'blocked', reason: 'writer-save-failed', message });
      setState(current => ({ ...current, error: message }));
      return false;
    }
  };

  const retrySharedSave = async () => {
    if (coordination.status !== 'blocked' || coordination.reason !== 'writer-save-failed') return;
    const current = readReply();
    if (!current || current.invalid || !current.raw) return;
    setCoordination({ status: 'preparing', message: 'Retrying shared Reply storage…' });
    try {
      await persistSnapshot(current.raw);
      setCoordination({ status: 'ready', message: '' });
      setState(value => ({ ...value, error: '' }));
    } catch (error: any) {
      const message = error?.message || 'Shared Reply storage is still unavailable. The session copy remains.';
      setCoordination({ status: 'blocked', reason: 'lease-lost', message });
      setState(value => ({ ...value, error: message }));
    }
  };

  const canUseReplyFlight = (current: ReturnType<typeof readOwnerPreviewFeedbackFlight>, scopedFlight: any, exactStoredRetry: boolean, rebaseRejectedRaw: any) => {
    if (current?.invalid) {
      setState(value => ({ ...value, error: 'The saved reply is invalid and was left unchanged.' }));
      return false;
    }
    if (isUnresolvedFlight(current) && !exactStoredRetry) {
      flightRef.current = { scope, flight: current };
      setState(value => ({ ...value, flight: current, error: 'Another exact reply request is still unresolved. Retry or recover that request first.' }));
      return false;
    }
    if (!current?.request && isUnresolvedFlight(scopedFlight)) {
      setState(value => ({ ...value, error: 'The exact reply remains in memory. Restore browser storage before starting another request.' }));
      return false;
    }
    if (isRejectedFlight(current) && current.raw !== rebaseRejectedRaw) {
      setState(value => ({ ...value, error: 'The saved rejected reply must be deliberately rebased before sending a new request.' }));
      return false;
    }
    return true;
  };

  const prepareReplyRequest = (request: any, flight: any, rebaseRejectedRaw: any) => {
    const current = readReply();
    const scopedFlight: any = flightRef.current.scope === scope ? flightRef.current.flight : null;
    const exactStoredRetry = isUnresolvedFlight(flight) && matchesFeedbackRequest(current, flight, request);
    if (busy || !writerReady() || (!canWrite && !exactStoredRetry)) return;
    if (!canUseReplyFlight(current, scopedFlight, exactStoredRetry, rebaseRejectedRaw)) return;
    const raw = flight?.request ? flight.raw : storeOwnerPreviewFeedbackFlight(actorId, rootId, boardId,
      'reply', request, flight.draft, { scopeId, mirror: false });
    if (!raw) {
      volatileReplyDrafts.set(scope, { text: flight.draft?.text || '' });
      setState(current => ({ ...current, error: 'Browser storage is not available. The reply was not sent. The current text is kept in this tab.' }));
      return;
    }
    const exactFlight = { raw, request, draft: flight.draft,
      ...(flight.outcomeUnknown === true ? { outcomeUnknown: true } : {}) };
    return exactFlight;
  };

  const send = async (request: any, flight: any, { rebaseRejectedRaw = null }: any = {}) => {
    const exactFlight = prepareReplyRequest(request, flight, rebaseRejectedRaw);
    if (!exactFlight) return;
    const { raw } = exactFlight;
    flightRef.current = { scope, flight: exactFlight };
    setState(current => ({ ...current, flight: exactFlight, error: '' }));
    setBusy(true);
    let accepted = false;
    let requestDispatched = false;
    let sessionCleared = false;
    const recoverUnknownReply = async () => {
      try {
        const current = readReply();
        const sameRequest = current?.request && JSON.stringify(current.request) === JSON.stringify(request);
        const markedRaw = markOwnerPreviewFeedbackFlightUnknown(actorId, rootId, boardId, 'reply', raw, scopeId, { mirror: false });
        const unknownRaw = markedRaw || (sameRequest && current.outcomeUnknown === true ? current.raw : null);
        if (unknownRaw) {
          const unknownFlight = { ...flight, raw: unknownRaw, outcomeUnknown: true };
          flightRef.current = { scope, flight: unknownFlight };
          await persistSnapshot(unknownRaw);
        }
        if (!isCurrent()) return;
        const refreshed = await onSaved?.();
        if (!isCurrent()) return;
        setState(current => ({ ...current, flight: unknownRaw ? { ...flight, raw: unknownRaw, outcomeUnknown: true } : flight,
          error: unknownRaw && refreshed === true
            ? 'The server no longer has this request result. The reply may already be saved. The exact request remains in recovery. Inspect the board and retry only to check its saved result.'
            : 'The reply result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.' }));
      } catch {
        if (isCurrent()) setState(current => ({ ...current,
          error: 'The reply result is unknown or its recovery copy could not be updated. The exact request remains saved. Retry only to check its saved result.' }));
      }
    };

    const recoverRejectedReply = async () => {
      try {
        const refreshed = await onSaved?.();
        if (!isCurrent()) return;
        if (refreshed !== true) {
          setState(current => ({ ...current, error: 'The board route changed before the reply could be rebased. The exact request remains saved.' }));
          return;
        }
        const rejectedRaw = markOwnerPreviewFeedbackFlightRejected(actorId, rootId, boardId, 'reply', raw, scopeId, { mirror: false });
        if (!rejectedRaw) {
          const latest = readReply();
          const stillUnknown = latest?.outcomeUnknown === true && latest.request
            && JSON.stringify(latest.request) === JSON.stringify(request);
          if (stillUnknown) {
            const unknownFlight = { ...flight, raw: latest.raw, outcomeUnknown: true };
            flightRef.current = { scope, flight: unknownFlight };
            setState(current => ({ ...current, flight: unknownFlight,
              error: 'The server no longer has this request result. The reply may already be saved. The exact request remains unchanged. Inspect the board and retry only to check its saved result.' }));
          } else setState(current => ({ ...current, error: 'The saved reply changed before it could be rebased. It was left unchanged.' }));
          return;
        }
        await persistSnapshot(rejectedRaw);
        setState(current => ({ ...current, flight: { ...exactFlight, raw: rejectedRaw, rejected: true },
          error: 'The server rejected this reply. Your draft is saved. Send it as a new reply after the board refreshes.' }));
        flightRef.current = { scope, flight: { ...exactFlight, raw: rejectedRaw, rejected: true } };
      } catch (refreshError: any) {
        setState(current => ({ ...current, error: refreshError?.message || 'The reply was rejected. The exact request remains saved.' }));
      }
    };

    const handleSendError = (error: any) => {
      if (!isCurrent()) return;
      if (!accepted && error?.status === 410) {
        return recoverUnknownReply();
      } else if (!accepted && isRejectedOwnerPreviewFeedback(error)) {
        return recoverRejectedReply();
      } else if (!requestDispatched) {
        const message = error?.message || 'Shared recovery storage could not confirm this reply. It remains saved in this tab and was not sent.';
        setCoordination({ status: 'blocked', reason: 'writer-save-failed', message });
        setState(current => ({ ...current, error: message }));
      } else if (accepted) {
        const message = sessionCleared
          ? 'The server and Preview confirmed the reply. The tab copy is clear, but shared recovery cleanup did not finish. Inspect the remaining shared copy before you remove it.'
          : 'The server and Preview confirmed the reply, but the session copy changed before cleanup. The shared copy remains. Inspect both copies before you remove anything.';
        setCoordination({ status: 'blocked', reason: sessionCleared ? 'archive-clear-failed' : 'session-clear-failed', message });
        setState(current => sessionCleared
          ? { ...emptyState, open: true, text: flight.draft?.text || '', error: message }
          : { ...current, error: message });
      } else {
        setState(current => ({ ...current, error: error?.message || 'The reply could not be confirmed. Retry the exact saved request.' }));
      }
    };

    const canDispatchReply = (record: Awaited<ReturnType<typeof persistSnapshot>>['record']) => {
      const latest = readReply();
      if (latest?.invalid || latest?.raw !== raw) {
        setState(current => ({ ...current, error: 'The saved reply changed before the shared recovery copy was confirmed. It was not sent.' }));
        return false;
      }
      if (writerRef.current.scope !== scope || !writerRef.current.lease
          || record?.raw !== raw || record?.snapshotSequence !== writerRef.current.sequence) {
        setState(current => ({ ...current, error: 'The exact reply is not durably saved under its current writer. It was not sent.' }));
        return false;
      }
      return true;
    };

    const clearAcceptedReply = async (persisted: Awaited<ReturnType<typeof persistSnapshot>>) => {
      const writer = writerRef.current;
      sessionCleared = clearOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', raw, scopeId);
      if (!sessionCleared) {
        setCoordination({ status: 'blocked', reason: 'session-clear-failed',
          message: 'The server and Preview confirmed the reply, but the tab copy changed. The shared copy was left in place.' });
        throw new Error('The saved reply changed before its accepted result could be cleared. Inspect both saved copies.');
      }
      const cleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: persisted.record, lease: writer.lease,
        raw, snapshotSequence: writer.sequence, confirmation: {
          mutationId: request.mutationId, outcome: 'server-accepted', refreshConfirmed: true
        } });
      if (!cleared) {
        const message = 'The server and Preview confirmed the reply. The tab copy is clear, but the shared recovery copy remains. Inspect it before you remove it.';
        setCoordination({ status: 'blocked', reason: 'archive-clear-failed', message });
        setState({ ...emptyState, open: true, text: flight.draft?.text || '', error: message });
        return;
      }
      volatileReplyDrafts.delete(scope);
      flightRef.current = { scope, flight: null };
      writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: false };
      setCoordination({ status: 'idle', message: '' });
      setState({ ...emptyState });
    };

    try {
      const persisted = await persistSnapshot(raw);
      if (!isCurrent()) return;
      if (!canDispatchReply(persisted.record)) return;
      if (!await isOwnerPreviewReplyLeaseCurrent(writerRef.current.lease)) {
        const message = 'Another Reply recovery action took over this scope. The saved request remains unchanged and was not sent.';
        setCoordination({ status: 'blocked', reason: 'lease-lost', message });
        setState(current => ({ ...current, error: message }));
        return;
      }
      requestDispatched = true;
      const { response, data } = await postOwnerPreviewFeedback(rootId, boardId, request);
      if (!isCurrent()) return;
      if (!response.ok) throw ownerPreviewFeedbackError(response, data, 'The reply could not be confirmed.');
      accepted = true;
      const refreshed = await onSaved?.();
      if (!isCurrent()) return;
      if (refreshed !== true) throw new Error('Preview changed before the saved reply could refresh.');
      await clearAcceptedReply(persisted);
    } catch (error: any) {
      const recovery = handleSendError(error);
      if (recovery) await recovery;
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };

  const submit = (event: any) => {
    event.preventDefault();
    if (!canWrite || busy || state.storageBlocked || coordination.status !== 'ready') return;
    if (isUnresolvedFlight(state.flight)) {
      void send(state.flight.request, state.flight);
      return;
    }
    if (isRejectedFlight(state.flight) && !state.text.trim()) return;
    if (!state.text.trim()) {
      setState(current => ({ ...current, error: 'Enter a reply before you send it.' }));
      return;
    }
    const expectedItemRevision = expectedItemRevisionFor(target, item);
    if (!validOwnerPreviewRevisions(expectedItemRevision, revision)) {
      setState(current => ({ ...current, error: 'The Comment revision is not available. Reload Preview before sending.' }));
      return;
    }
    const draft = { threadId, text: state.text };
    const operations = [{ type: 'comment.post', ...locator, messageId: createId(),
      expectedItemRevision,
      content: createNoteContent(state.text) }];
    const request = makeOwnerPreviewFeedbackRequest({ operationEpoch, baseRevision: revision, operations });
    if (!request) {
      setState(current => ({ ...current, error: 'Preview cannot create a reply request for this board version.' }));
      return;
    }
    void send(request, { request: null, draft }, {
      rebaseRejectedRaw: isRejectedFlight(state.flight) ? state.flight.raw : null
    });
  };

  const getDiscardableReply = () => {
    if (!writerReady() || !writerRef.current.archive) {
      setState(value => ({ ...value, error: 'This Reply draft is not held by an exact active writer. It was left unchanged.' }));
      return;
    }
    if (state.flight?.request) return;
    const current = readReply();
    if (current?.invalid || current?.request || !current?.raw) {
      setState(value => ({ ...value, error: 'The saved reply changed or its request state is unknown. It was left unchanged.' }));
      return;
    }
    return current;
  };

  const discardSavedDraft = async () => {
    const current = getDiscardableReply();
    if (!current) return;
    const writer = writerRef.current;
    setBusy(true);
    try {
      const latest = readReply();
      if (latest?.invalid || latest?.raw !== current.raw) throw new Error('The saved reply changed. It was left unchanged.');
      const deleted = await discardOwnerPreviewFeedbackDraft({ archive: writer.archive, lease: writer.lease,
        raw: current.raw, snapshotSequence: writer.sequence, confirmation: { action: 'discard-draft' } });
      if (!deleted) throw new Error('The exact shared Reply draft could not be cleared. It was left unchanged.');
      if (!clearOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reply', current.raw, scopeId)) {
        throw new Error('The shared draft was cleared, but the tab copy changed. Keep the current tab open and inspect its text.');
      }
      volatileReplyDrafts.delete(scope);
      flightRef.current = { scope, flight: null };
      writerRef.current = { scope, lease: null, archive: null, sequence: 0, starting: false };
      setCoordination({ status: 'idle', message: '' });
      if (isCurrent()) setState({ ...emptyState });
    } catch (error: any) {
      if (isCurrent()) setState(value => ({ ...value,
        error: error?.message || 'The Reply draft was left unchanged.' }));
    } finally {
      if (isCurrent()) setBusy(false);
    }
  };

  const replyUnavailable = () => busy || coordination.status !== 'ready';

  const renderCoordinationActions = (className: string) => {
    if (coordination.status !== 'blocked') return null;
    if (coordination.reason === 'legacy-or-conflicting-record' && state.flight?.raw) {
      return <button type="button" className={className} onClick={() => void takeOverReply()}>Take over exact saved reply</button>;
    }
    if (coordination.reason === 'writer-save-failed') {
      return <button type="button" className={className} onClick={() => void retrySharedSave()}>Retry shared save</button>;
    }
    return null;
  };

  const renderRecovery = () => <div className="mt-2 border-t pt-2" data-owner-preview-reply={scopeId}>
    <p className="text-xs font-semibold">Saved reply recovery</p>
    {state.flight?.outcomeUnknown && <p role="status" className="mt-1 text-xs">The reply may already be saved. Keep the exact request and retry only to check its saved result.</p>}
    {state.invalidRaw ? <textarea readOnly rows={4} value={state.invalidRaw} aria-label="Saved reply record" className="mt-2 w-full rounded border p-2 font-mono text-ui-2xs" />
      : <textarea readOnly rows={3} value={state.text} aria-label="Saved reply draft" className="mt-2 w-full rounded border p-2 text-sm" />}
    {state.error && <p role="status" className="mt-1 text-xs">{state.error}</p>}
    {archiveWarning && <p role="alert" className="mt-1 text-xs text-danger-text">{archiveWarning}</p>}
    {renderCoordinationActions("rounded border px-2 py-1 text-xs")}
    <div className="mt-2 flex justify-end gap-2">
    {coordination.message && <p role="status" className="mt-1 text-xs">{coordination.message}</p>}
    {isUnresolvedFlight(state.flight) && <button type="button" disabled={replyUnavailable()} className="rounded border px-2 py-1 text-xs"
        onClick={() => void send(state.flight.request, state.flight)}>{busy ? 'Checking…' : 'Retry exact reply'}</button>}
      {!state.invalidRaw && !state.flight?.request && coordination.status === 'ready'
        && <button type="button" className="rounded border px-2 py-1 text-xs" onClick={discardSavedDraft}>Discard saved reply</button>}
    </div>
  </div>;

  const renderSendActions = () => <div className="flex justify-end gap-2">
        {state.invalidRaw && <p role="status" className="text-xs">Invalid Reply data is read-only here. Copy it before you use a separate recovery action.</p>}
        {!state.invalidRaw && <>
          {state.flight?.request && <button type="button" disabled={replyUnavailable()} className="rounded border px-2 py-1 text-xs" onClick={() => state.flight.rejected ? submit({ preventDefault() {} }) : void send(state.flight.request, state.flight)}>{state.flight.rejected ? 'Send as new reply' : 'Retry exact reply'}</button>}
          {!state.flight?.request && <button type="submit" disabled={replyUnavailable() || state.storageBlocked || !state.text.trim()} className="rounded bg-accent px-3 py-1 text-xs text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send reply'}</button>}
        </>}
      </div>;
  const renderComposer = () => <div className="mt-2 border-t pt-2" data-owner-preview-reply={scopeId}>
    {!state.open && <button type="button" disabled={coordination.status === 'blocked' || coordination.status === 'preparing'} className="rounded px-2 py-1 text-xs hover:bg-black/5 disabled:opacity-60" onPointerDown={event => event.stopPropagation()} onClick={() => void openReply()}>{coordination.status === 'preparing' ? 'Preparing…' : 'Reply'}</button>}
    {state.open && <form onSubmit={submit} onPointerDown={event => event.stopPropagation()} className="flex flex-col gap-2">
      {state.flight?.outcomeUnknown && <p role="status" className="text-xs">The reply may already be saved. Keep the exact request and retry only to check its saved result.</p>}
      {state.invalidRaw && <details><summary className="cursor-pointer text-xs">Saved reply needs attention</summary><textarea readOnly rows={3} value={state.invalidRaw} className="mt-1 w-full rounded border p-2 font-mono text-ui-2xs" /></details>}
      {coordination.status === 'preparing' && <p role="status" className="text-xs">Preparing shared Reply storage…</p>}
      {coordination.status === 'blocked' && <p role="alert" className="text-xs">{coordination.message}</p>}
      {renderCoordinationActions("self-end rounded border px-2 py-1 text-xs")}
      <textarea aria-label="Reply to comment" rows={3} value={state.text} disabled={replyUnavailable() || Boolean(isUnresolvedFlight(state.flight)) || state.storageBlocked} onChange={event => {
        const text = event.target.value;
        setState(current => ({ ...current, text, error: '' }));
        saveDraft(text);
      }} className="w-full resize-y rounded border p-2 text-sm disabled:opacity-60" placeholder="Write a reply…" />
      {state.error && <p role="status" className="text-xs">{state.error}</p>}
      {archiveWarning && <p role="alert" className="text-xs text-danger-text">{archiveWarning}</p>}
      {renderSendActions()}
    </form>}
  </div>;

  if (!scopeId || !threadId || (!canWrite && !hasSavedReply(state))) return null;
  return canWrite ? renderComposer() : renderRecovery();
}
