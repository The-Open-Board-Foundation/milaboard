import { Download, Trash2 } from 'lucide-react';
import { Button, Banner, EmptyState } from '@the-open-board-foundation/milaboard-design/react';
import { useEffect, useMemo, useState } from 'react';
import { useEditorDraftRecovery } from './editorDraftRecovery';
import { getNoteText } from '../../../shared/domain/noteContent';
import { commentReplyDraftScopeKey, enumerateCommentReplyDraftScopes } from '../comments/commentReplyDraftScopes';
import { validCommentReplyDraftScope } from './editorDraftRecovery';
import { useNoteEditing } from './useNoteEditing';
import { ICON_SIZE } from '../../lib/uiScale';

const VOLATILE_STORAGE_STATUS = 'not stored; this download is the only available copy';
const TAB_STORAGE_STATUS = 'stored in this tab only';

const REPLY_GUARD_MESSAGES: Record<string, string> = {
  unknown: 'Close the open comment editors before discarding reply drafts. Their draft scopes are not available.',
  editor: 'Close this comment editor before discarding its reply draft.',
  parked: 'This reply is held by the comment card. Use its Discard saved reply action.',
  'read-only': 'This board is read-only and still holds this reply in memory. Navigate to another board to close the session. The local draft will remain in this tab.'
};

const replyDraftGuardMessage = (guard: any) => (Object.hasOwn(REPLY_GUARD_MESSAGES, guard) ? REPLY_GUARD_MESSAGES[guard] : '');

function saveDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getEditorTargetFields(draft: any) {
  if (draft.editorKind === 'todo') return { editorKind: 'todo', taskId: draft.taskId };
  if (draft.editorKind === 'table') return { editorKind: 'table', rowId: draft.rowId, columnId: draft.columnId };
  return {};
}

function buildEditorDraftExport(draft: any) {
  return {
    type: 'milaboard-editor-draft', version: draft.version,
    boardNamespace: draft.boardScope.startsWith('shared:') ? 'shared' : 'owner',
    boardId: draft.boardScope.replace(/^shared:/, ''), itemId: draft.itemId,
    containerId: draft.containerId,
    ...getEditorTargetFields(draft),
    capturedAt: draft.timestamp,
    storageStatus: draft.volatile ? VOLATILE_STORAGE_STATUS : TAB_STORAGE_STATUS,
    note: 'The plainTextSnapshot can include uncommitted composition text. It is not a rich-text reconstruction.',
    baseContent: draft.baseContent,
    plainTextSnapshot: draft.domText
  };
}

function buildReplyDraftExport(draft: any) {
  return {
    type: 'milaboard-comment-reply-draft', version: draft.version,
    scope: {
      scopeKind: draft.scopeKind || 'attached', boardScope: draft.boardScope,
      rootItemId: draft.rootItemId, hostItemId: draft.hostItemId,
      threadId: draft.threadId, taskId: draft.taskId, container: draft.container
    },
    messageId: draft.messageId, capturedAt: draft.timestamp,
    storageStatus: draft.volatile ? VOLATILE_STORAGE_STATUS : TAB_STORAGE_STATUS,
    content: draft.content
  };
}

function getReplyDraftScope(draft: any) {
  return {
    scopeKind: draft.scopeKind || 'attached', boardScope: draft.boardScope,
    rootItemId: draft.rootItemId, hostItemId: draft.hostItemId, threadId: draft.threadId,
    taskId: draft.taskId ?? null, container: draft.container ?? null
  };
}

function findCurrentDraftItem(draft: any, items: any[]) {
  if (!draft.containerId) return items.find((item: any) => item.id === draft.itemId);
  const container = items.find((item: any) => item.id === draft.containerId);
  return container?.data?.cards?.find((card: any) => card.id === draft.itemId);
}

function isDraftStale(current: any, draft: any) {
  const candidates = current.type === 'document'
    ? [current.data, { content: current.data?.content }]
    : [current.data];
  return !candidates.some(value => JSON.stringify(value) === draft.sourceSignature);
}

function getEditorTargetLabel(draft: any) {
  if (draft.editorKind === 'todo') return ` · task ${draft.taskId}`;
  if (draft.editorKind === 'table') return ` · table cell ${draft.rowId}/${draft.columnId}`;
  return '';
}

function describeEditorDraft(draft: any, stale: boolean) {
  const container = draft.containerId ? ` · container ${draft.containerId}` : '';
  const volatile = draft.volatile ? ' · not stored. Available only to this account in this page. Download before leaving or reloading.' : '';
  return `${draft.boardScope}${container} · item ${draft.itemId}${getEditorTargetLabel(draft)}: uncommitted plain-text snapshot${volatile}${stale ? ' · item changed since capture' : ''}`;
}

const REPLY_DRAFT_FLAG_NOTES: [string, string][] = [
  ['conflict', ' · another stored value was left unchanged'],
  ['hasPersistedBaseline', ' · an earlier saved version remains'],
  ['foreignPersistedBaseline', ' · a different-account value was left unchanged']
];

function describeReplyDraft(draft: any, replyLocation: (draft: any) => string) {
  if (draft.foreignActor) return 'A reply draft record has a different account identity. It was hidden and left unchanged.';
  if (draft.invalid) return `Invalid reply draft record · ${draft.key}`;
  const task = draft.taskId ? ` · task ${draft.taskId}` : '';
  const storage = draft.volatile ? ' · only in this page. Download before leaving or reloading.' : ' · stored in this tab only';
  const flags = REPLY_DRAFT_FLAG_NOTES.map(([flag, note]) => (draft[flag] ? note : '')).join('');
  return `${draft.boardScope} · host ${draft.hostItemId} · thread ${draft.threadId}${task} · ${replyLocation(draft)}${storage}${flags}`;
}

function useReplyInventory(recovery: any) {
  const [replyInventory, setReplyInventory] = useState({ complete: true, records: [] });
  useEffect(() => {
    let active = true;
    const next = typeof recovery?.listAllCommentReplyDrafts === 'function'
      ? recovery.listAllCommentReplyDrafts()
      : { complete: false, records: [] };
    Promise.resolve().then(() => {
      if (active) setReplyInventory(next);
    });
    return () => { active = false; };
  }, [recovery, recovery?.actor, recovery?.revision, recovery?.listAllCommentReplyDrafts]);
  return [replyInventory, setReplyInventory] as const;
}

const LINK_ICON_CLASS = 'inline-flex items-center gap-1 underline underline-offset-2';

function EditorDraftRow({ draft, items, boardScope, boardLoaded, onDownload, onDiscard }: any) {
  const onOpenBoard = draft.boardScope === boardScope && boardLoaded;
  const current = !draft.invalid && onOpenBoard ? findCurrentDraftItem(draft, items) : null;
  const stale = current ? isDraftStale(current, draft) : onOpenBoard;
  return <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
    <span>{draft.invalid ? 'Invalid local editor draft record. It was left unchanged.' : describeEditorDraft(draft, stale)}</span>
    <Button variant="link" size="small" type="button" onClick={() => onDownload(draft)} className={LINK_ICON_CLASS}><Download size={ICON_SIZE.sm} />{draft.invalid ? 'Download raw' : 'Download'}</Button>
    <Button variant="link" size="small" type="button" onClick={onDiscard} className={LINK_ICON_CLASS}><Trash2 size={ICON_SIZE.sm} />Discard</Button>
  </div>;
}

function ReplyDraftActions({ draft, guard, onDownload, onCopy, onDiscard }: any) {
  const baseline = draft.persistedBaseline;
  return <>
    <Button variant="link" size="small" type="button" onClick={() => onDownload(draft)} className={LINK_ICON_CLASS}><Download size={ICON_SIZE.sm} />{draft.invalid ? 'Download raw' : 'Download rich draft'}</Button>
    {!draft.invalid && draft.content && <Button variant="link" size="small" type="button" onClick={() => void onCopy(draft)} className="underline underline-offset-2">Copy text</Button>}
    {baseline?.content && <>
      <Button variant="link" size="small" type="button" onClick={() => onDownload({ ...draft, ...baseline, volatile: false })} className={LINK_ICON_CLASS}><Download size={ICON_SIZE.sm} />Download saved version</Button>
      <Button variant="link" size="small" type="button" onClick={() => void onCopy({ ...draft, ...baseline })} className="underline underline-offset-2">Copy saved text</Button>
    </>}
    {guard && <span role="status">{replyDraftGuardMessage(guard)}</span>}
    <Button variant="link" size="small" type="button" onClick={() => onDiscard(draft)} disabled={Boolean(guard)} className={`${LINK_ICON_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}><Trash2 size={ICON_SIZE.sm} />{draft.volatile ? 'Discard page copy' : 'Discard'}</Button>
  </>;
}

function ReplyDraftRow({ draft, guard, location, onDownload, onCopy, onDiscard }: any) {
  return <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
    <span className="min-w-0">{describeReplyDraft(draft, location)}</span>
    {!draft.foreignActor && <ReplyDraftActions draft={draft} guard={guard} onDownload={onDownload} onCopy={onCopy} onDiscard={onDiscard} />}
  </div>;
}

function ReplyDraftsSection({ replyDrafts, complete, notice, showReplyDrafts, setShowReplyDrafts, renderRow }: any) {
  const volatileReplyCount = replyDrafts.filter((record: any) => record.volatile && !record.invalid).length;
  return <div className="mt-3 border-t border-accent/40 pt-2">
    <Button variant="link" size="small" type="button" aria-expanded={showReplyDrafts} onClick={() => setShowReplyDrafts((value: boolean) => !value)} className="font-semibold underline underline-offset-2">
      {showReplyDrafts ? 'Hide' : 'Show'} comment reply drafts in this tab ({replyDrafts.length})
    </Button>
    {volatileReplyCount > 0 && <p className="mt-1">{volatileReplyCount} reply {volatileReplyCount === 1 ? 'draft is' : 'drafts are'} only in this page. Download before leaving or reloading.</p>}
    {showReplyDrafts && <>
    <p className="mt-1">These drafts are local to this tab. They are not sent automatically. A thread may be unavailable because it was deleted or your access changed.</p>
    {!complete && <p role="alert" className="mt-1">The reply draft list may be incomplete because browser storage could not be checked safely. Do not discard entries that you cannot identify.</p>}
    {notice && <p role="status" className="mt-1">{notice}</p>}
    {replyDrafts.map(renderRow)}
    </>}
  </div>;
}

function downloadEditorDraft(draft: any) {
  if (draft.invalid) {
    saveDownload(new Blob([draft.raw || ''], { type: 'text/plain' }), 'milaboard-editor-draft-invalid.txt');
    return;
  }
  saveDownload(new Blob([JSON.stringify(buildEditorDraftExport(draft), null, 2)], { type: 'application/json' }), `milaboard-editor-draft-${draft.itemId}.json`);
}

function downloadReplyDraft(draft: any) {
  const payload = draft.invalid ? draft.storageRaw || '' : JSON.stringify(buildReplyDraftExport(draft), null, 2);
  const blob = new Blob([payload], { type: draft.invalid ? 'text/plain' : 'application/json' });
  saveDownload(blob, draft.invalid ? 'milaboard-comment-reply-draft-invalid.txt' : `milaboard-comment-reply-draft-${draft.threadId}.json`);
}

function readActiveReplyScopes(noteEditing: any) {
  return {
    editorScopeKeys: noteEditing.commentRecoveryEditorScopeKeys || [],
    sessionScopes: noteEditing.commentRecoverySessionScopes || [],
    hasUnscopedCommentEditor: noteEditing.hasUnscopedCommentEditor === true
  };
}

/** Tells whether an open editor or session holds the thread that a reply draft belongs to. */
function resolveReplyDraftGuard(draft: any, actor: any, { editorScopeKeys, sessionScopes, hasUnscopedCommentEditor }: ReturnType<typeof readActiveReplyScopes>) {
  if (draft.foreignActor || draft.actor !== actor) return null;
  if (hasUnscopedCommentEditor) return 'unknown';
  const scope = getReplyDraftScope(draft);
  if (draft.invalid && !validCommentReplyDraftScope(scope)) {
    return editorScopeKeys.length || sessionScopes.length ? 'unknown' : null;
  }
  const actorScopeKey = JSON.stringify([draft.actor, commentReplyDraftScopeKey(scope)]);
  if (editorScopeKeys.includes(actorScopeKey)) return 'editor';
  const session = sessionScopes.find((entry: any) => entry.scopeKey === actorScopeKey);
  if (session) return session.canWrite ? 'parked' : 'read-only';
  return null;
}

function isRecoveryPanelEmpty(recovery: any, drafts: any[], replyDrafts: any[], replyListComplete: boolean) {
  return !drafts.length && !replyDrafts.length && !recovery.storageError && replyListComplete;
}

export default function EditorDraftRecoveryPanel({ boardScope, items = [], boardLoaded = false }: any) {
  const recovery: any = useEditorDraftRecovery();
  const noteEditing: any = useNoteEditing();
  const activeReplyScopes = readActiveReplyScopes(noteEditing);
  const drafts = (recovery?.drafts || []).filter((draft: any) => draft.actor === recovery.actor);
  const [replyInventory, setReplyInventory] = useReplyInventory(recovery);
  const [replyNotice, setReplyNotice] = useState('');
  const [showReplyDrafts, setShowReplyDrafts] = useState(false);
  const currentReplyScopeKeys = useMemo(() => {
    if (!boardLoaded || typeof boardScope !== 'string') return null;
    const scopes = enumerateCommentReplyDraftScopes(items, { boardScope });
    return scopes ? new Set<any>(scopes.map(commentReplyDraftScopeKey)) : null;
  }, [boardLoaded, boardScope, items]);
  const replyDrafts = replyInventory.records.filter((record: any) => record.actor === recovery?.actor);
  if (!recovery || isRecoveryPanelEmpty(recovery, drafts, replyDrafts, replyInventory.complete)) return null;
  const copyReply = async (draft: any) => {
    const text = draft.content ? getNoteText({ content: draft.content }) : '';
    if (!text) {
      setReplyNotice('This reply draft has no readable text to copy. Download the rich draft to keep its content.');
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(text);
      setReplyNotice('Reply text copied.');
    } catch {
      setReplyNotice('Reply text could not be copied. Download the draft instead.');
    }
  };
  const getReplyDraftGuard = (draft: any) => resolveReplyDraftGuard(draft, recovery?.actor, activeReplyScopes);
  const discardReply = (draft: any) => {
    const guard = getReplyDraftGuard(draft);
    if (guard) {
      setReplyNotice(replyDraftGuardMessage(guard));
      return;
    }
    if (recovery.discardCommentReplyDraftRecord?.(draft)) {
      setReplyNotice(draft.hasPersistedBaseline
        ? 'The page-only reply copy was discarded. An earlier saved version remains.'
        : 'The local reply draft was discarded.');
      setReplyInventory(recovery.listAllCommentReplyDrafts());
    } else {
      setReplyNotice('The draft changed or browser storage is unavailable. It was left unchanged. Reload the list before trying again.');
      setReplyInventory(recovery.listAllCommentReplyDrafts());
    }
  };
  const replyLocation = (draft: any) => {
    if (draft.invalid) return 'Invalid local record. Its saved value was not changed.';
    if (!currentReplyScopeKeys) return 'The current board is not ready. This reply is stored in this tab only.';
    const key = commentReplyDraftScopeKey(getReplyDraftScope(draft));
    if (draft.boardScope === boardScope && currentReplyScopeKeys.has(key)) return 'Thread is present on the open board.';
    return 'Thread is not present on the open board. It may be on another board, unavailable, or deleted.';
  };
  return (
    <section role="region" aria-label="Local editor drafts" className="flex w-full shrink-0 flex-wrap items-start justify-between gap-2 border-b border-accent/40 bg-ink px-4 py-2 text-xs text-white shadow-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Local composing drafts. They are not restored automatically.</p>
        {recovery.storageError && <Banner role="alert" variant="warn" className="flex flex-wrap items-center gap-2"><span>{recovery.storageError}</span><Button variant="link" size="small" type="button" onClick={recovery.acknowledgeStorageError} className="underline underline-offset-2">Dismiss warning</Button></Banner>}
        {!drafts.length && !replyDrafts.length && replyInventory.complete && <EmptyState title="No local drafts" />}
        {drafts.map((draft: any) => <EditorDraftRow key={draft.key} draft={draft} items={items} boardScope={boardScope} boardLoaded={boardLoaded}
          onDownload={downloadEditorDraft} onDiscard={() => recovery.discardDraft(draft.key, draft.raw)} />)}
        {(replyDrafts.length > 0 || !replyInventory.complete) && <ReplyDraftsSection replyDrafts={replyDrafts} complete={replyInventory.complete} notice={replyNotice}
          showReplyDrafts={showReplyDrafts} setShowReplyDrafts={setShowReplyDrafts}
          renderRow={(draft: any, index: number) => <ReplyDraftRow key={draft.key || `opaque-reply-draft-${index}`} draft={draft} guard={getReplyDraftGuard(draft)}
            location={replyLocation} onDownload={downloadReplyDraft} onCopy={copyReply} onDiscard={discardReply} />} />}
      </div>
    </section>
  );
}
