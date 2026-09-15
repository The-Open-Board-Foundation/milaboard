import  { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  Columns3,
  FileText,
  Globe2,
  Heading1,
  Image,
  Link2,
  ListTodo,
  Map,
  MessageSquare,
  MousePointer2,
  Palette,
  PenLine,
  PlayCircle,
  Table2,
  Upload,
  X
} from 'lucide-react';
import { api } from '../lib/api.js';
import { defaultToolbarVisibleItems } from '../tools/registry.jsx';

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

const DEFAULT_LOCALIZATION = {
  language: 'English',
  numbersDates: 'Use browser language en-US',
  currency: 'Euro EUR',
  time: '12 hour e.g. 10:10pm'
};

const DEFAULT_PREFERENCES = {
  preventOverlap: true,
  dragEffects3d: true,
  templateSuggestions: true,
  syncDuplicateNotes: true,
  convertLongNotes: true,
  titleTodoLists: true,
  deleteCompletedTasks: true,
  inkEffect: true,
  doubleClickNotes: true,
  undoRedoArrows: true
};

const DEFAULT_PRIVACY = {
  saveViewingHistory: true,
  analytics: false,
  discoverable: false
};

const DEFAULT_APPEARANCE = {
  interfaceSize: 'large',
  stylizedHeadings: true
};

const withDefaults = (defaults, source = {}) => (
  Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, source?.[key] ?? fallback]))
);

const getInitials = (name) => (
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?'
);

const splitName = (name) => {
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

const accentLink = 'text-[13px] font-bold text-accent hover:text-accent-hover';
const rowStyle = { display: 'grid', gridTemplateColumns: '156px 1fr', alignItems: 'center', gap: 14 };
const sectionStyle = { display: 'grid', gap: 18 };

// ── Shared building blocks (module scope so React keeps them mounted) ──────

const Toggle = ({ checked, onChange, variant = 'orange' }) => (
  <button
    type="button"
    onClick={() => onChange(!checked)}
    aria-pressed={checked}
    className={`relative h-[20px] w-[38px] rounded-full transition-colors ${
      checked
        ? variant === 'green' ? 'bg-success' : 'bg-accent'
        : 'bg-toggle-off'
    }`}
  >
    <span
      className={`absolute top-[2px] h-[16px] w-[16px] rounded-full transition-transform ${checked ? 'bg-white' : 'bg-knob-off'}`}
      style={{ left: 2, transform: checked ? 'translateX(18px)' : 'translateX(0)' }}
    />
  </button>
);

const ShortcutHint = ({ keys }) => (
  <div className="flex items-center gap-[4px]" aria-hidden="true">
    {keys.map((key, index) => (
      key === 'or'
        ? <span key={`${key}-${index}`} className="px-[1px] text-[11px] text-muted">or</span>
        : (
          <span
            key={`${key}-${index}`}
            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[2px] border border-edge bg-kbd px-[6px] text-[11px] leading-none text-muted"
          >
            {key}
          </span>
        )
    ))}
  </div>
);

const PreferenceRow = ({ title = '', description, checked, onChange, compact = false }) => (
  <div className={`flex items-start justify-between gap-8 ${compact ? 'min-h-[28px]' : 'min-h-[53px]'}`}>
    <div className="min-w-0">
      {title && <div className="text-[15px] font-bold leading-[18px] text-label">{title}</div>}
      <div className={`${title ? 'mt-[8px]' : ''} text-[13px] leading-[18px] text-body`}>{description}</div>
    </div>
    <div className="shrink-0 pt-[2px]">
      <Toggle checked={checked} onChange={onChange} variant="green" />
    </div>
  </div>
);

const LocalizationSelect = ({ label, value, onChange, options, icon = null }) => (
  <div className="grid items-center" style={{ gridTemplateColumns: '210px 249px', minHeight: 52 }}>
    <label className="text-[15px] font-bold text-label">{label}</label>
    <div className="relative">
      {icon && (
        <span className="pointer-events-none absolute left-[12px] top-1/2 flex -translate-y-1/2 text-muted">
          {icon}
        </span>
      )}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`h-[31px] w-full appearance-none rounded-[3px] border border-edge bg-input text-[13px] text-heading outline-none transition-colors hover:border-edge-hover focus:border-edge-focus ${icon ? 'pl-[38px]' : 'pl-[11px]'} pr-[34px]`}
      >
        {options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
      <ChevronDown
        size={15}
        strokeWidth={2}
        className="pointer-events-none absolute right-[11px] top-1/2 -translate-y-1/2 text-muted"
      />
    </div>
  </div>
);

const NotificationRow = ({ label, desktopKey, emailKey, notifications, onChangeNotification }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', minHeight: 30 }}>
    <div className="text-[15px] text-label">{label}</div>
    <div className="flex justify-center">
      <Toggle
        checked={Boolean(notifications[desktopKey])}
        onChange={(value) => onChangeNotification(desktopKey, value)}
        variant="desktop"
      />
    </div>
    <div className="flex justify-center">
      <Toggle
        checked={Boolean(notifications[emailKey])}
        onChange={(value) => onChangeNotification(emailKey, value)}
        variant="green"
      />
    </div>
  </div>
);

const SettingsRow = ({ label, children }) => (
  <div className="text-[14px]" style={rowStyle}>
    <div className="font-bold text-label">{label}</div>
    <div>{children}</div>
  </div>
);

const SectionDivider = () => <div className="h-px bg-divider" style={{ margin: '34px 0 28px' }} />;

const EmailFlowInput = (props) => (
  <input
    {...props}
    className="h-[39px] w-full rounded-[2px] border border-edge bg-input px-[15px] text-[14px] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
  />
);

const ToolbarTile = ({ item, selected, onToggle }) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex h-[72px] w-[72px] flex-col items-center justify-center rounded-[7px] border text-center transition-colors ${
        selected
          ? 'border-[2px] border-outline-strong bg-surface text-heading'
          : 'border-transparent bg-raised text-icon hover:border-edge-hover'
      }`}
      aria-pressed={selected}
    >
      <span
        className={`mb-[6px] flex h-[31px] w-[31px] items-center justify-center rounded-[2px] ${item.iconBg || 'bg-chip'} ${item.iconColor || 'text-icon'}`}
      >
        {item.customIcon || <Icon size={20} strokeWidth={1.8} />}
      </span>
      <span className="max-w-full truncate px-[4px] text-[11px] leading-none text-heading">{item.label}</span>
    </button>
  );
};

const InterfacePreview = ({ selected, onClick, scale = 1 }) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative h-[112px] rounded-[7px] border bg-preview text-left transition-colors ${
      selected
        ? 'border-[2px] border-outline-strong'
        : 'border-edge hover:border-edge-hover'
    }`}
    style={{ padding: '16px 18px', width: 160 }}
    aria-pressed={selected}
  >
    <div
      className="font-bold text-heading"
      style={{ fontFamily: 'Georgia, Times, serif', fontSize: 16 * scale, lineHeight: 1.05 }}
    >
      Dieter Rams
    </div>
    <div
      className="mt-[8px] overflow-hidden text-icon"
      style={{ fontSize: 13 * scale, lineHeight: 1.28, maxHeight: 48 }}
    >
      Good design emphasizes the usefulness of a product while disregarding anything that could possibly detract.
    </div>
    {selected && (
      <span className="absolute right-[5px] top-[5px] flex h-[16px] w-[16px] items-center justify-center rounded-full bg-success text-white">
        <Check size={13} strokeWidth={3} />
      </span>
    )}
  </button>
);

// Fixed light/dark mockups; these hexes intentionally do not follow the theme.
const ThemePreview = ({ mode, label, selected, onSelect }) => {
  const isLight = mode === 'light';
  return (
    <button
      type="button"
      onClick={() => onSelect(mode)}
      className={`relative h-[112px] rounded-[7px] border transition-colors ${
        selected
          ? 'border-[2px] border-outline-strong'
          : 'border-transparent hover:border-edge-hover'
      }`}
      style={{ width: 160, background: isLight ? '#e9ecef' : '#303030' }}
      aria-pressed={selected}
      aria-label={label}
    >
      <div className="absolute left-1/2 top-[12px] h-[3px] w-[48px] -translate-x-1/2 rounded-full" style={{ background: isLight ? '#626262' : '#8b8b8b' }} />
      <div className="absolute left-[7px] top-[30px] grid gap-[8px]">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="h-[7px] w-[7px] rounded-[2px]" style={{ background: isLight ? (dot === 1 ? '#8fa4ff' : '#ffffff') : (dot === 1 ? '#516aa4' : '#595959') }} />
        ))}
      </div>
      <div
        className="absolute left-[33px] top-[37px] h-[42px] w-[52px]"
        style={{ background: isLight ? '#ffffff' : '#3a3a3a' }}
      >
        <span className="absolute left-[8px] top-[9px] h-[2px] w-[28px]" style={{ background: isLight ? '#666666' : '#909090' }} />
        <span className="absolute left-[8px] top-[16px] h-[2px] w-[38px]" style={{ background: isLight ? '#888888' : '#6c6c6c' }} />
        <span className="absolute left-[8px] top-[23px] h-[2px] w-[32px]" style={{ background: isLight ? '#8a8a8a' : '#666666' }} />
      </div>
      <div
        className="absolute right-[18px] top-[37px] h-[48px] w-[54px] overflow-hidden"
        style={{ background: isLight ? '#ffffff' : '#3b3b3b' }}
      >
        <div className="absolute bottom-[8px] left-[8px] h-[18px] w-[28px] border-t-[2px] border-[#585858]" />
        <div
          className="absolute right-[3px] top-[3px] h-[38px] w-[30px]"
          style={{
            background: isLight ? '#545454' : '#878787',
            clipPath: 'polygon(10% 4%, 90% 8%, 60% 38%, 92% 42%, 38% 96%, 48% 52%, 4% 72%, 36% 34%)'
          }}
        />
      </div>
      {selected && (
        <span className="absolute right-[5px] top-[5px] flex h-[16px] w-[16px] items-center justify-center rounded-full bg-success text-white">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  );
};

// Decorative tile definitions for the toolbar-options mock. The default
// visible list comes from the tool registry.
const TOOLBAR_MAIN_ITEMS = [
  { id: 'note', label: 'Note', icon: FileText },
  { id: 'link', label: 'Link', icon: Link2 },
  { id: 'todo', label: 'To-do', icon: ListTodo },
  { id: 'line', label: 'Line', icon: MousePointer2 },
  { id: 'board', label: 'Board', icon: Columns3, iconBg: 'bg-[#5f7cf8]', iconColor: 'text-white' },
  { id: 'column', label: 'Column', icon: Columns3 },
  { id: 'comment', label: 'Comment', icon: MessageSquare, iconBg: 'bg-[#315fa8]', iconColor: 'text-[#9fc0ff]' },
  { id: 'table', label: 'Table', icon: Table2 },
  { id: 'sketch', label: 'Sketch', icon: PenLine },
  {
    id: 'color',
    label: 'Color',
    icon: Palette,
    customIcon: (
      <span className="relative h-[25px] w-[25px]">
        <span className="absolute left-[2px] top-[1px] h-[20px] w-[13px] -rotate-3 rounded-[1px] bg-[#4aa5ad]" />
        <span className="absolute bottom-[1px] right-[2px] h-[18px] w-[18px] rotate-3 rounded-[1px] bg-[#d85478]" />
      </span>
    )
  },
  { id: 'document', label: 'Document', icon: FileText },
  { id: 'audio', label: 'Audio', icon: AudioLines, iconBg: 'bg-[#49ad5c]', iconColor: 'text-white' },
  {
    id: 'map',
    label: 'Map',
    icon: Map,
    customIcon: (
      <span className="relative h-[26px] w-[26px] overflow-hidden rounded-[1px] bg-[#d8d8d8]">
        <span className="absolute bottom-[-2px] left-[8px] h-[30px] w-[5px] rotate-[20deg] bg-[#efc84a]" />
        <span className="absolute bottom-[-2px] right-[3px] h-[30px] w-[5px] rotate-[20deg] bg-[#62b765]" />
        <span className="absolute left-[4px] top-[3px] h-[8px] w-[8px] rounded-full bg-[#f05252]" />
        <span className="absolute left-[6px] top-[5px] h-[3px] w-[3px] rounded-full bg-white" />
      </span>
    )
  },
  {
    id: 'video',
    label: 'Video',
    icon: PlayCircle,
    iconBg: 'bg-[#7aa4d9]',
    iconColor: 'text-white',
    customIcon: (
      <span className="relative h-[26px] w-[26px] overflow-hidden rounded-[1px] bg-[#80a8dc]">
        <span className="absolute bottom-0 left-0 h-[11px] w-full bg-[#8871c7]" />
        <PlayCircle size={18} className="absolute left-[4px] top-[4px] text-white" strokeWidth={2} />
        <span className="absolute right-[2px] top-[3px] h-[9px] w-[9px] rounded-full bg-[#6ad59a]" />
      </span>
    )
  },
  { id: 'heading', label: 'Heading', icon: Heading1 }
];

const TOOLBAR_ACTION_ITEMS = [
  { id: 'addImage', label: 'Add image', icon: Image, iconBg: 'bg-divider' },
  { id: 'upload', label: 'Upload', icon: Upload, iconBg: 'bg-divider' },
  { id: 'draw', label: 'Draw', icon: PenLine, iconBg: 'bg-divider' }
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
  items,
  setItems,
  boardTitle
}) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const savedName = accountName || userSettings?.name || 'Milaboard User';
  const savedNameParts = splitName(savedName);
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
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isEditingName) {
      setNameDraft(savedNameParts);
    }
  }, [isEditingName, savedNameParts.firstName, savedNameParts.lastName]);

  if (!isOpen) return null;

  // ── Derived settings: userSettings is the single source of truth ─────────
  const notifications = withDefaults(DEFAULT_NOTIFICATIONS, userSettings?.notifications);
  const localization = withDefaults(DEFAULT_LOCALIZATION, userSettings?.localization);
  const preferences = withDefaults(DEFAULT_PREFERENCES, userSettings);
  const privacy = withDefaults(DEFAULT_PRIVACY, userSettings);
  const appearance = withDefaults(DEFAULT_APPEARANCE, userSettings);
  const visibleToolbarItems = userSettings?.toolbarVisibleItems || defaultToolbarVisibleItems;

  const displayName = savedName;
  const displayEmail = accountEmail || userSettings?.email || 'user@milaboard.com';

  const updateUserSetting = (key, value) => {
    const updated = { ...userSettings, [key]: value };
    if (key === 'name') {
      updated.initials = getInitials(value);
    }
    onSaveUserSettings(updated);
  };

  const updateNotification = (key, value) => {
    onSaveUserSettings({ ...userSettings, notifications: { ...notifications, [key]: value } });
  };

  const updateLocalization = (key, value) => {
    onSaveUserSettings({ ...userSettings, localization: { ...localization, [key]: value } });
  };

  const updateToolbarItems = (visibleItems) => {
    updateUserSetting('toolbarVisibleItems', visibleItems);
  };

  const toggleToolbarItem = (id) => {
    updateToolbarItems(
      visibleToolbarItems.includes(id)
        ? visibleToolbarItems.filter((itemId) => itemId !== id)
        : [...visibleToolbarItems, id]
    );
  };

  const updateCanvasSetting = (key, value) => {
    onSaveCanvasSettings({ ...canvasSettings, [key]: value });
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
    } catch (error) {
      setEmailFlowError(error.message || 'Could not update your name.');
    }
  };

  const cancelNameEdit = () => {
    setNameDraft(splitName(displayName));
    setIsEditingName(false);
  };

  const handleNameKeyDown = (event) => {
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
    } catch (error) {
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
    } catch (error) {
      setEmailFlowError(error.message || 'Could not update your email.');
    }
  };

  const handlePasswordKeyDown = (event) => {
    if (event.key === 'Enter') verifyPasswordForEmail();
    if (event.key === 'Escape') cancelEmailFlow();
  };

  const handleEmailKeyDown = (event) => {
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
    } catch (error) {
      setPasswordResetError(error.message || 'Could not change your password.');
    } finally {
      setIsResettingPassword(false);
    }
  };

  // ── Board backup / restore ────────────────────────────────────────────────
  const handleExportJSON = () => {
    const payload = {
      version: '1.0.0',
      boardTitle: boardTitle || 'My Board',
      items: items || []
    };
    const dataStr = `data:text/json;charset=utf-8,${encodeURIComponent(JSON.stringify(payload, null, 2))}`;
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `${(boardTitle || 'board').toLowerCase().replace(/\s+/g, '-')}-backup.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJSON = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      try {
        const result = readerEvent.target?.result;
        const data = JSON.parse(typeof result === 'string' ? result : '');
        if (!Array.isArray(data.items)) {
          setImportError('Invalid backup file.');
          return;
        }
        setItems?.(data.items);
        setImportError('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } catch {
        setImportError('Could not read that JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const clearBoard = () => {
    setItems?.([]);
    setShowDeleteConfirm(false);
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
    } catch (error) {
      setDeleteError(error.message || 'Could not delete your account.');
      setIsDeletingAccount(false);
    }
  };

  // ── Tab panes ─────────────────────────────────────────────────────────────
  const renderEmailPasswordScreen = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 32, fontSize: 21 }}>
        Enter your password
      </h2>
      <div className="mb-[14px] text-[15px] text-heading">To continue, please enter your password:</div>
      <EmailFlowInput
        type="password"
        value={passwordDraft}
        onChange={(event) => {
          setPasswordDraft(event.target.value);
          setEmailFlowError('');
        }}
        onKeyDown={handlePasswordKeyDown}
        autoFocus
        aria-label="Password"
      />
      {emailFlowError && <div className="mt-[10px] text-[13px] text-danger">{emailFlowError}</div>}
      <div className="mt-[32px] flex items-center gap-[24px]">
        <button
          type="button"
          className="h-[37px] w-[120px] rounded-[4px] bg-accent text-[14px] font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-70"
          onClick={verifyPasswordForEmail}
          disabled={isVerifyingPassword}
        >
          {isVerifyingPassword ? 'Checking...' : 'Continue'}
        </button>
        <button
          type="button"
          className="text-[14px] font-bold text-label hover:text-heading"
          onClick={cancelEmailFlow}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const renderEmailChangeScreen = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 32, fontSize: 21 }}>
        Enter your new email address
      </h2>
      <EmailFlowInput
        type="email"
        value={emailDraft}
        onChange={(event) => {
          setEmailDraft(event.target.value);
          setEmailFlowError('');
        }}
        onKeyDown={handleEmailKeyDown}
        placeholder="Your email"
        autoFocus
        aria-label="New email address"
      />
      {emailFlowError && <div className="mt-[10px] text-[13px] text-danger">{emailFlowError}</div>}
      <div className="mt-[42px] flex items-center gap-[24px]">
        <button
          type="button"
          className="h-[37px] w-[120px] rounded-[4px] bg-accent text-[14px] font-bold text-white hover:bg-accent-hover"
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
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 32, fontSize: 21 }}>Reset your password</h2>
      <div className="grid gap-[18px]">
        {[
          { key: 'current', label: 'Current password', autoComplete: 'current-password', autoFocus: true },
          { key: 'next', label: 'New password', autoComplete: 'new-password' },
          { key: 'confirm', label: 'Confirm new password', autoComplete: 'new-password' }
        ].map((field) => (
          <label key={field.key} className="block text-[14px] font-bold text-label">
            {field.label}
            <input
              type="password"
              autoComplete={field.autoComplete}
              minLength={field.key === 'next' ? 12 : undefined}
              maxLength={128}
              autoFocus={field.autoFocus}
              value={passwordResetDraft[field.key]}
              onChange={(event) => {
                setPasswordResetDraft((current) => ({ ...current, [field.key]: event.target.value }));
                setPasswordResetError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') resetPassword();
                if (event.key === 'Escape') cancelPasswordReset();
              }}
              className="mt-[8px] h-[39px] w-full rounded-[2px] border border-edge bg-input px-[15px] text-[14px] font-normal text-heading outline-none focus:border-edge-focus"
            />
          </label>
        ))}
      </div>
      <div className="mt-[9px] text-[12px] text-body">Use 12 to 128 characters.</div>
      {passwordResetError && <div role="alert" className="mt-[10px] text-[13px] text-danger">{passwordResetError}</div>}
      <div className="mt-[30px] flex items-center gap-[24px]">
        <button
          type="button"
          onClick={resetPassword}
          disabled={isResettingPassword}
          className="h-[38px] rounded-[4px] bg-accent px-[20px] text-[14px] font-bold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isResettingPassword ? 'Changing...' : 'Change password'}
        </button>
        <button type="button" className="text-[14px] font-bold text-label hover:text-heading" onClick={cancelPasswordReset} disabled={isResettingPassword}>Cancel</button>
      </div>
    </div>
  );

  const renderAccountSettings = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 28, fontSize: 21 }}>
        Account settings
      </h2>

      {passwordResetSuccess && (
        <div role="status" className="mb-[22px] rounded-[4px] bg-success/15 px-4 py-3 text-[13px] font-bold text-success">
          {passwordResetSuccess}
        </div>
      )}

      <div className="text-[14px]" style={{ display: 'grid', gap: 18 }}>
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '54px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-label">Name:</div>
          {isEditingName ? (
            <>
              <div className="flex min-w-0 gap-[10px]">
                <input
                  className="h-[35px] min-w-0 flex-1 rounded-[3px] border border-edge bg-input px-[10px] text-[14px] text-heading outline-none focus:border-edge-focus"
                  value={nameDraft.firstName}
                  onChange={(event) => setNameDraft({ ...nameDraft, firstName: event.target.value })}
                  onKeyDown={handleNameKeyDown}
                  autoFocus
                  aria-label="First name"
                />
                <input
                  className="h-[35px] min-w-0 flex-1 rounded-[3px] border border-edge bg-input px-[10px] text-[14px] text-heading outline-none focus:border-edge-focus"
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
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '54px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-label">Email:</div>
          <div className="truncate text-heading">{displayEmail}</div>
          <button type="button" className={accentLink} onClick={updateEmail}>Change</button>
        </div>
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '82px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-label">Password:</div>
          <div className="tracking-[3px] text-heading">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</div>
          <button type="button" className={accentLink} onClick={openPasswordReset}>Reset</button>
        </div>
      </div>

      <div className="h-px bg-divider" style={{ margin: '42px 0' }} />

      <div className="text-[15px] font-bold text-label">Danger zone!</div>
      <button
        className="mt-[24px] text-[14px] font-bold text-accent hover:text-accent-hover"
        onClick={() => onChangeActiveTab?.('delete')}
      >
        Delete your account
      </button>
    </div>
  );

  const renderDeleteAccount = () => {
    const emailMatches = deleteEmail.trim().toLowerCase() === displayEmail.trim().toLowerCase();
    return (
      <div style={{ maxWidth: 532 }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 34, fontSize: 22 }}>
          Really delete this account?
        </h2>
        <p className="max-w-[470px] text-[14px] leading-[20px] text-body">
          This will delete all of the boards, cards and content for the account<br />
          <span className="text-heading">{displayEmail}</span>.
        </p>
        <label className="mt-[20px] block text-[14px] text-heading" htmlFor="delete-account-email">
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
          className="mt-[9px] h-[39px] w-full rounded-[2px] border border-edge bg-input px-[15px] text-[14px] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
        />
        <label className="mt-[20px] block text-[14px] text-heading" htmlFor="delete-account-password">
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
          className="mt-[9px] h-[39px] w-full rounded-[2px] border border-edge bg-input px-[15px] text-[14px] text-heading outline-none placeholder:text-muted focus:border-edge-focus"
        />
        {deleteError && <div role="alert" className="mt-[9px] text-[13px] text-danger">{deleteError}</div>}
        <div className="mt-[26px] flex items-center gap-[24px]">
          <button
            type="button"
            onClick={deleteAccount}
            disabled={!emailMatches || !deletePassword || isDeletingAccount}
            className={`h-[38px] rounded-[3px] px-[20px] text-[14px] font-bold text-white transition-colors ${
              emailMatches && deletePassword && !isDeletingAccount
                ? 'bg-danger hover:brightness-110'
                : 'cursor-not-allowed border border-white/5 bg-white/[0.035] text-white/25 opacity-70 shadow-none'
            }`}
          >
            {isDeletingAccount ? 'Deleting...' : 'Yes, delete my account'}
          </button>
          <button type="button" className="text-[14px] font-bold text-label hover:text-heading" onClick={cancelDeleteAccount} disabled={isDeletingAccount}>
            No, I&apos;ve changed my mind
          </button>
        </div>
      </div>
    );
  };

  const renderEmails = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 29, fontSize: 22 }}>
        Emails & notifications
      </h2>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', marginBottom: 14 }}>
        <div className="text-[15px] font-bold text-label">We'll notify you when someone...</div>
        <div className="text-center text-[12px] font-bold text-muted">Desktop</div>
        <div className="text-center text-[12px] font-bold text-label">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Invites you to a new board" desktopKey="inviteDesktop" emailKey="inviteEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Mentions you by name" desktopKey="mentionDesktop" emailKey="mentionEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Assigns a task to you" desktopKey="taskDesktop" emailKey="taskEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Adds a comment to a board you share" desktopKey="commentDesktop" emailKey="commentEmail" notifications={notifications} onChangeNotification={updateNotification} />
      </div>

      <div className="h-px bg-divider" style={{ margin: '38px 0 31px' }} />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', marginBottom: 14 }}>
        <div className="text-[15px] font-bold text-label">We'll send you...</div>
        <div className="text-center text-[12px] font-bold text-muted">Desktop</div>
        <div className="text-center text-[12px] font-bold text-label">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Reminders for tasks" desktopKey="reminderDesktop" emailKey="reminderEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="A daily summary of changes in boards you share" desktopKey="summaryDesktop" emailKey="summaryEmail" notifications={notifications} onChangeNotification={updateNotification} />
        <NotificationRow label="Feature announcements, tips & product news" desktopKey="productDesktop" emailKey="productEmail" notifications={notifications} onChangeNotification={updateNotification} />
      </div>

      <div className="mt-[31px] flex items-center rounded-[7px] bg-raised" style={{ height: 91, padding: '0 28px' }}>
        <div className="mr-[24px] flex h-[46px] w-[46px] items-center justify-center text-[42px] opacity-90">🔕</div>
        <div>
          <div className="text-[15px] font-bold text-label">Desktop notifications are disabled</div>
          <button className="mt-[8px] text-[13px] font-bold text-accent hover:text-accent-hover">
            Enable desktop notifications
          </button>
        </div>
      </div>
    </div>
  );

  const renderAppearance = () => {
    const interfaceOptions = [
      { id: 'small', label: 'Small', scale: 0.88 },
      { id: 'medium', label: 'Medium', scale: 1 },
      { id: 'large', label: 'Large (Recommended)', scale: 1.1 }
    ];
    const systemTheme = themeMode === 'system';
    const selectedThemeMode = systemTheme
      ? (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light')
      : themeMode;

    return (
      <div style={{ maxWidth: 532 }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 30, fontSize: 22 }}>Appearance</h2>

        <section>
          <div className="mb-[21px] flex items-center justify-between">
            <div className="text-[15px] font-bold text-label">Interface</div>
            <ShortcutHint keys={['Ctrl', 'Shift', '<', 'or', '>']} />
          </div>
          <div className="grid grid-cols-3 gap-[26px]">
            {interfaceOptions.map((option) => (
              <div key={option.id}>
                <InterfacePreview
                  {...option}
                  selected={appearance.interfaceSize === option.id}
                  onClick={() => updateUserSetting('interfaceSize', option.id)}
                />
                <div className="mt-[8px] text-[13px] text-muted">{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mt-[29px] flex items-center justify-between">
            <div>
              <div className="text-[15px] font-bold text-label">Display headings in the stylized font</div>
              <div className="mt-[8px] text-[13px] text-body">Disabling this will make the app work better in some languages</div>
            </div>
            <Toggle
              checked={appearance.stylizedHeadings}
              onChange={(value) => updateUserSetting('stylizedHeadings', value)}
              variant="green"
            />
          </div>
        </section>

        <div className="h-px bg-divider" style={{ margin: '34px 0 31px' }} />

        <section>
          <div className="mb-[21px] flex items-center justify-between">
            <div className="text-[15px] font-bold text-label">Color scheme</div>
            <ShortcutHint keys={['Ctrl', 'Shift', 'D']} />
          </div>
          <div className="flex gap-[26px]">
            {[
              { mode: 'light', label: 'Light mode' },
              { mode: 'dark', label: 'Dark mode' }
            ].map((option) => (
              <div key={option.mode}>
                <ThemePreview
                  mode={option.mode}
                  label={option.label}
                  selected={!systemTheme && selectedThemeMode === option.mode}
                  onSelect={(mode) => onChangeThemeMode?.(mode)}
                />
                <div className="mt-[8px] text-[13px] text-muted">{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mt-[30px] flex items-center justify-between">
            <div>
              <div className="text-[15px] font-bold text-label">Match system theme</div>
              <div className="mt-[8px] text-[13px] text-body">This will choose the theme that matches your operating system</div>
            </div>
            <Toggle
              checked={systemTheme}
              onChange={(value) => onChangeThemeMode?.(value ? 'system' : selectedThemeMode)}
              variant="green"
            />
          </div>
        </section>
      </div>
    );
  };

  const renderPreferences = () => (
    <div style={{ maxWidth: 532, paddingBottom: 12 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 30, fontSize: 22 }}>
        Preferences
      </h2>

      <div className="grid gap-[18px]">
        <PreferenceRow
          title="Prevent cards from overlapping"
          description="Automatically move nearby cards when editing causes a card to grow"
          checked={preferences.preventOverlap}
          onChange={(value) => updateUserSetting('preventOverlap', value)}
        />
        <PreferenceRow
          title="Enable 3D effects when dragging"
          description="Disabling will improve performance on older devices"
          checked={preferences.dragEffects3d}
          onChange={(value) => updateUserSetting('dragEffects3d', value)}
        />
        <PreferenceRow
          title="Show grid by default"
          description="Right click on the background to change this setting on an individual board"
          checked={canvasSettings.gridStyle !== 'none'}
          onChange={(value) => updateCanvasSetting('gridStyle', value ? 'dots' : 'none')}
        />
        <PreferenceRow
          title="Show template suggestions"
          description="Recommended templates will be shown every time you create a board"
          checked={preferences.templateSuggestions}
          onChange={(value) => updateUserSetting('templateSuggestions', value)}
        />

        <div className="pt-[2px]">
          <div className="mb-[8px] text-[15px] font-bold leading-[18px] text-label">Show "helpers" on cards</div>
          <div className="grid gap-[5px]">
            <PreferenceRow
              description='When a note is duplicated, ask "Keep this copy in sync?"'
              checked={preferences.syncDuplicateNotes}
              onChange={(value) => updateUserSetting('syncDuplicateNotes', value)}
              compact
            />
            <PreferenceRow
              description='When a note becomes too long, ask "Convert to a document?"'
              checked={preferences.convertLongNotes}
              onChange={(value) => updateUserSetting('convertLongNotes', value)}
              compact
            />
            <PreferenceRow
              description='When you create multiple to-do items, ask "Add a title to this list?"'
              checked={preferences.titleTodoLists}
              onChange={(value) => updateUserSetting('titleTodoLists', value)}
              compact
            />
            <PreferenceRow
              description='When items are checked off a to-do list, ask "Delete completed tasks?"'
              checked={preferences.deleteCompletedTasks}
              onChange={(value) => updateUserSetting('deleteCompletedTasks', value)}
              compact
            />
          </div>
        </div>

        <PreferenceRow
          title="Enable ink effect when drawing"
          description="Speed and pressure will affect the line thickness when you draw"
          checked={preferences.inkEffect}
          onChange={(value) => updateUserSetting('inkEffect', value)}
        />
        <PreferenceRow
          title="Double click/tap to create new notes"
          description="Useful for quickly creating notes on the canvas, in columns etc."
          checked={preferences.doubleClickNotes}
          onChange={(value) => updateUserSetting('doubleClickNotes', value)}
        />
        <PreferenceRow
          title="Show undo/redo arrows"
          description="A visual alternative to the standard ctrl+Z keyboard shortcut"
          checked={preferences.undoRedoArrows}
          onChange={(value) => updateUserSetting('undoRedoArrows', value)}
        />
      </div>
    </div>
  );

  const renderLocalization = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 27, fontSize: 22 }}>
        Localization
      </h2>
      <div className="grid" style={{ gap: 0 }}>
        <LocalizationSelect
          label="Language"
          value={localization.language}
          onChange={(value) => updateLocalization('language', value)}
          options={['English', 'Deutsch', 'Français', 'Español']}
          icon={<Globe2 size={18} strokeWidth={1.8} />}
        />
        <LocalizationSelect
          label="Numbers & dates (in tables)"
          value={localization.numbersDates}
          onChange={(value) => updateLocalization('numbersDates', value)}
          options={['Use browser language en-US', 'English (United States)', 'Deutsch (Deutschland)', 'Français (France)', 'Español (España)']}
        />
        <LocalizationSelect
          label="Currency"
          value={localization.currency}
          onChange={(value) => updateLocalization('currency', value)}
          options={['Euro EUR', 'US Dollar USD', 'British Pound GBP', 'Japanese Yen JPY']}
        />
        <LocalizationSelect
          label="Time"
          value={localization.time}
          onChange={(value) => updateLocalization('time', value)}
          options={['12 hour e.g. 10:10pm', '24 hour e.g. 22:10']}
        />
      </div>
    </div>
  );

  const renderToolbarOptions = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 31, fontSize: 22 }}>
        Toolbar options
      </h2>
      <div className="text-[15px] font-bold text-label" style={{ marginBottom: 29 }}>
        Show these items in the main toolbar (if there's enough room)
      </div>

      <div className="grid grid-cols-6 gap-x-[16px] gap-y-[16px]">
        {TOOLBAR_MAIN_ITEMS.map((item) => (
          <ToolbarTile
            key={item.id}
            item={item}
            selected={visibleToolbarItems.includes(item.id)}
            onToggle={() => toggleToolbarItem(item.id)}
          />
        ))}
      </div>

      <div className="h-px bg-divider" style={{ margin: '31px 0 32px' }} />

      <div className="flex gap-[16px]">
        {TOOLBAR_ACTION_ITEMS.map((item) => (
          <ToolbarTile
            key={item.id}
            item={item}
            selected={visibleToolbarItems.includes(item.id)}
            onToggle={() => toggleToolbarItem(item.id)}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={() => updateToolbarItems(defaultToolbarVisibleItems)}
        className="mt-[28px] text-[13px] font-bold text-accent hover:text-accent-hover"
      >
        Reset to default toolbar
      </button>
    </div>
  );

  const renderPrivacy = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: 30, fontSize: 22 }}>
        Privacy
      </h2>

      <div className="flex items-start justify-between gap-8">
        <div>
          <div className="text-[15px] font-bold leading-[18px] text-label">Save viewing history</div>
          <div className="mt-[8px] text-[13px] leading-[18px] text-body">
            Let the owners of published boards see when you've viewed them
          </div>
        </div>
        <div className="shrink-0 pt-[2px]">
          <Toggle
            checked={privacy.saveViewingHistory}
            onChange={(value) => updateUserSetting('saveViewingHistory', value)}
            variant="green"
          />
        </div>
      </div>

      <div className="h-px bg-divider" style={{ margin: '33px 0 31px' }} />

      <button
        type="button"
        className="mb-[31px] text-[14px] font-bold text-accent hover:text-accent-hover"
      >
        Modify cookie settings...
      </button>

      <div style={sectionStyle}>
        <SettingsRow label="Analytics:">
          <Toggle checked={privacy.analytics} onChange={(value) => updateUserSetting('analytics', value)} />
        </SettingsRow>
        <SettingsRow label="Discoverable:">
          <Toggle checked={privacy.discoverable} onChange={(value) => updateUserSetting('discoverable', value)} />
        </SettingsRow>
        <SettingsRow label="Board backup:">
          <button className={accentLink} onClick={handleExportJSON}>Export JSON</button>
        </SettingsRow>
        <SettingsRow label="Restore board:">
          <div className="flex items-center gap-3">
            <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportJSON} />
            <button className={accentLink} onClick={() => fileInputRef.current?.click()}>Import JSON</button>
            {importError && <span className="text-[12px] text-danger">{importError}</span>}
          </div>
        </SettingsRow>
      </div>
      <SectionDivider />
      <div className="text-[15px] font-bold text-label">Danger zone!</div>
      {!showDeleteConfirm ? (
        <button className="mt-[24px] text-[14px] font-bold text-accent hover:text-accent-hover" onClick={() => setShowDeleteConfirm(true)}>
          Clear this board
        </button>
      ) : (
        <div className="mt-[20px] flex items-center gap-4 text-[13px]">
          <button className={accentLink} onClick={clearBoard}>Confirm clear</button>
          <button className="font-bold text-label hover:text-heading" onClick={() => setShowDeleteConfirm(false)}>Cancel</button>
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
      style={{ zIndex: 100, padding: 24 }}
    >
      <div
        className="relative flex overflow-hidden bg-surface text-label"
        style={{
          width: 820,
          maxWidth: 'calc(100vw - 48px)',
          height: 740,
          maxHeight: 'calc(100vh - 48px)',
          borderRadius: 6,
          boxShadow: '0 24px 70px rgba(0,0,0,0.55)'
        }}
      >
        <button
          onClick={onClose}
          className="absolute z-10 flex items-center justify-center text-muted hover:text-heading"
          style={{ right: 28, top: 27, width: 24, height: 24 }}
          title="Close"
        >
          <X size={19} strokeWidth={1.8} />
        </button>

        <nav className="shrink-0" style={{ width: 216, padding: '32px 24px 0' }}>
          <div style={{ display: 'grid', gap: 2 }}>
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
                style={{ height: 42, borderRadius: 3, padding: '0 16px', fontSize: 15 }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <main
          className="min-w-0 flex-1 overflow-y-auto"
          style={{
            padding: '33px 24px 42px 28px',
            scrollbarColor: 'var(--mila-scrollbar-thumb) var(--mila-scrollbar-track)'
          }}
        >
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
