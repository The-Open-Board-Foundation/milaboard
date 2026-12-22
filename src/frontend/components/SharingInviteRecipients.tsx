import { useId, useRef, useState, type RefObject } from 'react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { uiPx } from '../lib/uiScale';
import { CopyLinkButton } from './ShareToggleSwitch';

export type InviteContact = { email: string; firstName?: string; lastName?: string; directAccess?: boolean };
export type CreatedInvite = {
  id: string;
  email: string;
  federated: boolean;
  token: string;
  link: string;
  boardId: string;
  role: 'editor' | 'viewer';
  generation: number;
  sending?: boolean;
  sent?: boolean;
  error?: string;
};

const addressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function InviteRecipientInput({ federated, value, onChange, contacts, inputRef, disabled, busy }: {
  federated: boolean;
  value: string;
  onChange: (value: string) => void;
  contacts: InviteContact[];
  inputRef: RefObject<HTMLTextAreaElement | null>;
  disabled: boolean;
  busy: boolean;
}) {
  const hintId = useId();
  const recipients = value.split(/[,;\r\n]/).map(part => part.trim()).filter(Boolean);
  const lastSeparator = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'), value.lastIndexOf('\n'), value.lastIndexOf('\r'));
  const query = value.slice(lastSeparator + 1).trim().toLowerCase();
  const matches = !disabled && query ? [...new Map(
    contacts.filter(contact => typeof contact?.email === 'string').map(contact => [contact.email.toLowerCase(), contact])
  ).values()].map(contact => ({
    ...contact, name: [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim()
  })).filter(contact => (contact.directAccess || !addressPattern.test(query)) && contact.name
    && `${contact.name} ${contact.email}`.toLowerCase().includes(query)).slice(0, 5) : [];

  return <div className="mt-2.5 space-y-2">
    <div className="flex flex-wrap items-start gap-2">
      <textarea ref={inputRef} id="sharing-invite-email" rows={2} value={value}
        disabled={disabled} onChange={event => onChange(event.target.value)} aria-describedby={hintId}
        placeholder={federated ? 'alice@milaboard.example.com' : 'Email addresses'} className="min-w-0 flex-1 resize-y rounded-ui-sm border border-edge bg-surface px-2 py-1 text-ui-sm" />
      <Button variant="primary" size="small" type="submit" disabled={disabled || !recipients.length}>
        {busy ? 'Creating…' : recipients.length > 1 ? 'Create links' : 'Create link'}
      </Button>
    </div>
    <p id={hintId} className="text-ui-xs text-muted">Separate addresses with a comma, semicolon, or new line.</p>
    {matches.length > 0 && <div role="group" aria-label="People with access" className="divide-y divide-edge rounded-ui-sm border border-edge">
      {matches.map(contact => contact.directAccess ? (
        <p key={contact.email} className="break-words px-2 py-1 text-ui-xs text-muted">
          {contact.name} already has access. Manage their role under People with access.
        </p>
      ) : (
        <Button key={contact.email} type="button" variant="ghost" size="small"
          className="flex w-full flex-wrap justify-start gap-x-2 text-left"
          onClick={() => {
            onChange(`${value.slice(0, lastSeparator + 1)}${lastSeparator >= 0 ? ' ' : ''}${contact.email}, `);
            inputRef.current?.focus();
          }}>
          <span className="break-all font-semibold">{contact.name}</span>
          <span className="break-all text-ui-xs text-muted">{contact.email}</span>
        </Button>
      ))}
    </div>}
  </div>;
}

function CreatedInviteRow({ invite, canSendEmail, disabled, onSend }: {
  invite: CreatedInvite;
  canSendEmail: boolean;
  disabled: boolean;
  onSend: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.link);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
      linkRef.current?.focus();
      linkRef.current?.select();
    }
  };

  return <li className="space-y-1">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <span className="min-w-0 break-all text-ui-sm font-medium">
        {invite.email} <span className="text-ui-xs text-muted">({invite.role === 'editor' ? 'Editor' : 'Viewer'})</span>
      </span>
      {canSendEmail && !invite.federated && <Button type="button" variant="ghost" size="small" disabled={disabled || invite.sending || invite.sent}
        aria-label={`Send invitation email to ${invite.email}`} onClick={onSend}>
        {invite.sending ? 'Sending email…' : invite.sent ? 'Email submitted' : 'Send email'}
      </Button>}
    </div>
    <div className="flex min-w-0">
      <Input ref={linkRef} readOnly value={invite.link} aria-label={`Invite link for ${invite.email}`}
        onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded-l-ui-sm border border-r-0 px-2"
        style={{ height: uiPx(32) }} />
      <CopyLinkButton copied={copied} disabled={disabled} height={32} minWidth={75} onClick={() => { void copy(); }} />
    </div>
    {invite.sent && <p role="status" className="text-ui-xs text-muted">The server accepted the email.</p>}
    {invite.error && <p role="alert" className="text-ui-xs text-danger-text">{invite.error}</p>}
    {copyError && <p role="alert" className="text-ui-xs text-danger-text">Could not copy the link. Copy it from the field.</p>}
  </li>;
}

export function InviteResultList({ invites, canSendEmail, disabled, onSend }: {
  invites: CreatedInvite[];
  canSendEmail: boolean;
  disabled: boolean;
  onSend: (invite: CreatedInvite) => void;
}) {
  if (!invites.length) return null;
  return <div className="mt-4">
    <h3 className="mb-2 text-ui-sm font-semibold">Invitation links</h3>
    <ul className="space-y-3">
      {invites.map(invite => <CreatedInviteRow key={invite.id} invite={invite}
        canSendEmail={canSendEmail} disabled={disabled} onSend={() => onSend(invite)} />)}
    </ul>
  </div>;
}
