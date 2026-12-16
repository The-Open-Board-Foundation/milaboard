import { Banner, Button, Checkbox } from '@the-open-board-foundation/milaboard-design/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  deleteOwnerPreviewFeedbackArchive,
  listOwnerPreviewFeedbackArchives,
  subscribeOwnerPreviewFeedbackArchives
} from '../features/public-sharing/ownerPreviewFeedbackArchive';
import { parseOwnerPreviewFeedbackRaw } from '../features/public-sharing/ownerPreviewFeedbackRecord';
import { parseOwnerPreviewEditRaw } from '../features/public-sharing/ownerPreviewEditRecord';

const MAX_INSPECTION_CHARS = 100_000;
const SUPPORTED_KINDS = new Set<any>(['comment', 'draw', 'reply', 'reaction', 'edit']);

const archiveActorFromKey = (record: any) => {
  try {
    const identity = JSON.parse(record?.id);
    return Array.isArray(identity) && identity.length === 3
      && identity.every((part): boolean => typeof part === 'string') ? identity[0] : null;
  } catch { return null; }
};

const exactRowKey = (record: any) => `${record?.id || 'unknown'}:${record?.runtimeId || ''}:${record?.generation || 0}`;
const recordDate = (value: any) => Number.isFinite(Date.parse(value || '')) ? new Date(value).toLocaleString() : 'Unknown date';
const safeFilePart = (value: any) => String(value || 'record').replace(/[^0-9A-Za-z_-]/g, '_').slice(0, 64) || 'record';

const parseArchive = (record: any, actorId: any) => {
  if (record.kind === 'edit') {
    return parseOwnerPreviewEditRaw(record.raw, actorId, record.rootId, record.boardId,
      record.threadId, record.messageId, record.scopeId || null);
  }
  return parseOwnerPreviewFeedbackRaw(record.raw, actorId, record.rootId, record.boardId,
    record.kind, record.scopeId ?? null);
};

const archiveStatus = (record: any, parsed: any) => {
  if (record.invalid || parsed?.invalid) return record.error || parsed?.error || 'The stored record is not valid.';
  if (!parsed.request) return 'Draft only. No exact request is stored.';
  if (parsed.outcomeUnknown === true) return 'The server result is unknown. Keep this request for inspection. Do not reapply it.';
  if (parsed.rejected === true) return 'The server rejected this exact request. The draft remains stored.';
  return 'An exact request is pending. It may already have reached the server.';
};

const downloadArchive = (record: any) => {
  if (typeof record?.raw !== 'string') return false;
  const timestamp = Number.isFinite(Date.parse(record.updatedAt || ''))
    ? new Date(record.updatedAt).toISOString().replace(/[:.]/g, '-') : 'unknown-date';
  const filename = `owner-preview-${safeFilePart(record.kind)}-${safeFilePart(record.boardId)}-${record.generation || 'unknown'}-${timestamp}.json`;
  const url = URL.createObjectURL(new Blob([record.raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
};

const copyArchive = async (raw: any) => {
  if (typeof raw !== 'string' || !navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable. Download the archive instead.');
  await navigator.clipboard.writeText(raw);
};

const getRawInspection = (raw: any) => {
  if (typeof raw !== 'string') return { bytes: 0, preview: '', truncated: false };
  const preview = raw.slice(0, MAX_INSPECTION_CHARS);
  return { bytes: new TextEncoder().encode(raw).byteLength, preview, truncated: preview.length < raw.length };
};

const isDeletableRecord = (record: any) => Boolean(record.id && record.runtimeId
  && Number.isSafeInteger(record.generation) && typeof record.raw === 'string');

const getDeletePrompt = (outcomeUnknown: boolean, hasUnresolvedRequest: boolean) => {
  if (outcomeUnknown) return 'Delete this archived Preview record? The server result is unknown. Deleting removes this recovery copy, but does not verify or change the server result.';
  if (hasUnresolvedRequest) return 'Delete this archived Preview record? It contains an exact request that may need retry. Deleting removes this browser recovery copy and does not cancel a request that already reached the server.';
  return 'Delete this exact archived Preview record? This removes the browser recovery copy permanently.';
};

export default function OwnerPreviewFeedbackArchivePanel({ previewActorId = '' }: any) {
  const actorId = previewActorId;
  const actorRef = useRef(actorId);
  const requestGenerationRef = useRef(0);
  const [archiveState, setArchiveState] = useState<any>({ actorId: '', records: [], loading: false, error: '' });
  const [reviewedRows, setReviewedRows] = useState(() => new Set<any>());
  const [busyRow, setBusyRow] = useState('');
  const [message, setMessage] = useState('');

  useLayoutEffect(() => { actorRef.current = actorId; }, [actorId]);

  const loadArchives = useCallback(async () => {
    const actor = actorId;
    const generation = ++requestGenerationRef.current;
    if (!actor) return;
    try {
      const records = await listOwnerPreviewFeedbackArchives(actor);
      if (generation !== requestGenerationRef.current || actorRef.current !== actor) return;
      setArchiveState({ actorId: actor, records, loading: false, error: '' });
    } catch {
      if (generation !== requestGenerationRef.current || actorRef.current !== actor) return;
      setArchiveState({ actorId: actor, records: [], loading: false, error: 'Preview feedback archives are unavailable in this browser. They were left unchanged.' });
    }
  }, [actorId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void loadArchives(); });
    return () => { active = false; requestGenerationRef.current += 1; };
  }, [loadArchives]);

  useEffect(() => {
    const handleArchiveChange = (event: any) => {
      if (event?.detail?.actorId === actorId) void loadArchives();
    };
    const unsubscribe = subscribeOwnerPreviewFeedbackArchives(handleArchiveChange);
    window.addEventListener('focus', loadArchives);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', loadArchives);
    };
  }, [actorId, loadArchives]);

  const records = archiveState.actorId === actorId ? archiveState.records : [];
  const loadError = archiveState.actorId === actorId ? archiveState.error : '';
  const loading = Boolean(actorId && archiveState.actorId !== actorId);

  const setReviewed = (key: any, reviewed: any) => setReviewedRows(current => {
    const next = new Set<any>(current);
    if (reviewed) next.add(key);
    else next.delete(key);
    return next;
  });

  const handleDelete = async (record: any) => {
    const key = exactRowKey(record);
    if (actorRef.current !== actorId || record.actorId !== actorId || archiveActorFromKey(record) !== actorId
        || !reviewedRows.has(key) || busyRow) return;
    const parsed = parseArchive(record, actorId);
    const hasUnresolvedRequest = Boolean(parsed?.request && parsed.rejected !== true);
    const prompt = getDeletePrompt(parsed?.outcomeUnknown === true, hasUnresolvedRequest);
    if (!window.confirm(prompt)) return;
    setBusyRow(key);
    setMessage('');
    try {
      const deleted = await deleteOwnerPreviewFeedbackArchive(record);
      if (actorRef.current !== actorId) return;
      if (!deleted) {
        setMessage('This archive changed and was not deleted. Refresh the list and inspect the current record.');
        await loadArchives();
        return;
      }
      setArchiveState((current: any) => current.actorId !== actorId ? current : {
        ...current, records: current.records.filter((candidate: any) => exactRowKey(candidate) !== key)
      });
      setReviewedRows(current => { const next = new Set<any>(current); next.delete(key); return next; });
      setMessage('The reviewed archive record was deleted.');
    } catch {
      if (actorRef.current === actorId) setMessage('This archive could not be deleted. It was left unchanged.');
    } finally {
      setBusyRow('');
    }
  };

  const matchingRecords = records.filter((record: any) => (
    record?.actorId === actorId && archiveActorFromKey(record) === actorId
  ));
  const unsafeRecordCount = records.length - matchingRecords.length;
  if (!actorId || (!loadError && records.length === 0)) return null;

  return (
    <Banner aria-label="Owner Preview feedback archives" className="mx-4 mt-2 rounded border border-accent/40 bg-ink px-4 py-3 text-sm text-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 font-semibold">Owner Preview feedback archives</h2>
        <Button variant="link" size="small" type="button" onClick={() => { setMessage(''); setReviewedRows(new Set<any>()); void loadArchives(); }} disabled={loading || Boolean(busyRow)}
          className="rounded px-2 py-1 text-xs font-medium underline underline-offset-2 disabled:opacity-50">Refresh</Button>
      </div>
      <p className="mt-1 text-xs">These are browser copies of Preview comments, drawings, replies, reactions, and message edits. Nothing is sent or restored by inspecting a copy. A pending or unknown-result exact request may be needed to retry safely.</p>
      {loading && <p role="status" className="mt-2 text-xs">Loading Preview feedback archives…</p>}
      {loadError && <p role="alert" className="mt-2 text-xs">{loadError}</p>}
      {message && <p role="status" className="mt-2 text-xs">{message}</p>}
      {unsafeRecordCount > 0 && <p role="alert" className="mt-2 text-xs">{unsafeRecordCount} archive record{unsafeRecordCount === 1 ? '' : 's'} could not be matched safely to this account. Their contents are hidden and they were not changed.</p>}
      {!loading && !loadError && records.length === 0 && <p className="mt-2 text-xs">No Owner Preview feedback archives were found.</p>}
      {matchingRecords.length > 0 && (
        <ul className="mt-3 space-y-3">
          {matchingRecords.map((record: any) => {
            const renderArchiveDetails = () => (
              <details className="mt-2" onToggle={event => { if (!event.currentTarget.open) setReviewed(key, false); }}>
                <summary className="cursor-pointer text-xs font-semibold underline underline-offset-2">Inspect stored record ({bytes.toLocaleString()} bytes)</summary>
                {valid && <p className="mt-2 text-xs">Parsed content is shown as stored. The exact request is never replayed here.</p>}
                {record.invalid && <p role="alert" className="mt-2 text-xs">{record.error || 'This archive record failed validation.'}</p>}
                {parsed.invalid && !record.invalid && <p role="alert" className="mt-2 text-xs">{parsed.error || 'This archive does not match the expected format.'}</p>}
                {truncated && <p role="status" className="mt-2 text-xs">Only the first {MAX_INSPECTION_CHARS.toLocaleString()} characters are shown. Copy or download the full record before confirming deletion.</p>}
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-black/20 p-2 text-ui-xs">{preview || '(No readable raw content is available.)'}</pre>
                <label className="mt-2 flex items-start gap-2 text-xs">
                  <Checkbox checked={reviewed} onChange={event => setReviewed(key, event.target.checked)} aria-label="Review archive before deletion" />
                  <span>{truncated ? 'I reviewed or saved the full archive content and understand deletion removes this browser copy.' : 'I reviewed this record and understand deletion removes this browser copy.'}</span>
                </label>
                <Button variant="link" size="small" type="button" disabled={!reviewed || Boolean(busyRow) || !isDeletableRecord(record)}
                  onClick={() => { void handleDelete(record); }}
                  className="mt-2 font-semibold underline underline-offset-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2">
                  {busyRow === key ? 'Deleting…' : 'Delete this exact archive record'}
                </Button>
              </details>
            );

            const key = exactRowKey(record);
            const parsed = typeof record.raw === 'string' ? parseArchive(record, actorId) : { invalid: true, error: 'Archive data is missing.' };
            const valid = !record.invalid && !parsed.invalid;
            const reviewed = reviewedRows.has(key);
            const { bytes, preview, truncated } = getRawInspection(record.raw);
            const label = SUPPORTED_KINDS.has(record.kind) ? record.kind : 'unrecognized';
            return (
              <li key={key} className="rounded border border-white/15 p-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong className="capitalize">{label}</strong>
                  <span className="text-xs">Board {record.boardId}. Runtime {record.runtimeId || 'unknown'}. {recordDate(record.updatedAt)}. Generation {record.generation}.</span>
                  <span className="min-w-0 flex-1 text-xs">{archiveStatus(record, parsed)}</span>
                  {typeof record.raw === 'string' && <Button variant="link" size="small" type="button" onClick={() => { void copyArchive(record.raw).then(() => setMessage('The exact archive text was copied.')).catch(error => setMessage(error.message)); }}
                    className="font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2">Copy</Button>}
                  {typeof record.raw === 'string' && <Button variant="link" size="small" type="button" onClick={() => downloadArchive(record)}
                    className="font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2">Download</Button>}
                </div>
                {renderArchiveDetails()}
              </li>
            );
          })}
        </ul>
      )}
    </Banner>
  );
}
