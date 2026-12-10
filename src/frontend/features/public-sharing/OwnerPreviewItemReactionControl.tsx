import { useEffect, useMemo, useRef, useState } from 'react';
import ItemReactionControl from '../items/ItemReactionControl';
import {
  clearOwnerPreviewFeedbackFlight,
  makeOwnerPreviewFeedbackRequest,
  markOwnerPreviewFeedbackFlightRejected,
  markOwnerPreviewFeedbackFlightUnknown,
  readOwnerPreviewFeedbackFlight,
  replaceRejectedOwnerPreviewFeedbackFlight,
  storeOwnerPreviewFeedbackFlight
} from './ownerPreviewFeedback';
import { clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft } from './ownerPreviewFeedbackArchive';
import { claimOwnerPreviewFeedbackWriter, isOwnerPreviewFeedbackLeaseCurrent,
  persistOwnerPreviewFeedbackSnapshot,
  subscribeOwnerPreviewFeedbackCoordination } from './ownerPreviewFeedbackCoordination';
import { confirmOwnerPreviewAction, hasAllValues, isRejectedFlight, isUnresolvedFlight } from './ownerPreviewControlState';
import { postOwnerPreviewFeedback } from './ownerPreviewFeedbackRequest';
import useOwnerPreviewFeedbackMutation from './useOwnerPreviewFeedbackMutation';
import useOwnerPreviewArchiveWarning from './useOwnerPreviewArchiveWarning';

const isFeedbackDisabled = (error: any) => error?.status === 403 && error?.code === 'OWNER_PREVIEW_FEEDBACK_DISABLED';
const isReactionTargetGone = (error: any) => error?.status === 404 && error?.code === 'OWNER_PREVIEW_REACTION_TARGET_GONE';

const isRejectedReaction = (error: any, feedbackDisabled: boolean, targetGone: boolean) =>
  [400, 409, 413].includes(error?.status) || feedbackDisabled || targetGone;

const describeError = (error: any) => error?.status === 401
  ? 'Preview sign in expired. Retry the saved reaction after sign in.'
  : error?.status === 410
    ? 'The server no longer has this request result. The reaction may already be applied. Inspect the current board and keep this request saved.'
  : error?.status === 403
    ? 'Preview reactions are disabled. The exact request remains saved for retry.'
    : error?.status === 409
      ? 'The board changed before this reaction was accepted. Reload Preview before starting a new reaction.'
      : error?.message || 'The reaction could not be confirmed. Retry the exact request.';

const reactionIdentity = (actions: any, target: any) =>
  `${actions?.actorId || ''}:${actions?.rootId || ''}:${actions?.boardId || ''}:${target.itemId}:${target.cardId || ''}`;

export default function OwnerPreviewItemReactionControl({ item, containerId = null, actions }: any) {
  const target = useMemo(() => ({ itemId: containerId || item.id, ...(containerId ? { cardId: item.id } : {}) }), [containerId, item.id]);
  const scopeId = target;
  const identity = reactionIdentity(actions, target);
  const actorId = actions?.actorId;
  const rootId = actions?.rootId;
  const boardId = actions?.boardId;
  const archiveWarning = useOwnerPreviewArchiveWarning({ actorId, rootId, boardId, kind: 'reaction', scopeId });
  const [hydratedIdentity, setHydratedIdentity] = useState<any>(null);
  const [flight, setFlight] = useState<any>(null);
  const [invalidError, setInvalidError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const { coordination, setCoordination, scopeRef: identityRef, mountedRef, writerRef, prepareWriter } =
    useOwnerPreviewFeedbackMutation(identity, { guard: busy, mounted: false, coordination: { status: 'idle', reason: '' },
      writer: { identity, lease: null, archive: null, sequence: 0 } });
  const flightRef = useRef<any>(null);
  const busyRef = useRef(false);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, [mountedRef]);
  useEffect(() => {
    identityRef.current = identity;
    flightRef.current = null;
    busyRef.current = false;
    writerRef.current = { identity, lease: null, archive: null, sequence: 0 };
    queueMicrotask(() => {
      if (!mountedRef.current || identityRef.current !== identity) return;
      setFlight(null);
      setBusy(false);
      setNotice('');
      setInvalidError('');
      if (!hasAllValues(actorId, rootId, boardId)) {
        setHydratedIdentity(identity);
        return;
      }
      const saved = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
      setCoordination(saved && !saved.invalid ? { status: 'preparing', reason: '' } : { status: 'idle', reason: '' });
      if (saved?.invalid) setInvalidError(saved.error || 'The saved reaction record is invalid.');
      else if (saved?.request) {
        flightRef.current = saved;
        setFlight(saved);
        if (saved.outcomeUnknown) setNotice('The reaction may already be applied. Inspect the current board. Keep this request saved and retry only to check the saved result.');
      }
      setHydratedIdentity(identity);
      if (saved && !saved.invalid) void prepareWriter({ actorId, rootId, boardId, kind: 'reaction', scopeId,
        raw: saved.raw, snapshotSequence: 1 }).then(result => {
        if (!mountedRef.current || identityRef.current !== identity) return;
        if (!result.ready) {
          setCoordination({ status: 'blocked', reason: result.reason || 'writer-conflict' });
          setNotice('The saved reaction belongs to another or older recovery writer. It remains unchanged.');
          return;
        }
        writerRef.current = { identity, lease: result.lease, archive: result.archive, sequence: result.snapshotSequence };
        setCoordination({ status: 'ready', reason: '' });
      }).catch(() => {
        if (mountedRef.current && identityRef.current === identity) {
          setCoordination({ status: 'blocked', reason: 'storage-invalid' });
          setNotice('Shared reaction storage is unavailable. The saved request remains unchanged.');
        }
      });
    });
  }, [identity, actorId, boardId, rootId, scopeId, identityRef, mountedRef, writerRef, setCoordination, prepareWriter]);

  useEffect(() => subscribeOwnerPreviewFeedbackCoordination((changedActor: any) => {
    if (changedActor !== actorId) return;
    const writer = writerRef.current;
    if (writer.identity !== identity || !writer.lease) return;
    void isOwnerPreviewFeedbackLeaseCurrent(writer.lease).then(current => {
      if (!current && mountedRef.current && identityRef.current === identity) {
        setCoordination({ status: 'blocked', reason: 'lease-lost' });
        setNotice('Another reaction recovery action took over this scope. This tab is read only.');
      }
    }).catch(() => {});
  }), [identity, actorId, identityRef, mountedRef, writerRef, setCoordination]);

  const isCurrent = () => mountedRef.current && identityRef.current === identity;
  const getRetryMode = (stored: ReturnType<typeof readOwnerPreviewFeedbackFlight>, savedFlight: any, request: any) => {
    const exactStoredRetry = Boolean(isUnresolvedFlight(savedFlight) && stored?.request
      && stored.raw === savedFlight.raw && JSON.stringify(stored.request) === JSON.stringify(request));
    const exactRejectedReapply = Boolean(isRejectedFlight(savedFlight) && stored?.request
      && stored.rejected && stored.raw === savedFlight.raw && JSON.stringify(stored.request) === JSON.stringify(savedFlight.request));
    return { exactStoredRetry, exactRejectedReapply };
  };

  const saveReactionRequest = (request: any, savedFlight: any, exactStoredRetry: boolean, exactRejectedReapply: boolean) => {
    const getDraft = () => ({ emoji: request.operations[0].emoji });
    return exactStoredRetry ? savedFlight.raw
      : exactRejectedReapply
        ? replaceRejectedOwnerPreviewFeedbackFlight(actions.actorId, actions.rootId, actions.boardId, 'reaction',
          savedFlight.raw, request, getDraft(), scopeId, { mirror: false })
        : storeOwnerPreviewFeedbackFlight(actions.actorId, actions.rootId, actions.boardId, 'reaction', request,
          getDraft(), { scopeId, mirror: false });
  };

  const canUseReactionFlight = (stored: any, exactStoredRetry: boolean, exactRejectedReapply: boolean) => {
    if (stored?.invalid || stored?.request && (!stored.rejected ? !exactStoredRetry : !exactRejectedReapply)) {
      setNotice(stored?.invalid ? 'The saved reaction record is invalid and was left unchanged.'
        : 'An exact reaction request is unresolved. Retry it before starting another reaction.');
      return false;
    }
    return true;
  };

  const prepareReactionRequest = (request: any, savedFlight: any) => {
    if (!hasAllValues(actorId, rootId, boardId) || !isCurrent() || busyRef.current) return false;
    const stored = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
    const { exactStoredRetry, exactRejectedReapply } = getRetryMode(stored, savedFlight, request);
    if (!canUseReactionFlight(stored, exactStoredRetry, exactRejectedReapply)) return false;
    if (!actions.canWrite && !exactStoredRetry) return false;
    const raw = saveReactionRequest(request, savedFlight, exactStoredRetry, exactRejectedReapply);
    if (!raw) {
      setNotice('Browser storage is not available. The reaction was not sent.');
      return false;
    }
    const pendingFlight = { raw, request, draft: { emoji: request.operations[0].emoji },
      ...(savedFlight?.outcomeUnknown ? { outcomeUnknown: true } : {}) };
    return pendingFlight;
  };

  const startSending = (flight: any) => {
    flightRef.current = flight;
    setFlight(flight);
    busyRef.current = true;
    setBusy(true);
    setNotice('');
  };

  const send = async (request: any, savedFlight: any = null) => {
    const pendingFlight = prepareReactionRequest(request, savedFlight);
    if (!pendingFlight) return false;
    const { raw } = pendingFlight;
    startSending(pendingFlight);
    let accepted = false;
    let requestDispatched = false;
    let archiveRecord: Awaited<ReturnType<typeof persistOwnerPreviewFeedbackSnapshot>>['record'];
    const recoverUnknownReaction = async () => {
      const unknownRaw = markOwnerPreviewFeedbackFlightUnknown(actions.actorId, actions.rootId,
        actions.boardId, 'reaction', raw, scopeId, { mirror: false });
      if (!isCurrent()) return false;
      if (unknownRaw) {
        try {
          const writer = writerRef.current;
          const sequence = writer.sequence + 1;
          const persisted = await persistOwnerPreviewFeedbackSnapshot({ actorId: actions.actorId,
            rootId: actions.rootId, boardId: actions.boardId, kind: 'reaction', scopeId, raw: unknownRaw,
            snapshotSequence: sequence }, writer.lease);
          writerRef.current = { ...writer, lease: persisted.lease, archive: persisted.record, sequence };
        } catch { /* Preserve the session copy and report the archive limit below. */ }
        const unknownFlight = { ...pendingFlight, raw: unknownRaw, outcomeUnknown: true };
        flightRef.current = unknownFlight;
        setFlight(unknownFlight);
      }
      if (isCurrent()) {
        try {
          const refreshed = await actions.onSaved?.();
          if (isCurrent()) setNotice(refreshed === true
            ? unknownRaw
              ? 'The server no longer has this request result. The reaction may already be applied. Inspect the current board. The exact request remains saved and cannot be reapplied or discarded.'
              : 'The reaction result is unknown. The saved request changed and was left untouched. Inspect the current board.'
            : unknownRaw
              ? 'The reaction result is unknown and Preview could not refresh. The exact request remains saved and cannot be reapplied or discarded.'
              : 'The reaction result is unknown. The saved request changed and was left untouched.');
        } catch {
          if (isCurrent()) setNotice(unknownRaw
              ? 'The reaction result is unknown and Preview could not refresh. The exact request remains saved and cannot be reapplied or discarded.'
              : 'The reaction result is unknown. The saved request changed and was left untouched.');
        }
      }
      return false;
    };

    const recoverRejectedReaction = async (error: any, feedbackDisabled: boolean, targetGone: boolean) => {
      try {
        if (await actions.onSaved?.() !== true) throw new Error('The refreshed Preview is not available.', { cause: error });
        if (!isCurrent() && !targetGone) return false;
        const rejectedRaw = markOwnerPreviewFeedbackFlightRejected(actions.actorId, actions.rootId, actions.boardId,
          'reaction', raw, scopeId, { mirror: false });
        if (!rejectedRaw) throw new Error('The saved request changed before it could be marked rejected.', { cause: error });
        const writer = writerRef.current;
        const sequence = writer.sequence + 1;
        const persisted = await persistOwnerPreviewFeedbackSnapshot({ actorId: actions.actorId,
          rootId: actions.rootId, boardId: actions.boardId, kind: 'reaction', scopeId, raw: rejectedRaw,
          snapshotSequence: sequence }, writer.lease);
        writerRef.current = { ...writer, lease: persisted.lease, archive: persisted.record, sequence };
        if (isCurrent()) {
          const rejectedFlight = { ...pendingFlight, raw: rejectedRaw, rejected: true };
          flightRef.current = rejectedFlight;
          setFlight(rejectedFlight);
          setNotice(feedbackDisabled
            ? 'Preview feedback was disabled, so the reaction was not applied. The saved request is marked rejected. Reapply it after feedback is enabled, or discard it from recovery.'
            : targetGone
              ? 'The reaction target is no longer available. The saved request is marked rejected. Copy it before you discard it from recovery.'
              : 'The reaction was rejected. Review the item, then choose Reapply reaction to send a new request.');
        }
      } catch (rebaseError: any) {
        setNotice(rebaseError?.message || describeError(error));
      }
    };

    const refreshUnknownReaction = async () => {
      try { await actions.onSaved?.(); } catch { /* Keep the exact unresolved request. */ }
      if (isCurrent()) setNotice('The reaction result is unknown. The exact request remains saved. Inspect the current board and retry only to check the saved result.');
    };

    const handleSendError = (error: any) => {
      if (!requestDispatched) {
        if (isCurrent()) setNotice('Shared recovery storage could not confirm this reaction. It remains saved in this tab and was not sent.');
        return false;
      }
      const expiredOutcome = !accepted && error?.status === 410;
      if (!isCurrent() && !expiredOutcome) return false;
      if (expiredOutcome) return recoverUnknownReaction();
      if (!accepted && pendingFlight.outcomeUnknown) return refreshUnknownReaction();
      if (!accepted) {
        const feedbackDisabled = isFeedbackDisabled(error);
        const targetGone = isReactionTargetGone(error);
        if (isRejectedReaction(error, feedbackDisabled, targetGone)) {
          return recoverRejectedReaction(error, feedbackDisabled, targetGone);
        }
      }
      setNotice(pendingFlight.outcomeUnknown
        ? 'The reaction result is unknown. The exact request remains saved. Inspect the current board and retry only to check the saved result.'
        : describeError(error));
      return false;
    };

    const isSavedReactionCurrent = () => {
      const latest = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
      if (latest?.invalid || latest?.raw !== raw) {
        setNotice('The saved reaction changed before the shared recovery copy was confirmed. It was not sent.');
        return false;
      }
      return true;
    };
    const archiveMatches = (sequence: number) => archiveRecord?.raw === raw && archiveRecord?.snapshotSequence === sequence;

    const needsWriter = (writer: typeof writerRef.current) => writer.identity !== identity || !writer.lease;
    const requireAcceptedResponse = (response: Response, data: any) => {
      if (!response.ok) throw Object.assign(new Error(data?.error || 'The reaction could not be confirmed.', { cause: data }), {
        status: response.status, code: data?.code
      });
    };

    const persistBeforeSend = async () => {
      let writer = writerRef.current;
      if (needsWriter(writer)) {
        setCoordination({ status: 'preparing', reason: '' });
        const prepared = await prepareWriter({ actorId: actions.actorId,
          rootId: actions.rootId, boardId: actions.boardId, kind: 'reaction', scopeId, raw, snapshotSequence: 1 });
        if (!prepared.ready) throw new Error('Shared recovery storage has another writer. The reaction was not sent.');
        writer = { identity, lease: prepared.lease, archive: prepared.archive, sequence: prepared.snapshotSequence };
        writerRef.current = writer;
        if (isCurrent()) setCoordination({ status: 'ready', reason: '' });
      }
      const sequence = writer.sequence + 1;
      const persisted = await persistOwnerPreviewFeedbackSnapshot({ actorId, rootId, boardId, kind: 'reaction', scopeId, raw,
        snapshotSequence: sequence }, writer.lease);
      if (!isCurrent()) return false;
      writerRef.current = { ...writer, lease: persisted.lease, archive: persisted.record, sequence };
      archiveRecord = persisted.record;
      if (!isCurrent()) return false;
      if (!isSavedReactionCurrent()) return false;
      return sequence;
    };

    const clearAcceptedReaction = async () => {
      if (!clearOwnerPreviewFeedbackFlight(actions.actorId, actions.rootId, actions.boardId, 'reaction', raw, scopeId)) {
        throw new Error('The saved reaction changed before its accepted result could be cleared.');
      }
      const acceptedWriter = writerRef.current;
      const archiveClearedSafely = await clearAcknowledgedOwnerPreviewFeedback({ archive: archiveRecord,
        lease: acceptedWriter.lease, raw, snapshotSequence: acceptedWriter.sequence, confirmation: {
          mutationId: request.mutationId, outcome: 'server-accepted', refreshConfirmed: true
        } });
      if (!archiveClearedSafely) throw new Error('The reaction was confirmed, but its shared recovery copy could not be cleared safely.');
      flightRef.current = null;
      setFlight(null);
      writerRef.current = { identity, lease: null, archive: null, sequence: 0 };
      setCoordination({ status: 'idle', reason: '' });
      return true;
    };

    try {
      const sequence = await persistBeforeSend();
      if (sequence === false || !isCurrent()) return false;
      if (!archiveMatches(sequence) || !await isOwnerPreviewFeedbackLeaseCurrent(writerRef.current.lease)) {
        setCoordination({ status: 'blocked', reason: 'lease-lost' });
        setNotice('Another recovery action took over this reaction. The exact request remains saved and was not sent.');
        return false;
      }
      requestDispatched = true;
      const { response, data } = await postOwnerPreviewFeedback(rootId, boardId, request);
      requireAcceptedResponse(response, data);
      accepted = true;
      if (!isCurrent()) return false;
      if (await actions.onSaved?.() !== true) throw new Error('Preview could not confirm the saved reaction. Retry the exact request.', {
        cause: new Error('The Preview refresh did not confirm the saved reaction.')
      });
      if (!isCurrent()) return false;
      return await clearAcceptedReaction();
    } catch (error: any) {
      const recovery = handleSendError(error);
      if (recovery) await recovery;
      return false;
    } finally {
      busyRef.current = false;
      if (isCurrent()) setBusy(false);
    }
  };

  const getRevision = () => {
    const parent = containerId
      ? actions?.items?.find((candidate: any) => candidate?.id === containerId && candidate?.type === 'column')
      : actions?.items?.find((candidate: any) => candidate?.id === item.id);
    return parent?.revision;
  };

  const canStartReaction = (stored: any) => {
    if (stored?.invalid) { setInvalidError(stored.error || 'The saved reaction record is invalid.'); return false; }
    if (isUnresolvedFlight(stored)) {
      flightRef.current = stored;
      setFlight(stored);
      setNotice('An exact reaction request is unresolved. Retry it before starting another reaction.');
      return false;
    }
    return true;
  };

  const canReapplyReaction = (stored: any) => {
    if (isRejectedFlight(stored)
        && (flightRef.current?.raw !== stored.raw || flightRef.current?.rejected !== true)) {
      setNotice('The rejected reaction changed in storage. It was left unchanged.');
      return false;
    }
    return true;
  };

  const beginReaction = async (emoji: any) => {
    if (!actions?.canWrite || hydratedIdentity !== identity || invalidError || busyRef.current
        || coordination.status === 'blocked' || coordination.status === 'preparing') return false;
    const stored = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
    if (!canStartReaction(stored)) return false;
    const expectedItemRevision = getRevision();
    if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0) {
      setNotice('The item revision is unavailable. Reload Preview before reacting.');
      return false;
    }
    if (!canReapplyReaction(stored)) return false;
    const operation = { type: 'item.react', itemId: target.itemId,
      ...(target.cardId ? { cardId: target.cardId } : {}), emoji, expectedItemRevision };
    const request = makeOwnerPreviewFeedbackRequest({ operationEpoch: actions.operationEpoch,
      baseRevision: actions.revision, operations: [operation] });
    if (!request) { setNotice('The Preview revision is unavailable. Reload before reacting.'); return false; }
    return send(request, isRejectedFlight(stored) ? stored : null);
  };

  const retryExact = () => flight?.request && !flight.rejected ? send(flight.request, flight) : false;
  const reapply = () => flight?.request && flight.rejected ? beginReaction(flight.draft?.emoji) : false;
  const readReaction = () => readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
  const reactionMatches = (raw: string) => {
    const current = readReaction();
    return !current?.invalid && current?.raw === raw;
  };

  const takeOver = async () => {
    const saved: any = flightRef.current;
    if (!saved?.raw || coordination.status !== 'blocked' || busyRef.current) return;
    if (!confirmOwnerPreviewAction('Take over this exact saved reaction? This fences other coordinated tabs from sending or changing it.')) return;
    setCoordination({ status: 'preparing', reason: '' });
    try {
        if (!reactionMatches(saved.raw)) throw new Error('The session reaction changed. Both copies remain unchanged.');
      const claimed = await claimOwnerPreviewFeedbackWriter({ actorId: actions.actorId, rootId: actions.rootId,
        boardId: actions.boardId, kind: 'reaction', scopeId, raw: saved.raw, snapshotSequence: 1 });
      if (!isCurrent()) return;
      if (!claimed.ready) throw new Error('The exact saved reaction could not be claimed. Its copies remain unchanged.');
      writerRef.current = { identity, lease: claimed.lease, archive: claimed.archive, sequence: claimed.snapshotSequence };
      setCoordination({ status: 'ready', reason: '' });
      setNotice('The exact saved reaction is ready for retry or recovery.');
    } catch (error: any) {
      if (isCurrent()) {
        setCoordination({ status: 'blocked', reason: 'claim-failed' });
        setNotice(error?.message || 'The exact saved reaction could not be claimed.');
      }
    }
  };
  const canDiscardReaction = (saved: any, writer: any) =>
    saved?.rejected && saved.raw && !busyRef.current && writer.identity === identity
    && writer.lease && writer.archive && isCurrent();

  const discardRejected = async () => {
    const saved: any = flightRef.current;
    const writer = writerRef.current;
    if (!canDiscardReaction(saved, writer)) return;
    const current = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
    if (current?.raw !== saved.raw) { setNotice('The saved reaction changed. It was left unchanged.'); return; }
    try {
      const latest = readOwnerPreviewFeedbackFlight(actorId, rootId, boardId, 'reaction', scopeId);
      if (latest?.raw !== saved.raw) throw new Error('The saved reaction changed. It was left unchanged.');
      const deleted = await discardOwnerPreviewFeedbackDraft({ archive: writer.archive, lease: writer.lease,
        raw: saved.raw, snapshotSequence: writer.sequence, confirmation: { action: 'discard-rejected-request' } });
      if (!deleted) throw new Error('The exact shared reaction could not be cleared. It was left unchanged.');
      if (!clearOwnerPreviewFeedbackFlight(actions.actorId, actions.rootId, actions.boardId, 'reaction', saved.raw, scopeId)) {
        throw new Error('The shared reaction was cleared, but the tab copy changed. Inspect it before you continue.');
      }
      flightRef.current = null;
      setFlight(null);
      writerRef.current = { identity, lease: null, archive: null, sequence: 0 };
      setCoordination({ status: 'idle', reason: '' });
      setNotice('The rejected reaction request was discarded.');
    } catch (error: any) { setNotice(error?.message || 'The rejected reaction remains saved.'); }
  };

  const canWrite = actions?.canWrite;
  const isHydrated = hydratedIdentity === identity;
  const hasFlight = Boolean(flight?.request);
  const canReact = Boolean(canWrite && !invalidError && !hasFlight);
  const renderActions = () => <>    {canWrite && hasFlight && !flight.rejected && <button type="button" disabled={busy} onClick={() => void retryExact()}
      className="mt-1 rounded border px-2 py-1 text-ui-2xs disabled:opacity-50">{busy ? 'Retrying…' : 'Retry exact reaction'}</button>}
    {canWrite && coordination.status === 'blocked' && hasFlight && <button type="button" disabled={busy} onClick={() => void takeOver()}
      className="mt-1 rounded border px-2 py-1 text-ui-2xs disabled:opacity-50">Take over exact reaction</button>}
    {canWrite && hasFlight && flight.rejected && <div className="mt-1 flex flex-wrap items-center gap-1">
      {canWrite && <button type="button" disabled={busy} onClick={() => void reapply()}
        className="rounded border px-2 py-1 text-ui-2xs disabled:opacity-50">Reapply reaction</button>}
      <button type="button" disabled={busy} onClick={discardRejected}
        className="rounded border px-2 py-1 text-ui-2xs disabled:opacity-50">Discard rejected request</button>
    </div>}
  </>;
  const renderControl = () => <>
    {isHydrated && <ItemReactionControl key={identity} itemId={item.id} containerId={containerId}
      reactions={item.data?.reactions} actorId={actions.actorId}
      canReact={canReact}
      pending={busy || !isHydrated}
      scopeKey={identity} mode="inline" showAdd={canReact}
      onToggleReaction={beginReaction} />}
    {!isHydrated && <span className="sr-only" role="status">Loading saved reaction state.</span>}
    {invalidError && <p role="alert" className="mt-1 text-ui-2xs text-danger-text">{invalidError}</p>}
    {archiveWarning && <p role="alert" className="mt-1 text-ui-2xs text-danger-text">{archiveWarning}</p>}
  </>;
  return <div data-owner-preview-reaction={`${target.itemId}:${target.cardId || ''}`}>
    {renderControl()}
    {renderActions()}
    {notice && <p role="status" className="mt-1 text-ui-2xs">{notice}</p>}
  </div>;
}
