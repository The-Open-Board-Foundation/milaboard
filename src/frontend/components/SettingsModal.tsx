import { lazy, Suspense, useEffect, useState } from 'react';
import ModalShell from './ModalShell';
import { api } from '../lib/api';
import { settingsTabToPath } from '../lib/routes';
import { defaultToolbarVisibleItems } from '../tools/registry';
import { DEFAULT_INTERFACE_SIZE, DEFAULT_LOCALIZATION, DEFAULT_SETTINGS } from '../../shared/domain/settings';
import { uiPx } from '../lib/uiScale';
import { accountAppleLinkStartPath, accountApplePath, accountGoogleLinkStartPath, accountGooglePath, accountPasswordPath, authVerifyPasswordPath, configPath } from '../../shared/api/routes';
import { useBoardArchiveImport } from '../features/exports/useBoardArchiveImport';
import { Banner, Button, ModalHeader, NavList, NavListItem, Select, Spinner } from '@the-open-board-foundation/milaboard-design/react';

const IntegrationsTab = lazy(() => import('../features/settings/IntegrationsTab'));
const EmailsTab = lazy(() => import('../features/settings/EmailsTab'));
const AppearanceTab = lazy(() => import('../features/settings/AppearanceTab'));
const PrivacyTab = lazy(() => import('../features/settings/PrivacyTab'));
import AccountTab from '../features/settings/AccountTab';
import DeleteAccountTab from '../features/settings/DeleteAccountTab';

const ToolbarTab = lazy(() => import('../features/settings/ToolbarTab'));
const PreferencesTab = lazy(() => import('../features/settings/PreferencesTab'));
const LocalizationTab = lazy(() => import('../features/settings/LocalizationTab'));

// ── Persisted-settings defaults ─────────────────────────────────────────────
// Every tab reads straight from `userSettings` merged over these defaults and
// writes back through onSaveUserSettings, with no local mirror state to drift.

const DEFAULT_NOTIFICATIONS = {
  inviteDesktop: false,
  inviteEmail: true,
  mentionDesktop: false,
  mentionEmail: true,
  taskDesktop: false,
  taskEmail: true,
  commentDesktop: false,
  commentEmail: false,
  reminderDesktop: false,
  reminderEmail: true,
  summaryDesktop: false,
  summaryEmail: true,
  productDesktop: false,
  productEmail: false
};

const DEFAULT_PREFERENCES = {
  preventOverlap: DEFAULT_SETTINGS.user.preventOverlap,
  dragEffects3d: DEFAULT_SETTINGS.user.dragEffects3d,
  templateSuggestions: DEFAULT_SETTINGS.user.templateSuggestions,
  syncDuplicateNotes: DEFAULT_SETTINGS.user.syncDuplicateNotes,
  convertLongNotes: true,
  titleTodoLists: DEFAULT_SETTINGS.user.titleTodoLists,
  deleteCompletedTasks: DEFAULT_SETTINGS.user.deleteCompletedTasks,
  inkEffect: DEFAULT_SETTINGS.user.inkEffect,
  doubleClickNotes: DEFAULT_SETTINGS.user.doubleClickNotes,
  undoRedoArrows: true
};

const DEFAULT_PRIVACY = {
  saveViewingHistory: true,
  analytics: false,
  discoverable: false
};

const DEFAULT_APPEARANCE = {
  interfaceSize: DEFAULT_INTERFACE_SIZE,
  stylizedHeadings: DEFAULT_SETTINGS.user.stylizedHeadings
};

const withDefaults = (defaults: any, source: Record<string, any> = {}) => (
  Object.fromEntries(Object.entries<any>(defaults).map(([key, fallback]) => [key, source?.[key] ?? fallback]))
);

const getInitials = (name: any) => (
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part: any) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?'
);

const readProviderLinkCallback = (provider: any, errorParameter: any, resultParameter: any) => {
  if (typeof window === 'undefined') return { linked: false, reauth: false, status: '', error: '' };
  const params = new URLSearchParams(window.location.search);
  const result = params.get(resultParameter);
  if (result === 'linked') return { linked: true, reauth: false, status: `${provider} account connected.`, error: '' };
  if (result === 'link_conflict') return { linked: false, reauth: false, status: '', error: `This ${provider} account is already linked to another Milaboard account.` };
  if (result === 'reauth_required') return { linked: false, reauth: true, status: '', error: 'Your password check expired. Enter your current password and try again.' };
  if (params.has(resultParameter)) return { linked: false, reauth: false, status: '', error: `${provider} account linking could not be completed. Please try again.` };
  if (params.has(errorParameter)) {
    const code = params.get(errorParameter);
    if (code === 'account_exists') return { linked: false, reauth: false, status: '', error: `${provider === 'Apple' ? 'An' : 'A'} ${provider} account with this email is already in use. Sign in to that account before linking it here.` };
    if (code === 'link_conflict') return { linked: false, reauth: false, status: '', error: `This ${provider} account is already linked to another Milaboard account.` };
    return { linked: false, reauth: false, status: '', error: `${provider} account linking could not be completed. Please try again.` };
  }
  return { linked: false, reauth: false, status: '', error: '' };
};

const getProviderAuthorizationUrl = (value: any, hostname: any, provider: any, allowDefaultPort = false) => {
  if (typeof value !== 'string') throw new Error(`The ${provider} sign-in address is invalid.`);
  const url = new URL(value);
  const authority = value.match(/^https:\/\/([^/?#]+)/i)?.[1].toLowerCase();
  const allowedAuthorities = allowDefaultPort ? [hostname, `${hostname}:443`] : [hostname];
  if (url.protocol !== 'https:' || url.hostname !== hostname || url.port
    || url.username || url.password || !allowedAuthorities.includes(authority)) {
    throw new Error(`The ${provider} sign-in address is invalid.`);
  }
  return url.href;
};

const startProviderLink = async ({ event, password, setPassword, setError, setStatus, setPending, endpoint, hostname, provider, allowDefaultPort = false }: any) => {
  event.preventDefault();
  setError('');
  setStatus('');
  if (!password) {
    setError('Enter your current password.');
    return;
  }
  setPending(true);
  try {
    const result = await api.post(endpoint, { currentPassword: password, returnTo: '/account/settings' });
    const authorizationUrl = getProviderAuthorizationUrl(result?.authorizationUrl, hostname, provider, allowDefaultPort);
    setPassword('');
    window.location.assign(authorizationUrl);
  } catch (error: any) {
    setPassword('');
    setError(error.message || `Could not start ${provider} account linking.`);
    setPending(false);
  }
};

const splitName = (name: any) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] || '', lastName: '' };
  }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
};

const NAV_ITEMS = [
  { id: 'account', label: 'Account settings' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'emails', label: 'Emails & notifications' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'localization', label: 'Localization' },
  { id: 'toolbar', label: 'Toolbar options' },
  { id: 'privacy', label: 'Privacy' }
];

export default function SettingsModal({
  isOpen,
  onClose,
  userSettings,
  accountName,
  accountEmail,
  onUpdateAccount,
  onDeleteAccount,
  onSaveUserSettings,
  canvasSettings,
  onSaveCanvasSettings,
  themeMode,
  onChangeThemeMode,
  activeTab = 'account',
  onChangeActiveTab,
  setItems,
  boardId,
  isReadOnly = false,
  settingsSaveStatus,
  settingsSaveError,
  onRetrySettingsSave,
  onExportJSON,
  exportBusy = false,
  exportDisabled = false,
  exportError = '',
  onDismissExportError
}: any) {
  const [clearConfirmBoardId, setClearConfirmBoardId] = useState(null);
  const savedName = accountName || userSettings?.name || 'Milaboard User';
  const savedNameParts = splitName(savedName);
  const [googleCallback] = useState(() => readProviderLinkCallback('Google', 'googleError', 'googleLinkResult'));
  const [appleCallback] = useState(() => readProviderLinkCallback('Apple', 'appleError', 'appleLinkResult'));
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(savedNameParts);
  const [emailFlowStep, setEmailFlowStep] = useState('account');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [emailFlowError, setEmailFlowError] = useState('');
  const [isVerifyingPassword, setIsVerifyingPassword] = useState(false);
  const [passwordResetDraft, setPasswordResetDraft] = useState({ current: '', next: '', confirm: '' });
  const [passwordResetError, setPasswordResetError] = useState('');
  const [passwordResetSuccess, setPasswordResetSuccess] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [googleLinked, setGoogleLinked] = useState(googleCallback.linked);
  const [googleAccountLoaded, setGoogleAccountLoaded] = useState(false);
  const [showGoogleLink, setShowGoogleLink] = useState(googleCallback.reauth);
  const [googleLinkPassword, setGoogleLinkPassword] = useState('');
  const [googleLinkError, setGoogleLinkError] = useState(googleCallback.error);
  const [googleLinkStatus, setGoogleLinkStatus] = useState(googleCallback.status);
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [appleConfigured, setAppleConfigured] = useState(false);
  const [appleLinked, setAppleLinked] = useState(appleCallback.linked);
  const [appleAccountLoaded, setAppleAccountLoaded] = useState(false);
  const [showAppleLink, setShowAppleLink] = useState(appleCallback.reauth);
  const [appleLinkPassword, setAppleLinkPassword] = useState('');
  const [appleLinkError, setAppleLinkError] = useState(appleCallback.error);
  const [appleLinkStatus, setAppleLinkStatus] = useState(appleCallback.status);
  const [isLinkingApple, setIsLinkingApple] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const { importError, importStatus, importBusy, fileInputRef, handleImportJSON } = useBoardArchiveImport({
    boardId, isReadOnly, isOpen, accountEmail, accountName, setItems
  });
  const [desktopReminderStatus, setDesktopReminderStatus] = useState('');
  const [desktopMentionStatus, setDesktopMentionStatus] = useState('');
  const [desktopReminderPermission, setDesktopReminderPermission] = useState(() => (
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  ));
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    api.get(configPath).then(config => {
      if (active) {
        setGoogleConfigured(config?.googleLoginEnabled === true);
        setAppleConfigured(config?.appleLoginEnabled === true);
      }
    }).catch(() => {
      if (active) setGoogleConfigured(false);
    });
    api.get(accountGooglePath).then(result => {
      if (active) {
        setGoogleLinked(result?.googleLinked === true);
        setGoogleAccountLoaded(true);
      }
    }).catch(() => {
      if (active) {
        setGoogleLinked(false);
        setGoogleAccountLoaded(true);
      }
    });
    api.get(accountApplePath).then(result => {
      if (active) {
        setAppleLinked(result?.appleLinked === true);
        setAppleAccountLoaded(true);
      }
    }).catch(() => {
      if (active) {
        setAppleLinked(false);
        setAppleAccountLoaded(true);
      }
    });
    return () => { active = false; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const current = new URL(window.location.href);
    if (!current.searchParams.has('googleError') && !current.searchParams.has('googleLinkResult')
      && !current.searchParams.has('appleError') && !current.searchParams.has('appleLinkResult')) return;
    current.searchParams.delete('googleError');
    current.searchParams.delete('googleLinkResult');
    current.searchParams.delete('appleError');
    current.searchParams.delete('appleLinkResult');
    window.history.replaceState(window.history.state, '', `${current.pathname}${current.search}${current.hash}`);
  }, [isOpen]);

  const [githubResult] = useState(() => new URLSearchParams(window.location.search).get('github'));
  useEffect(() => {
    if (!isOpen || activeTab !== 'integrations') return;
    const current = new URL(window.location.href);
    if (current.searchParams.get('tab') !== 'integrations') return;
    current.searchParams.delete('tab');
    current.searchParams.delete('github');
    window.history.replaceState(window.history.state, '', `${settingsTabToPath.integrations}${current.search}${current.hash}`);
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  // ── Derived settings: userSettings is the single source of truth ─────────
  const notifications = withDefaults(DEFAULT_NOTIFICATIONS, userSettings?.notifications);
  const localization = withDefaults(DEFAULT_LOCALIZATION, userSettings?.localization);
  const preferences = withDefaults(DEFAULT_PREFERENCES, userSettings);
  const privacy = withDefaults(DEFAULT_PRIVACY, userSettings);
  const appearance = withDefaults(DEFAULT_APPEARANCE, userSettings);
  const visibleToolbarItems = Array.isArray(userSettings?.toolbarVisibleItems) ? userSettings.toolbarVisibleItems : defaultToolbarVisibleItems;

  const displayName = savedName;
  const displayEmail = accountEmail || userSettings?.email || 'user@milaboard.com';

  const updateUserSetting = (key: any, value: any) => {
    onSaveUserSettings((current: Record<string, any> = {}) => {
      const nextValue = typeof value === 'function' ? value(current[key]) : value;
      const updated: any = { ...current, [key]: nextValue };
      if (key === 'name') updated.initials = getInitials(nextValue);
      return updated;
    });
  };

  const updateNotification = (key: any, value: any) => {
    onSaveUserSettings((current: Record<string, any> = {}) => ({
      ...current,
      notifications: { ...withDefaults(DEFAULT_NOTIFICATIONS, current.notifications), [key]: value }
    }));
  };

  const updateReminderDesktop = async (enabled: any) => {
    if (!enabled) {
      updateNotification('reminderDesktop', false);
      setDesktopReminderStatus('Task desktop reminders are off.');
      return;
    }
    if (typeof window === 'undefined' || !window.isSecureContext || !('Notification' in window)) {
      setDesktopReminderPermission('unsupported');
      setDesktopReminderStatus('Desktop notifications are not supported in this browser or connection.');
      return;
    }
    let permission = window.Notification.permission;
    try {
      if (permission === 'default') permission = await window.Notification.requestPermission();
    } catch {
      setDesktopReminderStatus('The browser could not request notification permission.');
      return;
    }
    setDesktopReminderPermission(permission);
    if (permission === 'granted') {
      updateNotification('reminderDesktop', true);
      setDesktopReminderStatus('Task desktop reminders are on while Milaboard is open.');
    } else {
      updateNotification('reminderDesktop', false);
      setDesktopReminderStatus(permission === 'denied'
        ? 'Notifications are blocked in your browser settings.'
        : 'Permission was not granted.');
    }
  };

  const updateMentionDesktop = async (enabled: any) => {
    if (!enabled) {
      updateNotification('mentionDesktop', false);
      setDesktopMentionStatus('Desktop mention alerts are off.');
      return;
    }
    if (typeof window === 'undefined' || !window.isSecureContext || !('Notification' in window)) {
      setDesktopReminderPermission('unsupported');
      setDesktopMentionStatus('Desktop notifications are not supported in this browser or connection.');
      return;
    }
    let permission = window.Notification.permission;
    try {
      if (permission === 'default') permission = await window.Notification.requestPermission();
    } catch {
      setDesktopMentionStatus('The browser could not request notification permission.');
      return;
    }
    setDesktopReminderPermission(permission);
    if (permission === 'granted') {
      updateNotification('mentionDesktop', true);
      setDesktopMentionStatus('Desktop mention alerts are on while Milaboard is open.');
    } else {
      updateNotification('mentionDesktop', false);
      setDesktopMentionStatus(permission === 'denied'
        ? 'Notifications are blocked in your browser settings.'
        : 'Permission was not granted.');
    }
  };

  const updateLocalization = (key: any, value: any) => {
    onSaveUserSettings((current: Record<string, any> = {}) => ({
      ...current,
      localization: { ...withDefaults(DEFAULT_LOCALIZATION, current.localization), [key]: value }
    }));
  };

  const updateToolbarItems = (visibleItems: any) => {
    updateUserSetting('toolbarVisibleItems', visibleItems);
  };

  const toggleToolbarItem = (id: any) => {
    updateToolbarItems((savedItems: any) => {
      const currentItems = Array.isArray(savedItems) ? savedItems : defaultToolbarVisibleItems;
      const isVisible = currentItems.includes(id);
      const next = currentItems.filter((itemId) => itemId !== id);
      return isVisible ? next : [...next, id];
    });
  };

  const updateCanvasSetting = (key: any, value: any) => {
    onSaveCanvasSettings((current: Record<string, any> = {}) => ({ ...current, [key]: value }));
  };

  // ── Name / email flows ────────────────────────────────────────────────────
  const updateName = () => {
    setNameDraft(splitName(displayName));
    setIsEditingName(true);
  };

  const saveName = async () => {
    const nextName = [nameDraft.firstName, nameDraft.lastName]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(' ');
    if (!nextName) {
      setNameDraft(splitName(displayName));
      setIsEditingName(false);
      return;
    }
    try {
      await onUpdateAccount?.({ firstName: nameDraft.firstName.trim(), lastName: nameDraft.lastName.trim() });
      setIsEditingName(false);
    } catch (error: any) {
      setEmailFlowError(error.message || 'Could not update your name.');
    }
  };

  const cancelNameEdit = () => {
    setNameDraft(splitName(displayName));
    setIsEditingName(false);
  };

  const handleNameKeyDown = (event: any) => {
    if (event.key === 'Enter') saveName();
  };

  const updateEmail = () => {
    setPasswordDraft('');
    setEmailDraft('');
    setEmailFlowError('');
    setEmailFlowStep('password');
  };

  const cancelEmailFlow = () => {
    setPasswordDraft('');
    setEmailDraft('');
    setEmailFlowError('');
    setIsVerifyingPassword(false);
    setEmailFlowStep('account');
  };

  const verifyPasswordForEmail = async () => {
    if (!passwordDraft.trim()) {
      setEmailFlowError('Please enter your password.');
      return;
    }

    setIsVerifyingPassword(true);
    setEmailFlowError('');

    try {
      await api.post(authVerifyPasswordPath, { password: passwordDraft });
      setEmailDraft('');
      setEmailFlowStep('email');
    } catch (error: any) {
      setEmailFlowError(error.message || 'Could not verify your password.');
    } finally {
      setIsVerifyingPassword(false);
    }
  };

  const saveEmail = async () => {
    const nextEmail = emailDraft.trim();
    if (!nextEmail) {
      setEmailFlowError('Please enter an email address.');
      return;
    }
    try {
      await onUpdateAccount?.({ email: nextEmail, currentPassword: passwordDraft });
      cancelEmailFlow();
    } catch (error: any) {
      setEmailFlowError(error.message || 'Could not update your email.');
    }
  };

  const handlePasswordKeyDown = (event: any) => {
    if (event.key === 'Enter') verifyPasswordForEmail();
  };

  const handleEmailKeyDown = (event: any) => {
    if (event.key === 'Enter') saveEmail();
  };

  const openPasswordReset = () => {
    setPasswordResetDraft({ current: '', next: '', confirm: '' });
    setPasswordResetError('');
    setPasswordResetSuccess('');
    setEmailFlowStep('reset-password');
  };

  const cancelPasswordReset = () => {
    setPasswordResetDraft({ current: '', next: '', confirm: '' });
    setPasswordResetError('');
    setEmailFlowStep('account');
  };

  const resetPassword = async () => {
    if (!passwordResetDraft.current) {
      setPasswordResetError('Please enter your current password.');
      return;
    }
    if (passwordResetDraft.next.length < 12) {
      setPasswordResetError('New password must be at least 12 characters.');
      return;
    }
    if (passwordResetDraft.next.length > 128) {
      setPasswordResetError('New password must be 128 characters or fewer.');
      return;
    }
    if (passwordResetDraft.next !== passwordResetDraft.confirm) {
      setPasswordResetError('New passwords do not match.');
      return;
    }
    setIsResettingPassword(true);
    setPasswordResetError('');
    try {
      await api.put(accountPasswordPath, {
        currentPassword: passwordResetDraft.current,
        newPassword: passwordResetDraft.next
      });
      setPasswordResetDraft({ current: '', next: '', confirm: '' });
      setPasswordResetSuccess('Your password has been changed.');
      setEmailFlowStep('account');
    } catch (error: any) {
      setPasswordResetError(error.message || 'Could not change your password.');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const startGoogleLink = (event: any) => startProviderLink({
    event,
    password: googleLinkPassword,
    setPassword: setGoogleLinkPassword,
    setError: setGoogleLinkError,
    setStatus: setGoogleLinkStatus,
    setPending: setIsLinkingGoogle,
    endpoint: accountGoogleLinkStartPath,
    hostname: 'accounts.google.com',
    provider: 'Google',
    allowDefaultPort: true
  });

  const startAppleLink = (event: any) => startProviderLink({
    event,
    password: appleLinkPassword,
    setPassword: setAppleLinkPassword,
    setError: setAppleLinkError,
    setStatus: setAppleLinkStatus,
    setPending: setIsLinkingApple,
    endpoint: accountAppleLinkStartPath,
    hostname: 'appleid.apple.com',
    provider: 'Apple'
  });

  // ── Board backup / restore ────────────────────────────────────────────────
  const handleExportJSON = () => { void onExportJSON?.(); };

    const clearBoard = () => {
      if (isReadOnly || !boardId || clearConfirmBoardId !== boardId) return;
      setItems?.([]);
      setClearConfirmBoardId(null);
    };

    const cancelDeleteAccount = () => {
      setDeleteEmail('');
      setDeletePassword('');
      setDeleteError('');
      onChangeActiveTab?.('account');
    };

    const deleteAccount = async () => {
      if (deleteEmail.trim().toLowerCase() !== displayEmail.trim().toLowerCase()) {
        setDeleteError('Email does not match this account.');
        return;
      }
      if (!deletePassword) {
        setDeleteError('Please enter your current password.');
        return;
      }
      setIsDeletingAccount(true);
      setDeleteError('');
      try {
        await onDeleteAccount?.({ email: deleteEmail.trim(), currentPassword: deletePassword });
      } catch (error: any) {
        setDeleteError(error.message || 'Could not delete your account.');
        setIsDeletingAccount(false);
      }
    };

    const section = activeTab === 'delete' ? 'account' : activeTab;
    const changeSection = (id: string) => {
      if (id !== 'account') cancelEmailFlow();
      onChangeActiveTab?.(id);
    };

    // ── Tab panes ─────────────────────────────────────────────────────────────
    return (
      <ModalShell
        ariaLabelledBy="account-settings-title"
        layer="popover"
        onClose={onClose}
        className="mila-settings-dialog border-0 bg-surface text-label"
        style={{
          width: uiPx(820),
          maxWidth: 'calc(100vw - 24px)',
          height: uiPx(740),
          maxHeight: 'calc(100dvh - 24px)',
          borderRadius: uiPx(8),
          boxShadow: '0 24px 70px color-mix(in srgb, var(--mila-black) 55%, transparent)'
        }}
      >
        {(requestClose) => <>
          <ModalHeader
            title="Account settings"
            titleId="account-settings-title"
            closeLabel="Close settings"
            onClose={requestClose}
            className="mila-responsive-dialog-header"
          />
          <div className="mila-section-dialog-body flex min-h-0 min-w-0 flex-1">
            <label className="mila-section-dialog-picker shrink-0 gap-1 px-4 pt-3 text-ui-sm font-medium">
              Settings section
              <Select value={section} onChange={event => changeSection(event.target.value)} className="min-w-0">
                {NAV_ITEMS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </Select>
            </label>
            <NavList aria-label="Settings" className="mila-section-dialog-nav mila-settings-tabs-nav shrink-0 overflow-y-auto">
              <div className="mila-settings-tabs">
                {NAV_ITEMS.map(item => (
                  <NavListItem
                    key={item.id}
                    type="button"
                    current={section === item.id}
                    className={`flex w-full items-center text-left transition-colors duration-fast ${section === item.id ? 'bg-tab-active text-heading' : 'text-label hover:bg-hover-soft'}`}
                    onClick={() => changeSection(item.id)}
                    style={{ minHeight: uiPx(38), borderRadius: uiPx(4), padding: `0 ${uiPx(16)}`, fontSize: uiPx(14) }}
                  >
                    {item.label}
                  </NavListItem>
                ))}
              </div>
            </NavList>

            <div
              className="mila-settings-main min-h-0 min-w-0 flex-1 overflow-y-auto"
              onKeyDown={event => {
                if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || activeTab !== 'account') return;
                if (emailFlowStep === 'reset-password') cancelPasswordReset();
                else if (emailFlowStep !== 'account') cancelEmailFlow();
                else if (isEditingName) cancelNameEdit();
                else return;
                event.preventDefault();
                event.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>('.mila-modal-close')?.focus();
              }}
            >
              {settingsSaveStatus === 'saving' && <p className="mb-4 text-sm text-muted" role="status"><Spinner size="sm" label="Saving settings" /> Saving settings…</p>}
              {settingsSaveStatus === 'error' && <Banner variant="err" className="mb-4 flex items-center justify-between gap-3 text-sm" role="alert"><span>{settingsSaveError || 'Could not save settings.'}</span><Button type="button" variant="link" size="small" className="font-bold underline" onClick={onRetrySettingsSave}>Retry</Button></Banner>}
              {settingsSaveStatus === 'saved' && <p className="mb-4 text-sm text-muted" role="status">Settings saved.</p>}
              <div key={activeTab} className="mila-tab-enter">
                {activeTab === 'account' && <AccountTab passwordDraft={passwordDraft} setPasswordDraft={setPasswordDraft} setEmailFlowError={setEmailFlowError} handlePasswordKeyDown={handlePasswordKeyDown} emailFlowError={emailFlowError} verifyPasswordForEmail={verifyPasswordForEmail} isVerifyingPassword={isVerifyingPassword} cancelEmailFlow={cancelEmailFlow} emailDraft={emailDraft} setEmailDraft={setEmailDraft} handleEmailKeyDown={handleEmailKeyDown} saveEmail={saveEmail} passwordResetDraft={passwordResetDraft} setPasswordResetDraft={setPasswordResetDraft} setPasswordResetError={setPasswordResetError} resetPassword={resetPassword} cancelPasswordReset={cancelPasswordReset} passwordResetError={passwordResetError} isResettingPassword={isResettingPassword} passwordResetSuccess={passwordResetSuccess} isEditingName={isEditingName} nameDraft={nameDraft} setNameDraft={setNameDraft} handleNameKeyDown={handleNameKeyDown} saveName={saveName} displayName={displayName} updateName={updateName} displayEmail={displayEmail} updateEmail={updateEmail} openPasswordReset={openPasswordReset} googleConfigured={googleConfigured} googleLinked={googleLinked} googleAccountLoaded={googleAccountLoaded} showGoogleLink={showGoogleLink} googleLinkPassword={googleLinkPassword} googleLinkError={googleLinkError} googleLinkStatus={googleLinkStatus} isLinkingGoogle={isLinkingGoogle} setShowGoogleLink={setShowGoogleLink} setGoogleLinkError={setGoogleLinkError} setGoogleLinkPassword={setGoogleLinkPassword} startGoogleLink={startGoogleLink} appleConfigured={appleConfigured} appleLinked={appleLinked} appleAccountLoaded={appleAccountLoaded} showAppleLink={showAppleLink} appleLinkPassword={appleLinkPassword} appleLinkError={appleLinkError} appleLinkStatus={appleLinkStatus} isLinkingApple={isLinkingApple} setShowAppleLink={setShowAppleLink} setAppleLinkError={setAppleLinkError} setAppleLinkPassword={setAppleLinkPassword} startAppleLink={startAppleLink} onChangeActiveTab={onChangeActiveTab} emailFlowStep={emailFlowStep} />}
                {activeTab === 'delete' && <DeleteAccountTab deleteEmail={deleteEmail} displayEmail={displayEmail} setDeleteEmail={setDeleteEmail} setDeleteError={setDeleteError} deleteAccount={deleteAccount} cancelDeleteAccount={cancelDeleteAccount} deletePassword={deletePassword} setDeletePassword={setDeletePassword} deleteError={deleteError} isDeletingAccount={isDeletingAccount} />}
                {activeTab === 'integrations' && <Suspense fallback={null}><IntegrationsTab callbackResult={githubResult} /></Suspense>}
                {activeTab === 'emails' && <Suspense fallback={null}><EmailsTab notifications={notifications} updateNotification={updateNotification} updateMentionDesktop={updateMentionDesktop} updateReminderDesktop={updateReminderDesktop} desktopMentionStatus={desktopMentionStatus} desktopReminderStatus={desktopReminderStatus} desktopReminderPermission={desktopReminderPermission} /></Suspense>}
                {activeTab === 'appearance' && <Suspense fallback={null}><AppearanceTab themeMode={themeMode} appearance={appearance} updateUserSetting={updateUserSetting} onChangeThemeMode={onChangeThemeMode} /></Suspense>}
                {activeTab === 'preferences' && <Suspense fallback={null}><PreferencesTab preferences={preferences} canvasSettings={canvasSettings} updateUserSetting={updateUserSetting} updateCanvasSetting={updateCanvasSetting} /></Suspense>}
                {activeTab === 'localization' && <Suspense fallback={null}><LocalizationTab localization={localization} updateLocalization={updateLocalization} /></Suspense>}
                {activeTab === 'toolbar' && <Suspense fallback={null}><ToolbarTab visibleToolbarItems={visibleToolbarItems} toggleToolbarItem={toggleToolbarItem} updateToolbarItems={updateToolbarItems} /></Suspense>}
                {activeTab === 'privacy' && <Suspense fallback={null}><PrivacyTab privacy={privacy} updateUserSetting={updateUserSetting} handleExportJSON={handleExportJSON} exportBusy={exportBusy} exportDisabled={exportDisabled} exportError={exportError} onDismissExportError={onDismissExportError} fileInputRef={fileInputRef} handleImportJSON={handleImportJSON} isReadOnly={isReadOnly} importBusy={importBusy} importStatus={importStatus} importError={importError} boardId={boardId} clearConfirmBoardId={clearConfirmBoardId} setClearConfirmBoardId={setClearConfirmBoardId} clearBoard={clearBoard} /></Suspense>}
              </div>
            </div>
          </div>
        </>}
      </ModalShell>
    );
  }
