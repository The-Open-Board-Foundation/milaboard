import { useEffect, useState } from 'react';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { clearOwnerPreviewFeedbackFlight, markOwnerPreviewFeedbackFlightRejected,
  markOwnerPreviewFeedbackFlightUnknown, parseOwnerPreviewFeedbackRaw, readOwnerPreviewFeedbackFlight,
  restoreOwnerPreviewFeedbackFlight } from './ownerPreviewFeedback';
import { clearAcknowledgedOwnerPreviewFeedback, discardOwnerPreviewFeedbackDraft,
  listOwnerPreviewFeedbackArchives, OWNER_PREVIEW_FEEDBACK_ARCHIVE_CHANGE_EVENT,
  subscribeOwnerPreviewCoordination } from './ownerPreviewFeedbackArchive';
import { claimOwnerPreviewFeedbackWriter, isOwnerPreviewFeedbackLeaseCurrent,
  persistOwnerPreviewFeedbackSnapshot, prepareOwnerPreviewFeedbackWriter } from './ownerPreviewFeedbackCoordination';
import { publishPreviewFeedbackOperationsPath } from '../../../shared/api/routes';
import { Button, Textarea } from '@the-open-board-foundation/milaboard-design/react';

const coordinatedKinds = new Set<any>(['comment', 'draw', 'reply', 'reaction']);
const slotKeyFor = (record: any) => `${record.boardId}:${record.kind}:${JSON.stringify(record.scopeId || '')}`;
const rowKeyFor = (record: any) => record.recoveryKey || `session:${slotKeyFor(record)}`;
const displayScopeId = (scopeId: any) => typeof scopeId === 'string' ? scopeId
  : scopeId && typeof scopeId === 'object' ? scopeId.threadId || scopeId.cardId || scopeId.itemId || 'item' : '';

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
  const sessionRows = records.map((record: any) => ({ ...record,
    recoveryKey: `session:${slotKeyFor(record)}`, recoverySource: 'session' }));
  const archivesBySlot = new Map<any, any>();
  archivedRecords.forEach((archive: any, index) => {
    if (!coordinatedKinds.has(archive.kind)) return;
    const slot = slotKeyFor(archive);
    const parsed = archive.invalid ? null : parseOwnerPreviewFeedbackRaw(archive.raw, actorId, rootId,
      archive.boardId, archive.kind, archive.scopeId || null);
    const row = { ...archive, ...(parsed || {}), archiveOnly: true,
      recoverySource: 'archive', recoveryKey: `archive:${archive.id || archive.runtimeId || 'invalid'}:${index}`,
      invalid: Boolean(archive.invalid || parsed?.invalid) };
    if (!archivesBySlot.has(slot)) archivesBySlot.set(slot, []);
    archivesBySlot.get(slot).push(row);
  });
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
  if (!mergedRecords.length) return null;

  const getWriter = async (record: any, { confirmTakeover = true }: any = {}) => {
    if (!coordinatedKinds.has(record.kind)) throw new Error('This feedback type cannot use coordinated recovery.');
    const input = { actorId, rootId, boardId: record.boardId, kind: record.kind,
      scopeId: record.scopeId || null, raw: record.raw, snapshotSequence: 1 };
    if (confirmTakeover && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      const label = record.kind === 'reaction' ? 'reaction' : record.kind === 'reply' ? 'Reply' : record.kind === 'draw' ? 'drawing' : 'Comment';
      if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(`Take over this exact saved ${label}? This fences other coordinated tabs from changing or sending it.`)) {
        throw new Error('Takeover was canceled. The saved record remains unchanged.');
      }
    }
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

  const retry = async (record: any) => {
    const key = rowKeyFor(record);
    if (busyKey || !record.request || record.rejected || record.invalid || record.boardId !== retryBoardId) return;
    let live = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
    if ((!live || live.raw !== record.raw) && record.archiveOnly && !record.invalid
        && restoreOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null, record.raw)) {
      live = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
    }
    if (!live || live.invalid || !live.request || live.rejected || live.raw !== record.raw
        || JSON.stringify(live.request) !== JSON.stringify(record.request)) {
      setNotices(current => ({ ...current, [key]: 'The saved request changed in browser storage. Refresh Preview and retry the current exact request.' }));
      return;
    }
    const exactRecord = { ...record, ...live };
    setBusyKey(key);
    setNotices(current => ({ ...current, [key]: '' }));
    let accepted = false;
    let sessionCleared = false;
    let requestDispatched = false;
    let writer;
    try {
      writer = await getWriter(exactRecord);
      writer = await persistRaw(exactRecord, writer, exactRecord.raw);
      const latestBeforeSend = readOwnerPreviewFeedbackFlight(actorId, rootId, exactRecord.boardId,
        exactRecord.kind, exactRecord.scopeId || null);
      if (!latestBeforeSend || latestBeforeSend.invalid || latestBeforeSend.raw !== exactRecord.raw
          || JSON.stringify(latestBeforeSend.request) !== JSON.stringify(exactRecord.request)) {
        throw new Error('The saved request changed before retry. It was not sent.');
      }
      if (!await isOwnerPreviewFeedbackLeaseCurrent(writer.lease)) {
        throw new Error('Another recovery action took over this scope. The saved request was not sent.');
      }
      requestDispatched = true;
      const response = await fetch(publishPreviewFeedbackOperationsPath(rootId, exactRecord.boardId), {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json',
          [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) },
        body: JSON.stringify(exactRecord.request)
      });
      const data = await response.json().catch((): any => null);
      if (!response.ok) throw Object.assign(new Error(data?.error || 'The saved request could not be confirmed.'),
        { status: response.status, code: data?.code });
      accepted = true;
      if (await onSaved?.() !== true) throw new Error('Preview could not confirm the saved request. Retry the exact request.');
      sessionCleared = clearOwnerPreviewFeedbackFlight(actorId, rootId, exactRecord.boardId,
        exactRecord.kind, exactRecord.raw, exactRecord.scopeId || null);
      if (!sessionCleared) throw new Error('The server and Preview confirmed the request, but its tab record changed. The shared copy remains.');
      const cleared = await clearAcknowledgedOwnerPreviewFeedback({ archive: writer.archive, lease: writer.lease,
        raw: exactRecord.raw, snapshotSequence: writer.sequence,
        confirmation: { mutationId: exactRecord.request.mutationId, outcome: 'server-accepted', refreshConfirmed: true } });
      if (!cleared) throw new Error('Preview confirmed the request, but its exact shared recovery record could not be cleared. It remains saved.');
      setNotices(current => ({ ...current, [key]: 'The exact request was confirmed and removed from recovery.' }));
    } catch (error: any) {
      const unknownOutcome = requestDispatched && !accepted && (exactRecord.outcomeUnknown === true || error?.status === 410);
      const feedbackDisabledReaction = !accepted && exactRecord.kind === 'reaction'
        && error?.status === 403 && error?.code === 'OWNER_PREVIEW_FEEDBACK_DISABLED';
      const targetGoneReaction = !accepted && exactRecord.kind === 'reaction'
        && error?.status === 404 && error?.code === 'OWNER_PREVIEW_REACTION_TARGET_GONE';
      const rejected = !accepted && !unknownOutcome && ([400, 409, 413].includes(error?.status)
        || feedbackDisabledReaction || targetGoneReaction
        || (error?.status === 404 && error?.code === 'OWNER_PREVIEW_COMMENT_TARGET_GONE'));
      if (unknownOutcome || rejected) {
        try {
          if (rejected && await onSaved?.() !== true) throw new Error('The refreshed Preview is not available.', { cause: error });
          const current = readOwnerPreviewFeedbackFlight(actorId, rootId, exactRecord.boardId,
            exactRecord.kind, exactRecord.scopeId || null);
          if (!current || current.invalid || current.raw !== exactRecord.raw
              || JSON.stringify(current.request) !== JSON.stringify(exactRecord.request)) {
            throw new Error('The saved request changed. Its current record remains untouched.', { cause: error });
          }
          const raw = unknownOutcome
            ? markOwnerPreviewFeedbackFlightUnknown(actorId, rootId, exactRecord.boardId, exactRecord.kind,
              exactRecord.raw, exactRecord.scopeId || null, { mirror: false })
            : markOwnerPreviewFeedbackFlightRejected(actorId, rootId, exactRecord.boardId, exactRecord.kind,
              exactRecord.raw, exactRecord.scopeId || null, { mirror: false });
          if (!raw) throw new Error('The saved request changed before its outcome could be recorded.', { cause: error });
          writer = await persistRaw(exactRecord, writer, raw);
          if (unknownOutcome) await onSaved?.();
          const kindLabel = exactRecord.kind === 'reaction' ? 'reaction' : exactRecord.kind === 'reply' ? 'reply'
            : exactRecord.kind === 'draw' ? 'drawing' : 'Comment';
          setNotices(current => ({ ...current, [key]: unknownOutcome
            ? `The ${kindLabel} result is unknown. The exact request remains saved. Inspect the board and retry only to check its saved result.`
            : feedbackDisabledReaction
              ? 'Preview feedback was disabled, so this reaction was not applied. The request is marked rejected. You can discard it or reapply it after feedback is enabled.'
              : targetGoneReaction
                ? 'The reaction target is no longer available. The saved request is marked rejected. Copy it before you discard it.'
                : 'The server rejected this request. The exact outcome is saved for review.' }));
        } catch (updateError: any) {
          setNotices(current => ({ ...current, [key]: updateError?.message
            || 'The request outcome could not be saved. The current recovery record remains unchanged.' }));
        }
      } else {
        setNotices(current => ({ ...current, [key]: accepted && sessionCleared
          ? 'The server and Preview confirmed the request. Its tab record is clear, but a shared recovery copy remains. Inspect it before you remove it.'
          : error?.message || 'The exact request remains saved. Retry it later.' }));
      }
    } finally { setBusyKey(null); }
  };

  const discard = async (record: any) => {
    const key = rowKeyFor(record);
    if (busyKey || record.invalid || record.request && record.rejected !== true || record.outcomeUnknown
        || typeof record.raw !== 'string') return;
    setBusyKey(key);
    try {
      let current = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
      if ((!current || current.raw !== record.raw) && record.archiveOnly && !record.invalid
          && restoreOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null, record.raw)) {
        current = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
      }
      if (!current || current.invalid || current.raw !== record.raw) throw new Error('The saved record changed. It was left unchanged.');
      const parsed = parseOwnerPreviewFeedbackRaw(current.raw, actorId, rootId, record.boardId,
        record.kind, record.scopeId || null);
      if (parsed.invalid || parsed.outcomeUnknown === true
          || parsed.request && parsed.rejected !== true) {
        throw new Error('Only a saved draft or a rejected request with a known outcome can be discarded.');
      }
      const action = parsed.request ? 'discard-rejected-request' : 'discard-draft';
      const writer = await getWriter({ ...record, raw: current.raw });
      const latest = readOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.scopeId || null);
      if (!latest || latest.invalid || latest.raw !== record.raw) throw new Error('The saved record changed. It was left unchanged.');
      const deleted = await discardOwnerPreviewFeedbackDraft({ archive: writer.archive, lease: writer.lease,
        raw: record.raw, snapshotSequence: writer.sequence, confirmation: { action } });
      if (!deleted) throw new Error('The exact shared recovery record could not be cleared. It remains saved.');
      if (!clearOwnerPreviewFeedbackFlight(actorId, rootId, record.boardId, record.kind, record.raw, record.scopeId || null)) {
        throw new Error('The shared record was cleared, but the tab copy changed. Inspect the current tab before you continue.');
      }
      setNotices(current => ({ ...current, [key]: 'The saved draft was discarded.' }));
    } catch (error: any) {
      setNotices(current => ({ ...current, [key]: error?.message || 'The saved draft was not removed.' }));
    } finally { setBusyKey(null); }
  };

  return <section className="fixed bottom-16 left-1/2 z-banner-top max-h-[55vh] w-[min(92vw,700px)] -translate-x-1/2 overflow-y-auto rounded border p-3 text-xs shadow"
    style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-edge)', color: 'var(--mila-text-heading)' }}>
    <p className="font-semibold">Saved Preview feedback</p>
    <p className="mt-1">These drafts belong to this signed-in account. New feedback is unavailable here.</p>
    {mergedRecords.map(record => {
      const key = rowKeyFor(record);
      const unresolved = Boolean(record.request && !record.rejected);
      const canRetry = unresolved && !record.invalid && !record.slotConflict && record.boardId === retryBoardId;
      const canDiscard = !record.invalid && !record.slotConflict && (!record.request || record.rejected === true)
        && !record.outcomeUnknown && typeof record.raw === 'string';
      return <details key={record.recoveryKey || key} className="mt-2 rounded border p-2" style={{ borderColor: 'var(--mila-edge)' }}>
        <summary className="cursor-pointer">{record.kind === 'draw' ? 'Drawing' : record.kind === 'reply' ? 'Comment reply' : record.kind === 'reaction' ? `Item reaction on ${record.target?.cardId || record.target?.itemId || 'item'}` : 'New Comment'} on {record.boardId}</summary>
        {record.slotConflict && <p className="mt-1" role="alert">Conflicting saved copies exist for this action. This row is {record.recoverySource === 'archive' ? 'the archive copy' : 'the session copy'}. Both copies remain unchanged. Compare their exact data before recovery.</p>}
        {record.kind === 'reply' && <p className="mt-1">Thread ID: {displayScopeId(record.scopeId)}</p>}
        {record.outcomeUnknown && <p className="mt-1" role="status">This request may already be applied. Inspect the current board. Retry only to check the saved result. Do not reapply or discard this request.</p>}
        {record.request && !record.rejected && !record.outcomeUnknown && <p className="mt-1" role="status">This exact request may already have reached the server. Retry it to check the saved result. Do not replace or discard it until the result is clear.</p>}
        <Textarea readOnly rows={4} value={record.invalid || record.slotConflict ? record.raw || '' : JSON.stringify(record.draft, null, 2)}
          aria-label="Saved Preview feedback data" className="mt-2 w-full rounded border p-2 font-mono text-ui-2xs" />
        {record.invalid && <p className="mt-1">The record format is invalid. Copy it before you remove or change browser data.</p>}
        {record.rejected && <p className="mt-1" role="status">This request was rejected. Its exact request remains saved. Use the matching feedback control to reapply it.</p>}
        {(notices as any)[key] && <p role="status" className="mt-1">{(notices as any)[key]}</p>}
        <div className="mt-2 flex justify-end gap-2">
          {canRetry && <Button type="button" variant="secondary" size="small" disabled={Boolean(busyKey)} onClick={() => void retry(record)}>{busyKey === key ? 'Checking…' : `Take over and retry exact ${record.kind === 'reply' ? 'reply' : 'request'}`}</Button>}
          {canDiscard && <Button type="button" variant="secondary" size="small" disabled={Boolean(busyKey)} onClick={() => void discard(record)}>Discard saved draft</Button>}
        </div>
      </details>;
    })}
  </section>;
}
