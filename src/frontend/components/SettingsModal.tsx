import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe2, X } from 'lucide-react';
import { api } from '../lib/api';
import { defaultToolbarVisibleItems, toolbarSettingsItems, isToolbarItemVisible } from '../tools/registry';
import { DEFAULT_INTERFACE_SIZE, DEFAULT_LOCALIZATION, DEFAULT_SETTINGS, LOCALIZATION_TIME_FORMATS } from '../../shared/domain/settings';
import { cloneBoardItems } from '../../shared/domain/boardItems';
import { MAX_BOARD_BACKUP_BYTES, parseBoardBackup } from './boardBackup';
import ToggleIndicator from './ToggleIndicator';
import { uiPx } from '../lib/uiScale';
import { getBrowserLocale, TABLE_LOCALE_OPTIONS } from '../../shared/domain/tableLocale';
import { TABLE_CURRENCY_OPTIONS } from '../../shared/domain/tableCurrency';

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

const accentLink = 'text-[calc(13px*var(--mila-ui-scale))] font-bold text-accent hover:text-accent-hover';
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
    className="inline-flex h-[calc(20px*var(--mila-ui-scale))] w-[calc(38px*var(--mila-ui-scale))] items-center justify-center p-0 disabled:opacity-50"
  >
    <ToggleIndicator checked={checked} variant={variant} />
  </button>
);

const ShortcutHint = ({ keys }: any) => (
  <div className="flex items-center gap-[calc(4px*var(--mila-ui-scale))]" aria-hidden="true">
    {keys.map((key: any, index: any) => (
      key === 'or'
        ? <span key={`${key}-${index}`} className="px-[calc(1px*var(--mila-ui-scale))] text-[calc(11px*var(--mila-ui-scale))] text-muted">or</span>
        : (
          <span
            key={`${key}-${index}`}
            className="inline-flex h-[calc(18px*var(--mila-ui-scale))] min-w-[calc(18px*var(--mila-ui-scale))] items-center justify-center rounded-[calc(2px*var(--mila-ui-scale))] border border-edge bg-kbd px-[calc(6px*var(--mila-ui-scale))] text-[calc(11px*var(--mila-ui-scale))] leading-none text-muted"
          >
            {key}
          </span>
        )
    ))}
  </div>
);

const PreferenceRow = ({ title = '', description, checked, onChange, compact = false, disabled = false }: any) => (
  <div className={`flex items-start justify-between gap-8 ${compact ? 'min-h-[calc(28px*var(--mila-ui-scale))]' : 'min-h-[calc(53px*var(--mila-ui-scale))]'}`} aria-disabled={disabled} title={disabled ? 'Not available' : undefined}>
    <div className="min-w-0">
      {title && <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">{title}</div>}
      <div className={`${title ? 'mt-[calc(8px*var(--mila-ui-scale))]' : ''} text-[calc(13px*var(--mila-ui-scale))] leading-[calc(18px*var(--mila-ui-scale))] text-body`}>{description}{disabled && <span className="ml-2 font-semibold">Not available</span>}</div>
    </div>
    <div className="shrink-0 pt-[calc(2px*var(--mila-ui-scale))]">
      <Toggle checked={checked} onChange={onChange} variant="green" disabled={disabled} ariaLabel={title || description} />
    </div>
  </div>
);

const LocalizationSelect = ({ label, value, onChange, options, icon = null, disabled = false }: any) => {
  const id = useId();
  return (
  <div className="mila-settings-localization-row grid items-center" style={{ gridTemplateColumns: `${uiPx(210)} ${uiPx(249)}`, minHeight: uiPx(52) }} aria-disabled={disabled} title={disabled ? 'Not available' : undefined}>
    <label htmlFor={id} className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">{label}{disabled && <span className="ml-2 text-xs font-normal">Not available</span>}</label>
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
        className={`h-[calc(31px*var(--mila-ui-scale))] w-full appearance-none rounded-[calc(3px*var(--mila-ui-scale))] border border-edge bg-input text-[calc(13px*var(--mila-ui-scale))] text-heading outline-none transition-colors hover:border-edge-hover focus:border-edge-focus ${icon ? 'pl-[calc(38px*var(--mila-ui-scale))]' : 'pl-[calc(11px*var(--mila-ui-scale))]'} pr-[calc(34px*var(--mila-ui-scale))]`}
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
        size={15}
        strokeWidth={2}
        className="pointer-events-none absolute right-[11px] top-1/2 -translate-y-1/2 text-muted"
      />
    </div>
  </div>
  );
};

const NotificationRow = ({ label, desktopKey, emailKey, notifications, onChangeNotification, desktopAvailable = false, onDesktopChange = undefined }: any) => (
  <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', minHeight: uiPx(30) }}>
    <div className="text-[calc(15px*var(--mila-ui-scale))] text-label">{label}{!desktopAvailable && <span className="ml-2 text-xs">Not available</span>}</div>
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
  <div className="mila-settings-row text-[calc(14px*var(--mila-ui-scale))]" style={rowStyle}>
    <div className="font-bold text-label">{label}</div>
    <div>{children}</div>
  </div>
);

const AccountProviderLink = ({ provider, configured, linked, loaded, showForm, password, error, status, pending, onToggle, onPasswordChange, onSubmit }: any) => {
  if (!configured) return null;
  const passwordInputId = `account-link-${provider.toLowerCase()}-password`;
  return <>
    {status && <div role="status" className="mb-[calc(22px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-success/15 px-4 py-3 text-[calc(13px*var(--mila-ui-scale))] font-bold text-success">{status}</div>}
    <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(82)} minmax(0, 1fr) ${uiPx(58)}` }}>
      <div className="font-bold text-label">{provider}:</div>
      <div className="text-heading">{!loaded ? 'Loading…' : linked ? 'Connected' : 'Not connected'}</div>
      {loaded && !linked && <button type="button" className={accentLink} onClick={onToggle} disabled={pending}>{showForm ? 'Cancel' : 'Link'}</button>}
    </div>
    {showForm && !linked && <form onSubmit={onSubmit} className="mt-3 max-w-[calc(360px*var(--mila-ui-scale))]">
      <label htmlFor={passwordInputId} className="mb-1.5 block text-[calc(13px*var(--mila-ui-scale))] text-label">Enter your current password to link {provider}.</label>
      <input id={passwordInputId} type="password" autoComplete="current-password" value={password} onChange={event => onPasswordChange(event.target.value)} disabled={pending} className="h-[calc(35px*var(--mila-ui-scale))] w-full rounded-[calc(3px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(10px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none focus:border-edge-focus" />
      {error && <div role="alert" className="mt-2 text-[calc(13px*var(--mila-ui-scale))] text-danger">{error}</div>}
      <button type="submit" disabled={pending} className="mt-3 h-[calc(35px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-accent px-4 text-[calc(13px*var(--mila-ui-scale))] font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60">{pending ? 'Connecting…' : `Continue with ${provider}`}</button>
    </form>}
    {error && !showForm && <div role="alert" className="mt-3 text-[calc(13px*var(--mila-ui-scale))] text-danger">{error}</div>}
  </>;
};

const SectionDivider = () => <div className="h-px bg-divider" style={{ margin: `${uiPx(34)} 0 ${uiPx(28)}` }} />;

const EmailFlowInput = (props: any) => (
  <input
    {...props}
    className="h-[calc(39px*var(--mila-ui-scale))] w-full rounded-[calc(2px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(15px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
  />
);

const ToolbarTile = ({ item, selected, onToggle }: any) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      disabled={!item.available}
      onClick={onToggle}
      className={`flex h-[calc(72px*var(--mila-ui-scale))] w-[calc(72px*var(--mila-ui-scale))] flex-col items-center justify-center rounded-[calc(7px*var(--mila-ui-scale))] border text-center transition-colors ${
        selected
          ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong bg-surface text-heading'
          : 'border-transparent bg-raised text-icon hover:border-edge-hover'
      }`}
      aria-pressed={selected}
      aria-label={`${item.label}${item.available ? '' : ' (Not available)'}`}
      title={item.available ? undefined : 'Not available'}
    >
      <span
        className={`mb-[calc(6px*var(--mila-ui-scale))] flex h-[calc(31px*var(--mila-ui-scale))] w-[calc(31px*var(--mila-ui-scale))] items-center justify-center rounded-[calc(2px*var(--mila-ui-scale))] ${item.iconBg || 'bg-chip'} ${item.iconColor || 'text-icon'}`}
      >
        {item.customIcon || <Icon size={20} strokeWidth={1.8} />}
      </span>
      <span className="max-w-full truncate px-[calc(4px*var(--mila-ui-scale))] text-[calc(11px*var(--mila-ui-scale))] leading-none text-heading">{item.label}{!item.available && <span className="block text-[calc(9px*var(--mila-ui-scale))]">Not available</span>}</span>
    </button>
  );
};

const InterfacePreview = ({ selected, onClick, scale = 1, disabled = false, label = 'Interface size' }: any) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`relative h-[calc(112px*var(--mila-ui-scale))] rounded-[calc(7px*var(--mila-ui-scale))] border bg-preview text-left transition-colors ${
      selected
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
      className="mt-[calc(8px*var(--mila-ui-scale))] overflow-hidden text-icon"
      style={{ fontSize: uiPx(13 * scale), lineHeight: 1.28, maxHeight: uiPx(48) }}
    >
      Good design emphasizes the usefulness of a product while disregarding anything that could possibly detract.
    </div>
    {selected && (
      <span className="absolute right-[5px] top-[5px] flex h-[calc(16px*var(--mila-ui-scale))] w-[calc(16px*var(--mila-ui-scale))] items-center justify-center rounded-full bg-success text-white">
        <Check size={13} strokeWidth={3} />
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
      className={`relative h-[calc(112px*var(--mila-ui-scale))] rounded-[calc(7px*var(--mila-ui-scale))] border transition-colors ${
        selected
          ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong'
          : 'border-transparent hover:border-edge-hover'
      }`}
      style={{ width: uiPx(160), background: isLight ? '#e9ecef' : '#303030' }}
      aria-pressed={selected}
      aria-label={label}
    >
      <div className="absolute left-1/2 top-[12px] h-[calc(3px*var(--mila-ui-scale))] w-[calc(48px*var(--mila-ui-scale))] -translate-x-1/2 rounded-full" style={{ background: isLight ? '#626262' : '#8b8b8b' }} />
      <div className="absolute left-[7px] top-[30px] grid gap-[calc(8px*var(--mila-ui-scale))]">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="h-[calc(7px*var(--mila-ui-scale))] w-[calc(7px*var(--mila-ui-scale))] rounded-[calc(2px*var(--mila-ui-scale))]" style={{ background: isLight ? (dot === 1 ? '#8fa4ff' : '#ffffff') : (dot === 1 ? '#516aa4' : '#595959') }} />
        ))}
      </div>
      <div
        className="absolute left-[33px] top-[37px] h-[calc(42px*var(--mila-ui-scale))] w-[calc(52px*var(--mila-ui-scale))]"
        style={{ background: isLight ? '#ffffff' : '#3a3a3a' }}
      >
        <span className="absolute left-[8px] top-[9px] h-[calc(2px*var(--mila-ui-scale))] w-[calc(28px*var(--mila-ui-scale))]" style={{ background: isLight ? '#666666' : '#909090' }} />
        <span className="absolute left-[8px] top-[16px] h-[calc(2px*var(--mila-ui-scale))] w-[calc(38px*var(--mila-ui-scale))]" style={{ background: isLight ? '#888888' : '#6c6c6c' }} />
        <span className="absolute left-[8px] top-[23px] h-[calc(2px*var(--mila-ui-scale))] w-[calc(32px*var(--mila-ui-scale))]" style={{ background: isLight ? '#8a8a8a' : '#666666' }} />
      </div>
      <div
        className="absolute right-[18px] top-[37px] h-[calc(48px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] overflow-hidden"
        style={{ background: isLight ? '#ffffff' : '#3b3b3b' }}
      >
        <div className="absolute bottom-[8px] left-[8px] h-[calc(18px*var(--mila-ui-scale))] w-[calc(28px*var(--mila-ui-scale))] border-t-[2px] border-[#585858]" />
        <div
          className="absolute right-[3px] top-[3px] h-[calc(38px*var(--mila-ui-scale))] w-[calc(30px*var(--mila-ui-scale))]"
          style={{
            background: isLight ? '#545454' : '#878787',
            clipPath: 'polygon(10% 4%, 90% 8%, 60% 38%, 92% 42%, 38% 96%, 48% 52%, 4% 72%, 36% 34%)'
          }}
        />
      </div>
      {selected && (
        <span className="absolute right-[5px] top-[5px] flex h-[calc(16px*var(--mila-ui-scale))] w-[calc(16px*var(--mila-ui-scale))] items-center justify-center rounded-full bg-success text-white">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  );
};

const TOOLBAR_TILE_STYLE: Record<string, any> = {
  board: { iconBg: 'bg-[#5f7cf8]', iconColor: 'text-white' },
  comment: { iconBg: 'bg-[#315fa8]', iconColor: 'text-[#9fc0ff]' },
  audio: { iconBg: 'bg-[#49ad5c]', iconColor: 'text-white' },
  video: { iconBg: 'bg-[#7aa4d9]', iconColor: 'text-white' },
  image: { iconBg: 'bg-divider' },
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

  useEffect(() => () => {
    activeImportRef.current?.reader.abort();
    activeImportRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [boardId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    api.get('/api/config').then(config => {
      if (active) {
        setGoogleConfigured(config?.googleLoginEnabled === true);
        setAppleConfigured(config?.appleLoginEnabled === true);
      }
    }).catch(() => {
      if (active) setGoogleConfigured(false);
    });
    api.get('/api/account/google').then(result => {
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
    api.get('/api/account/apple').then(result => {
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
      await api.post('/api/auth/verify-password', { password: passwordDraft });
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
      await api.put('/api/account/password', {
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
    endpoint: '/api/account/google/link/start',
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
    endpoint: '/api/account/apple/link/start',
    hostname: 'appleid.apple.com',
    provider: 'Apple'
  });

  // ── Board backup / restore ────────────────────────────────────────────────
  const handleExportJSON = () => { void onExportJSON?.(); };

  const handleImportJSON = (event: any) => {
    const file = event.target.files?.[0];
    const capturedBoardId = boardId;
    if (!file || isReadOnly || !capturedBoardId) return;
    if (file.size > MAX_BOARD_BACKUP_BYTES) {
      setImportError('Backup file must be 10 MB or smaller.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    activeImportRef.current?.reader.abort();
    activeImportRef.current = { reader, boardId: capturedBoardId };
    reader.onload = (readerEvent) => {
      if (activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) return;
      activeImportRef.current = null;
      if (activeReadOnlyRef.current) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      try {
        const result = readerEvent.target?.result;
        const importedItems = parseBoardBackup(typeof result === 'string' ? result : '');
        setItems?.(cloneBoardItems(importedItems, 0));
        setImportError('');
      } catch (error: any) {
        setImportError(error.message || 'Could not read that JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      if (activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) return;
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
      <div className="mb-[calc(14px*var(--mila-ui-scale))] text-[calc(15px*var(--mila-ui-scale))] text-heading">To continue, please enter your password:</div>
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
      {emailFlowError && <div className="mt-[calc(10px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-danger">{emailFlowError}</div>}
      <div className="mt-[calc(32px*var(--mila-ui-scale))] flex items-center gap-[calc(24px*var(--mila-ui-scale))]">
        <button
          type="button"
          className="h-[calc(37px*var(--mila-ui-scale))] w-[calc(120px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-accent text-[calc(14px*var(--mila-ui-scale))] font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-70"
          onClick={verifyPasswordForEmail}
          disabled={isVerifyingPassword}
        >
          {isVerifyingPassword ? 'Checking...' : 'Continue'}
        </button>
        <button
          type="button"
          className="text-[calc(14px*var(--mila-ui-scale))] font-bold text-label hover:text-heading"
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
      {emailFlowError && <div className="mt-[calc(10px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-danger">{emailFlowError}</div>}
      <div className="mt-[calc(42px*var(--mila-ui-scale))] flex items-center gap-[calc(24px*var(--mila-ui-scale))]">
        <button
          type="button"
          className="h-[calc(37px*var(--mila-ui-scale))] w-[calc(120px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-accent text-[calc(14px*var(--mila-ui-scale))] font-bold text-white hover:bg-accent-hover"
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
      <div className="grid gap-[calc(18px*var(--mila-ui-scale))]">
        {[
          { key: 'current', label: 'Current password', autoComplete: 'current-password', autoFocus: true },
          { key: 'next', label: 'New password', autoComplete: 'new-password' },
          { key: 'confirm', label: 'Confirm new password', autoComplete: 'new-password' }
        ].map((field) => (
          <label key={field.key} className="block text-[calc(14px*var(--mila-ui-scale))] font-bold text-label">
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
              className="mt-[calc(8px*var(--mila-ui-scale))] h-[calc(39px*var(--mila-ui-scale))] w-full rounded-[calc(2px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(15px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-normal text-heading outline-none focus:border-edge-focus"
            />
          </label>
        ))}
      </div>
      <div className="mt-[calc(9px*var(--mila-ui-scale))] text-[calc(12px*var(--mila-ui-scale))] text-body">Use 12 to 128 characters.</div>
      {passwordResetError && <div role="alert" className="mt-[calc(10px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-danger">{passwordResetError}</div>}
      <div className="mt-[calc(30px*var(--mila-ui-scale))] flex items-center gap-[calc(24px*var(--mila-ui-scale))]">
        <button
          type="button"
          onClick={resetPassword}
          disabled={isResettingPassword}
          className="h-[calc(38px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-accent px-[calc(20px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isResettingPassword ? 'Changing...' : 'Change password'}
        </button>
        <button type="button" className="text-[calc(14px*var(--mila-ui-scale))] font-bold text-label hover:text-heading" onClick={cancelPasswordReset} disabled={isResettingPassword}>Cancel</button>
      </div>
    </div>
  );

  const renderAccountSettings = () => (
    <div style={{ maxWidth: uiPx(532) }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(28), fontSize: uiPx(21) }}>
        Account settings
      </h2>

      {passwordResetSuccess && (
        <div role="status" className="mb-[calc(22px*var(--mila-ui-scale))] rounded-[calc(4px*var(--mila-ui-scale))] bg-success/15 px-4 py-3 text-[calc(13px*var(--mila-ui-scale))] font-bold text-success">
          {passwordResetSuccess}
        </div>
      )}

      <div className="text-[calc(14px*var(--mila-ui-scale))]" style={{ display: 'grid', gap: 18 }}>
        <div className="mila-settings-account-row items-center" style={{ display: 'grid', gridTemplateColumns: `${uiPx(54)} minmax(0, 1fr) ${uiPx(58)}` }}>
          <div className="font-bold text-label">Name:</div>
          {isEditingName ? (
            <>
              <div className="flex min-w-0 gap-[calc(10px*var(--mila-ui-scale))]">
                <input
                  className="h-[calc(35px*var(--mila-ui-scale))] min-w-0 flex-1 rounded-[calc(3px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(10px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none focus:border-edge-focus"
                  value={nameDraft.firstName}
                  onChange={(event) => setNameDraft({ ...nameDraft, firstName: event.target.value })}
                  onKeyDown={handleNameKeyDown}
                  autoFocus
                  aria-label="First name"
                />
                <input
                  className="h-[calc(35px*var(--mila-ui-scale))] min-w-0 flex-1 rounded-[calc(3px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(10px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none focus:border-edge-focus"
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

      <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Danger zone!</div>
      <button
        className="mt-[calc(24px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-bold text-accent hover:text-accent-hover"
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
        <p className="max-w-[calc(470px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] leading-[calc(20px*var(--mila-ui-scale))] text-body">
          This will delete all of the boards, cards and content for the account<br />
          <span className="text-heading">{displayEmail}</span>.
        </p>
        <label className="mt-[calc(20px*var(--mila-ui-scale))] block text-[calc(14px*var(--mila-ui-scale))] text-heading" htmlFor="delete-account-email">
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
          className="mt-[calc(9px*var(--mila-ui-scale))] h-[calc(39px*var(--mila-ui-scale))] w-full rounded-[calc(2px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(15px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
        />
        <label className="mt-[calc(20px*var(--mila-ui-scale))] block text-[calc(14px*var(--mila-ui-scale))] text-heading" htmlFor="delete-account-password">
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
          className="mt-[calc(9px*var(--mila-ui-scale))] h-[calc(39px*var(--mila-ui-scale))] w-full rounded-[calc(2px*var(--mila-ui-scale))] border border-edge bg-input px-[calc(15px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
        />
        {deleteError && <div role="alert" className="mt-[calc(9px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-danger">{deleteError}</div>}
        <div className="mt-[calc(26px*var(--mila-ui-scale))] flex items-center gap-[calc(24px*var(--mila-ui-scale))]">
          <button
            type="button"
            onClick={deleteAccount}
            disabled={!emailMatches || !deletePassword || isDeletingAccount}
            className={`h-[calc(38px*var(--mila-ui-scale))] rounded-[calc(3px*var(--mila-ui-scale))] px-[calc(20px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-bold text-white transition-colors ${
              emailMatches && deletePassword && !isDeletingAccount
                ? 'bg-danger hover:brightness-110'
                : 'cursor-not-allowed border border-white/5 bg-white/[0.035] text-white/25 opacity-70 shadow-none'
            }`}
          >
            {isDeletingAccount ? 'Deleting...' : 'Yes, delete my account'}
          </button>
          <button type="button" className="text-[calc(14px*var(--mila-ui-scale))] font-bold text-label hover:text-heading" onClick={cancelDeleteAccount} disabled={isDeletingAccount}>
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
        <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">We'll notify you when someone...</div>
        <div className="text-center text-[calc(12px*var(--mila-ui-scale))] font-bold text-muted">Desktop</div>
        <div className="text-center text-[calc(12px*var(--mila-ui-scale))] font-bold text-label">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Invites you to a new board" desktopKey="inviteDesktop" emailKey="inviteEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Mentions you by name" desktopKey="mentionDesktop" emailKey="mentionEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateMentionDesktop} />
        <NotificationRow label="Assigns a task to you" desktopKey="taskDesktop" emailKey="taskEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Adds a comment to a board you share" desktopKey="commentDesktop" emailKey="commentEmail" notifications={notifications} onChangeNotification={updateNotification} />
      </div>

      <div className="h-px bg-divider" style={{ margin: `${uiPx(38)} 0 ${uiPx(31)}` }} />

      <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', marginBottom: uiPx(14) }}>
        <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">We'll send you...</div>
        <div className="text-center text-[calc(12px*var(--mila-ui-scale))] font-bold text-muted">Desktop</div>
        <div className="text-center text-[calc(12px*var(--mila-ui-scale))] font-bold text-label">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Reminders for tasks" desktopKey="reminderDesktop" emailKey="reminderEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateReminderDesktop} />
        <NotificationRow label="A daily summary of changes in boards you share" desktopKey="summaryDesktop" emailKey="summaryEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Feature announcements, tips & product news" desktopKey="productDesktop" emailKey="productEmail" notifications={notifications} onChangeNotification={updateNotification} />
      </div>

      <p className="mt-[calc(18px*var(--mila-ui-scale))] text-[calc(12px*var(--mila-ui-scale))] text-body" role="status" aria-live="polite">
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
      { id: 'small', label: 'Small (Recommended)', scale: 0.8 },
      { id: 'medium', label: 'Medium', scale: 0.9 },
      { id: 'large', label: 'Large', scale: 1 }
    ];
    const systemTheme = themeMode === 'system';
    const selectedThemeMode = systemTheme
      ? (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light')
      : themeMode;

    return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>Appearance</h2>

        <section>
          <div className="mb-[calc(21px*var(--mila-ui-scale))] flex items-center justify-between">
            <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Interface</div>
            <ShortcutHint keys={['Ctrl', 'Shift', '<', 'or', '>']} />
          </div>
          <div className="grid gap-[calc(26px*var(--mila-ui-scale))]" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${uiPx(160)}), 1fr))` }}>
            {interfaceOptions.map((option) => (
              <div key={option.id}>
                <InterfacePreview
                  {...option}
                  selected={appearance.interfaceSize === option.id}
                  label={`${option.label} interface size`}
                  onClick={() => updateUserSetting('interfaceSize', option.id)}
                />
                <div className="mt-[calc(8px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-muted">{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mila-settings-appearance-toggle mt-[calc(29px*var(--mila-ui-scale))] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Display headings in the stylized font</div>
              <div className="mt-[calc(8px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-body">Disabling this will make the app work better in some languages</div>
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
          <div className="mb-[calc(21px*var(--mila-ui-scale))] flex items-center justify-between">
            <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Color scheme</div>
            <ShortcutHint keys={['Ctrl', 'Shift', 'D']} />
          </div>
          <div className="flex flex-wrap gap-[calc(26px*var(--mila-ui-scale))]">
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
                <div className="mt-[calc(8px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-muted">{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mila-settings-appearance-toggle mt-[calc(30px*var(--mila-ui-scale))] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Match system theme</div>
              <div className="mt-[calc(8px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] text-body">This will choose the theme that matches your operating system</div>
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

      <div className="grid gap-[calc(18px*var(--mila-ui-scale))]">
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

        <div className="pt-[calc(2px*var(--mila-ui-scale))]">
          <div className="mb-[calc(8px*var(--mila-ui-scale))] text-[calc(15px*var(--mila-ui-scale))] font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Show "helpers" on cards</div>
          <div className="grid gap-[calc(5px*var(--mila-ui-scale))]">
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
          icon={<Globe2 size={18} strokeWidth={1.8} />}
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
      <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label" style={{ marginBottom: uiPx(29) }}>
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

      <div className="flex gap-[calc(16px*var(--mila-ui-scale))]">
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
        className="mt-[calc(28px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] font-bold text-accent hover:text-accent-hover"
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
          <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Save viewing history <span className="text-xs font-normal">Not available</span></div>
          <div className="mt-[calc(8px*var(--mila-ui-scale))] text-[calc(13px*var(--mila-ui-scale))] leading-[calc(18px*var(--mila-ui-scale))] text-body">
            Let the owners of published boards see when you've viewed them
          </div>
        </div>
        <div className="shrink-0 pt-[calc(2px*var(--mila-ui-scale))]">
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
        className="mb-[calc(31px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-bold text-accent hover:text-accent-hover"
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
            {exportError && <span className="text-[calc(12px*var(--mila-ui-scale))] text-danger" role="alert">{exportError} <button type="button" className="underline" onClick={onDismissExportError}>Dismiss</button></span>}
            <p className="mt-1 text-[calc(12px*var(--mila-ui-scale))] text-body">This backup contains this board only.</p>
          </div>
        </SettingsRow>
        <SettingsRow label="Restore board:">
          <div className="flex items-center gap-3">
            <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportJSON} disabled={isReadOnly} />
            <button className={accentLink} onClick={() => fileInputRef.current?.click()} disabled={isReadOnly}>Import JSON</button>
            {importError && <span className="text-[calc(12px*var(--mila-ui-scale))] text-danger">{importError}</span>}
          </div>
          <p className="mt-1 text-[calc(12px*var(--mila-ui-scale))] text-body">Child board contents are not included. Imported item IDs are replaced.</p>
        </SettingsRow>
      </div>
      <SectionDivider />
      <div className="text-[calc(15px*var(--mila-ui-scale))] font-bold text-label">Danger zone!</div>
      {!boardId || clearConfirmBoardId !== boardId ? (
        <button disabled={isReadOnly || !boardId} className="mt-[calc(24px*var(--mila-ui-scale))] text-[calc(14px*var(--mila-ui-scale))] font-bold text-accent hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setClearConfirmBoardId(boardId)}>
          Clear this board
        </button>
      ) : (
        <div className="mt-[calc(20px*var(--mila-ui-scale))] flex items-center gap-4 text-[calc(13px*var(--mila-ui-scale))]">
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
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/70"
      style={{ zIndex: 100, padding: uiPx(24) }}
    >
      <div
        className="mila-settings-dialog relative flex overflow-hidden bg-surface text-label"
        style={{
          width: uiPx(820),
          maxWidth: 'calc(100vw - 48px)',
          height: uiPx(740),
          maxHeight: 'calc(100vh - 48px)',
          borderRadius: uiPx(6),
          boxShadow: '0 24px 70px rgba(0,0,0,0.55)'
        }}
      >
        <button
          onClick={onClose}
          className="mila-settings-close absolute z-10 flex items-center justify-center text-muted hover:text-heading"
          aria-label="Close settings"
          title="Close"
        >
          <X size={19} strokeWidth={1.8} />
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
                className={`flex w-full items-center text-left ${
                  (activeTab === item.id || (activeTab === 'delete' && item.id === 'account'))
                    ? 'bg-raised text-heading'
                    : 'text-label hover:bg-hover-soft'
                }`}
                style={{ height: uiPx(42), borderRadius: uiPx(3), padding: `0 ${uiPx(16)}`, fontSize: uiPx(15) }}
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
          {settingsSaveStatus === 'error' && <div className="mb-4 flex items-center justify-between gap-3 rounded border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-danger" role="alert"><span>{settingsSaveError || 'Could not save settings.'}</span><button type="button" className="font-bold underline" onClick={onRetrySettingsSave}>Retry</button></div>}
          {settingsSaveStatus === 'saved' && <p className="mb-4 text-sm text-muted" role="status">Settings saved.</p>}
          {activeTab === 'account' && renderAccountPane()}
          {activeTab === 'delete' && renderDeleteAccount()}
          {activeTab === 'emails' && renderEmails()}
          {activeTab === 'appearance' && renderAppearance()}
          {activeTab === 'preferences' && renderPreferences()}
          {activeTab === 'localization' && renderLocalization()}
          {activeTab === 'toolbar' && renderToolbarOptions()}
          {activeTab === 'privacy' && renderPrivacy()}
        </main>
      </div>
    </div>
  );
}
