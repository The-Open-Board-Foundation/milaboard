import { uiPx } from '../../lib/uiScale';
import { AccountProviderLink, EmailFlowInput } from './SettingsPanelParts';
import { accentLink } from './settingsPanelStyles';
import { Button, Input, PasswordInput, Banner, Divider } from '@the-open-board-foundation/milaboard-design/react';

export default function AccountTab({ passwordDraft, setPasswordDraft, setEmailFlowError, handlePasswordKeyDown, emailFlowError, verifyPasswordForEmail, isVerifyingPassword, cancelEmailFlow, emailDraft, setEmailDraft, handleEmailKeyDown, saveEmail, passwordResetDraft, setPasswordResetDraft, setPasswordResetError, resetPassword, cancelPasswordReset, passwordResetError, isResettingPassword, passwordResetSuccess, isEditingName, nameError, nameDraft, setNameDraft, handleNameKeyDown, saveName, displayName, updateName, displayEmail, updateEmail, openPasswordReset, googleConfigured, googleLinked, googleAccountLoaded, showGoogleLink, googleLinkPassword, googleLinkError, googleLinkStatus, isLinkingGoogle, setShowGoogleLink, setGoogleLinkError, setGoogleLinkPassword, startGoogleLink, appleConfigured, appleLinked, appleAccountLoaded, showAppleLink, appleLinkPassword, appleLinkError, appleLinkStatus, isLinkingApple, setShowAppleLink, setAppleLinkError, setAppleLinkPassword, startAppleLink, onChangeActiveTab, emailFlowStep }: any) {
    const renderEmailPasswordScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(32) }}>
          Enter your password
        </h2>
        <div className="mb-3.5 text-ui-lg text-heading">To continue, please enter your password:</div>
        <EmailFlowInput
          type="password"
          value={passwordDraft}
          onChange={(event: any) => {
            setPasswordDraft(event.target.value);
            setEmailFlowError('');
          }}
          onKeyDown={handlePasswordKeyDown}
          autoFocus
          aria-label="Password"
        />
        {emailFlowError && <div className="mt-2.5 text-ui-md text-danger">{emailFlowError}</div>}
        <div className="mt-8 flex items-center gap-6">
          <Button
            variant="primary"
            size="default"
            type="button"
            className="h-9.25 w-30 rounded-ui-md bg-accent text-ui-lg font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-70"
            onClick={verifyPasswordForEmail}
            disabled={isVerifyingPassword}
          >
            {isVerifyingPassword ? 'Checking...' : 'Continue'}
          </Button>
          <Button variant="ghost" size="default"
            type="button"
            className="text-ui-lg font-bold text-label hover:text-heading"
            onClick={cancelEmailFlow}
          >
            Cancel
          </Button>
        </div>
      </div>
    );

    const renderEmailChangeScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(32) }}>
          Enter your new email address
        </h2>
        <EmailFlowInput
          type="email"
          value={emailDraft}
          onChange={(event: any) => {
            setEmailDraft(event.target.value);
            setEmailFlowError('');
          }}
          onKeyDown={handleEmailKeyDown}
          placeholder="Your email"
          autoFocus
          aria-label="New email address"
        />
        {emailFlowError && <div className="mt-2.5 text-ui-md text-danger">{emailFlowError}</div>}
        <div className="mt-10.5 flex items-center gap-6">
          <Button variant="primary" size="default"
            type="button"
            className="h-9.25 w-30 rounded-ui-md bg-accent text-ui-lg font-bold text-white hover:bg-accent-hover"
            onClick={saveEmail}
          >
            Save
          </Button>
          <Button variant="ghost" size="default"
            type="button"
            className={accentLink}
            onClick={cancelEmailFlow}
          >
            Cancel
          </Button>
        </div>
      </div>
    );

    const renderPasswordResetScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(32) }}>Reset your password</h2>
        <div className="grid gap-4.5">
          {[
            { key: 'current', label: 'Current password', autoComplete: 'current-password', autoFocus: true },
            { key: 'next', label: 'New password', autoComplete: 'new-password' },
            { key: 'confirm', label: 'Confirm new password', autoComplete: 'new-password' }
          ].map((field) => (
            <label key={field.key} className="block text-ui-lg font-bold text-label">
              {field.label}
              <PasswordInput
                autoComplete={field.autoComplete}
                minLength={field.key === 'next' ? 12 : undefined}
                maxLength={128}
                autoFocus={field.autoFocus}
                value={(passwordResetDraft as any)[field.key]}
                onChange={(event) => {
                  setPasswordResetDraft((current: any) => ({ ...current, [field.key]: event.target.value }));
                  setPasswordResetError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') resetPassword();
                }}
                className="mt-2 h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg font-normal text-heading outline-none focus:border-edge-focus"
              />
            </label>
          ))}
        </div>
        <div className="mt-2.25 text-ui-sm text-body">Use 12 to 128 characters.</div>
        {passwordResetError && <div role="alert" className="mt-2.5 text-ui-md text-danger">{passwordResetError}</div>}
        <div className="mt-7.5 flex items-center gap-6">
          <Button variant="primary" size="default"
            type="button"
            onClick={resetPassword}
            disabled={isResettingPassword}
            className="h-9.5 rounded-ui-md bg-accent px-5 text-ui-lg font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isResettingPassword ? 'Changing...' : 'Change password'}
          </Button>
          <Button type="button" variant="ghost" size="default" className="text-ui-lg font-bold text-label hover:text-heading" onClick={cancelPasswordReset} disabled={isResettingPassword}>Cancel</Button>
        </div>
      </div>
    );

    const renderAccountSettings = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(16) }}>
          Account settings
        </h2>

        {passwordResetSuccess && (
          <Banner role="status" variant="ok" className="mb-5.5 text-ui-md font-bold">
            {passwordResetSuccess}
          </Banner>
        )}

        <div className="mila-settings-account-rows text-ui-lg">
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(54)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="mila-settings-account-label text-label">Name:</div>
            {isEditingName ? (
              <>
                <div className="flex min-w-0 gap-2.5">
                  <Input
                    className="h-8.75 min-w-0 flex-1 rounded-ui-sm border border-edge bg-input px-2.5 text-ui-lg text-heading outline-none focus:border-edge-focus"
                    value={nameDraft.firstName}
                    onChange={(event) => setNameDraft({ ...nameDraft, firstName: event.target.value })}
                    onKeyDown={handleNameKeyDown}
                    autoFocus
                    aria-label="First name"
                  />
                  <Input
                    className="h-8.75 min-w-0 flex-1 rounded-ui-sm border border-edge bg-input px-2.5 text-ui-lg text-heading outline-none focus:border-edge-focus"
                    value={nameDraft.lastName}
                    onChange={(event) => setNameDraft({ ...nameDraft, lastName: event.target.value })}
                    onKeyDown={handleNameKeyDown}
                    aria-label="Last name"
                  />
                </div>
                <Button type="button" variant="link" size="small" className="mila-settings-account-action" onClick={saveName}>Done</Button>
                {nameError && <p role="alert" className="col-start-2 col-end-4 text-ui-md text-danger">{nameError}</p>}
              </>
            ) : (
              <>
                <div className="truncate text-heading">{displayName}</div>
                <Button type="button" variant="link" size="small" className="mila-settings-account-action" onClick={updateName}>Change</Button>
              </>
            )}
          </div>
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(54)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="mila-settings-account-label text-label">Email:</div>
            <div className="truncate text-heading">{displayEmail}</div>
            <Button type="button" variant="link" size="small" className="mila-settings-account-action" onClick={updateEmail}>Change</Button>
          </div>
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(82)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="mila-settings-account-label text-label">Password:</div>
            <div className="tracking-[3px] text-heading">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</div>
            <Button type="button" variant="link" size="small" className="mila-settings-account-action" onClick={openPasswordReset}>Reset</Button>
          </div>
          <AccountProviderLink
            provider="Google"
            configured={googleConfigured}
            linked={googleLinked}
            loaded={googleAccountLoaded}
            showForm={showGoogleLink}
            password={googleLinkPassword}
            error={googleLinkError}
            status={googleLinkStatus}
            pending={isLinkingGoogle}
            onToggle={() => { setShowGoogleLink((value: any) => !value); setGoogleLinkError(''); setGoogleLinkPassword(''); }}
            onPasswordChange={(value: any) => { setGoogleLinkPassword(value); setGoogleLinkError(''); }}
            onSubmit={startGoogleLink}
          />
          <AccountProviderLink
            provider="Apple"
            configured={appleConfigured}
            linked={appleLinked}
            loaded={appleAccountLoaded}
            showForm={showAppleLink}
            password={appleLinkPassword}
            error={appleLinkError}
            status={appleLinkStatus}
            pending={isLinkingApple}
            onToggle={() => { setShowAppleLink((value: any) => !value); setAppleLinkError(''); setAppleLinkPassword(''); }}
            onPasswordChange={(value: any) => { setAppleLinkPassword(value); setAppleLinkError(''); }}
            onSubmit={startAppleLink}
          />
        </div>

        <Divider className="mila-settings-account-divider" />

        <h3 className="mila-settings-danger-heading text-label">Danger zone!</h3>
        <Button type="button" variant="link" size="default"
          className="mila-settings-delete-action"
          onClick={() => onChangeActiveTab?.('delete')}
        >
          Delete your account
        </Button>
      </div>
    );

    const renderAccountPane = () => {
      if (emailFlowStep === 'password') return renderEmailPasswordScreen();
      if (emailFlowStep === 'email') return renderEmailChangeScreen();
      if (emailFlowStep === 'reset-password') return renderPasswordResetScreen();
      return renderAccountSettings();
    };

  return renderAccountPane();
}
