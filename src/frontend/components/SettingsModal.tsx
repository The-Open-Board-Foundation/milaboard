import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Check, ChevronDown, Globe2, X } from 'lucide-react';
import ModalShell from './ModalShell';
import { api } from '../lib/api';
import { defaultToolbarVisibleItems, toolbarSettingsItems, isToolbarItemVisible } from '../tools/registry';
import { DEFAULT_INTERFACE_SIZE, DEFAULT_LOCALIZATION, DEFAULT_SETTINGS, LOCALIZATION_TIME_FORMATS } from '../../shared/domain/settings';
import { cloneBoardItems } from '../../shared/domain/boardItems';
import { MAX_BOARD_BACKUP_BYTES, parseBoardImport } from './boardBackup';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import { boardAttachmentsPath, boardOperationsPath, boardPath } from '../../shared/api/routes';
import { uploadAttachment } from '../features/files/attachmentTransport';
import { createId } from '../../shared/id';
import ToggleIndicator from './ToggleIndicator';
import { uiPx } from '../lib/uiScale';
import { getBrowserLocale, TABLE_LOCALE_OPTIONS } from '../../shared/domain/tableLocale';
import { TABLE_CURRENCY_OPTIONS } from '../../shared/domain/tableCurrency';
import { accountAppleLinkStartPath, accountApplePath, accountGoogleLinkStartPath, accountGooglePath, accountPasswordPath, authVerifyPasswordPath, configPath } from '../../shared/api/routes';
import { ICON_SIZE } from '../lib/uiScale';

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

const NUMBER_DATE_LOCALE_OPTIONS = TABLE_LOCALE_OPTIONS.map(option => ({
  value: option.value,
  label: `${option.label} (${option.description})`
}));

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
  { id: 'emails', label: 'Emails & notifications' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'localization', label: 'Localization' },
  { id: 'toolbar', label: 'Toolbar options' },
  { id: 'privacy', label: 'Privacy' }
];

const accentLink = 'text-ui-md font-bold text-accent hover:text-accent-hover';
const rowStyle = { display: 'grid', gridTemplateColumns: `${uiPx(156)} 1fr`, alignItems: 'center', gap: uiPx(14) };
const sectionStyle = { display: 'grid', gap: uiPx(18) };

// ── Shared building blocks (module scope so React keeps them mounted) ──────

const Toggle = ({ checked, onChange, variant = 'orange', disabled = false, ariaLabel = undefined }: any) => (
  <button
    type="button"
    disabled={disabled}
    onClick={() => onChange(!checked)}
    aria-pressed={checked}
    aria-label={ariaLabel || (disabled ? 'Not available' : undefined)}
    title={disabled ? 'Not available' : undefined}
    className="inline-flex h-5 w-9.5 items-center justify-center p-0 disabled:opacity-50"
  >
    <ToggleIndicator checked={checked} variant={variant} />
  </button>
);

const ShortcutHint = ({ keys }: any) => (
  <div className="flex items-center gap-1" aria-hidden="true">
    {keys.map((key: any, index: any) => (
      key === 'or'
        ? <span key={`${key}-${index}`} className="px-0.25 text-ui-xs text-muted">or</span>
        : (
          <span
            key={`${key}-${index}`}
            className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-ui-xs border border-edge bg-kbd px-1.5 text-ui-xs leading-none text-muted"
          >
            {key}
          </span>
        )
    ))}
  </div>
);

const PreferenceRow = ({ title = '', description, checked, onChange, compact = false, disabled = false }: any) => (
  <div className={`flex items-start justify-between gap-8 ${compact ? 'min-h-7' : 'min-h-13.25'}`} aria-disabled={disabled} title={disabled ? 'Not available' : undefined}>
    <div className="min-w-0">
      {title && <div className="text-ui-lg font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">{title}</div>}
      <div className={`${title ? 'mt-2' : ''} text-ui-md leading-[calc(18px*var(--mila-ui-scale))] text-body`}>{description}{disabled && <span className="ml-2 font-semibold">Not available</span>}</div>
    </div>
    <div className="shrink-0 pt-0.5">
      <Toggle checked={checked} onChange={onChange} variant="green" disabled={disabled} ariaLabel={title || description} />
    </div>
  </div>
);

const LocalizationSelect = ({ label, value, onChange, options, icon = null, disabled = false }: any) => {
  const id = useId();
  return (
    <div className="mila-settings-localization-row grid items-center" style={{ gridTemplateColumns: `${uiPx(210)} ${uiPx(249)}`, minHeight: uiPx(52) }} aria-disabled={disabled} title={disabled ? 'Not available' : undefined}>
      <label htmlFor={id} className="text-ui-lg font-bold text-label">{label}{disabled && <span className="ml-2 text-xs font-normal">Not available</span>}</label>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute left-[12px] top-1/2 flex -translate-y-1/2 text-muted">
            {icon}
          </span>
        )}
        <select
          id={id}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`h-7.75 w-full appearance-none rounded-ui-sm border border-edge bg-input text-ui-md text-heading outline-none transition-colors hover:border-edge-hover focus:border-edge-focus ${icon ? 'pl-9.5' : 'pl-2.75'} pr-8.5`}
        >
          {options.map((option: any) => {
            const optionValue = typeof option === 'string' ? option : option.value;
            const optionLabel = typeof option === 'string' ? option : option.label;
            return (
              <option key={optionValue} value={optionValue}>{optionLabel}</option>
            );
          })}
        </select>
        <ChevronDown
          size={ICON_SIZE.md}
          strokeWidth={2}
          className="pointer-events-none absolute right-[11px] top-1/2 -translate-y-1/2 text-muted"
        />
      </div>
    </div>
  );
};

const NotificationRow = ({ label, desktopKey, emailKey, notifications, onChangeNotification, desktopAvailable = false, onDesktopChange = undefined }: any) => (
  <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', minHeight: uiPx(30) }}>
    <div className="text-ui-lg text-label">{label}{!desktopAvailable && <span className="ml-2 text-xs">Not available</span>}</div>
    <div className="flex justify-center">
      <Toggle
        disabled={!desktopAvailable}
        checked={Boolean(notifications[desktopKey])}
        onChange={(value: any) => desktopAvailable ? onDesktopChange?.(value) : onChangeNotification(desktopKey, value)}
        variant="desktop"
      />
    </div>
    <div className="flex justify-center">
      <Toggle
        disabled
        checked={Boolean(notifications[emailKey])}
        onChange={(value: any) => onChangeNotification(emailKey, value)}
        variant="green"
      />
    </div>
  </div>
);

const SettingsRow = ({ label, children }: any) => (
  <div className="mila-settings-row text-ui-lg" style={rowStyle}>
    <div className="font-bold text-label">{label}</div>
    <div>{children}</div>
  </div>
);

const AccountProviderLink = ({ provider, configured, linked, loaded, showForm, password, error, status, pending, onToggle, onPasswordChange, onSubmit }: any) => {
  if (!configured) return null;
  const passwordInputId = `account-link-${provider.toLowerCase()}-password`;
  return <>
    {status && <div role="status" className="mb-5.5 rounded-ui-md bg-success/15 px-4 py-3 text-ui-md font-bold text-success">{status}</div>}
    <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(82)} minmax(0, 1fr) ${uiPx(58)}` }}>
      <div className="font-bold text-label">{provider}:</div>
      <div className="text-heading">{!loaded ? 'Loading…' : linked ? 'Connected' : 'Not connected'}</div>
      {loaded && !linked && <button type="button" className={accentLink} onClick={onToggle} disabled={pending}>{showForm ? 'Cancel' : 'Link'}</button>}
    </div>
    {showForm && !linked && <form onSubmit={onSubmit} className="mt-3 max-w-90">
      <label htmlFor={passwordInputId} className="mb-1.5 block text-ui-md text-label">Enter your current password to link {provider}.</label>
      <input id={passwordInputId} type="password" autoComplete="current-password" value={password} onChange={event => onPasswordChange(event.target.value)} disabled={pending} className="h-8.75 w-full rounded-ui-sm border border-edge bg-input px-2.5 text-ui-lg text-heading outline-none focus:border-edge-focus" />
      {error && <div role="alert" className="mt-2 text-ui-md text-danger">{error}</div>}
      <button type="submit" disabled={pending} className="mt-3 h-8.75 rounded-ui-md bg-accent px-4 text-ui-md font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60">{pending ? 'Connecting…' : `Continue with ${provider}`}</button>
    </form>}
    {error && !showForm && <div role="alert" className="mt-3 text-ui-md text-danger">{error}</div>}
  </>;
};

const SectionDivider = () => <div className="h-px bg-divider" style={{ margin: `${uiPx(34)} 0 ${uiPx(28)}` }} />;

const EmailFlowInput = (props: any) => (
  <input
    {...props}
    className="h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg text-heading outline-none placeholder:text-muted focus:border-edge-focus"
  />
);

const ToolbarTile = ({ item, selected, onToggle }: any) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      disabled={!item.available}
      onClick={onToggle}
      className={`flex h-18 w-18 flex-col items-center justify-center rounded-ui-lg border text-center transition-colors ${selected
          ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong bg-surface text-heading'
          : 'border-transparent bg-raised text-icon hover:border-edge-hover'
        }`}
      aria-pressed={selected}
      aria-label={`${item.label}${item.available ? '' : ' (Not available)'}`}
      title={item.available ? undefined : 'Not available'}
    >
      <span
        className={`mb-1.5 flex h-7.75 w-7.75 items-center justify-center rounded-ui-xs ${item.iconBg || 'bg-chip'} ${item.iconColor || 'text-icon'}`}
      >
        {item.customIcon || <Icon size={ICON_SIZE.xl} strokeWidth={1.8} />}
      </span>
      <span className="max-w-full truncate px-1 text-ui-xs leading-none text-heading">{item.label}{!item.available && <span className="block text-ui-2xs">Not available</span>}</span>
    </button>
  );
};

const InterfacePreview = ({ selected, onClick, scale = 1, disabled = false, label = 'Interface size' }: any) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`relative h-28 rounded-ui-lg border bg-preview text-left transition-colors ${selected
        ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong'
        : 'border-edge hover:border-edge-hover'
      }`}
    style={{ padding: `${uiPx(16)} ${uiPx(18)}`, width: uiPx(160) }}
    aria-pressed={selected}
    aria-label={disabled ? 'Interface size (Not available)' : label}
    title={disabled ? 'Not available' : undefined}
  >
    <div
      className="font-bold text-heading"
      style={{ fontFamily: 'Georgia, Times, serif', fontSize: uiPx(16 * scale), lineHeight: 1.05 }}
    >
      Dieter Rams
    </div>
    <div
      className="mt-2 overflow-hidden text-icon"
      style={{ fontSize: uiPx(13 * scale), lineHeight: 1.28, maxHeight: uiPx(48) }}
    >
      Good design emphasizes the usefulness of a product while disregarding anything that could possibly detract.
    </div>
    {selected && (
      <span className="absolute right-[5px] top-[5px] flex h-4 w-4 items-center justify-center rounded-full bg-success text-white">
        <Check size={ICON_SIZE.sm} strokeWidth={3} />
      </span>
    )}
  </button>
);

// Fixed light/dark mockups; these hexes intentionally do not follow the theme.
const ThemePreview = ({ mode, label, selected, onSelect }: any) => {
  const isLight = mode === 'light';
  return (
    <button
      type="button"
      onClick={() => onSelect(mode)}
      className={`relative h-28 rounded-ui-lg border transition-colors ${selected
          ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong'
          : 'border-transparent hover:border-edge-hover'
        }`}
      style={{ width: uiPx(160), background: isLight ? '#e9ecef' : '#303030' }}
      aria-pressed={selected}
      aria-label={label}
    >
      <div className="absolute left-1/2 top-[12px] h-0.75 w-12 -translate-x-1/2 rounded-full" style={{ background: isLight ? '#626262' : '#8b8b8b' }} />
      <div className="absolute left-[7px] top-[30px] grid gap-2">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="h-1.75 w-1.75 rounded-ui-xs" style={{ background: isLight ? (dot === 1 ? '#8fa4ff' : '#ffffff') : (dot === 1 ? '#516aa4' : '#595959') }} />
        ))}
      </div>
      <div
        className="absolute left-[33px] top-[37px] h-10.5 w-13"
        style={{ background: isLight ? '#ffffff' : '#3a3a3a' }}
      >
        <span className="absolute left-[8px] top-[9px] h-0.5 w-7" style={{ background: isLight ? '#666666' : '#909090' }} />
        <span className="absolute left-[8px] top-[16px] h-0.5 w-9.5" style={{ background: isLight ? '#888888' : '#6c6c6c' }} />
        <span className="absolute left-[8px] top-[23px] h-0.5 w-8" style={{ background: isLight ? '#8a8a8a' : '#666666' }} />
      </div>
      <div
        className="absolute right-[18px] top-[37px] h-12 w-13.5 overflow-hidden"
        style={{ background: isLight ? '#ffffff' : '#3b3b3b' }}
      >
        <div className="absolute bottom-[8px] left-[8px] h-4.5 w-7 border-t-[2px] border-n-700" />
        <div
          className="absolute right-[3px] top-[3px] h-9.5 w-7.5"
          style={{
            background: isLight ? '#545454' : '#878787',
            clipPath: 'polygon(10% 4%, 90% 8%, 60% 38%, 92% 42%, 38% 96%, 48% 52%, 4% 72%, 36% 34%)'
          }}
        />
      </div>
      {selected && (
        <span className="absolute right-[5px] top-[5px] flex h-4 w-4 items-center justify-center rounded-full bg-success text-white">
          <Check size={ICON_SIZE.sm} strokeWidth={3} />
        </span>
      )}
    </button>
  );
};

const TOOLBAR_TILE_STYLE: Record<string, any> = {
  board: { iconBg: 'bg-tool-blue', iconColor: 'text-white' },
  comment: { iconBg: 'bg-tool-blue-deep', iconColor: 'text-tool-blue-soft' },
  audio: { iconBg: 'bg-tool-green', iconColor: 'text-white' },
  video: { iconBg: 'bg-tool-sky', iconColor: 'text-white' },
  upload: { iconBg: 'bg-divider' }
};
const TOOLBAR_MAIN_ITEMS = toolbarSettingsItems.filter((item) => item.settingsGroup !== 'actions').map((item) => ({ ...item, ...TOOLBAR_TILE_STYLE[item.id] }));
const TOOLBAR_ACTION_ITEMS = toolbarSettingsItems.filter((item) => item.settingsGroup === 'actions').map((item) => ({ ...item, ...TOOLBAR_TILE_STYLE[item.id] }));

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
  const [importError, setImportError] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [desktopReminderStatus, setDesktopReminderStatus] = useState('');
  const [desktopMentionStatus, setDesktopMentionStatus] = useState('');
  const [desktopReminderPermission, setDesktopReminderPermission] = useState(() => (
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  ));
  const fileInputRef = useRef<any>(null);
  const activeBoardIdRef = useRef(boardId);
  const activeReadOnlyRef = useRef(isReadOnly);
  const activeImportRef = useRef<any>(null);
  useLayoutEffect(() => {
    activeBoardIdRef.current = boardId;
    activeReadOnlyRef.current = isReadOnly;
  }, [boardId, isReadOnly]);

  useEffect(() => {
    const abortImport = () => {
      const active = activeImportRef.current;
      if (!active) return;
      active.controller.abort();
      active.reader?.abort();
      activeImportRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    if (!isOpen) abortImport();
    return abortImport;
  }, [boardId, isOpen]);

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
    if (event.key === 'Escape') cancelNameEdit();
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
    if (event.key === 'Escape') cancelEmailFlow();
  };

  const handleEmailKeyDown = (event: any) => {
    if (event.key === 'Enter') saveEmail();
    if (event.key === 'Escape') cancelEmailFlow();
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

  const runParsedBoardImport = (
    archiveText: string,
    capturedBoardId: string,
    attachmentIdByAssetId?: Record<string, string>,
    signal?: AbortSignal
  ) => {
    const parsed = parseBoardImport(archiveText, {
      authorId: accountEmail || 'imported',
      authorName: accountName || 'Imported',
      rootBoardId: capturedBoardId,
      attachmentIdByAssetId,
    });
    setImportError('');
    setImportStatus('');

    if (!parsed.isArchive) {
      setItems?.(cloneBoardItems(parsed.items, 0));
      return;
    }

    // Archive items already have fresh IDs that match childBoards[].boardId.
    setItems?.(parsed.items);

    if (parsed.childBoards.length === 0 && parsed.commentPosts.length === 0) {
      setImportStatus(`Imported 1 board (${parsed.itemCount} items).`);
      return;
    }

    void (async () => {
      setImportBusy(true);
      try {
        const ensureActive = () => {
          if (signal?.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) {
            throw new DOMException('Import was cancelled.', 'AbortError');
          }
        };
        if (parsed.commentPosts.length > 0 && capturedBoardId) {
          const commentItemIds = new Set(parsed.commentPosts.map(post => post.itemId));
          const deadline = Date.now() + 10_000;
          let rootPayload: any = null;
          while (Date.now() < deadline) {
            ensureActive();
            try {
              const candidate = await api.get(boardPath(capturedBoardId), { signal });
              const existingIds = new Set((candidate?.items || []).map((item: any) => item.id));
              if ([...commentItemIds].every(id => existingIds.has(id))) {
                rootPayload = candidate;
                break;
              }
            } catch { /* wait for sync */ }
            await new Promise(resolve => setTimeout(resolve, 150));
          }
          if (rootPayload) {
            const rootEpoch = rootPayload.operationEpoch || 'import';
            const rootRev = rootPayload.revision ?? 0;
            await api.post(
              boardOperationsPath(false, capturedBoardId),
              {
                mutationId: `${rootEpoch}:${crypto.randomUUID()}`,
                baseRevision: rootRev,
                boardRevisions: { [capturedBoardId]: rootRev },
                operations: parsed.commentPosts.map(post => ({
                  type: 'comment.post',
                  boardId: capturedBoardId,
                  itemId: post.itemId,
                  ...(post.cardId ? { cardId: post.cardId } : {}),
                  messageId: post.messageId,
                  content: post.content,
                })),
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
          }
        }

        const totalChildren = parsed.childBoards.length;
        const waitForChildBoard = async (childBoardId: string) => {
          const deadline = Date.now() + 10_000;
          while (Date.now() < deadline) {
            ensureActive();
            try {
              return await api.get(boardPath(childBoardId), { signal });
            } catch {
              await new Promise(resolve => setTimeout(resolve, 150));
            }
          }
          throw new Error(`Timed out waiting for sub-board ${childBoardId} to be created.`);
        };

        let importedChildren = 0;
        for (const child of parsed.childBoards) {
          ensureActive();
          setImportStatus(`Importing sub-boards (${importedChildren + 1}/${totalChildren}): ${child.title}…`);
          const childPayload = await waitForChildBoard(child.boardId);
          const epoch = childPayload.operationEpoch || 'import';
          let childRevision = childPayload.revision ?? 0;
          if (child.items.length > 0) {
            const operations: any[] = child.items.map((item: any, position: number) => ({
              type: 'item.create',
              boardId: child.boardId,
              itemId: item.id,
              item,
              position,
            }));
            for (const post of child.commentPosts) {
              operations.push({
                type: 'comment.post',
                boardId: child.boardId,
                itemId: post.itemId,
                ...(post.cardId ? { cardId: post.cardId } : {}),
                messageId: post.messageId,
                content: post.content,
              });
            }
            const createResponse = await api.post(
              boardOperationsPath(false, child.boardId),
              {
                mutationId: `${epoch}:${crypto.randomUUID()}`,
                baseRevision: childRevision,
                boardRevisions: { [child.boardId]: childRevision },
                operations,
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
            if (typeof createResponse?.revision === 'number') {
              childRevision = createResponse.revision;
            }
          }
          if (child.isTemplate) {
            await api.post(
              boardOperationsPath(false, child.boardId),
              {
                mutationId: `${epoch}:${crypto.randomUUID()}`,
                baseRevision: childRevision,
                boardRevisions: { [child.boardId]: childRevision },
                operations: [
                  {
                    type: 'board.template',
                    boardId: child.boardId,
                    expectedBoardRevision: childRevision,
                    isTemplate: true,
                  },
                ],
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
          }
          importedChildren += 1;
        }
        setImportStatus(`Imported ${parsed.boardCount} boards (${parsed.itemCount} items).`);
      } catch (childError: any) {
        if (signal?.aborted || childError?.name === 'AbortError') return;
        setImportStatus('');
        setImportError(childError?.message || 'Could not import all sub-boards.');
      } finally {
        setImportBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    })();
  };

  const handleImportJSON = (event: any) => {
    const file: File | undefined = event.target.files?.[0];
    const capturedBoardId = boardId;
    if (!file || isReadOnly || !capturedBoardId) { event.target.value = ''; return; }
    const isZip = file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    const maxBytes = isZip ? 200 * 1024 * 1024 : MAX_BOARD_BACKUP_BYTES;
    if (file.size > maxBytes) {
      setImportError(isZip ? 'ZIP archive must be 200 MB or smaller.' : 'Backup file must be 10 MB or smaller.');
      event.target.value = '';
      return;
    }

    if (isZip) {
      activeImportRef.current?.controller.abort();
      activeImportRef.current?.reader?.abort();
      const controller = new AbortController();
      const activeImport = { controller, reader: null as FileReader | null, boardId: capturedBoardId };
      activeImportRef.current = activeImport;
      void (async () => {
        setImportBusy(true);
        setImportError('');
        setImportStatus('Reading archive…');
        try {
          const zip = await JSZip.loadAsync(file);
          if (controller.signal.aborted) return;
          const archiveEntry = zip.file('archive.json') || zip.file(/\.json$/i)[0];
          if (!archiveEntry) {
            throw new Error('ZIP archive does not contain an archive.json file.');
          }
          const archiveText = await archiveEntry.async('string');
          if (controller.signal.aborted) return;
          const rawArchive = JSON.parse(archiveText);
          const bundledAssets = Array.isArray(rawArchive?.assets)
            ? rawArchive.assets.filter((asset: any) => typeof asset?.id === 'string' && typeof asset?.archivePath === 'string')
            : [];

          const attachmentIdByAssetId: Record<string, string> = {};
          const attachPath = boardAttachmentsPath(false, capturedBoardId);
          for (let i = 0; i < bundledAssets.length; i += 1) {
            if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) return;
            const asset = bundledAssets[i];
            const entry = zip.file(asset.archivePath);
            if (!entry) continue;
            setImportStatus(`Uploading images (${i + 1}/${bundledAssets.length})…`);
            const blob = await entry.async('blob');
            if (controller.signal.aborted) return;
            if (blob.size === 0) continue;
            const mimeType = typeof asset.mimeType === 'string' && asset.mimeType ? asset.mimeType : (blob.type || 'application/octet-stream');
            const fallbackName = asset.archivePath.split('/').pop() || `${asset.id}.bin`;
            const filename = typeof asset.filename === 'string' && asset.filename.trim() ? asset.filename.trim() : fallbackName;
            const uploadFile = new File([blob], filename, { type: mimeType });
            try {
              const uploaded = await uploadAttachment(attachPath, uploadFile, `imp_${createId()}`, undefined, controller.signal, mimeType);
              if (uploaded?.id) {
                attachmentIdByAssetId[asset.id] = uploaded.id;
              }
            } catch {
              // Skip failed image uploads; archive converter falls back to external URL.
            }
          }

          if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) return;
          setImportBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          runParsedBoardImport(archiveText, capturedBoardId, attachmentIdByAssetId, controller.signal);
        } catch (err: any) {
          if (controller.signal.aborted) return;
          setImportStatus('');
          setImportError(err?.message || 'Could not import ZIP archive.');
          setImportBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      })();
      return;
    }

    const reader = new FileReader();
    activeImportRef.current?.controller.abort();
    activeImportRef.current?.reader?.abort();
    const controller = new AbortController();
    activeImportRef.current = { controller, reader, boardId: capturedBoardId };
    reader.onload = (readerEvent) => {
      if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) { if (fileInputRef.current) fileInputRef.current.value = ''; return; }
      activeImportRef.current = null;
      if (activeReadOnlyRef.current) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      try {
        const result = readerEvent.target?.result;
        runParsedBoardImport(typeof result === 'string' ? result : '', capturedBoardId, undefined, controller.signal);
      } catch (error: any) {
        setImportStatus('');
        setImportError(error.message || 'Could not read that JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) { if (fileInputRef.current) fileInputRef.current.value = ''; return; }
      activeImportRef.current = null;
      if (activeReadOnlyRef.current) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setImportError('Could not read that JSON file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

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

    // ── Tab panes ─────────────────────────────────────────────────────────────
    const renderEmailPasswordScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(32), fontSize: uiPx(21) }}>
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
          <button
            type="button"
            className="h-9.25 w-30 rounded-ui-md bg-accent text-ui-lg font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-70"
            onClick={verifyPasswordForEmail}
            disabled={isVerifyingPassword}
          >
            {isVerifyingPassword ? 'Checking...' : 'Continue'}
          </button>
          <button
            type="button"
            className="text-ui-lg font-bold text-label hover:text-heading"
            onClick={cancelEmailFlow}
          >
            Cancel
          </button>
        </div>
      </div>
    );

    const renderEmailChangeScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(32), fontSize: uiPx(21) }}>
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
          <button
            type="button"
            className="h-9.25 w-30 rounded-ui-md bg-accent text-ui-lg font-bold text-white hover:bg-accent-hover"
            onClick={saveEmail}
          >
            Save
          </button>
          <button
            type="button"
            className={accentLink}
            onClick={cancelEmailFlow}
          >
            Cancel
          </button>
        </div>
      </div>
    );

    const renderPasswordResetScreen = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(32), fontSize: uiPx(21) }}>Reset your password</h2>
        <div className="grid gap-4.5">
          {[
            { key: 'current', label: 'Current password', autoComplete: 'current-password', autoFocus: true },
            { key: 'next', label: 'New password', autoComplete: 'new-password' },
            { key: 'confirm', label: 'Confirm new password', autoComplete: 'new-password' }
          ].map((field) => (
            <label key={field.key} className="block text-ui-lg font-bold text-label">
              {field.label}
              <input
                type="password"
                autoComplete={field.autoComplete}
                minLength={field.key === 'next' ? 12 : undefined}
                maxLength={128}
                autoFocus={field.autoFocus}
                value={(passwordResetDraft as any)[field.key]}
                onChange={(event) => {
                  setPasswordResetDraft((current) => ({ ...current, [field.key]: event.target.value }));
                  setPasswordResetError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') resetPassword();
                  if (event.key === 'Escape') cancelPasswordReset();
                }}
                className="mt-2 h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg font-normal text-heading outline-none focus:border-edge-focus"
              />
            </label>
          ))}
        </div>
        <div className="mt-2.25 text-ui-sm text-body">Use 12 to 128 characters.</div>
        {passwordResetError && <div role="alert" className="mt-2.5 text-ui-md text-danger">{passwordResetError}</div>}
        <div className="mt-7.5 flex items-center gap-6">
          <button
            type="button"
            onClick={resetPassword}
            disabled={isResettingPassword}
            className="h-9.5 rounded-ui-md bg-accent px-5 text-ui-lg font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isResettingPassword ? 'Changing...' : 'Change password'}
          </button>
          <button type="button" className="text-ui-lg font-bold text-label hover:text-heading" onClick={cancelPasswordReset} disabled={isResettingPassword}>Cancel</button>
        </div>
      </div>
    );

    const renderAccountSettings = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(28), fontSize: uiPx(21) }}>
          Account settings
        </h2>

        {passwordResetSuccess && (
          <div role="status" className="mb-5.5 rounded-ui-md bg-success/15 px-4 py-3 text-ui-md font-bold text-success">
            {passwordResetSuccess}
          </div>
        )}

        <div className="text-ui-lg" style={{ display: 'grid', gap: 18 }}>
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(54)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="font-bold text-label">Name:</div>
            {isEditingName ? (
              <>
                <div className="flex min-w-0 gap-2.5">
                  <input
                    className="h-8.75 min-w-0 flex-1 rounded-ui-sm border border-edge bg-input px-2.5 text-ui-lg text-heading outline-none focus:border-edge-focus"
                    value={nameDraft.firstName}
                    onChange={(event) => setNameDraft({ ...nameDraft, firstName: event.target.value })}
                    onKeyDown={handleNameKeyDown}
                    autoFocus
                    aria-label="First name"
                  />
                  <input
                    className="h-8.75 min-w-0 flex-1 rounded-ui-sm border border-edge bg-input px-2.5 text-ui-lg text-heading outline-none focus:border-edge-focus"
                    value={nameDraft.lastName}
                    onChange={(event) => setNameDraft({ ...nameDraft, lastName: event.target.value })}
                    onKeyDown={handleNameKeyDown}
                    aria-label="Last name"
                  />
                </div>
                <button type="button" className={accentLink} onClick={saveName}>Done</button>
              </>
            ) : (
              <>
                <div className="truncate text-heading">{displayName}</div>
                <button type="button" className={accentLink} onClick={updateName}>Change</button>
              </>
            )}
          </div>
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(54)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="font-bold text-label">Email:</div>
            <div className="truncate text-heading">{displayEmail}</div>
            <button type="button" className={accentLink} onClick={updateEmail}>Change</button>
          </div>
          <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(82)} minmax(0, 1fr) ${uiPx(58)}` }}>
            <div className="font-bold text-label">Password:</div>
            <div className="tracking-[3px] text-heading">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</div>
            <button type="button" className={accentLink} onClick={openPasswordReset}>Reset</button>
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
            onToggle={() => { setShowGoogleLink(value => !value); setGoogleLinkError(''); setGoogleLinkPassword(''); }}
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
            onToggle={() => { setShowAppleLink(value => !value); setAppleLinkError(''); setAppleLinkPassword(''); }}
            onPasswordChange={(value: any) => { setAppleLinkPassword(value); setAppleLinkError(''); }}
            onSubmit={startAppleLink}
          />
        </div>

        <div className="h-px bg-divider" style={{ margin: `${uiPx(42)} 0` }} />

        <div className="text-ui-lg font-bold text-label">Danger zone!</div>
        <button
          className="mt-6 text-ui-lg font-bold text-accent hover:text-accent-hover"
          onClick={() => onChangeActiveTab?.('delete')}
        >
          Delete your account
        </button>
      </div>
    );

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
          <input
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
          <input
            id="delete-account-password"
            type="password"
            autoComplete="current-password"
            value={deletePassword}
            onChange={(event) => { setDeletePassword(event.target.value); setDeleteError(''); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && emailMatches && deletePassword) deleteAccount();
              if (event.key === 'Escape') cancelDeleteAccount();
            }}
            className="mt-2.25 h-9.75 w-full rounded-ui-xs border border-edge bg-input px-3.75 text-ui-lg text-heading outline-none placeholder:text-muted focus:border-edge-focus"
          />
          {deleteError && <div role="alert" className="mt-2.25 text-ui-md text-danger">{deleteError}</div>}
          <div className="mt-6.5 flex items-center gap-6">
            <button
              type="button"
              onClick={deleteAccount}
              disabled={!emailMatches || !deletePassword || isDeletingAccount}
              className={`h-9.5 rounded-ui-sm px-5 text-ui-lg font-bold text-white transition-colors ${emailMatches && deletePassword && !isDeletingAccount
                  ? 'bg-danger hover:brightness-110'
                  : 'cursor-not-allowed border border-white/5 bg-white/[0.035] text-white/25 opacity-70 shadow-none'
                }`}
            >
              {isDeletingAccount ? 'Deleting...' : 'Yes, delete my account'}
            </button>
            <button type="button" className="text-ui-lg font-bold text-label hover:text-heading" onClick={cancelDeleteAccount} disabled={isDeletingAccount}>
              No, I&apos;ve changed my mind
            </button>
          </div>
        </div>
      );
    };

    const renderEmails = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(29), fontSize: uiPx(22) }}>
          Emails & notifications
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', marginBottom: uiPx(14) }}>
          <div className="text-ui-lg font-bold text-label">We'll notify you when someone...</div>
          <div className="text-center text-ui-sm font-bold text-muted">Desktop</div>
          <div className="text-center text-ui-sm font-bold text-label">Email</div>
        </div>

        <div style={{ display: 'grid', gap: 0 }}>
          <NotificationRow label="Invites you to a new board" desktopKey="inviteDesktop" emailKey="inviteEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Mentions you by name" desktopKey="mentionDesktop" emailKey="mentionEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateMentionDesktop} />
          <NotificationRow label="Assigns a task to you" desktopKey="taskDesktop" emailKey="taskEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Adds a comment to a board you share" desktopKey="commentDesktop" emailKey="commentEmail" notifications={notifications} onChangeNotification={updateNotification} />
        </div>

        <div className="h-px bg-divider" style={{ margin: `${uiPx(38)} 0 ${uiPx(31)}` }} />

        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', marginBottom: uiPx(14) }}>
          <div className="text-ui-lg font-bold text-label">We'll send you...</div>
          <div className="text-center text-ui-sm font-bold text-muted">Desktop</div>
          <div className="text-center text-ui-sm font-bold text-label">Email</div>
        </div>

        <div style={{ display: 'grid', gap: 0 }}>
          <NotificationRow label="Reminders for tasks" desktopKey="reminderDesktop" emailKey="reminderEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateReminderDesktop} />
          <NotificationRow label="A daily summary of changes in boards you share" desktopKey="summaryDesktop" emailKey="summaryEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Feature announcements, tips & product news" desktopKey="productDesktop" emailKey="productEmail" notifications={notifications} onChangeNotification={updateNotification} />
        </div>

        <p className="mt-4.5 text-ui-sm text-body" role="status" aria-live="polite">
          {desktopMentionStatus || desktopReminderStatus || (notifications.mentionDesktop && desktopReminderPermission === 'granted'
            ? 'Desktop mention alerts are on while Milaboard is open.'
            : notifications.reminderDesktop && desktopReminderPermission === 'granted'
              ? 'Task desktop reminders are on while Milaboard is open.'
              : (notifications.mentionDesktop || notifications.reminderDesktop) && desktopReminderPermission === 'denied'
                ? 'Desktop alerts are enabled here, but browser permission is blocked.'
                : desktopReminderPermission === 'unsupported'
                  ? 'This browser or connection does not support desktop notifications.'
                  : 'Desktop task reminders and mention alerts work while Milaboard is open.')}
        </p>
      </div>
    );

    const renderAppearance = () => {
      const interfaceOptions = [
        { id: 'small', label: 'Small', scale: 0.8 },
        { id: 'medium', label: 'Medium', scale: 0.9 },
        { id: 'large', label: 'Large (Recommended)', scale: 1 }
      ];
      const systemTheme = themeMode === 'system';
      const selectedThemeMode = systemTheme
        ? (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light')
        : themeMode;

      return (
        <div style={{ maxWidth: uiPx(532) }}>
          <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>Appearance</h2>

          <section>
            <div className="mb-5.25 flex items-center justify-between">
              <div className="text-ui-lg font-bold text-label">Interface</div>
              <ShortcutHint keys={['Ctrl', 'Shift', '<', 'or', '>']} />
            </div>
            <div className="grid gap-6.5" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${uiPx(160)}), 1fr))` }}>
              {interfaceOptions.map((option) => (
                <div key={option.id}>
                  <InterfacePreview
                    {...option}
                    selected={appearance.interfaceSize === option.id}
                    label={`${option.label} interface size`}
                    onClick={() => updateUserSetting('interfaceSize', option.id)}
                  />
                  <div className="mt-2 text-ui-md text-muted">{option.label}</div>
                </div>
              ))}
            </div>

            <div className="mila-settings-appearance-toggle mt-7.25 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-lg font-bold text-label">Display headings in the stylized font</div>
                <div className="mt-2 text-ui-md text-body">Disabling this will make the app work better in some languages</div>
              </div>
              <Toggle
                checked={appearance.stylizedHeadings}
                onChange={(value: any) => updateUserSetting('stylizedHeadings', value)}
                variant="green"
                ariaLabel="Display headings in the stylized font"
              />
            </div>
          </section>

          <div className="h-px bg-divider" style={{ margin: `${uiPx(34)} 0 ${uiPx(31)}` }} />

          <section>
            <div className="mb-5.25 flex items-center justify-between">
              <div className="text-ui-lg font-bold text-label">Color scheme</div>
              <ShortcutHint keys={['Ctrl', 'Shift', 'D']} />
            </div>
            <div className="flex flex-wrap gap-6.5">
              {[
                { mode: 'light', label: 'Light mode' },
                { mode: 'dark', label: 'Dark mode' }
              ].map((option) => (
                <div key={option.mode}>
                  <ThemePreview
                    mode={option.mode}
                    label={option.label}
                    selected={!systemTheme && selectedThemeMode === option.mode}
                    onSelect={(mode: any) => onChangeThemeMode?.(mode)}
                  />
                  <div className="mt-2 text-ui-md text-muted">{option.label}</div>
                </div>
              ))}
            </div>

            <div className="mila-settings-appearance-toggle mt-7.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-lg font-bold text-label">Match system theme</div>
                <div className="mt-2 text-ui-md text-body">This will choose the theme that matches your operating system</div>
              </div>
              <Toggle
                checked={systemTheme}
                onChange={(value: any) => onChangeThemeMode?.(value ? 'system' : selectedThemeMode)}
                variant="green"
              />
            </div>
          </section>
        </div>
      );
    };

    const renderPreferences = () => (
      <div style={{ maxWidth: uiPx(532), paddingBottom: uiPx(12) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>
          Preferences
        </h2>

        <div className="grid gap-4.5">
          <PreferenceRow
            title="Prevent cards from overlapping"
            description="Automatically move nearby cards when editing causes a card to grow"
            checked={preferences.preventOverlap}
            onChange={(value: any) => updateUserSetting('preventOverlap', value)}
          />
          <PreferenceRow
            title="Enable 3D effects when dragging"
            description="Disabling will improve performance on older devices"
            checked={preferences.dragEffects3d}
            onChange={(value: any) => updateUserSetting('dragEffects3d', value)}
          />
          <PreferenceRow
            title="Show grid by default"
            description="Right click on the background to change this setting on an individual board"
            checked={canvasSettings.gridStyle !== 'none'}
            onChange={(value: any) => updateCanvasSetting('gridStyle', value ? 'dots' : 'none')}
          />
          <PreferenceRow
            title="Show template suggestions"
            description="Recommended templates will be shown every time you create a board"
            checked={preferences.templateSuggestions}
            onChange={(value: any) => updateUserSetting('templateSuggestions', value)}
          />

          <div className="pt-0.5">
            <div className="mb-2 text-ui-lg font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Show "helpers" on cards</div>
            <div className="grid gap-1.25">
              <PreferenceRow
                description='When a note is duplicated, ask "Keep this copy in sync?"'
                checked={preferences.syncDuplicateNotes}
                onChange={(value: any) => updateUserSetting('syncDuplicateNotes', value)}
                compact
              />
              <PreferenceRow
                description='When a note becomes too long, ask "Convert to a document?"'
                checked={preferences.convertLongNotes}
                disabled
                onChange={(value: any) => updateUserSetting('convertLongNotes', value)}
                compact
              />
              <PreferenceRow
                description='When you create multiple to-do items, ask "Add a title to this list?"'
                checked={preferences.titleTodoLists}
                onChange={(value: any) => updateUserSetting('titleTodoLists', value)}
                compact
              />
              <PreferenceRow
                description='When items are checked off a to-do list, ask "Delete completed tasks?"'
                checked={preferences.deleteCompletedTasks}
                onChange={(value: any) => updateUserSetting('deleteCompletedTasks', value)}
                compact
              />
            </div>
          </div>

          <PreferenceRow
            title="Enable ink effect when drawing"
            description="Speed and pressure will affect the line thickness when you draw"
            checked={preferences.inkEffect}
            onChange={(value: any) => updateUserSetting('inkEffect', value)}
          />
          <PreferenceRow
            title="Double click/tap to create new notes"
            description="Useful for quickly creating notes on the canvas, in columns etc."
            checked={preferences.doubleClickNotes}
            onChange={(value: any) => updateUserSetting('doubleClickNotes', value)}
          />
          <PreferenceRow
            title="Show undo/redo arrows"
            description="A visual alternative to the standard ctrl+Z keyboard shortcut"
            checked={preferences.undoRedoArrows}
            onChange={(value: any) => updateUserSetting('undoRedoArrows', value)}
          />
        </div>
      </div>
    );

    const renderLocalization = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(27), fontSize: uiPx(22) }}>
          Localization
        </h2>
        <div className="grid" style={{ gap: 0 }}>
          <LocalizationSelect
            disabled
            label="Language"
            value={localization.language}
            onChange={(value: any) => updateLocalization('language', value)}
            options={['English', 'Deutsch', 'Français', 'Español']}
            icon={<Globe2 size={ICON_SIZE.lg} strokeWidth={1.8} />}
          />
          <LocalizationSelect
            label="Numbers & dates (in tables)"
            value={localization.numbersDates}
            onChange={(value: any) => updateLocalization('numbersDates', value)}
            options={[
              { value: '', label: `Use browser language ${getBrowserLocale()}` },
              ...NUMBER_DATE_LOCALE_OPTIONS
            ]}
          />
          <LocalizationSelect
            label="Currency"
            value={localization.currency}
            onChange={(value: any) => updateLocalization('currency', value)}
            options={TABLE_CURRENCY_OPTIONS.map(option => ({
              value: option.value,
              label: `${option.label} ${option.description}`
            }))}
          />
          <LocalizationSelect
            label="Time"
            value={localization.time}
            onChange={(value: any) => updateLocalization('time', value)}
            options={LOCALIZATION_TIME_FORMATS}
          />
        </div>
      </div>
    );

    const renderToolbarOptions = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(31), fontSize: uiPx(22) }}>
          Toolbar options
        </h2>
        <div className="text-ui-lg font-bold text-label" style={{ marginBottom: uiPx(29) }}>
          Show these items in the main toolbar (if there's enough room)
        </div>

        <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${uiPx(72)}), 1fr))`, columnGap: uiPx(16), rowGap: uiPx(16) }}>
          {TOOLBAR_MAIN_ITEMS.map((item) => (
            <ToolbarTile
              key={item.id}
              item={item}
              selected={isToolbarItemVisible(visibleToolbarItems, item.id)}
              onToggle={() => toggleToolbarItem(item.id)}
            />
          ))}
        </div>

        <div className="h-px bg-divider" style={{ margin: `${uiPx(31)} 0 ${uiPx(32)}` }} />

        <div className="flex gap-4">
          {TOOLBAR_ACTION_ITEMS.map((item) => (
            <ToolbarTile
              key={item.id}
              item={item}
              selected={isToolbarItemVisible(visibleToolbarItems, item.id)}
              onToggle={() => toggleToolbarItem(item.id)}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => updateToolbarItems(defaultToolbarVisibleItems)}
          className="mt-7 text-ui-md font-bold text-accent hover:text-accent-hover"
        >
          Reset to default toolbar
        </button>
      </div>
    );

    const renderPrivacy = () => (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>
          Privacy
        </h2>

        <div className="flex items-start justify-between gap-8">
          <div className="min-w-0">
            <div className="text-ui-lg font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Save viewing history <span className="text-xs font-normal">Not available</span></div>
            <div className="mt-2 text-ui-md leading-[calc(18px*var(--mila-ui-scale))] text-body">
              Let the owners of published boards see when you've viewed them
            </div>
          </div>
          <div className="shrink-0 pt-0.5">
            <Toggle
              disabled
              checked={privacy.saveViewingHistory}
              onChange={(value: any) => updateUserSetting('saveViewingHistory', value)}
              variant="green"
            />
          </div>
        </div>

        <div className="h-px bg-divider" style={{ margin: `${uiPx(33)} 0 ${uiPx(31)}` }} />

        <button
          type="button"
          disabled
          aria-disabled="true"
          title="Not available"
          className="mb-7.75 text-ui-lg font-bold text-accent hover:text-accent-hover"
        >
          Modify cookie settings... <span className="ml-1 text-xs font-normal">Not available</span>
        </button>

        <div style={sectionStyle}>
          <SettingsRow label="Analytics (Not available):">
            <Toggle disabled checked={privacy.analytics} onChange={(value: any) => updateUserSetting('analytics', value)} />
          </SettingsRow>
          <SettingsRow label="Discoverable (Not available):">
            <Toggle disabled checked={privacy.discoverable} onChange={(value: any) => updateUserSetting('discoverable', value)} />
          </SettingsRow>
          <SettingsRow label="Board backup:">
            <div>
              <button className={accentLink} onClick={handleExportJSON} disabled={exportBusy || exportDisabled}>{exportBusy ? 'Preparing export…' : 'Export current board JSON'}</button>
              {exportError && <span className="text-ui-sm text-danger" role="alert">{exportError} <button type="button" className="underline" onClick={onDismissExportError}>Dismiss</button></span>}
              <p className="mt-1 text-ui-sm text-body">This backup contains this board only.</p>
            </div>
          </SettingsRow>
          <SettingsRow label="Restore board:">
            <div className="flex items-center gap-3">
              <input ref={fileInputRef} type="file" accept=".json,.zip,application/json,application/zip" className="hidden" onChange={handleImportJSON} disabled={isReadOnly || importBusy} />
              <button className={accentLink} onClick={() => fileInputRef.current?.click()} disabled={isReadOnly || importBusy}>{importBusy ? 'Importing…' : 'Import JSON / ZIP'}</button>
              {importStatus && <span className="text-ui-sm text-body">{importStatus}</span>}
              {importError && <span className="text-ui-sm text-danger">{importError}</span>}
            </div>
            <p className="mt-1 text-ui-sm text-body">Accepts Milaboard backup JSON or .milaboard.json archives (including sub-boards). Imported item IDs are replaced.</p>
          </SettingsRow>
        </div>
        <SectionDivider />
        <div className="text-ui-lg font-bold text-label">Danger zone!</div>
        {!boardId || clearConfirmBoardId !== boardId ? (
          <button disabled={isReadOnly || !boardId} className="mt-6 text-ui-lg font-bold text-accent hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setClearConfirmBoardId(boardId)}>
            Clear this board
          </button>
        ) : (
          <div className="mt-5 flex items-center gap-4 text-ui-md">
            <button className={accentLink} onClick={clearBoard} disabled={isReadOnly}>Confirm clear</button>
            <button className="font-bold text-label hover:text-heading" onClick={() => setClearConfirmBoardId(null)}>Cancel</button>
          </div>
        )}
      </div>
    );

    const renderAccountPane = () => {
      if (emailFlowStep === 'password') return renderEmailPasswordScreen();
      if (emailFlowStep === 'email') return renderEmailChangeScreen();
      if (emailFlowStep === 'reset-password') return renderPasswordResetScreen();
      return renderAccountSettings();
    };

    return (
      <ModalShell
        ariaLabel="Account settings"
        layer="popover"
        onClose={onClose}
        closeOnEscape={false}
        backdropStyle={{ padding: uiPx(24) }}
        className="mila-settings-dialog flex-row border-0 bg-surface text-label"
        style={{
          width: uiPx(820),
          maxWidth: 'calc(100vw - 48px)',
          height: uiPx(740),
          maxHeight: 'calc(100vh - 48px)',
          borderRadius: uiPx(8),
          boxShadow: '0 24px 70px color-mix(in srgb, var(--mila-black) 55%, transparent)'
        }}
      >
        {(requestClose) => <>
          <button
            onClick={requestClose}
            className="mila-settings-close absolute z-raised flex items-center justify-center text-muted transition-colors duration-fast hover:text-heading"
            aria-label="Close settings"
            title="Close"
          >
            <X size={ICON_SIZE.xl} strokeWidth={1.8} />
          </button>

          <nav className="mila-settings-tabs-nav shrink-0">
            <div className="mila-settings-tabs">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id !== 'account') cancelEmailFlow();
                    onChangeActiveTab?.(item.id);
                  }}
                  className={`flex w-full items-center text-left transition-colors duration-fast ${(activeTab === item.id || (activeTab === 'delete' && item.id === 'account'))
                      ? 'bg-tab-active text-heading'
                      : 'text-label hover:bg-hover-soft'
                    }`}
                  style={{ height: uiPx(38), borderRadius: uiPx(4), padding: `0 ${uiPx(16)}`, fontSize: uiPx(14) }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </nav>

          <main
            className="mila-settings-main min-h-0 min-w-0 flex-1 overflow-y-auto"
          >
            {settingsSaveStatus === 'saving' && <p className="mb-4 text-sm text-muted" role="status">Saving settings…</p>}
            {settingsSaveStatus === 'error' && <div className="mb-4 flex items-center justify-between gap-3 rounded border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert"><span>{settingsSaveError || 'Could not save settings.'}</span><button type="button" className="font-bold underline" onClick={onRetrySettingsSave}>Retry</button></div>}
            {settingsSaveStatus === 'saved' && <p className="mb-4 text-sm text-muted" role="status">Settings saved.</p>}
            <div key={activeTab} className="mila-tab-enter">
              {activeTab === 'account' && renderAccountPane()}
              {activeTab === 'delete' && renderDeleteAccount()}
              {activeTab === 'emails' && renderEmails()}
              {activeTab === 'appearance' && renderAppearance()}
              {activeTab === 'preferences' && renderPreferences()}
              {activeTab === 'localization' && renderLocalization()}
              {activeTab === 'toolbar' && renderToolbarOptions()}
              {activeTab === 'privacy' && renderPrivacy()}
            </div>
          </main>
        </>}
      </ModalShell>
    );
  }
