import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, Trash2, Copy } from 'lucide-react';
import { api } from '../lib/api';
import { uiPx } from '../lib/uiScale';
import PublicLinkControls from './PublicLinkControls';
import BoardNotificationPreference from './BoardNotificationPreference';
import { boardAccessEntryPath, boardEditorLinkPath, boardInvitationSendEmailPath, boardMemberPath, boardMembersPath, sharedBoardsPath } from '../../shared/api/routes';
import { ICON_SIZE } from '../lib/uiScale';

const focusableSelector = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function SharedBoardList({ boards, onOpenShared, openingSharedBoardId }: any) {
  return <div className="min-h-0 flex-1 overflow-y-auto" style={{ padding: uiPx(32) }}>
    {!boards.length && <p className="text-sm" style={{ color: 'var(--mila-text-secondary)' }}>No shared boards yet.</p>}
    <div className="space-y-2">
      {boards.map((board: any, index: any) => {
        const id = typeof board.id === 'string' ? board.id : typeof board.boardId === 'string' ? board.boardId : '';
        const validId = /^[a-zA-Z0-9_-]{1,128}$/.test(id);
        return validId
          ? <button key={id} type="button" disabled={Boolean(openingSharedBoardId)} aria-busy={openingSharedBoardId === id} className="block w-full rounded text-left hover:opacity-80 disabled:opacity-60" style={{ padding: uiPx(14), backgroundColor: 'var(--mila-surface-raised)' }} onClick={() => onOpenShared(id)}>
            <span className="block font-medium">{openingSharedBoardId === id ? 'Opening…' : board.title || 'Shared board'}</span>
            <span className="mt-1 block text-xs" style={{ color: 'var(--mila-text-secondary)' }}>by {board.ownerEmail || board.owner || 'another member'}</span>
          </button>
          : <p key={`invalid-${index}`} className="rounded text-sm" style={{ padding: uiPx(14), color: 'var(--mila-text-secondary)' }}>This shared board cannot be opened because its ID is invalid.</p>;
      })}
    </div>
  </div>;
}

export default function SharingModal({ boardId, boardTitle, onClose, onOpenShared, onUnauthorized, initialTab, notice }: any) {
  const [email, setEmail] = useState('');
  const [members, setMembers] = useState([]);
  const [inheritedMembers, setInheritedMembers] = useState([]);
  const [pendingInvites, setPendingInvites] = useState([]);
  const [memberRosterLoadedForBoardId, setMemberRosterLoadedForBoardId] = useState('');
  const [sharedBoards, setSharedBoards] = useState([]);
  const [openingSharedBoardId, setOpeningSharedBoardId] = useState('');
  const [tab, setTab] = useState(initialTab || (boardId ? 'share' : 'shared'));
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('status');
  const [busyState, setBusyState] = useState<any>(null);
  const [inviteRole, setInviteRole] = useState('editor');
  const [inviteLink, setInviteLink] = useState('');
  const [recipientInvite, setRecipientInvite] = useState<any>(null);
  const [sendingInviteEmail, setSendingInviteEmail] = useState(false);
  const [editorLinkEnabled, setEditorLinkEnabled] = useState(false);
  const [editorLinkToken, setEditorLinkToken] = useState('');
  const [editorLinkBoardId, setEditorLinkBoardId] = useState('');
  const [editorLinkLoadedForBoardId, setEditorLinkLoadedForBoardId] = useState('');
  const [editorLinkLoadFailedForBoardId, setEditorLinkLoadFailedForBoardId] = useState('');
  const [editorLinkLoadAttempt, setEditorLinkLoadAttempt] = useState(0);
  const [editorLinkBusy, setEditorLinkBusy] = useState(false);
  const dialogRef = useRef<any>(null);
  const closeRef = useRef(null);
  const inviteEmailRef = useRef<any>(null);
  const sharedBoardsRef = useRef<any>(null);
  const priorFocusRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const tabFocusFrameRef = useRef(0);
  const editorLinkScopeRef = useRef(0);
  const recipientInviteScopeRef = useRef(0);
  const recipientInviteGenerationRef = useRef(0);
  const sendingInviteEmailRef = useRef(new Set<any>());
  const openingSharedBoardRef = useRef(false);
  const memberRosterScopeRef = useRef(0);
  const memberRosterRequestRef = useRef(0);
  const memberRosterBoardIdRef = useRef(boardId);
  const memberRosterLoadedForBoardIdRef = useRef('');
  const memberRosterAccessLostRef = useRef(false);
  const busy = busyState?.boardId === boardId && busyState.active;
  const setBusy = (active: any) => setBusyState({
    boardId: memberRosterBoardIdRef.current,
    active
  });

  useLayoutEffect(() => {
    memberRosterBoardIdRef.current = boardId;
    memberRosterScopeRef.current += 1;
    memberRosterAccessLostRef.current = false;
    memberRosterLoadedForBoardIdRef.current = '';
    return () => { memberRosterScopeRef.current += 1; };
  }, [boardId]);

  const rosterScopeIsCurrent = useCallback((scope: any, requestedBoardId: any) => (
    scope === memberRosterScopeRef.current && memberRosterBoardIdRef.current === requestedBoardId
  ), []);

  const loadMembers = useCallback(async () => {
    if (!boardId || memberRosterBoardIdRef.current !== boardId) return;
    const scope = memberRosterScopeRef.current;
    const request = ++memberRosterRequestRef.current;
    const requestedBoardId = boardId;
    try {
      const data = await api.get(boardMembersPath(requestedBoardId));
      if (scope !== memberRosterScopeRef.current || request !== memberRosterRequestRef.current
          || memberRosterBoardIdRef.current !== requestedBoardId) return data;
      setMembers(data.members || []);
      setPendingInvites(data.pendingInvites || []);
      setInheritedMembers(data.inheritedMembers || []);
      memberRosterLoadedForBoardIdRef.current = requestedBoardId;
      setMemberRosterLoadedForBoardId(requestedBoardId);
      return data;
    } catch (error: any) {
      if (scope === memberRosterScopeRef.current && request === memberRosterRequestRef.current
          && memberRosterBoardIdRef.current === requestedBoardId
          && (error.status === 401 || error.status === 403)) {
        if (error.status === 401) onUnauthorized?.();
        memberRosterAccessLostRef.current = true;
        setMembers([]);
        setPendingInvites([]);
        setInheritedMembers([]);
        memberRosterLoadedForBoardIdRef.current = '';
        setMemberRosterLoadedForBoardId('');
        setMessageKind('error');
        setMessage(error.message || 'You no longer have permission to view this roster.');
      }
      throw error;
    }
  }, [boardId, onUnauthorized]);

  useEffect(() => {
    mountedRef.current = true;
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      mountedRef.current = false;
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

  const handleDialogKeyDown = (event: any) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!openingSharedBoardRef.current) onClose();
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
    const scope = memberRosterScopeRef.current;
    const requestedBoardId = boardId;
    const isCurrent = () => rosterScopeIsCurrent(scope, requestedBoardId);
    const timer = window.setTimeout(() => {
      loadMembers().catch(error => {
        if (isCurrent()) { setMessageKind('error'); setMessage(error.message); }
      });
      api.get(sharedBoardsPath).then(data => {
        if (isCurrent()) setSharedBoards(data.boards || []);
      }).catch(error => {
        if (isCurrent() && error.status === 401) onUnauthorized?.();
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [boardId, loadMembers, onUnauthorized, rosterScopeIsCurrent]);

  useEffect(() => {
    if (!boardId || tab !== 'share') return undefined;
    let active = true;
    let inFlight = false;
    const refresh = () => {
      if (!active || inFlight || memberRosterAccessLostRef.current || document.visibilityState !== 'visible') return;
      inFlight = true;
      loadMembers().catch(() => {
        // Keep the last roster on background errors. The next interval or visibility event retries.
      }).finally(() => { inFlight = false; });
    };
    const interval = window.setInterval(refresh, 5000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [boardId, loadMembers, tab]);

  useEffect(() => {
    const scope = ++recipientInviteScopeRef.current;
    return () => {
      if (recipientInviteScopeRef.current === scope) recipientInviteScopeRef.current += 1;
    };
  }, [boardId]);

  useEffect(() => {
    const scope = ++editorLinkScopeRef.current;
    if (!boardId) return () => { if (editorLinkScopeRef.current === scope) editorLinkScopeRef.current += 1; };
    api.get(boardEditorLinkPath(boardId)).then(data => {
      if (editorLinkScopeRef.current !== scope) return;
      setEditorLinkEnabled(Boolean(data.enabled));
      setEditorLinkToken(typeof data.token === 'string' ? data.token : '');
      setEditorLinkBoardId(typeof data.boardId === 'string' ? data.boardId : boardId);
      setEditorLinkLoadedForBoardId(boardId);
    }).catch(error => {
      if (editorLinkScopeRef.current !== scope) return;
      if (error.status === 401) onUnauthorized?.();
      setEditorLinkLoadFailedForBoardId(boardId);
      setMessageKind('error');
      setMessage(error.message || 'Could not load the editor link.');
    });
    return () => { if (editorLinkScopeRef.current === scope) editorLinkScopeRef.current += 1; };
  }, [boardId, editorLinkLoadAttempt, onUnauthorized]);

  const editorLinkSettingsReady = Boolean(boardId) && editorLinkLoadedForBoardId === boardId;
  const editorLinkLoadFailed = Boolean(boardId) && editorLinkLoadFailedForBoardId === boardId;

  const setEditorLink = async (enabled: any) => {
    if (editorLinkBusy || !editorLinkSettingsReady || editorLinkLoadFailed || !boardId) return;
    const scope = editorLinkScopeRef.current;
    setEditorLinkBusy(true);
    setMessage('');
    try {
      if (enabled) {
        const data = await api.put(boardEditorLinkPath(boardId), { enabled: true });
        if (editorLinkScopeRef.current !== scope) return;
        setEditorLinkEnabled(Boolean(data.enabled));
        setEditorLinkToken(typeof data.token === 'string' ? data.token : '');
        setEditorLinkBoardId(typeof data.boardId === 'string' ? data.boardId : boardId);
      } else {
        const data = await api.delete(boardEditorLinkPath(boardId));
        if (editorLinkScopeRef.current !== scope) return;
        setEditorLinkEnabled(false);
        setEditorLinkToken('');
        setEditorLinkBoardId(typeof data.boardId === 'string' ? data.boardId : boardId);
      }
      if (editorLinkScopeRef.current !== scope) return;
      setMessageKind('status');
      setMessage(enabled ? 'Editor link enabled.' : 'Editor link disabled.');
    } catch (error: any) {
      if (editorLinkScopeRef.current !== scope) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update the editor link.');
    } finally { if (editorLinkScopeRef.current === scope) setEditorLinkBusy(false); }
  };

  const editorLink = editorLinkSettingsReady && editorLinkEnabled && editorLinkToken
    ? `${window.location.origin}/${encodeURIComponent(editorLinkBoardId || boardId)}?p=${encodeURIComponent(editorLinkToken)}`
    : '';

  const copyEditorLink = async () => {
    if (!editorLink) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(editorLink);
      setMessageKind('status');
      setMessage('Editor link copied.');
    } catch {
      setMessageKind('error');
      setMessage('Could not copy the editor link. Select and copy it from the field.');
    }
  };

  const invite = async (event: any) => {
    event.preventDefault();
    const scope = recipientInviteScopeRef.current;
    const inviteBoardId = boardId;
    setBusy(true);
    setMessage('');
    try {
      const result = await api.post(boardMembersPath(inviteBoardId), { email, role: inviteRole });
      if (scope !== recipientInviteScopeRef.current || inviteBoardId !== boardId) return;
      if (!result.inviteId || typeof result.inviteToken !== 'string' || typeof result.sharedBoardId !== 'string') {
        throw new Error('Invite was created, but its link could not be prepared.');
      }
      setEmail('');
      setInviteLink(`${window.location.origin}/${encodeURIComponent(result.sharedBoardId)}?p=${encodeURIComponent(result.inviteToken)}`);
      const generation = ++recipientInviteGenerationRef.current;
      setRecipientInvite({ inviteId: result.inviteId, inviteToken: result.inviteToken, email, boardId: inviteBoardId, scope, generation });
      setSendingInviteEmail(false);
      setMessageKind('status');
      setMessage(`${inviteRole === 'editor' ? 'Editor' : 'Viewer'} invite created. Share the link with the recipient.`);
      await loadMembers();
    } catch (error: any) {
      if (scope !== recipientInviteScopeRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Invite creation failed.');
    } finally { if (scope === recipientInviteScopeRef.current) setBusy(false); }
  };

  const sendInviteEmail = async () => {
    const current: any = recipientInvite;
    if (!current || current.boardId !== boardId || current.scope !== recipientInviteScopeRef.current || sendingInviteEmailRef.current.has(current.inviteId)) return;
    sendingInviteEmailRef.current.add(current.inviteId);
    setSendingInviteEmail(true);
    setMessage('');
    try {
      await api.post(boardInvitationSendEmailPath(current.boardId, current.inviteId), { token: current.inviteToken });
      if (current.scope !== recipientInviteScopeRef.current || current.generation !== recipientInviteGenerationRef.current) return;
      setMessageKind('status');
      setMessage(`Email request accepted for ${current.email}. This confirms server acceptance, not delivery to the recipient's inbox. The invite link remains available below.`);
    } catch (error: any) {
      if (current.scope !== recipientInviteScopeRef.current || current.generation !== recipientInviteGenerationRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(`${error.message || 'Could not send the invite email.'} Check the invitation status before sharing the link below.`);
    } finally {
      sendingInviteEmailRef.current.delete(current.inviteId);
      if (current.scope === recipientInviteScopeRef.current && current.generation === recipientInviteGenerationRef.current) {
        setSendingInviteEmail(false);
      }
    }
  };

  const changeRole = async (member: any, role: any) => {
    if (member.role === role || memberRosterLoadedForBoardIdRef.current !== boardId) return;
    const requestedBoardId = boardId;
    const scope = memberRosterScopeRef.current;
    const isCurrent = () => rosterScopeIsCurrent(scope, requestedBoardId);
    setBusy(true);
    setMessage('');
    try {
      const result = await api.patch(boardMemberPath(requestedBoardId, member.userId), { role });
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      setMessageKind('status');
      const directLabel = result.directRole === 'editor' ? 'Editor' : 'Viewer';
      const effectiveLabel = result.effectiveRole === 'editor' ? 'Editor' : 'Viewer';
      setMessage(result.effectiveRole && result.effectiveRole !== result.directRole
        ? `${member.email}: direct role is ${directLabel}, but effective access is ${effectiveLabel} through a parent board.`
        : `${member.email} now has ${effectiveLabel} access.`);
      await loadMembers();
    } catch (error: any) {
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not change member role.');
      if (error.status === 403) loadMembers().catch(() => {});
    } finally { if (isCurrent()) setBusy(false); }
  };

  const revoke = async (kind: any, id: any) => {
    if (memberRosterLoadedForBoardIdRef.current !== boardId) return;
    const requestedBoardId = boardId;
    const scope = memberRosterScopeRef.current;
    const isCurrent = () => rosterScopeIsCurrent(scope, requestedBoardId);
    setBusy(true);
    setMessage('');
    try {
      const result = await api.delete(boardAccessEntryPath(requestedBoardId, kind, id));
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      setMessageKind('status');
      if (kind === 'invites') setMessage('Invite revoked.');
      else if (result.removed && result.effectiveRole) {
        const effectiveLabel = result.effectiveRole === 'editor' ? 'Editor' : 'Viewer';
        setMessage(`Direct access removed. This member still has ${effectiveLabel} access through a parent board.`);
      } else if (result.removed) setMessage('Member removed. This member no longer has access to this board.');
      else setMessage('This member has no direct access to this board.');
      await loadMembers();
    } catch (error: any) {
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update sharing.');
      if (error.status === 403) loadMembers().catch(() => {});
    } finally { if (isCurrent()) setBusy(false); }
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

  const openSharedBoard = async (id: any) => {
    if (openingSharedBoardRef.current || !onOpenShared) return;
    openingSharedBoardRef.current = true;
    setOpeningSharedBoardId(id);
    setMessage('');
    let opened = false;
    try {
      const committed = await onOpenShared(id);
      if (!mountedRef.current) return;
      if (committed === true) {
        opened = true;
        onClose();
        return;
      }
      setMessageKind('error');
      setMessage('Could not open this shared board. Finish the current edit and try again.');
    } catch (error: any) {
      if (!mountedRef.current) return;
      setMessageKind('error');
      setMessage(error.message || 'Could not open this shared board.');
    } finally {
      openingSharedBoardRef.current = false;
      if (!opened && mountedRef.current) setOpeningSharedBoardId('');
    }
  };

  const showShare = Boolean(boardId) && tab === 'share';
  const title = boardId ? `Sharing settings for ${boardTitle || 'board'}` : 'Shared with me';
  const panelStyle = { backgroundColor: 'var(--mila-surface)', color: 'var(--mila-topbar-crumb)' };
  const headingStyle = { color: 'var(--mila-note-text)', fontSize: uiPx(21), lineHeight: 1 };
  const bodyStyle = { color: 'var(--mila-text-muted-ink)', fontSize: uiPx(14), lineHeight: uiPx(20) };

  return <>
    <div className="fixed inset-0 z-modal bg-black/70" onPointerDown={openingSharedBoardId ? undefined : onClose} aria-hidden="true" />
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} className="fixed left-1/2 top-1/2 z-modal-top flex max-h-[calc(100dvh-24px)] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-ui-xl shadow-2xl" style={{ ...panelStyle, width: `min(${uiPx(880)}, calc(100vw - 24px))`, minHeight: showShare ? `min(${uiPx(540)}, calc(100dvh - 24px))` : `min(${uiPx(440)}, calc(100dvh - 24px))` }} onPointerDown={event => event.stopPropagation()} onKeyDown={handleDialogKeyDown}>
      <button ref={closeRef} type="button" disabled={Boolean(openingSharedBoardId)} className="absolute right-0 top-0 z-raised flex items-center justify-center rounded opacity-70 hover:bg-black/5 hover:opacity-100 disabled:opacity-40" style={{ width: uiPx(51), height: uiPx(41) }} onClick={onClose} aria-label="Close sharing"><X size={ICON_SIZE.lg} /></button>

      {showShare ? <>
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto min-[700px]:grid-cols-2 min-[700px]:overflow-hidden">
          <section aria-labelledby="invite-people-heading" className="flex min-h-0 flex-col overflow-y-auto" style={{ padding: `${uiPx(34)} ${uiPx(40)} ${uiPx(40)}` }}>
            <h2 id="invite-people-heading" style={headingStyle} className="font-semibold">Invite people</h2>
            <p style={{ ...bodyStyle, marginTop: uiPx(15) }}>Anyone you invite can access this board with a free account.</p>
            <form onSubmit={invite} className="mt-6 space-y-2">
              <label htmlFor="sharing-invite-email" className="block font-semibold" style={{ fontSize: uiPx(14) }}>Invite via email</label>
              <input ref={inviteEmailRef} id="sharing-invite-email" required disabled={busy} type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="Enter an email address" className="w-full rounded-ui-sm border px-2.5 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent" style={{ height: uiPx(32.5), fontSize: uiPx(12), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} />
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <select value={inviteRole} disabled={busy} onChange={event => setInviteRole(event.target.value)} aria-label="Invitation role" className="min-w-0 rounded-ui-sm border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(12), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}><option value="editor">Editor</option><option value="viewer">Viewer</option></select>
                <button type="submit" disabled={busy} className="rounded-ui-sm bg-accent px-3 font-semibold text-white disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(12) }}>{busy ? 'Creating…' : 'Create invite'}</button>
              </div>
            </form>

            <div className="mt-6 space-y-2">
              <h3 className="font-medium" style={{ fontSize: uiPx(14) }}>Invite editors with a link</h3>
              <p style={bodyStyle}>Anyone with this link can join as an editor. Disabling the link stops new joins. Existing members keep access until you remove them.</p>
              <label className="flex items-center gap-2" style={{ fontSize: uiPx(12) }}>
                <input type="checkbox" checked={editorLinkSettingsReady && editorLinkEnabled} disabled={editorLinkBusy || !editorLinkSettingsReady || editorLinkLoadFailed} onChange={event => setEditorLink(event.target.checked)} />
                <span>{editorLinkLoadFailed ? 'Unavailable' : !editorLinkSettingsReady ? 'Loading…' : editorLinkEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
              {editorLinkLoadFailed && <button type="button" className="text-xs underline" onClick={() => { setEditorLinkLoadFailedForBoardId(''); setEditorLinkLoadAttempt(value => value + 1); }}>Retry loading the editor link</button>}
              <div className="flex min-w-0 gap-1.5">
                <input readOnly disabled={!editorLink} value={editorLink || ''} aria-label="Editor invite link" onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded-ui-sm border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} />
                <button type="button" disabled={!editorLink || editorLinkBusy} onClick={copyEditorLink} className="flex shrink-0 items-center gap-1 rounded-ui-sm border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }}><Copy size={ICON_SIZE.sm} />Copy</button>
              </div>
            </div>

            {inviteLink && <div className="mt-4 space-y-2">
              <h3 className="font-medium" style={{ fontSize: uiPx(14) }}>Invite link</h3>
              <p style={bodyStyle}>Share this link with the recipient.</p>
              <div className="flex min-w-0 gap-1.5">
                <input readOnly value={inviteLink} aria-label="Recipient invite link" onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded-ui-sm border px-2" style={{ height: uiPx(32.5), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }} />
                <button type="button" onClick={copyInviteLink} className="flex shrink-0 items-center gap-1 rounded-ui-sm border px-2" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }}><Copy size={ICON_SIZE.sm} />Copy</button>
              </div>
              {recipientInvite && recipientInvite.boardId === boardId && <button type="button" disabled={sendingInviteEmail} onClick={sendInviteEmail} className="rounded-ui-sm border px-2 disabled:opacity-50" style={{ height: uiPx(32.5), fontSize: uiPx(11), borderColor: 'var(--mila-edge)' }}>{sendingInviteEmail ? 'Sending…' : 'Send email'}</button>}
            </div>}

            {memberRosterLoadedForBoardId === boardId && (members.length > 0 || pendingInvites.length > 0 || inheritedMembers.length > 0) && <div className="mt-6 space-y-3">
              {members.length > 0 && <><h3 className="font-medium" style={{ fontSize: uiPx(14) }}>Members</h3>
              {members.map((member: any) => <div key={member.userId} className="flex min-w-0 items-center justify-between gap-2 rounded" style={{ minHeight: uiPx(36), padding: `0 ${uiPx(8)}`, backgroundColor: 'var(--mila-surface-raised)' }}>
                <span className="min-w-0 truncate" style={{ fontSize: uiPx(12) }}>{member.email}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <select value={member.role} onChange={event => changeRole(member, event.target.value)} disabled={busy} aria-label={`Direct role for ${member.email}`} className="rounded border px-1.5 disabled:opacity-50" style={{ height: uiPx(28), fontSize: uiPx(11), backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}><option value="viewer">Direct: Viewer</option><option value="editor">Direct: Editor</option></select>
                  <span title="Effective access includes grants inherited from parent boards." style={{ fontSize: uiPx(10), whiteSpace: 'nowrap' }}>Effective: {member.effectiveRole === 'editor' ? 'Editor' : 'Viewer'}</span>
                  <button type="button" disabled={busy} onClick={() => revoke('members', member.userId)} aria-label={`Remove ${member.email}`} className="rounded p-1 disabled:opacity-50"><Trash2 size={ICON_SIZE.sm} /></button>
                </div>
              </div>)}</>}
              {pendingInvites.length > 0 && <><h3 className="pt-2 font-medium" style={{ fontSize: uiPx(14) }}>Pending invitations</h3>
              {pendingInvites.map((inviteItem: any) => <div key={inviteItem.id} className="flex min-w-0 items-center justify-between gap-2 rounded" style={{ minHeight: uiPx(36), padding: `0 ${uiPx(8)}`, backgroundColor: 'var(--mila-surface-raised)' }}>
                <span className="min-w-0 truncate" style={{ fontSize: uiPx(11) }}>{inviteItem.email} · pending {inviteItem.role || 'viewer'}</span>
                <button type="button" disabled={busy} onClick={() => revoke('invites', inviteItem.id)} aria-label={`Revoke invitation for ${inviteItem.email}`} className="rounded p-1 disabled:opacity-50"><Trash2 size={ICON_SIZE.sm} /></button>
              </div>)}</>}
              {inheritedMembers.length > 0 && <><h3 className="pt-2 font-medium" style={{ fontSize: uiPx(14) }}>Inherited access</h3>
              <p style={{ ...bodyStyle, fontSize: uiPx(12) }}>These people have access through a parent board. Their access is managed on the source board.</p>
              {inheritedMembers.map((member: any) => <div key={member.userId} className="flex min-w-0 items-center justify-between gap-2 rounded" style={{ minHeight: uiPx(40), padding: `${uiPx(5)} ${uiPx(8)}`, backgroundColor: 'var(--mila-surface-raised)' }}>
                <div className="min-w-0">
                  <div className="truncate" style={{ fontSize: uiPx(12) }}>{`${member.firstName} ${member.lastName}`.trim() || member.email}</div>
                  <div className="truncate" style={{ fontSize: uiPx(10), color: 'var(--mila-text-secondary)' }}>{member.email}</div>
                  <div className="truncate" style={{ fontSize: uiPx(10), color: 'var(--mila-text-secondary)' }}>From {member.inheritedFrom.map((source: any) => `${source.title} (${source.role})`).join(', ')}</div>
                </div>
                <span className="shrink-0" style={{ fontSize: uiPx(10), whiteSpace: 'nowrap' }}>Effective: {member.effectiveRole === 'editor' ? 'Editor' : 'Viewer'}</span>
              </div>)}</>}
            </div>}
            {boardId && <p className="mt-3" style={{ ...bodyStyle, fontSize: uiPx(12) }}>Direct members may also have access through a parent board. Their effective role includes all active grants on this board and its parents.</p>}
            <BoardNotificationPreference key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />
          </section>

          <section aria-labelledby="public-link-heading" className="min-h-0 overflow-y-auto border-t min-[700px]:border-l min-[700px]:border-t-0" style={{ padding: `${uiPx(34)} ${uiPx(40)} ${uiPx(40)}`, borderColor: 'var(--mila-divider)' }}>
            <h2 id="public-link-heading" style={headingStyle} className="font-semibold">Share a read-only link</h2>
            <p style={{ ...bodyStyle, marginTop: uiPx(15) }}>Perfect for sharing with clients. Anyone with the link can view this board without signing up.</p>
            <a href={`/publish-preview/${encodeURIComponent(boardId)}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block underline" style={{ ...bodyStyle, color: 'var(--mila-text-primary)' }}>Preview the link</a>
            <PublicLinkControls key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />
          </section>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 border-t px-5" style={{ minHeight: uiPx(42), borderColor: 'var(--mila-divider)' }}>
          <div className="min-w-0" aria-live="polite">{(message || notice) && <p role={messageKind === 'error' || notice ? 'alert' : 'status'} className={messageKind === 'error' || notice ? 'text-danger-text' : ''} style={{ fontSize: uiPx(12) }}>{message || notice}</p>}</div>
          <button type="button" onClick={() => setTab('shared')} className="shrink-0 opacity-70 hover:opacity-100" style={{ fontSize: uiPx(12) }}>Shared with me</button>
        </div>
      </> : <>
        <header className="flex shrink-0 items-center justify-between border-b px-8" style={{ minHeight: uiPx(56), borderColor: 'var(--mila-divider)' }}>
          <h2 id="sharing-title" className="font-semibold" style={{ fontSize: uiPx(18) }}>Shared with me</h2>
        </header>
        {(message || notice) && <p role={messageKind === 'error' || notice ? 'alert' : 'status'} className={`mx-8 mt-4 ${messageKind === 'error' || notice ? 'text-danger-text' : ''}`} style={{ fontSize: uiPx(12) }}>{message || notice}</p>}
        <div ref={sharedBoardsRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          <SharedBoardList boards={sharedBoards} onOpenShared={openSharedBoard} openingSharedBoardId={openingSharedBoardId} />
        </div>
        {boardId && <footer className="shrink-0 border-t px-8 py-3" style={{ borderColor: 'var(--mila-divider)' }}><button type="button" onClick={() => setTab('share')} className="opacity-70 hover:opacity-100" style={{ fontSize: uiPx(12) }}>Back to sharing</button></footer>}
      </>}
    </section>
  </>;
}
