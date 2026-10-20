import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Trash2, Copy } from 'lucide-react';
import { api } from '../lib/api.js';
import { uiPx } from '../lib/uiScale.js';
import PublicLinkControls from './PublicLinkControls.jsx';
import BoardNotificationPreference from './BoardNotificationPreference.jsx';

const focusableSelector = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function SharedBoardList({ boards, onOpenShared }) {
  return <div className="min-h-0 flex-1 overflow-y-auto" style={{ padding: uiPx(32) }}>
    {!boards.length && <p className="text-sm" style={{ color: 'var(--mila-text-secondary)' }}>No shared boards yet.</p>}
    <div className="space-y-2">
      {boards.map((board, index) => {
        const id = typeof board.id === 'string' ? board.id : typeof board.boardId === 'string' ? board.boardId : '';
        const validId = /^[a-zA-Z0-9_-]{1,128}$/.test(id);
        return validId
          ? <button key={id} type="button" className="block w-full rounded text-left hover:opacity-80" style={{ padding: uiPx(14), backgroundColor: 'var(--mila-surface-raised)' }} onClick={() => onOpenShared(id)}>
            <span className="block font-medium">{board.title || 'Shared board'}</span>
            <span className="mt-1 block text-xs" style={{ color: 'var(--mila-text-secondary)' }}>by {board.ownerEmail || board.owner || 'another member'}</span>
          </button>
          : <p key={`invalid-${index}`} className="rounded text-sm" style={{ padding: uiPx(14), color: 'var(--mila-text-secondary)' }}>This shared board cannot be opened because its ID is invalid.</p>;
      })}
    </div>
  </div>;
}

export default function SharingModal({ boardId, boardTitle, onClose, onOpenShared, initialTab, notice }) {
  const [email, setEmail] = useState('');
  const [members, setMembers] = useState([]);
  const [pendingInvites, setPendingInvites] = useState([]);
  const [sharedBoards, setSharedBoards] = useState([]);
  const [tab, setTab] = useState(initialTab || (boardId ? 'share' : 'shared'));
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('status');
  const [busy, setBusy] = useState(false);
  const [inviteRole, setInviteRole] = useState('editor');
  const [inviteLink, setInviteLink] = useState('');
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const inviteEmailRef = useRef(null);
  const sharedBoardsRef = useRef(null);
  const priorFocusRef = useRef(null);
  const tabFocusFrameRef = useRef(0);

  const loadMembers = useCallback(async () => {
    if (!boardId) return;
    const data = await api.get(`/api/boards/${encodeURIComponent(boardId)}/members`);
    setMembers(data.members || []);
    setPendingInvites(data.pendingInvites || []);
  }, [boardId]);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      cancelAnimationFrame(tabFocusFrameRef.current);
      requestAnimationFrame(() => priorFocusRef.current?.focus?.({ preventScroll: true }));
    };
  }, []);

  useEffect(() => {
    if (tab === 'share') {
      if (document.activeElement !== inviteEmailRef.current) tabFocusFrameRef.current = requestAnimationFrame(() => inviteEmailRef.current?.focus({ preventScroll: true }));
    } else {
      tabFocusFrameRef.current = requestAnimationFrame(() => sharedBoardsRef.current?.focus({ preventScroll: true }));
    }
    return () => cancelAnimationFrame(tabFocusFrameRef.current);
  }, [tab]);

  const handleDialogKeyDown = event => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll(focusableSelector) || [])]
      .filter(element => element instanceof HTMLElement && element.offsetParent !== null);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadMembers().catch(error => { setMessageKind('error'); setMessage(error.message); });
      api.get('/api/shared-boards').then(data => setSharedBoards(data.boards || [])).catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [boardId, loadMembers]);

  const invite = async event => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const result = await api.post(`/api/boards/${encodeURIComponent(boardId)}/members`, { email, role: inviteRole });
      setEmail('');
      setInviteLink(`${window.location.origin}/${encodeURIComponent(result.sharedBoardId)}?p=${encodeURIComponent(result.inviteToken)}`);
      setMessageKind('status');
      setMessage(`${inviteRole === 'editor' ? 'Editor' : 'Viewer'} invite created. Share the link with the recipient.`);
      await loadMembers();
    } catch (error) {
      setMessageKind('error');
      setMessage(error.message || 'Invite creation failed.');
    } finally { setBusy(false); }
  };

  const changeRole = async (member, role) => {
    if (member.role === role) return;
    setBusy(true);
    setMessage('');
    try {
      await api.patch(`/api/boards/${encodeURIComponent(boardId)}/members/${encodeURIComponent(member.userId)}`, { role });
      setMessageKind('status');
      setMessage(`${member.email} is now a ${role === 'editor' ? 'editor' : 'viewer'}.`);
      await loadMembers();
    } catch (error) {
      setMessageKind('error');
      setMessage(error.message || 'Could not change member role.');
    } finally { setBusy(false); }
  };

  const revoke = async (kind, id) => {
    setBusy(true);
    setMessage('');
    try {
      await api.delete(`/api/boards/${encodeURIComponent(boardId)}/${kind}/${encodeURIComponent(id)}`);
      setMessageKind('status');
      setMessage(kind === 'invites' ? 'Invite revoked.' : 'Member removed.');
      await loadMembers();
    } catch (error) {
      setMessageKind('error');
      setMessage(error.message || 'Could not update sharing.');
    } finally { setBusy(false); }
  };

  const copyInviteLink = async () => {
    if (!inviteLink) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(inviteLink);
      setMessageKind('status');
      setMessage('Invite link copied.');
    } catch {
      setMessageKind('error');
      setMessage('Could not copy the invite link. Select and copy it from the field.');
    }
  };

  const showShare = Boolean(boardId) && tab === 'share';
  const title = boardId ? `Sharing settings for ${boardTitle || 'board'}` : 'Shared with me';
  const panelStyle = { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-primary)' };
  const headingStyle = { color: 'var(--mila-note-text)', fontSize: uiPx(21), lineHeight: 1 };
  const bodyStyle = { color: 'var(--mila-text-secondary)', fontSize: uiPx(14), lineHeight: uiPx(20) };

  return <>
    <div className="fixed inset-0 z-[60] bg-black/30" onPointerDown={onClose} aria-hidden="true" />
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} className="fixed left-1/2 top-1/2 z-[61] flex max-h-[calc(100dvh-24px)] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[6px] shadow-2xl" style={{ ...panelStyle, width: `min(${uiPx(880)}, calc(100vw - 24px))`, minHeight: showShare ? `min(${uiPx(540)}, calc(100dvh - 24px))` : `min(${uiPx(440)}, calc(100dvh - 24px))` }} onPointerDown={event => event.stopPropagation()} onKeyDown={handleDialogKeyDown}>
      <button ref={closeRef} type="button" className="absolute right-2 top-2 z-10 flex items-center justify-center rounded opacity-70 hover:bg-black/5 hover:opacity-100" style={{ width: uiPx(43), height: uiPx(37) }} onClick={onClose} aria-label="Close sharing"><X size={18} /></button>

      {showShare ? <>
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto min-[700px]:grid-cols-2 min-[700px]:overflow-hidden">
          <section aria-labelledby="add-editors-heading" className="flex min-h-0 flex-col overflow-y-auto" style={{ padding: uiPx(40) }}>
            <h2 id="add-editors-heading" style={headingStyle} className="font-semibold">Add editors</h2>
            <p className="mt-3" style={bodyStyle}>Anyone you invite can access this board with a free account.</p>
            <form onSubmit={invite} className="mt-6 space-y-2">
              <label htmlFor="sharing-invite-email" className="block font-medium" style={{ fontSize: uiPx(14) }}>Invite editors via email</label>
              <input ref={inviteEmailRef} id="sharing-invite-email" required disabled={busy} type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="Enter an email address" className="w-full rounded-[3px] border px-2.5 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#f4511c]" style={{ height: uiPx(32.5), fontSize: uiPx(12), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} />
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <select value={inviteRole} disabled={busy} onChange={event => setInviteRole(event.target.value)} aria-label="Invitation role" className="min-w-0 rounded-[3px] border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(12), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}><option value="editor">Editor</option><option value="viewer">Viewer</option></select>
                <button type="submit" disabled={busy} className="rounded-[3px] bg-[#f4511c] px-3 font-medium text-white disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(12) }}>{busy ? 'Creating…' : 'Create invite'}</button>
              </div>
            </form>

            {inviteLink && <div className="mt-4 space-y-2">
              <h3 className="font-medium" style={{ fontSize: uiPx(14) }}>Invite link</h3>
              <p style={bodyStyle}>Share this link with the recipient.</p>
              <div className="flex min-w-0 gap-1.5">
                <input readOnly value={inviteLink} aria-label="Recipient invite link" onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded-[3px] border px-2" style={{ height: uiPx(32.5), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} />
                <button type="button" onClick={copyInviteLink} className="flex shrink-0 items-center gap-1 rounded-[3px] border px-2" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }}><Copy size={13} />Copy</button>
              </div>
            </div>}

            {(members.length > 0 || pendingInvites.length > 0) && <div className="mt-6 space-y-3">
              {members.length > 0 && <><h3 className="font-medium" style={{ fontSize: uiPx(14) }}>Members</h3>
              {members.map(member => <div key={member.userId} className="flex min-w-0 items-center justify-between gap-2 rounded" style={{ minHeight: uiPx(36), padding: `0 ${uiPx(8)}`, backgroundColor: 'var(--mila-surface-raised)' }}>
                <span className="min-w-0 truncate" style={{ fontSize: uiPx(12) }}>{member.email}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <select value={member.role} onChange={event => changeRole(member, event.target.value)} disabled={busy} aria-label={`Role for ${member.email}`} className="rounded border px-1.5 disabled:opacity-50" style={{ height: uiPx(28), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}><option value="viewer">Viewer</option><option value="editor">Editor</option></select>
                  <button type="button" disabled={busy} onClick={() => revoke('members', member.userId)} aria-label={`Remove ${member.email}`} className="rounded p-1 disabled:opacity-50"><Trash2 size={14} /></button>
                </div>
              </div>)}</>}
              {pendingInvites.length > 0 && <><h3 className="pt-2 font-medium" style={{ fontSize: uiPx(14) }}>Pending invitations</h3>
              {pendingInvites.map(inviteItem => <div key={inviteItem.id} className="flex min-w-0 items-center justify-between gap-2 rounded" style={{ minHeight: uiPx(36), padding: `0 ${uiPx(8)}`, backgroundColor: 'var(--mila-surface-raised)' }}>
                <span className="min-w-0 truncate" style={{ fontSize: uiPx(11) }}>{inviteItem.email} · pending {inviteItem.role || 'viewer'}</span>
                <button type="button" disabled={busy} onClick={() => revoke('invites', inviteItem.id)} aria-label={`Revoke invitation for ${inviteItem.email}`} className="rounded p-1 disabled:opacity-50"><Trash2 size={14} /></button>
              </div>)}</>}
              <p style={{ ...bodyStyle, fontSize: uiPx(12) }}>Nested boards inherit access from their parent. Direct access can be removed while inherited access remains.</p>
            </div>}
            <BoardNotificationPreference key={boardId} boardId={boardId} />
          </section>

          <section aria-labelledby="public-link-heading" className="min-h-0 overflow-y-auto border-t min-[700px]:border-l min-[700px]:border-t-0" style={{ padding: uiPx(40), borderColor: 'var(--mila-divider)' }}>
            <h2 id="public-link-heading" style={headingStyle} className="font-semibold">Share a read-only link</h2>
            <p className="mt-3" style={bodyStyle}>Perfect for sharing with clients. Anyone with the link can view this board without signing up.</p>
            <a href={`/publish-preview/${encodeURIComponent(boardId)}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block underline" style={{ ...bodyStyle, color: 'var(--mila-text-primary)' }}>Preview the link</a>
            <PublicLinkControls key={boardId} boardId={boardId} />
          </section>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 border-t px-5" style={{ minHeight: uiPx(42), borderColor: 'var(--mila-divider)' }}>
          <div className="min-w-0" aria-live="polite">{(message || notice) && <p role={messageKind === 'error' || notice ? 'alert' : 'status'} className={messageKind === 'error' || notice ? 'text-red-600' : ''} style={{ fontSize: uiPx(12) }}>{message || notice}</p>}</div>
          <button type="button" onClick={() => setTab('shared')} className="shrink-0 opacity-70 hover:opacity-100" style={{ fontSize: uiPx(12) }}>Shared with me</button>
        </div>
      </> : <>
        <header className="flex shrink-0 items-center justify-between border-b px-8" style={{ minHeight: uiPx(56), borderColor: 'var(--mila-divider)' }}>
          <h2 id="sharing-title" className="font-semibold" style={{ fontSize: uiPx(18) }}>Shared with me</h2>
        </header>
        {(message || notice) && <p role={messageKind === 'error' || notice ? 'alert' : 'status'} className={`mx-8 mt-4 ${messageKind === 'error' || notice ? 'text-red-600' : ''}`} style={{ fontSize: uiPx(12) }}>{message || notice}</p>}
        <div ref={sharedBoardsRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          <SharedBoardList boards={sharedBoards} onOpenShared={id => { onOpenShared?.(id); onClose(); }} />
        </div>
        {boardId && <footer className="shrink-0 border-t px-8 py-3" style={{ borderColor: 'var(--mila-divider)' }}><button type="button" onClick={() => setTab('share')} className="opacity-70 hover:opacity-100" style={{ fontSize: uiPx(12) }}>Back to sharing</button></footer>}
      </>}
    </section>
  </>;
}
