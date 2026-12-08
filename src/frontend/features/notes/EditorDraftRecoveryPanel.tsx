import { Download, Trash2 } from 'lucide-react';
import { Button, Banner, EmptyState } from '@the-open-board-foundation/milaboard-design/react';
import { useEffect, useMemo, useState } from 'react';
import { useEditorDraftRecovery } from './editorDraftRecovery';
import { getNoteText } from '../../../shared/domain/noteContent';
import { commentReplyDraftScopeKey, enumerateCommentReplyDraftScopes } from '../comments/commentReplyDraftScopes';
import { validCommentReplyDraftScope } from './editorDraftRecovery';
import { useNoteEditing } from './useNoteEditing';
import { ICON_SIZE } from '../../lib/uiScale';

export default function EditorDraftRecoveryPanel({ boardScope, items = [], boardLoaded = false }: any) {
  const recovery: any = useEditorDraftRecovery();
  const noteEditing: any = useNoteEditing();
  const activeReplyEditorScopeKeys = noteEditing.commentRecoveryEditorScopeKeys || [];
  const activeReplySessionScopes = noteEditing.commentRecoverySessionScopes || [];
  const hasUnscopedCommentEditor = noteEditing.hasUnscopedCommentEditor === true;
  const drafts = (recovery?.drafts || []).filter((draft: any) => draft.actor === recovery.actor);
  const [replyInventory, setReplyInventory] = useState({ complete: true, records: [] });
  const [replyNotice, setReplyNotice] = useState('');
  const [showReplyDrafts, setShowReplyDrafts] = useState(false);
  useEffect(() => {
    let active = true;
    if (!recovery || typeof recovery.listAllCommentReplyDrafts !== 'function') {
      Promise.resolve().then(() => {
        if (active) setReplyInventory({ complete: false, records: [] });
      });
      return () => { active = false; };
    }
    const next = recovery.listAllCommentReplyDrafts();
    Promise.resolve().then(() => {
      if (active) setReplyInventory(next);
    });
    return () => { active = false; };
  }, [recovery, recovery?.actor, recovery?.revision, recovery?.listAllCommentReplyDrafts]);
  const currentReplyScopeKeys = useMemo(() => {
    if (!boardLoaded || typeof boardScope !== 'string') return null;
    const scopes = enumerateCommentReplyDraftScopes(items, { boardScope });
    return scopes ? new Set<any>(scopes.map(commentReplyDraftScopeKey)) : null;
  }, [boardLoaded, boardScope, items]);
  const replyDrafts = replyInventory.records.filter((record: any) => record.actor === recovery?.actor);
  const volatileReplyCount = replyDrafts.filter((record: any) => record.volatile && !record.invalid).length;
  if (!recovery || (!drafts.length && !replyDrafts.length && !recovery.storageError && replyInventory.complete)) return null;
  const download = (draft: any) => {
    if (draft.invalid) {
      const blob = new Blob([draft.raw || ''], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'milaboard-editor-draft-invalid.txt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const blob = new Blob([JSON.stringify({
      type: 'milaboard-editor-draft', version: draft.version,
      boardNamespace: draft.boardScope.startsWith('shared:') ? 'shared' : 'owner',
      boardId: draft.boardScope.replace(/^shared:/, ''), itemId: draft.itemId,
      containerId: draft.containerId,
      ...(draft.editorKind === 'todo' ? { editorKind: 'todo', taskId: draft.taskId } : {}),
      ...(draft.editorKind === 'table' ? { editorKind: 'table', rowId: draft.rowId, columnId: draft.columnId } : {}),
      capturedAt: draft.timestamp,
      storageStatus: draft.volatile ? 'not stored; this download is the only available copy' : 'stored in this tab only',
      note: 'The plainTextSnapshot can include uncommitted composition text. It is not a rich-text reconstruction.',
      baseContent: draft.baseContent,
      plainTextSnapshot: draft.domText
    }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `milaboard-editor-draft-${draft.itemId}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const downloadReply = (draft: any) => {
    const payload = draft.invalid
      ? draft.storageRaw || ''
      : JSON.stringify({
        type: 'milaboard-comment-reply-draft', version: draft.version,
        scope: {
          scopeKind: draft.scopeKind || 'attached', boardScope: draft.boardScope,
          rootItemId: draft.rootItemId, hostItemId: draft.hostItemId,
          threadId: draft.threadId, taskId: draft.taskId, container: draft.container
        },
        messageId: draft.messageId, capturedAt: draft.timestamp,
        storageStatus: draft.volatile ? 'not stored; this download is the only available copy' : 'stored in this tab only',
        content: draft.content
      }, null, 2);
    const blob = new Blob([payload], { type: draft.invalid ? 'text/plain' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = draft.invalid ? 'milaboard-comment-reply-draft-invalid.txt'
      : `milaboard-comment-reply-draft-${draft.threadId}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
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
  const getReplyDraftGuard = (draft: any) => {
    if (draft.foreignActor || draft.actor !== recovery?.actor) return null;
    if (hasUnscopedCommentEditor) return 'unknown';
    const scope = {
      scopeKind: draft.scopeKind || 'attached', boardScope: draft.boardScope,
      rootItemId: draft.rootItemId, hostItemId: draft.hostItemId, threadId: draft.threadId,
      taskId: draft.taskId ?? null, container: draft.container ?? null
    };
    if (draft.invalid) {
      if (!validCommentReplyDraftScope(scope)) {
        return activeReplyEditorScopeKeys.length || activeReplySessionScopes.length ? 'unknown' : null;
      }
    }
    const scopeKey = commentReplyDraftScopeKey(scope);
    const actorScopeKey = JSON.stringify([draft.actor, scopeKey]);
    if (activeReplyEditorScopeKeys.includes(actorScopeKey)) return 'editor';
    const session = activeReplySessionScopes.find((entry: any) => entry.scopeKey === actorScopeKey);
    if (session) return session.canWrite ? 'parked' : 'read-only';
    return null;
  };
  const replyDraftGuardMessage = (guard: any) => guard === 'unknown'
    ? 'Close the open comment editors before discarding reply drafts. Their draft scopes are not available.'
    : guard === 'editor'
      ? 'Close this comment editor before discarding its reply draft.'
      : guard === 'parked'
        ? 'This reply is held by the comment card. Use its Discard saved reply action.'
        : guard === 'read-only'
          ? 'This board is read-only and still holds this reply in memory. Navigate to another board to close the session. The local draft will remain in this tab.'
          : '';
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
    const key = commentReplyDraftScopeKey({
      scopeKind: draft.scopeKind || 'attached', boardScope: draft.boardScope,
      rootItemId: draft.rootItemId, hostItemId: draft.hostItemId, threadId: draft.threadId,
      taskId: draft.taskId ?? null, container: draft.container ?? null
    });
    if (draft.boardScope === boardScope && currentReplyScopeKeys.has(key)) return 'Thread is present on the open board.';
    return 'Thread is not present on the open board. It may be on another board, unavailable, or deleted.';
  };
  return (
    <section role="region" aria-label="Local editor drafts" className="flex w-full shrink-0 flex-wrap items-start justify-between gap-2 border-b border-accent/40 bg-ink px-4 py-2 text-xs text-white shadow-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Local composing drafts. They are not restored automatically.</p>
        {recovery.storageError && <Banner role="alert" variant="warn" className="flex flex-wrap items-center gap-2"><span>{recovery.storageError}</span><Button variant="link" size="small" type="button" onClick={recovery.acknowledgeStorageError} className="underline underline-offset-2">Dismiss warning</Button></Banner>}
        {!drafts.length && !replyDrafts.length && replyInventory.complete && <EmptyState title="No local drafts" />}
        {drafts.map((draft: any) => {
          if (draft.invalid) return <div key={draft.key} className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Invalid local editor draft record. It was left unchanged.</span>
            <Button variant="link" size="small" type="button" onClick={() => download(draft)} className="inline-flex items-center gap-1 underline underline-offset-2"><Download size={ICON_SIZE.sm} />Download raw</Button>
            <Button variant="link" size="small" type="button" onClick={() => recovery.discardDraft(draft.key, draft.raw)} className="inline-flex items-center gap-1 underline underline-offset-2"><Trash2 size={ICON_SIZE.sm} />Discard</Button>
          </div>;
          const container = draft.containerId
            ? items.find((item: any) => item.id === draft.containerId)
            : null;
          const current = draft.boardScope === boardScope && boardLoaded
            ? draft.containerId
              ? container?.data?.cards?.find((card: any) => card.id === draft.itemId)
              : items.find((item: any) => item.id === draft.itemId)
            : null;
          const currentDataCandidates = current?.type === 'document'
            ? [current.data, { content: current.data?.content }]
            : [current?.data];
          const stale = current ? !currentDataCandidates.some(value => JSON.stringify(value) === draft.sourceSignature)
            : draft.boardScope === boardScope && boardLoaded;
          const editorTarget = draft.editorKind === 'todo' ? ` · task ${draft.taskId}`
            : draft.editorKind === 'table' ? ` · table cell ${draft.rowId}/${draft.columnId}` : '';
          return <div key={draft.key} className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{draft.boardScope}{draft.containerId ? ` · container ${draft.containerId}` : ''} · item {draft.itemId}{editorTarget}: uncommitted plain-text snapshot{draft.volatile ? ' · not stored. Available only to this account in this page. Download before leaving or reloading.' : ''}{stale ? ' · item changed since capture' : ''}</span>
            <Button variant="link" size="small" type="button" onClick={() => download(draft)} className="inline-flex items-center gap-1 underline underline-offset-2"><Download size={ICON_SIZE.sm} />Download</Button>
            <Button variant="link" size="small" type="button" onClick={() => recovery.discardDraft(draft.key, draft.raw)} className="inline-flex items-center gap-1 underline underline-offset-2"><Trash2 size={ICON_SIZE.sm} />Discard</Button>
          </div>;
        })}
        {(replyDrafts.length > 0 || !replyInventory.complete) && <div className="mt-3 border-t border-accent/40 pt-2">
          <Button variant="link" size="small" type="button" aria-expanded={showReplyDrafts} onClick={() => setShowReplyDrafts(value => !value)} className="font-semibold underline underline-offset-2">
            {showReplyDrafts ? 'Hide' : 'Show'} comment reply drafts in this tab ({replyDrafts.length})
          </Button>
          {volatileReplyCount > 0 && <p className="mt-1">{volatileReplyCount} reply {volatileReplyCount === 1 ? 'draft is' : 'drafts are'} only in this page. Download before leaving or reloading.</p>}
          {showReplyDrafts && <>
          <p className="mt-1">These drafts are local to this tab. They are not sent automatically. A thread may be unavailable because it was deleted or your access changed.</p>
          {!replyInventory.complete && <p role="alert" className="mt-1">The reply draft list may be incomplete because browser storage could not be checked safely. Do not discard entries that you cannot identify.</p>}
          {replyNotice && <p role="status" className="mt-1">{replyNotice}</p>}
          {replyDrafts.map((draft: any, index) => {
            const draftGuard = getReplyDraftGuard(draft);
            return <div key={draft.key || `opaque-reply-draft-${index}`} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0">{draft.foreignActor
              ? 'A reply draft record has a different account identity. It was hidden and left unchanged.'
              : draft.invalid
                ? `Invalid reply draft record · ${draft.key}`
              : `${draft.boardScope} · host ${draft.hostItemId} · thread ${draft.threadId}${draft.taskId ? ` · task ${draft.taskId}` : ''} · ${replyLocation(draft)}${draft.volatile ? ' · only in this page. Download before leaving or reloading.' : ' · stored in this tab only'}${draft.conflict ? ' · another stored value was left unchanged' : ''}${draft.hasPersistedBaseline ? ' · an earlier saved version remains' : ''}${draft.foreignPersistedBaseline ? ' · a different-account value was left unchanged' : ''}`}</span>
            {!draft.foreignActor && <>
              <Button variant="link" size="small" type="button" onClick={() => downloadReply(draft)} className="inline-flex items-center gap-1 underline underline-offset-2"><Download size={ICON_SIZE.sm} />{draft.invalid ? 'Download raw' : 'Download rich draft'}</Button>
              {!draft.invalid && draft.content && <Button variant="link" size="small" type="button" onClick={() => void copyReply(draft)} className="underline underline-offset-2">Copy text</Button>}
              {draft.persistedBaseline?.content && <>
                <Button variant="link" size="small" type="button" onClick={() => downloadReply({ ...draft, ...draft.persistedBaseline, volatile: false })} className="inline-flex items-center gap-1 underline underline-offset-2"><Download size={ICON_SIZE.sm} />Download saved version</Button>
                <Button variant="link" size="small" type="button" onClick={() => void copyReply({ ...draft, ...draft.persistedBaseline })} className="underline underline-offset-2">Copy saved text</Button>
              </>}
              {draftGuard && <span role="status">{replyDraftGuardMessage(draftGuard)}</span>}
              <Button variant="link" size="small" type="button" onClick={() => discardReply(draft)} disabled={Boolean(draftGuard)} className="inline-flex items-center gap-1 underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={ICON_SIZE.sm} />{draft.volatile ? 'Discard page copy' : 'Discard'}</Button>
            </>}
          </div>;
          })}
          </>}
        </div>}
      </div>
    </section>
  );
}
