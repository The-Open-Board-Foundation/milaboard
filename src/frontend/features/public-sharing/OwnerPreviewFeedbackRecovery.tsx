import { useEffect, useState } from 'react';
import { clearOwnerPreviewFeedbackFlight, markOwnerPreviewFeedbackFlightRejected,
  markOwnerPreviewFeedbackFlightUnknown, parseOwnerPreviewFeedbackRaw, readOwnerPreviewFeedbackFlight,
  restoreOwnerPreviewFeedbackFlight } from './ownerPreviewFeedback';
import { clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft,
  listOwnerPreviewFeedbackArchives, OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT,
  subscribeOwnerPreviewCoordination } from './ownerPreviewFeedbackArchive';
import { claimOwnerPreviewFeedbackWriter, isOwnerPreviewFeedbackLeaseCurrent,
  persistOwnerPreviewFeedbackSnapshot, prepareOwnerPreviewFeedbackWriter } from './ownerPreviewFeedbackCoordination';
import { confirmOwnerPreviewAction } from './ownerPreviewControlState';
import { isRejectedOwnerPreviewFeedback, ownerPreviewFeedbackError, postOwnerPreviewFeedback } from './ownerPreviewFeedbackRequest';
import { Button, Textarea } from '@the-open-board-foundation/milaboard-design/react';

const coordinatedKinds = new Set<any>(['comment', 'draw', 'reply', 'reaction']);
const slotKeyFor = (record: any) => `${record.boardId}:${record.kind}:${JSON.stringify(record.scopeId || '')}`;
const rowKeyFor = (record: any) => record.recoveryKey || `session:${slotKeyFor(record)}`;
const displayScopeId = (scopeId: any) => typeof scopeId === 'string' ? scopeId
  : scopeId && typeof scopeId === 'object' ? scopeId.threadId || scopeId.cardId || scopeId.itemId || 'item' : '';
const scopeOf = (record: any) => record.scopeId || null;
const kindLabels = new Map<string, string>([['reaction', 'reaction'], ['reply', 'reply'], ['draw', 'drawing']]);
const kindLabel = (kind: any) => kindLabels.get(kind) || 'Comment';
const rejectionNotices: Record<string, string> = {
  'feedback-disabled': 'Preview feedback was disabled, so this reaction was not applied. The request is marked rejected. You can discard it or reapply it after feedback is enabled.',
  'target-gone': 'The reaction target is no longer available. The saved request is marked rejected. Copy it before you discard it.',
  rejected: 'The server rejected this request. The exact outcome is saved for review.'
};

const readFlightFor = (actorId: any, rootId: any, record: any) =>
  readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, scopeOf(record));

const readRestoredFlight = (actorId: any, rootId: any, record: any) => {
  const live = readFlightFor(actorId, rootId, record);
  if ((!live || live.raw !== record.raw) && record.archiveOnly && !record.invalid
      && restoreOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, scopeOf(record), record.raw)) {
    return readFlightFor(actorId, rootId, record);
  }
  return live;
};

const matchesRaw = (flight: any, record: any) => Boolean(flight) && !flight.invalid && flight.raw === record.raw;
const matchesRequest = (flight: any, record: any) => matchesRaw(flight, record)
  && JSON.stringify(flight.request) === JSON.stringify(record.request);
const canRetryRecord = (record: any, retryBoardId: any) => Boolean(record.request && !record.rejected
  && !record.invalid && record.boardId === retryBoardId);
const canDiscardRecord = (record: any) => !record.invalid && !record.outcomeUnknown
  && (!record.request || record.rejected === true) && typeof record.raw === 'string';

const rejectionReason = (kind: any, error: any) => {
  const status = error?.status;
  const code = error?.code;
  if (kind === 'reaction' && status === 403 && code === 'OWNER_PREVIEW_FEEDBACK_DISABLED') return 'feedback-disabled';
  if (kind === 'reaction' && status === 404 && code === 'OWNER_PREVIEW_REACTION_TARGET_GONE') return 'target-gone';
  if (isRejectedOwnerPreviewFeedback(error)) return 'rejected';
  return null;
};

const classifyRetryFailure = (record: any, error: any, progress: any) => {
  const unknownOutcome = progress.requestDispatched && !progress.accepted
    && (record.outcomeUnknown === true || error?.status === 410);
  const reason = progress.accepted || unknownOutcome ? null : rejectionReason(record.kind, error);
  return { unknownOutcome, reason };
};

const confirmTakeover = (kind: any) => {
  const label = kind === 'reply' ? 'Reply' : kindLabel(kind);
  if (!confirmOwnerPreviewAction(`Take over this exact saved ${label}? This fences other coordinated tabs from changing or sending it.`)) {
    throw new Error('Takeover was canceled. The saved record remains unchanged.');
  }
};

const archiveRowFor = (archive: any, index: number, actorId: any, rootId: any) => {
  const parsed = archive.invalid ? null : parseOwnerPreviewFeedbackRaw(archive.raw, actorId, rootId,
    archive.boardId, archive.kind, archive.scopeId || null);
  return { ...archive, ...parsed, archiveOnly: true,
    recoverySource: 'archive', recoveryKey: `archive:${archive.id || archive.runtimeId || 'invalid'}:${index}`,
    invalid: Boolean(archive.invalid || parsed?.invalid) };
};

const groupArchivesBySlot = (archivedRecords: any[], actorId: any, rootId: any) => {
  const archivesBySlot = new Map<any, any>();
  archivedRecords.forEach((archive: any, index) => {
    if (!coordinatedKinds.has(archive.kind)) return;
    const slot = slotKeyFor(archive);
    if (!archivesBySlot.has(slot)) archivesBySlot.set(slot, []);
    archivesBySlot.get(slot).push(archiveRowFor(archive, index, actorId, rootId));
  });
  return archivesBySlot;
};

const mergeRecoveryRecords = (records: any[], archivedRecords: any[], actorId: any, rootId: any) => {
  const sessionRows = records.map((record: any) => ({ ...record,
    recoveryKey: `session:${slotKeyFor(record)}`, recoverySource: 'session' }));
  const archivesBySlot = groupArchivesBySlot(archivedRecords, actorId, rootId);
  const mergedRecords = [...sessionRows];
  for (const row of sessionRows) {
    const archives = archivesBySlot.get(slotKeyFor(row)) || [];
    if (!archives.length) continue;
    if (archives.length === 1 && archives[0].raw === row.raw) {
      row.archiveRecord = archives[0];
      continue;
    }
    row.slotConflict = true;
    for (const archive of archives) archive.slotConflict = true;
  }
  for (const archives of archivesBySlot.values()) {
    if (archives.length > 1) for (const archive of archives) archive.slotConflict = true;
    for (const archive of archives) {
      const sameSession = sessionRows.some((row: any) => slotKeyFor(row) === slotKeyFor(archive) && row.raw === archive.raw);
      if (!sameSession || archive.slotConflict) mergedRecords.push(archive);
    }
  }
  return mergedRecords;
};

const recordSummary = (record: any) => {
  if (record.kind === 'draw') return 'Drawing';
  if (record.kind === 'reply') return 'Comment reply';
  if (record.kind === 'reaction') return `Item reaction on ${record.target?.cardId || record.target?.itemId || 'item'}`;
  return 'New Comment';
};

function RecoveryRowStatus({ record }: any) {
  return <>
    {record.slotConflict && <p className="mt-1" role="alert">Conflicting saved copies exist for this action. This row is {record.recoverySource === 'archive' ? 'the archive copy' : 'the session copy'}. Both copies remain unchanged. Compare their exact data before recovery.</p>}
    {record.kind === 'reply' && <p className="mt-1">Thread ID: {displayScopeId(record.scopeId)}</p>}
    {record.outcomeUnknown && <p className="mt-1" role="status">This request may already be applied. Inspect the current board. Retry only to check the saved result. Do not reapply or discard this request.</p>}
    {record.request && !record.rejected && !record.outcomeUnknown && <p className="mt-1" role="status">This exact request may already have reached the server. Retry it to check the saved result. Do not replace or discard it until the result is clear.</p>}
  </>;
}

function RecoveryRow({ record, notice, busyKey, retryBoardId, onRetry, onDiscard }: any) {
  const key = rowKeyFor(record);
  const canRetry = canRetryRecord(record, retryBoardId) && !record.slotConflict;
  const canDiscard = canDiscardRecord(record) && !record.slotConflict;
  const showRaw = record.invalid || record.slotConflict;
  return <details className="mt-2 rounded border p-2" style={{ borderColor: 'var(--mila-edge)' }}>
    <summary className="cursor-pointer">{recordSummary(record)} on {record.boardId}</summary>
    <RecoveryRowStatus record={record} />
    <Textarea readOnly rows={4} value={showRaw ? record.raw || '' : JSON.stringify(record.draft, null, 2)}
      aria-label="Saved Preview feedback data" className="mt-2 w-full rounded border p-2 font-mono text-ui-2xs" />
    {record.invalid && <p className="mt-1">The record format is invalid. Copy it before you remove or change browser data.</p>}
    {record.rejected && <p className="mt-1" role="status">This request was rejected. Its exact request remains saved. Use the matching feedback control to reapply it.</p>}
    {notice && <p role="status" className="mt-1">{notice}</p>}
    <div className="mt-2 flex justify-end gap-2">
      {canRetry && <Button type="button" variant="secondary" size="small" disabled={Boolean(busyKey)} onClick={() => void onRetry(record)}>{busyKey === key ? 'Checking…' : `Take over and retry exact ${record.kind === 'reply' ? 'reply' : 'request'}`}</Button>}
      {canDiscard && <Button type="button" variant="secondary" size="small" disabled={Boolean(busyKey)} onClick={() => void onDiscard(record)}>Discard saved draft</Button>}
    </div>
  </details>;
}

export default function OwnerPreviewFeedbackRecovery({ actorId, rootId, records, retryBoardId = null, onSaved }: any) {
  const [busyKey, setBusyKey] = useState(null);
  const [notices, setNotices] = useState<Record<string, any>>({});
  const [archivedRecords, setArchivedRecords] = useState([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result: any = await listOwnerPreviewFeedbackArchives(actorId);
        if (active) setArchivedRecords(result.filter((record: any) => record.rootId === rootId));
      } catch { if (active) setArchivedRecords([]); }
    };
    void load();
    const unsubscribe = subscribeOwnerPreviewCoordination((event: any) => {
      if (event?.detail?.actorId === actorId) void load();
    });
    const handleArchiveChange = (event: any) => {
      if (event?.detail?.actorId === actorId) void load();
    };
    window.addEventListener(OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT, handleArchiveChange);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener(OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT, handleArchiveChange);
    };
  }, [actorId, rootId]);
  const mergedRecords = mergeRecoveryRecords(records, archivedRecords, actorId, rootId);
  if (!mergedRecords.length) return null;

  const setNotice = (key: any, message: any) => setNotices(current => ({ ...current, [key]: message }));

  const getWriter = async (record: any) => {
    if (!coordinatedKinds.has(record.kind)) throw new Error('This feedback type cannot use coordinated recovery.');
    const input = { actorId, rootId, boardId: record.boardId, kind: record.kind,
      scopeId: record.scopeId || null, raw: record.raw, snapshotSequence: 1 };
    confirmTakeover(record.kind);
    let result = await prepareOwnerPreviewFeedbackWriter(input);
    if (!result.ready && result.reason === 'legacy-or-conflicting-record') result = await claimOwnerPreviewFeedbackWriter(input);
    if (!result.ready) throw new Error('The exact saved record could not be prepared or claimed. Its copies remain unchanged.');
    return { lease: result.lease, archive: result.archive, sequence: result.snapshotSequence };
  };

  const persistRaw = async (record: any, writer: any, raw: any) => {
    const current = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
    if (!current || current.invalid || current.raw !== raw) throw new Error('The saved request changed before storage.');
    const sequence = writer.sequence + 1;
    const saved = await persistOwnerPreviewFeedbackSnapshot({ actorId, rootId, boardId: record.boardId,
      kind: record.kind, scopeId: record.scopeId || null, raw, snapshotSequence: sequence }, writer.lease);
    const latest = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
    if (!latest || latest.invalid || latest.raw !== raw) throw new Error('The saved request changed before storage completed.');
    const updated = { lease: saved.lease, archive: saved.record, sequence };
    if (!await isOwnerPreviewFeedbackLeaseCurrent(updated.lease)) {
      throw new Error('Another recovery action took over this scope. The saved request was not sent.');
    }
    return updated;
  };

  const recordRetryOutcome = async (exactRecord: any, writer: any, error: any, unknownOutcome: boolean) => {
    if (!unknownOutcome && await onSaved?.() !== true) throw new Error('The refreshed Preview is not available.', { cause: error });
    if (!matchesRequest(readFlightFor(actorId, rootId, exactRecord), exactRecord)) {
      throw new Error('The saved request changed. Its current record remains untouched.', { cause: error });
    }
    const mark = unknownOutcome ? markOwnerPreviewFeedbackFlightUnknown : markOwnerPreviewFeedbackFlightRejected;
    const raw = mark(actorId, rootId, exactRecord.boardId, exactRecord.kind,
      exactRecord.raw, scopeOf(exactRecord), { mirror: false });
    if (!raw) throw new Error('The saved request changed before its outcome could be recorded.', { cause: error });
    await persistRaw(exactRecord, writer, raw);
    if (unknownOutcome) await onSaved?.();
  };

  const handleRetryFailure = async (key: any, exactRecord: any, writer: any, error: any, progress: any) => {
    const { unknownOutcome, reason } = classifyRetryFailure(exactRecord, error, progress);
    if (!unknownOutcome && !reason) {
      setNotice(key, progress.accepted && progress.sessionCleared
        ? 'The server and Preview confirmed the request. Its tab record is clear, but a shared recovery copy remains. Inspect it before you remove it.'
        : error?.message || 'The exact request remains saved. Retry it later.');
      return;
    }
    try {
      await recordRetryOutcome(exactRecord, writer, error, unknownOutcome);
      setNotice(key, unknownOutcome
        ? `The ${kindLabel(exactRecord.kind)} result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.`
        : rejectionNotices[reason as string]);
    } catch (updateError: any) {
      setNotice(key, updateError?.message || 'The request outcome could not be saved. The current recovery record remains unchanged.');
    }
  };

  const confirmAcceptedRetry = async (exactRecord: any, writer: any, progress: any) => {
    if (await onSaved?.() !== true) throw new Error('Preview could not confirm the saved request. Retry the exact request.');
    progress.sessionCleared = clearOwnerPreviewFeedbackFlight(actorId, rootId, exactRecord.boardId,
      exactRecord.kind, exactRecord.raw, scopeOf(exactRecord));
    if (!progress.sessionCleared) throw new Error('The server and Preview confirmed the request, but its tab record changed. The shared copy remains.');
    const cleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: writer.archive, lease: writer.lease,
      raw: exactRecord.raw, snapshotSequence: writer.sequence,
      confirmation: { mutationId: exactRecord.request.mutationId, outcome: 'server-accepted', refreshConfirmed: true } });
    if (!cleared) throw new Error('Preview confirmed the request, but its exact shared recovery record could not be cleared. It remains saved.');
  };

  const retry = async (record: any) => {
    const key = rowKeyFor(record);
    if (busyKey || !canRetryRecord(record, retryBoardId)) return;
    const live = readRestoredFlight(actorId, rootId, record);
    if (!live?.request || live.rejected || !matchesRequest(live, record)) {
      setNotice(key, 'The saved request changed in browser storage. Refresh Preview and retry the current exact request.');
      return;
    }
    const exactRecord = { ...record, ...live };
    setBusyKey(key);
    setNotice(key, '');
    const progress = { accepted: false, sessionCleared: false, requestDispatched: false };
    let writer;
    try {
      writer = await getWriter(exactRecord);
      writer = await persistRaw(exactRecord, writer, exactRecord.raw);
      if (!matchesRequest(readFlightFor(actorId, rootId, exactRecord), exactRecord)) {
        throw new Error('The saved request changed before retry. It was not sent.');
      }
      if (!await isOwnerPreviewFeedbackLeaseCurrent(writer.lease)) {
        throw new Error('Another recovery action took over this scope. The saved request was not sent.');
      }
      progress.requestDispatched = true;
      const { response, data } = await postOwnerPreviewFeedback(rootId, exactRecord.boardId, exactRecord.request);
      if (!response.ok) throw ownerPreviewFeedbackError(response, data, 'The saved request could not be confirmed.');
      progress.accepted = true;
      await confirmAcceptedRetry(exactRecord, writer, progress);
      setNotice(key, 'The exact request was confirmed and removed from recovery.');
    } catch (error: any) {
      await handleRetryFailure(key, exactRecord, writer, error, progress);
    } finally { setBusyKey(null); }
  };

  const discard = async (record: any) => {
    const key = rowKeyFor(record);
    if (busyKey || !canDiscardRecord(record)) return;
    setBusyKey(key);
    try {
      const current = readRestoredFlight(actorId, rootId, record);
      if (!matchesRaw(current, record)) throw new Error('The saved record changed. It was left unchanged.');
      const parsed = parseOwnerPreviewFeedbackRaw(current.raw, actorId, rootId, record.boardId,
        record.kind, scopeOf(record));
      if (parsed.invalid || parsed.outcomeUnknown === true
          || parsed.request && parsed.rejected !== true) {
        throw new Error('Only a saved draft or a rejected request with a known outcome can be discarded.');
      }
      const action = parsed.request ? 'discard-rejected-request' : 'discard-draft';
      const writer = await getWriter({ ...record, raw: current.raw });
      if (!matchesRaw(readFlightFor(actorId, rootId, record), record)) throw new Error('The saved record changed. It was left unchanged.');
      const deleted = await discardOwnerPreviewFeedbackDraft({ archive: writer.archive, lease: writer.lease,
        raw: record.raw, snapshotSequence: writer.sequence, confirmation: { action } });
      if (!deleted) throw new Error('The exact shared recovery record could not be cleared. It remains saved.');
      if (!clearOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.raw, scopeOf(record))) {
        throw new Error('The shared record was cleared, but the tab copy changed. Inspect the current tab before you continue.');
      }
      setNotice(key, 'The saved draft was discarded.');
    } catch (error: any) {
      setNotice(key, error?.message || 'The saved draft was not removed.');
    } finally { setBusyKey(null); }
  };

  return <section className="fixed bottom-16 left-1/2 z-banner-top max-h-[55vh] w-[min(92vw,700px)] -translate-x-1/2 overflow-y-auto rounded border p-3 text-xs shadow"
    style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>
    <p className="font-semibold">Saved Preview feedback</p>
    <p className="mt-1">These drafts belong to this signed-in account. New feedback is unavailable here.</p>
    {mergedRecords.map(record => <RecoveryRow key={rowKeyFor(record)} record={record} notice={notices[rowKeyFor(record)]}
      busyKey={busyKey} retryBoardId={retryBoardId} onRetry={retry} onDiscard={discard} />)}
  </section>;
}
