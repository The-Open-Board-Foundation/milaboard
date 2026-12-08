import { uiPx } from '../../lib/uiScale';
import { Button, Input, PasswordInput, Banner } from '@the-open-board-foundation/milaboard-design/react';

export default function DeleteAccountTab({ deleteEmail, displayEmail, setDeleteEmail, setDeleteError, deleteAccount, cancelDeleteAccount, deletePassword, setDeletePassword, deleteError, isDeletingAccount }: any) {
    const renderDeleteAccount = () => {
      const emailMatches = deleteEmail.trim().toLowerCase() === displayEmail.trim().toLowerCase();
      return (
        <div style={{ maxWidth: uiPx(532) }}>
          <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(34), fontSize: uiPx(22) }}>
            Really delete this account?
          </h2>
          <p className="max-w-117.5 text-ui-lg leading-[calc(20px*var(--mila-ui-scale))] text-body">
            This will delete all of the boards, cards and content for the account<br />
            <span className="text-heading">{displayEmail}</span>.
          </p>
          <label className="mt-5 block text-ui-lg text-heading" htmlFor="delete-account-email">
            Please confirm your email:
          </label>
          <Input
            id="delete-account-email"
            type="email"
            autoComplete="email"
            autoFocus
            value={deleteEmail}
            placeholder="you@domain.com"
            onChange={(event) => { setDeleteEmail(event.target.value); setDeleteError(''); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && emailMatches) deleteAccount();
              if (event.key === 'Escape') cancelDeleteAccount();
            }}
            className="mt-2.25 h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg text-heading outline-none placeholder:text-muted focus:border-edge-focus"
          />
          <label className="mt-5 block text-ui-lg text-heading" htmlFor="delete-account-password">
            Enter your current password:
          </label>
          <PasswordInput
            id="delete-account-password"
            autoComplete="current-password"
            value={deletePassword}
            onChange={(event) => { setDeletePassword(event.target.value); setDeleteError(''); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && emailMatches && deletePassword) deleteAccount();
              if (event.key === 'Escape') cancelDeleteAccount();
            }}
            className="mt-2.25 h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg text-heading outline-none placeholder:text-muted focus:border-edge-focus"
          />
          {deleteError && <Banner role="alert" variant="err" className="mt-2.25 text-ui-md">{deleteError}</Banner>}
          <div className="mt-6.5 flex items-center gap-6">
            <Button
              variant="danger"
              size="default"
              type="button"
              onClick={deleteAccount}
              disabled={!emailMatches || !deletePassword || isDeletingAccount}
              className={`h-9.5 rounded-ui-sm px-5 text-ui-lg font-bold text-white transition-colors ${emailMatches && deletePassword && !isDeletingAccount
                  ? 'bg-danger hover:brightness-110'
                  : 'cursor-not-allowed border border-white/5 bg-white/[0.035] text-white/25 opacity-70 shadow-none'
                }`}
            >
              {isDeletingAccount ? 'Deleting...' : 'Yes, delete my account'}
            </Button>
            <Button type="button" variant="ghost" size="default" className="text-ui-lg font-bold text-label hover:text-heading" onClick={cancelDeleteAccount} disabled={isDeletingAccount}>
              No, I&apos;ve changed my mind
            </Button>
          </div>
        </div>
      );
    };

  return renderDeleteAccount();
}
