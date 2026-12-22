import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { X, ChevronDown } from 'lucide-react';
import { api } from '../lib/api';
import { ICON_SIZE, uiPx } from '../lib/uiScale';
import PublicLinkControls from './PublicLinkControls';
import BoardNotificationPreference from './BoardNotificationPreference';
import ShareToggleSwitch, { CopyLinkButton } from './ShareToggleSwitch';
import ModalShell from './ModalShell';
import PopoverShell from './PopoverShell';
import { useProfilePhoto } from '../features/profile/useProfilePhoto';
import { boardAccessEntryPath, boardEditorLinkPath, boardInvitationSendEmailPath, boardMemberPath, boardMembersPath, sharedBoardsPath } from '../../shared/api/routes';
import { Avatar, Badge, Button, Input, Select } from '@the-open-board-foundation/milaboard-design/react';

import { InviteRecipientInput, InviteResultList, type CreatedInvite } from './SharingInviteRecipients';

const parseInviteRecipients = (value: string) => [...new Set(value.split(/[,;\r\n]/)
  .map(part => part.trim().toLowerCase()).filter(Boolean))];

const validInviteEmail = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  && !/[\s,;<>()[\]"\\]/u.test(email)
  && Array.from(email, char => char.charCodeAt(0)).every(unit => unit > 32 && unit !== 127);

type PendingInvite = { id: string; email: string | null; federatedHandle?: string; role: 'editor' | 'viewer' };

const AVATAR_TONES = [
  'var(--mila-tool-blue)',
  'var(--mila-tool-pink)',
  'var(--mila-tool-green)',
  'var(--mila-tool-sky)',
  'var(--mila-tool-comment)',
  'var(--mila-tool-red)'
];

function getAvatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function MemberAvatar({ name, email, photoUrl, avatarColor, avatarEmoji }: {
  name: string;
  email: string;
  photoUrl?: string | null;
  avatarColor?: string;
  avatarEmoji?: string;
}) {
  return (
    <Avatar name={name} email={email} src={photoUrl ?? null} color={avatarColor || getAvatarTone(email || name || 'member')} emoji={avatarEmoji} size="sm" className="shrink-0" />
  );
}

function SharedBoardList({ boards, onOpenShared, openingSharedBoardId }: any) {
  return <div className="min-h-0 flex-1 overflow-y-auto" style={{ padding: uiPx(32) }}>
    {!boards.length && <p className="text-sm" style={{ color: 'var(--mila-text-secondary)' }}>No shared boards yet.</p>}
    <div className="space-y-2">
      {boards.map((board: any, index: any) => {
        const id = typeof board.id === 'string' ? board.id : typeof board.boardId === 'string' ? board.boardId : '';
        const validId = /^[a-zA-Z0-9_-]{1,128}$/.test(id);
        return validId
          ? <Button key={id} type="button" variant="ghost" size="default" disabled={Boolean(openingSharedBoardId)} aria-busy={openingSharedBoardId === id} className="block w-full rounded text-left hover:opacity-80 disabled:opacity-60" style={{ padding: uiPx(14), backgroundColor: 'var(--mila-surface-raised)' }} onClick={() => onOpenShared(id)}>
            <span className="block font-medium">{openingSharedBoardId === id ? 'Opening…' : board.title || 'Shared board'}</span>
            <span className="mt-1 block text-xs" style={{ color: 'var(--mila-text-secondary)' }}>by {board.ownerEmail || board.owner || 'another member'}</span>
          </Button>
          : <p key={`invalid-${index}`} className="rounded text-sm" style={{ padding: uiPx(14), color: 'var(--mila-text-secondary)' }}>This shared board cannot be opened because its ID is invalid.</p>;
      })}
    </div>
  </div>;
}

const accessRoleLabel = (role: any) => (role === 'editor' ? 'Editor' : 'Viewer');

const revokeResultMessage = (kind: any, result: any) => {
  if (kind === 'invites') return 'Invite revoked.';
  if (result.removed && result.effectiveRole) {
    return `Direct access removed. This member still has ${accessRoleLabel(result.effectiveRole)} access through a parent board.`;
  }
  if (result.removed) return 'Member removed. This member no longer has access to this board.';
  return 'This member has no direct access to this board.';
};

const requestEditorLinkChange = async (boardId: any, enabled: any) => {
  if (enabled) {
    const data = await api.put(boardEditorLinkPath(boardId), { enabled: true });
    return {
      enabled: Boolean(data.enabled),
      token: typeof data.token === 'string' ? data.token : '',
      boardId: typeof data.boardId === 'string' ? data.boardId : boardId
    };
  }
  const data = await api.delete(boardEditorLinkPath(boardId));
  return { enabled: false, token: '', boardId: typeof data.boardId === 'string' ? data.boardId : boardId };
};

function OwnerRow({ ownerUser, photoUrl }: any) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <MemberAvatar
          name={ownerUser?.name || ''}
          email={ownerUser?.email || ''}
          photoUrl={photoUrl}
          avatarColor={ownerUser?.avatarColor}
          avatarEmoji={ownerUser?.avatarEmoji}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
              {ownerUser?.name || ownerUser?.email}
            </span>
            <Badge variant="default" className="shrink-0 rounded-ui-xs border px-1.5 py-0.5 font-medium" style={{ fontSize: uiPx(10), lineHeight: 1.1, borderColor: 'var(--mila-edge)', color: 'var(--mila-text-muted-ink)' }}>
              Owner
            </Badge>
          </div>
          {ownerUser?.email && (
            <div className="truncate" style={{ fontSize: uiPx(11.5), color: 'var(--mila-text-muted-ink)' }}>
              {ownerUser.email}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MemberRow({ member, busy, memberMenu, onOpenMenu }: any) {
  const displayName = `${member.firstName || ''} ${member.lastName || ''}`.trim() || member.federatedHandle || member.email;
  const shortName = member.firstName?.trim() || displayName;
  const hasInheritedOverride = member.effectiveRole && member.effectiveRole !== member.role;
  const roleLabel = accessRoleLabel(member.role);
  const menuKey = `member:${member.userId}`;
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <MemberAvatar name={displayName} email={member.federatedHandle || member.email} />
        <div className="min-w-0">
          <div className="truncate font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
            {displayName}
          </div>
          <div className="truncate" style={{ fontSize: uiPx(11.5), color: 'var(--mila-text-muted-ink)' }}>
            {member.accountType !== 'federated' && member.federatedHandle && member.email + ' · '}
            {member.federatedHandle || member.email}
            {hasInheritedOverride ? ` · Effective: ${accessRoleLabel(member.effectiveRole)}` : ''}
          </div>
        </div>
      </div>
      <Button type="button" variant="ghost" size="small"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={memberMenu?.key === menuKey}
        aria-label={`Manage ${displayName}`}
        onClick={event => onOpenMenu(event, { key: menuKey, kind: 'member', member, displayName, shortName })}
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-ui-xs px-1.5 py-1 opacity-75 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
        style={{ fontSize: uiPx(12), color: 'var(--mila-text-muted-ink)' }}
      >
        <span>{roleLabel}</span>
        <ChevronDown size={ICON_SIZE.sm} />
      </Button>
    </div>
  );
}

function InheritedMemberRow({ member }: any) {
  const displayName = `${member.firstName || ''} ${member.lastName || ''}`.trim() || member.federatedHandle || member.email;
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <MemberAvatar name={displayName} email={member.federatedHandle || member.email} />
        <div className="min-w-0">
          <div className="truncate font-semibold" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
            {displayName}
          </div>
          <div className="truncate" style={{ fontSize: uiPx(11.5), color: 'var(--mila-text-muted-ink)' }}>
            {member.accountType !== 'federated' && member.federatedHandle && member.email + ' · '}
            {member.federatedHandle || member.email} · From {member.inheritedFrom.map((source: any) => source.title).join(', ')}
          </div>
        </div>
      </div>
      <span className="shrink-0" style={{ fontSize: uiPx(12), color: 'var(--mila-text-muted-ink)' }}>
        {accessRoleLabel(member.effectiveRole)}
      </span>
    </div>
  );
}

function PendingInviteRow({ inviteItem, busy, memberMenu, onOpenMenu }: any) {
  const menuKey = `invite:${inviteItem.id}`;
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <MemberAvatar name="" email={inviteItem.federatedHandle || inviteItem.email} />
        <div className="min-w-0">
          <div className="truncate font-medium" style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-heading)' }}>
            {inviteItem.federatedHandle || inviteItem.email}
          </div>
          <div className="truncate" style={{ fontSize: uiPx(11.5), color: 'var(--mila-text-muted-ink)' }}>
            Pending {inviteItem.role || 'viewer'} invite
          </div>
        </div>
      </div>
      <Button type="button" variant="ghost" size="small"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={memberMenu?.key === menuKey}
        aria-label={`Manage invitation for ${inviteItem.federatedHandle || inviteItem.email}`}
        onClick={event => onOpenMenu(event, { key: menuKey, kind: 'invite', inviteItem })}
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-ui-xs px-1.5 py-1 opacity-75 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
        style={{ fontSize: uiPx(12), color: 'var(--mila-text-muted-ink)' }}
      >
        <span>Pending</span>
        <ChevronDown size={ICON_SIZE.sm} />
      </Button>
    </div>
  );
}

const getSharingMessageState = (message: any, notice: any, messageKind: any) => ({
  visibleMessage: message || notice,
  isAlertMessage: Boolean(messageKind === 'error' || notice)
});

const hasRosterEntries = (members: any[], pendingInvites: any[], inheritedMembers: any[]) => (
  members.length > 0 || pendingInvites.length > 0 || inheritedMembers.length > 0
);

const buildEditorLink = (token: any, linkBoardId: any) => (token
  ? `${window.location.origin}/${encodeURIComponent(linkBoardId)}?p=${encodeURIComponent(token)}`
  : '');

const getSharingTitle = (boardId: any, boardTitle: any) => (boardId ? `Sharing settings for ${boardTitle || 'board'}` : 'Shared with me');

const hasOwnerIdentity = (ownerUser: any) => Boolean(ownerUser?.name || ownerUser?.email);

const editorLinkPlaceholder = (loadFailed: boolean, settingsReady: boolean, linkBoardId: any) => {
  if (loadFailed) return 'Unavailable';
  if (!settingsReady) return 'Loading…';
  return `${window.location.origin}/${encodeURIComponent(linkBoardId)}?p=…`;
};

export default function SharingModal({ boardId, boardTitle, ownerUser, onClose, onOpenShared, onUnauthorized, initialTab, notice, returnFocusRef }: any) {
  const editorLinkLabelId = useId();
  const ownerPhoto = useProfilePhoto(ownerUser?.userId);
  const [federated, setFederated] = useState(false);
  const ownHandle = ownerUser?.federatedHandle;
  const handleLabel = ownHandle && <p className="mt-2 break-all text-ui-sm">Your Milaboard handle
    {' '}<span className="select-all font-semibold">{ownHandle}</span></p>;
  const [email, setEmail] = useState('');
  const [editorLinkCopied, setEditorLinkCopied] = useState(false);
  const [memberMenu, setMemberMenu] = useState<any>(null);
  const [members, setMembers] = useState<Array<{ federatedHandle?: string; accountType?: string; email: string; firstName?: string; lastName?: string }>>([]);
  const [inheritedMembers, setInheritedMembers] = useState([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [memberRosterLoadedForBoardId, setMemberRosterLoadedForBoardId] = useState('');
  const [sharedBoards, setSharedBoards] = useState([]);
  const [openingSharedBoardId, setOpeningSharedBoardId] = useState('');
  const [tab, setTab] = useState(initialTab || (boardId ? 'share' : 'shared'));
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('status');
  const [busyState, setBusyState] = useState<any>(null);
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [recipientInvites, setRecipientInvites] = useState<CreatedInvite[]>([]);
  const [invitationEmailAvailable, setInvitationEmailAvailable] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteStatus, setInviteStatus] = useState('');
  const [editorLinkEnabled, setEditorLinkEnabled] = useState(false);
  const [editorLinkToken, setEditorLinkToken] = useState('');
  const [editorLinkBoardId, setEditorLinkBoardId] = useState('');
  const [editorLinkLoadedForBoardId, setEditorLinkLoadedForBoardId] = useState('');
  const [editorLinkLoadFailedForBoardId, setEditorLinkLoadFailedForBoardId] = useState('');
  const [editorLinkLoadAttempt, setEditorLinkLoadAttempt] = useState(0);
  const [editorLinkBusy, setEditorLinkBusy] = useState(false);
  const closeRef = useRef(null);
  const memberMenuTriggerRef = useRef<HTMLElement | null>(null);
  const inviteEmailRef = useRef<HTMLTextAreaElement>(null);
  const sharedBoardsRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const tabFocusFrameRef = useRef(0);
  const editorLinkScopeRef = useRef(0);
  const recipientInviteScopeRef = useRef(0);
  const inviteBatch = useRef<symbol | null>(null);
  const inviteGeneration = useRef(0);
  const sendingInviteEmailRef = useRef(new Set<string>());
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
    const requestedInviteGeneration = inviteGeneration.current;
    const requestedBoardId = boardId;
    try {
      const data = await api.get(boardMembersPath(requestedBoardId));
      if (scope !== memberRosterScopeRef.current || request !== memberRosterRequestRef.current
        || memberRosterBoardIdRef.current !== requestedBoardId) return data;
      setMembers(data.members || []);
      const pending: PendingInvite[] = Array.isArray(data.pendingInvites) ? data.pendingInvites : [];
      setPendingInvites(pending);
      if (Array.isArray(data.pendingInvites)) {
        const pendingIds = new Set(pending.map(invite => invite.id));
        setRecipientInvites(current => current.filter(invite => invite.boardId !== requestedBoardId
          || invite.generation > requestedInviteGeneration || pendingIds.has(invite.id)));
      }
      setInheritedMembers(data.inheritedMembers || []);
      setInvitationEmailAvailable(data.invitationEmailAvailable === true);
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
        setInvitationEmailAvailable(false);
        setRecipientInvites([]);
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
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(tabFocusFrameRef.current);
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

  const openMemberMenu = (event: any, payload: any) => {
    event.stopPropagation();
    memberMenuTriggerRef.current = event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    setMemberMenu((current: any) => (
      current && current.key === payload.key
        ? null
        : { ...payload, x: rect.left + rect.width / 2, y: rect.bottom + 8 }
    ));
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
      const next = await requestEditorLinkChange(boardId, enabled);
      if (editorLinkScopeRef.current !== scope) return;
      setEditorLinkEnabled(next.enabled);
      setEditorLinkToken(next.token);
      setEditorLinkBoardId(next.boardId);
      setMessageKind('status');
      setMessage(enabled ? 'Editor link enabled.' : 'Editor link disabled.');
    } catch (error: any) {
      if (editorLinkScopeRef.current !== scope) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update the editor link.');
    } finally { if (editorLinkScopeRef.current === scope) setEditorLinkBusy(false); }
  };

  const editorLink = editorLinkSettingsReady && editorLinkEnabled
    ? buildEditorLink(editorLinkToken, editorLinkBoardId || boardId)
    : '';

  const copyEditorLink = async () => {
    if (!editorLink) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available.');
      await navigator.clipboard.writeText(editorLink);
      setEditorLinkCopied(true);
      window.setTimeout(() => { if (mountedRef.current) setEditorLinkCopied(false); }, 1800);
      setMessageKind('status');
      setMessage('Editor link copied.');
    } catch {
      setMessageKind('error');
      setMessage('Could not copy the editor link. Select and copy it from the field.');
    }
  };

  const visibleInvites = recipientInvites.filter(invite => invite.boardId === boardId);
  const canSendInviteEmail = invitationEmailAvailable && memberRosterLoadedForBoardId === boardId;

  const invite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!boardId || busy || inviteBatch.current || memberRosterAccessLostRef.current) return;
    const addresses = parseInviteRecipients(email);
    const invalid = addresses.filter(address => federated ? !/^[^\s@]+@[^\s@]+$/.test(address) : !validInviteEmail(address));
    setInviteStatus('');
    if (!addresses.length || invalid.length) {
      setInviteError(federated ? 'Enter a handle such as alice@milaboard.example.com.' : invalid.length ? `Check these email addresses: ${invalid.join(', ')}.` : 'Enter an email address.');
      return;
    }

    const rosterIsCurrent = memberRosterLoadedForBoardIdRef.current === boardId;
    const direct = new Set([
      ...(rosterIsCurrent ? members.map(member => (federated ? member.federatedHandle : member.email)?.toLowerCase()) : []),
      federated ? ownHandle?.toLowerCase() : ownerUser?.email?.toLowerCase()
    ]);
    const alreadyHasAccess = addresses.filter(address => direct.has(address));
    if (alreadyHasAccess.length) {
      setInviteError(`These recipients already have direct access: ${alreadyHasAccess.join(', ')}. Use Manage in People with access to change their role.`);
      return;
    }
    const existing = new Map(visibleInvites.filter(invite => invite.federated === federated).map(invite => [invite.email, invite.role]));
    const pending = new Map((rosterIsCurrent ? pendingInvites : []).map(invite => [(federated ? invite.federatedHandle : invite.email)?.toLowerCase(), invite.role]));
    const conflicts = addresses.filter(address => {
      const currentRole = existing.get(address);
      return currentRole ? currentRole !== inviteRole : pending.has(address);
    });
    if (conflicts.length) {
      setInviteError(`Pending invitations already exist for ${conflicts.join(', ')}. Revoke the pending invitation before creating a new link.`);
      return;
    }
    const remaining = addresses.filter(address => !existing.has(address));
    if (!remaining.length) {
      setEmail('');
      setInviteError('');
      setInviteStatus('Links are already available for these recipients.');
      return;
    }

    const attempt = Symbol();
    inviteBatch.current = attempt;
    const scope = recipientInviteScopeRef.current;
    const isCurrent = () => inviteBatch.current === attempt && scope === recipientInviteScopeRef.current
      && memberRosterBoardIdRef.current === boardId && !memberRosterAccessLostRef.current;
    const failures: { email: string; error: string }[] = [];
    let created = 0;
    setBusy(true);
    setMessage('');
    setInviteError('');
    try {
      for (let index = 0; index < remaining.length && isCurrent(); index += 1) {
        const address = remaining[index];
        try {
          const result = await api.post(boardMembersPath(boardId), federated
            ? { federatedHandle: address, role: inviteRole } : { email: address, role: inviteRole });
          if (!isCurrent()) return;
          if (typeof result?.inviteId !== 'string' || typeof result?.inviteToken !== 'string'
              || typeof result?.sharedBoardId !== 'string') throw new Error('The server did not return an invitation link.');
          const link = buildEditorLink(result.inviteToken, result.sharedBoardId);
          const createdInvite: CreatedInvite = {
            federated, id: result.inviteId, token: result.inviteToken, link, email: address, boardId, role: inviteRole, generation: ++inviteGeneration.current
          };
          setRecipientInvites(current => [...current, createdInvite]);
          created += 1;
        } catch (error: any) {
          if (!isCurrent()) return;
          if (error.status === 401) onUnauthorized?.();
          failures.push({ email: address, error: error.message || 'Could not create the link.' });
          if ([401, 403, 429].includes(error.status)) {
            for (const skipped of remaining.slice(index + 1)) failures.push({ email: skipped, error: '' });
            if (error.status === 403) void loadMembers().catch(() => undefined);
            break;
          }
        }
      }
      if (!isCurrent()) return;
      setEmail(failures.map(failure => failure.email).join('\n'));
      if (created) setInviteStatus(created === 1 ? '1 invitation link created.' : `${created} invitation links created.`);
      if (failures.length) setInviteError(failures.filter(failure => failure.error)
        .map(failure => `${failure.email}: ${failure.error}`).join(' '));
      if (created) await loadMembers().catch(() => undefined);
    } finally {
      if (inviteBatch.current === attempt) {
        inviteBatch.current = null;
        if (scope === recipientInviteScopeRef.current) setBusy(false);
      }
    }
  };

  const updateInvite = (id: string, patch: Partial<CreatedInvite>) =>
    setRecipientInvites(current => current.map(invite => invite.id === id ? { ...invite, ...patch } : invite));

  const sendInviteEmail = async (invite: CreatedInvite) => {
    if (!canSendInviteEmail || invite.boardId !== boardId || invite.sent || sendingInviteEmailRef.current.has(invite.id)) return;
    const scope = recipientInviteScopeRef.current;
    const isCurrent = () => scope === recipientInviteScopeRef.current && memberRosterBoardIdRef.current === boardId
      && !memberRosterAccessLostRef.current;
    sendingInviteEmailRef.current.add(invite.id);
    updateInvite(invite.id, { sending: true, error: undefined });
    try {
      const result = await api.post(boardInvitationSendEmailPath(boardId, invite.id), { token: invite.token });
      if (!isCurrent()) return;
      if (result?.emailSubmitted !== true) throw new Error('Email submission was not confirmed.');
      updateInvite(invite.id, { sent: true });
    } catch (error: any) {
      if (!isCurrent()) return;
      if (error.status === 401) onUnauthorized?.();
      updateInvite(invite.id, { error: error.message || 'Could not send this invitation email.' });
    } finally {
      sendingInviteEmailRef.current.delete(invite.id);
      if (isCurrent()) updateInvite(invite.id, { sending: false });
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
      const directLabel = accessRoleLabel(result.directRole);
      const effectiveLabel = accessRoleLabel(result.effectiveRole);
      setMessage(result.effectiveRole && result.effectiveRole !== result.directRole
        ? `${member.federatedHandle || member.email}: direct role is ${directLabel}, but effective access is ${effectiveLabel} through a parent board.`
        : `${member.federatedHandle || member.email} now has ${effectiveLabel} access.`);
      await loadMembers();
    } catch (error: any) {
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not change member role.');
      if (error.status === 403) loadMembers().catch(() => { });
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
      setMessage(revokeResultMessage(kind, result));
      if (kind === 'invites') setRecipientInvites(current => current.filter(invite => invite.id !== id));
      await loadMembers();
    } catch (error: any) {
      if (!isCurrent() || memberRosterAccessLostRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setMessageKind('error');
      setMessage(error.message || 'Could not update sharing.');
      if (error.status === 403) loadMembers().catch(() => { });
    } finally { if (isCurrent()) setBusy(false); }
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
  const title = getSharingTitle(boardId, boardTitle);
  const headingStyle = { color: 'var(--mila-text-heading)', fontSize: uiPx(21), lineHeight: 1.25, letterSpacing: '-0.01em' };
  const bodyStyle = { color: 'var(--mila-text-muted-ink)', fontSize: uiPx(13.5), lineHeight: uiPx(20) };
  const hasOwnerRow = hasOwnerIdentity(ownerUser);
  const peopleWithAccessCount = Number(hasOwnerRow) + members.length + inheritedMembers.length;
  const { visibleMessage, isAlertMessage } = getSharingMessageState(message, notice, messageKind);
  const rosterLoaded = memberRosterLoadedForBoardId === boardId;
  const showRoster = hasOwnerRow || (rosterLoaded && hasRosterEntries(members, pendingInvites, inheritedMembers));

  const closeMemberMenu = () => {
    setMemberMenu(null);
    const trigger = memberMenuTriggerRef.current;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };

  const memberMenuContent = memberMenu && (
      <PopoverShell
        anchor={{ x: memberMenu.x, y: memberMenu.y }}
        align="center"
        caret
        layer="modal"
        onClose={() => closeMemberMenu()}
        className="items-start gap-2.5 px-5 py-4"
        style={{ minWidth: uiPx(230) }}
      >
        {memberMenu.kind === 'member' ? (
          <>
            <Button type="button" variant="ghost" size="small"
              role="menuitem"
              disabled={busy}
              className="cursor-pointer text-left underline opacity-85 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
              style={{ fontSize: uiPx(13), color: 'var(--mila-text-heading)' }}
              onClick={() => {
                const target = memberMenu.member;
                const nextRole = target.role === 'editor' ? 'viewer' : 'editor';
                closeMemberMenu();
                void changeRole(target, nextRole);
              }}
            >
              {memberMenu.member.role === 'editor'
                ? `Change ${memberMenu.shortName} to viewer`
                : `Make ${memberMenu.shortName} an editor`}
            </Button>
            <Button type="button" variant="ghost" size="small"
              role="menuitem"
              disabled={busy}
              className="cursor-pointer text-left underline opacity-85 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
              style={{ fontSize: uiPx(13), color: 'var(--mila-text-heading)' }}
              onClick={() => {
                const userId = memberMenu.member.userId;
                closeMemberMenu();
                void revoke('members', userId);
              }}
            >
              Remove {memberMenu.shortName} from this board
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" size="small"

            role="menuitem"
            disabled={busy}
            className="cursor-pointer text-left underline opacity-85 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
            style={{ fontSize: uiPx(13), color: 'var(--mila-text-heading)' }}
            onClick={() => {
              const inviteId = memberMenu.inviteItem.id;
              closeMemberMenu();
              void revoke('invites', inviteId);
            }}
          >
            Revoke invitation for {memberMenu.inviteItem.federatedHandle || memberMenu.inviteItem.email}
          </Button>
        )}
      </PopoverShell>
  );

  return <>
    <ModalShell
      ariaLabel={title}
      initialFocusRef={tab === 'share' ? inviteEmailRef : sharedBoardsRef}
      returnFocusRef={returnFocusRef}
      companion={memberMenuContent}
      onEscape={() => {
        if (!memberMenu) return false;
        closeMemberMenu();
        return true;
      }}
      closeOnBackdrop={!email.trim() && !memberMenu}
      onClose={onClose}
      closeDisabled={Boolean(openingSharedBoardId)}
      style={{
        width: `min(${uiPx(881)}, calc(100vw - 24px))`,
        height: showShare ? `min(${uiPx(540)}, calc(100dvh - 24px))` : undefined,
        minHeight: showShare ? undefined : `min(${uiPx(440)}, calc(100dvh - 24px))`
      }}
    >
      {(requestClose) => {
        const renderEditorRoster = () => (
          showRoster && (
            <div className="mt-6">
              <h3 className="font-semibold" style={{ fontSize: uiPx(13.5), color: 'var(--mila-text-heading)' }}>
                People with access ({peopleWithAccessCount})
              </h3>
              <div className="mt-3 space-y-3">
                {hasOwnerRow && <OwnerRow ownerUser={ownerUser} photoUrl={ownerPhoto.photoUrl} />}

                {rosterLoaded && members.map((member: any) => (
                  <MemberRow key={member.userId} member={member} busy={busy} memberMenu={memberMenu} onOpenMenu={openMemberMenu} />
                ))}

                {rosterLoaded && inheritedMembers.map((member: any) => (
                  <InheritedMemberRow key={`inherited-${member.userId}`} member={member} />
                ))}

                {rosterLoaded && pendingInvites.map((inviteItem: any) => (
                  <PendingInviteRow key={inviteItem.id} inviteItem={inviteItem} busy={busy} memberMenu={memberMenu} onOpenMenu={openMemberMenu} />
                ))}
              </div>
            </div>
          )
        );

        const renderPublicLinkSettings = () => (
          <section
            aria-labelledby="public-link-heading"
            className="flex min-h-0 min-w-0 flex-col border-t min-[700px]:overflow-y-auto min-[700px]:border-l min-[700px]:border-t-0"
            style={{ padding: `${uiPx(30)} ${uiPx(40)} ${uiPx(28)}`, borderColor: 'var(--mila-edge)' }}
          >
            <h2 id="public-link-heading" style={headingStyle} className="font-semibold">Share a read-only link</h2>
            <p style={{ ...bodyStyle, marginTop: uiPx(12) }}>
              Perfect for sharing with clients. No signup required to view.{' '}
              <a
                href={`/publish-preview/${encodeURIComponent(boardId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline transition-opacity duration-fast hover:opacity-100"
                style={{ color: 'var(--mila-text-muted-ink)' }}
              >
                Preview the link
              </a>
            </p>
            <PublicLinkControls key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />

            <div className="mt-auto flex items-center justify-between gap-3 pt-6">
              <div className="min-w-0" aria-live="polite">
                {visibleMessage && (
                  <p
                    role={isAlertMessage ? 'alert' : 'status'}
                    className={isAlertMessage ? 'text-danger-text' : ''}
                    style={{ fontSize: uiPx(12), color: isAlertMessage ? undefined : 'var(--mila-text-muted-ink)' }}
                  >
                    {visibleMessage}
                  </p>
                )}
              </div>
              <Button type="button" variant="ghost" size="small"
                onClick={() => setTab('shared')}
                className="shrink-0 opacity-65 transition-opacity duration-fast hover:opacity-100"
                style={{ fontSize: uiPx(12.5), color: 'var(--mila-text-muted-ink)' }}
              >
                Shared with me
              </Button>
            </div>
          </section>
        );

        const renderSharedBoardsTab = () => (
          <>
            <header className="flex shrink-0 items-center justify-between border-b px-8" style={{ minHeight: uiPx(56), borderColor: 'var(--mila-edge)' }}>
              <h2 id="sharing-title" className="font-semibold" style={{ fontSize: uiPx(18), color: 'var(--mila-text-heading)' }}>Shared with me</h2>
            </header>
            {visibleMessage && <p role={isAlertMessage ? 'alert' : 'status'} className={`mx-8 mt-4 ${isAlertMessage ? 'text-danger-text' : ''}`} style={{ fontSize: uiPx(12) }}>{visibleMessage}</p>}
            <div className="px-8">{handleLabel}</div>
            <div ref={sharedBoardsRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
              <SharedBoardList boards={sharedBoards} onOpenShared={openSharedBoard} openingSharedBoardId={openingSharedBoardId} />
            </div>
            {boardId && (
              <footer className="shrink-0 border-t px-8 py-3" style={{ borderColor: 'var(--mila-edge)' }}>
                <Button type="button" variant="ghost" size="small" onClick={() => setTab('share')} className="opacity-70 hover:opacity-100" style={{ fontSize: uiPx(12.5) }}>
                  Back to sharing
                </Button>
              </footer>
            )}
          </>
        );

        const renderActiveTab = () => (
          showShare ? (
            <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 overflow-y-auto min-[700px]:auto-rows-fr min-[700px]:grid-cols-2 min-[700px]:overflow-hidden">
              <section aria-labelledby="invite-people-heading" className="flex min-h-0 min-w-0 flex-col min-[700px]:overflow-y-auto" style={{ padding: `${uiPx(30)} ${uiPx(40)} ${uiPx(28)}` }}>
                <h2 id="invite-people-heading" style={headingStyle} className="font-semibold">Add editors</h2>
                <p style={{ ...bodyStyle, marginTop: uiPx(12) }}>Invite people to edit or view this board with a free account.</p>
                <details className="mt-1 text-ui-xs text-muted">
                  <summary className="cursor-pointer underline">Learn more</summary>
                  <p className="mt-1">Editors can change the board. Viewers can open it in read-only mode. Create a link for each recipient, then copy it or send email if the server supports delivery.</p>
                </details>

                {handleLabel}
                <form onSubmit={invite} className="mt-6">
                  {ownHandle && <select aria-label="Invite by" className="mb-3 rounded border border-edge bg-surface p-1 text-ui-sm"
                    disabled={busy} value={federated ? 'handle' : 'email'} onChange={event => {
                      setFederated(event.target.value === 'handle');
                      setEmail('');
                      setInviteError('');
                      setInviteStatus('');
                    }}>
                    <option value="email">Email</option>
                    <option value="handle">Milaboard handle</option>
                  </select>}
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="sharing-invite-email" className="font-semibold" style={{ fontSize: uiPx(13.5), color: 'var(--mila-text-heading)' }}>
                      {federated ? 'Milaboard handles' : 'Recipient emails'}
                    </label>
                    <Select
                      value={inviteRole}
                      disabled={busy}
                      onChange={event => setInviteRole(event.target.value === 'viewer' ? 'viewer' : 'editor')}
                      aria-label="Invitation role"
                      className="rounded-ui-xs border-0 bg-transparent px-1 font-medium opacity-75 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                      style={{ fontSize: uiPx(12), color: 'var(--mila-text-muted-ink)' }}
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </Select>
                  </div>
                  <InviteRecipientInput federated={federated} inputRef={inviteEmailRef} value={email} onChange={value => {
                    setEmail(value);
                    setInviteError('');
                  }} contacts={!federated && rosterLoaded ? [...inheritedMembers.filter((member: any) => member.accountType !== 'federated'),
                    ...members.filter(member => member.accountType !== 'federated').map(member => ({ ...member, directAccess: true }))] : []}
                    disabled={busy} busy={busy} />
                  {inviteError && <p role="alert" className="mt-2 break-words text-ui-sm text-danger-text">{inviteError}</p>}
                  {inviteStatus && <p role="status" className="mt-2 text-ui-sm text-muted">{inviteStatus}</p>}
                </form>

                <div className="mt-6">
                  <div className="flex items-center justify-between gap-3">
                    <label id={editorLinkLabelId} htmlFor={`${editorLinkLabelId}-switch`} className="font-semibold" style={{ fontSize: uiPx(13.5), color: 'var(--mila-text-heading)' }}>
                      Invite editors with a link
                    </label>
                    <ShareToggleSwitch
                      size="md"
                      checked={editorLinkSettingsReady && editorLinkEnabled}
                      disabled={editorLinkBusy || !editorLinkSettingsReady || editorLinkLoadFailed}
                      onChange={next => { void setEditorLink(next); }}
                      ariaLabel="Invite editors with a link"
                      id={`${editorLinkLabelId}-switch`} ariaLabelledBy={editorLinkLabelId}
                    />
                  </div>
                  {editorLinkLoadFailed && (
                    <Button type="button" variant="ghost" size="small"
                      className="mt-1.5 text-xs underline"
                      style={{ color: 'var(--mila-text-muted-ink)' }}
                      onClick={() => { setEditorLinkLoadFailedForBoardId(''); setEditorLinkLoadAttempt(value => value + 1); }}
                    >
                      Retry loading the editor link
                    </Button>
                  )}
                  <div
                    className="mt-2.5 flex min-w-0 transition-opacity duration-fast"
                    style={{ opacity: editorLink ? 1 : 0.45 }}
                  >
                    <Input
                      readOnly
                      disabled={!editorLink}
                      value={editorLink || ''}
                      placeholder={editorLinkPlaceholder(editorLinkLoadFailed, editorLinkSettingsReady, editorLinkBoardId || boardId)}
                      aria-label="Editor invite link"
                      onFocus={event => event.currentTarget.select()}
                      className="min-w-0 flex-1 rounded-l-ui-sm border border-r-0 px-3 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-accent"
                      style={{
                        height: uiPx(36),
                        fontSize: uiPx(12.5),
                        backgroundColor: 'var(--mila-input-bg)',
                        borderColor: 'var(--mila-edge)',
                        color: 'var(--mila-text-muted-ink)'
                      }}
                    />
                    <CopyLinkButton copied={editorLinkCopied} disabled={!editorLink || editorLinkBusy} onClick={copyEditorLink} />
                  </div>
                </div>

                <InviteResultList invites={visibleInvites} canSendEmail={canSendInviteEmail} disabled={busy}
                  onSend={invite => { void sendInviteEmail(invite); }} />

                {renderEditorRoster()}

                <BoardNotificationPreference key={boardId} boardId={boardId} onUnauthorized={onUnauthorized} />
              </section>

              {renderPublicLinkSettings()}
            </div>
          ) : (
            renderSharedBoardsTab()
          )
        );
        return <>
      <Button type="button" variant="ghost" size="small"
        ref={closeRef}

        disabled={Boolean(openingSharedBoardId)}
        className="absolute right-2 top-2 z-raised flex cursor-pointer items-center justify-center rounded-ui-sm opacity-60 transition-opacity duration-fast hover:opacity-100 disabled:opacity-40"
        style={{ width: uiPx(32), height: uiPx(32), color: 'var(--mila-text-muted-ink)' }}
        onClick={requestClose}
        aria-label="Close sharing"
      >
        <X size={ICON_SIZE.md} />
      </Button>

      {renderActiveTab()}
      </>;
      }}
    </ModalShell>

  </>;
}
