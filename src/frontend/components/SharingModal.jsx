import { useCallback, useEffect, useState } from 'react';
import { X, UserPlus, Trash2, Users } from 'lucide-react';
import { api } from '../lib/api.js';

export default function SharingModal({ boardId, boardTitle, onClose, onOpenShared, initialTab, notice }) {
  const [email, setEmail] = useState('');
  const [members, setMembers] = useState([]);
  const [pendingInvites, setPendingInvites] = useState([]);
  const [sharedBoards, setSharedBoards] = useState([]);
  const [tab, setTab] = useState(initialTab || (boardId ? 'share' : 'shared'));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [inviteLink, setInviteLink] = useState('');

  const loadMembers = useCallback(async () => {
    if (!boardId) return;
    const data = await api.get(`/api/boards/${encodeURIComponent(boardId)}/members`);
    setMembers(data.members || []); setPendingInvites(data.pendingInvites || []);
  }, [boardId]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadMembers().catch((error) => setMessage(error.message));
      api.get('/api/shared-boards').then((data) => setSharedBoards(data.boards || [])).catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [boardId, loadMembers]);

  const invite = async (event) => {
    event.preventDefault(); setBusy(true); setMessage('');
    try { const result = await api.post(`/api/boards/${encodeURIComponent(boardId)}/members`, { email }); setEmail(''); setInviteLink(`${window.location.origin}/${encodeURIComponent(result.sharedBoardId)}?p=${encodeURIComponent(result.inviteToken)}`); setMessage('Invitation created. Share this link with the recipient. They must sign in with the invited account.'); await loadMembers(); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };
  const revoke = async (kind, id) => {
    setBusy(true); setMessage('');
    try { await api.delete(`/api/boards/${encodeURIComponent(boardId)}/${kind}/${encodeURIComponent(id)}`); await loadMembers(); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  return <>
    <div className="fixed inset-0 z-[60] bg-black/30" onPointerDown={onClose} />
    <section role="dialog" aria-modal="true" aria-labelledby="sharing-title" className="fixed left-1/2 top-1/2 z-[61] w-[min(540px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg p-6 shadow-2xl" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-primary)' }} onPointerDown={(e) => e.stopPropagation()}>
      <button className="absolute right-4 top-4" onClick={onClose} aria-label="Close"><X size={18} /></button>
      <h2 id="sharing-title" className="text-xl font-semibold">{boardId ? `Share ${boardTitle || 'board'}` : 'Shared with me'}</h2>
      <div className="mt-4 flex gap-2 border-b pb-2" style={{ borderColor: 'var(--mila-divider)' }}>
        {boardId && <button className={`rounded px-3 py-1 text-sm ${tab === 'share' ? 'bg-orange-500 text-white' : ''}`} onClick={() => setTab('share')}>People</button>}
        <button className={`rounded px-3 py-1 text-sm ${tab === 'shared' ? 'bg-orange-500 text-white' : ''}`} onClick={() => setTab('shared')}><Users size={14} className="mr-1 inline" />Shared with me</button>
      </div>
      {tab === 'share' && boardId ? <>
        <form onSubmit={invite} className="mt-5 flex gap-2"><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="person@example.com" className="min-w-0 flex-1 rounded border px-3 py-2" style={{ backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} /><button disabled={busy} className="rounded bg-orange-500 px-3 py-2 text-white disabled:opacity-50"><UserPlus size={16} className="mr-1 inline" />Invite viewer</button></form>
        <div className="mt-5 space-y-2">{members.map((member) => <div key={member.userId} className="flex items-center justify-between rounded px-3 py-2" style={{ backgroundColor: 'var(--mila-surface-raised)' }}><span>{member.email} <small className="opacity-60">({member.role})</small></span><button onClick={() => revoke('members', member.userId)} aria-label={`Revoke ${member.email}`}><Trash2 size={16} /></button></div>)}{pendingInvites.map((inviteItem) => <div key={inviteItem.id} className="flex items-center justify-between rounded px-3 py-2 text-sm opacity-75" style={{ backgroundColor: 'var(--mila-surface-raised)' }}><span>{inviteItem.email} · pending</span><button onClick={() => revoke('invites', inviteItem.id)} aria-label={`Revoke invitation for ${inviteItem.email}`}><Trash2 size={16} /></button></div>)}</div>
      </> : <div className="mt-5 space-y-2">{sharedBoards.length === 0 && <p className="text-sm opacity-70">No shared boards yet.</p>}{sharedBoards.map((board) => <button key={board.id || board.boardId} className="block w-full rounded px-3 py-3 text-left hover:opacity-80" style={{ backgroundColor: 'var(--mila-surface-raised)' }} onClick={() => { onOpenShared(board.id || board.boardId); onClose(); }}>{board.title || 'Shared board'}<span className="ml-2 text-xs opacity-60">by {board.ownerEmail || board.owner || 'another member'}</span></button>)}</div>}
      {(message || notice) && <p className="mt-4 text-sm" role="status">{message || notice}</p>}
      {inviteLink && <div className="mt-2 flex gap-2"><input readOnly value={inviteLink} className="min-w-0 flex-1 rounded border px-2 py-1 text-xs" aria-label="Invitation link" /><button className="rounded border px-2 py-1 text-xs" onClick={() => navigator.clipboard?.writeText(inviteLink)}>Copy link</button></div>}
    </section>
  </>;
}
