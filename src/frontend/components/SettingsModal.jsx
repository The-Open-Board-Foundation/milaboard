import React, { useEffect, useRef, useState } from 'react';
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

export default function SettingsModal({
  isOpen,
  onClose,
  userSettings,
  onSaveUserSettings,
  canvasSettings,
  onSaveCanvasSettings,
  themeMode,
  onChangeThemeMode,
  activeTab = 'account',
  onChangeActiveTab,
  items,
  setItems,
  boardTitle,
  theme,
  ..._unusedProps
}) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const savedName = userSettings?.name || 'Milaboard User';
  const savedNameParts = splitName(savedName);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(savedNameParts);
  const [emailFlowStep, setEmailFlowStep] = useState('account');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [emailFlowError, setEmailFlowError] = useState('');
  const [isVerifyingPassword, setIsVerifyingPassword] = useState(false);
  const [emailSettings, setEmailSettings] = useState({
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
  });
  const [localSettings, setLocalSettings] = useState({
    language: 'English',
    numbersDates: 'Use browser language en-US',
    currency: 'Euro EUR',
    time: '12 hour e.g. 10:10pm'
  });
  const defaultToolbarItems = [
    'note',
    'link',
    'todo',
    'line',
    'board',
    'column',
    'comment',
    'table',
    'addImage',
    'upload',
    'draw'
  ];
  const [toolbarSettings, setToolbarSettings] = useState({
    visibleItems: userSettings?.toolbarVisibleItems || defaultToolbarItems
  });
  const [privacySettings, setPrivacySettings] = useState({
    saveViewingHistory: userSettings?.saveViewingHistory ?? true,
    analytics: false,
    discoverable: false
  });
  const [appearanceSettings, setAppearanceSettings] = useState({
    interfaceSize: userSettings?.interfaceSize || 'large',
    milaboardHeadings: userSettings?.milaboardHeadings ?? true
  });
  const [preferenceSettings, setPreferenceSettings] = useState({
    preventOverlap: userSettings?.preventOverlap ?? true,
    dragEffects3d: userSettings?.dragEffects3d ?? true,
    templateSuggestions: userSettings?.templateSuggestions ?? true,
    syncDuplicateNotes: userSettings?.syncDuplicateNotes ?? true,
    convertLongNotes: userSettings?.convertLongNotes ?? true,
    titleTodoLists: userSettings?.titleTodoLists ?? true,
    deleteCompletedTasks: userSettings?.deleteCompletedTasks ?? true,
    inkEffect: userSettings?.inkEffect ?? true,
    doubleClickNotes: userSettings?.doubleClickNotes ?? true,
    undoRedoArrows: userSettings?.undoRedoArrows ?? true
  });
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isEditingName) {
      setNameDraft(savedNameParts);
    }
  }, [isEditingName, savedNameParts.firstName, savedNameParts.lastName]);

  if (!isOpen) return null;

  const navItems = [
    { id: 'account', label: 'Account settings' },
    { id: 'emails', label: 'Emails & notifications' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'localization', label: 'Localization' },
    { id: 'toolbar', label: 'Toolbar options' },
    { id: 'privacy', label: 'Privacy' }
  ];

  const accentLink = 'text-[13px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]';
  const mutedText = 'text-[#bdbdbd]';
  const rowStyle = { display: 'grid', gridTemplateColumns: '156px 1fr', alignItems: 'center', gap: 14 };
  const sectionStyle = { display: 'grid', gap: 18 };
  const selectClass = 'h-[28px] w-[210px] rounded-[2px] border border-[#5a5a5a] bg-[#353535] px-2 text-[13px] text-[#f0f0f0] outline-none';
  const inputClass = 'h-[28px] w-[210px] rounded-[2px] border border-[#5a5a5a] bg-[#353535] px-2 text-[13px] text-[#f0f0f0] outline-none';
  const displayName = savedName;
  const displayEmail = userSettings?.email || 'user@milaboard.com';
  const isLightMode = theme === 'light';
  const useLightModal = isLightMode && activeTab === 'appearance';

  const updateName = () => {
    setNameDraft(splitName(displayName));
    setIsEditingName(true);
  };

  const saveName = () => {
    const nextName = [nameDraft.firstName, nameDraft.lastName]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(' ');
    if (!nextName) {
      setNameDraft(splitName(displayName));
      setIsEditingName(false);
      return;
    }
    onSaveUserSettings({ ...userSettings, name: nextName, initials: getInitials(nextName) });
    setIsEditingName(false);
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
      const response = await fetch('/api/auth/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password: passwordDraft })
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setEmailFlowError(data?.error || 'Could not verify your password.');
        return;
      }

      setPasswordDraft('');
      setEmailDraft('');
      setEmailFlowStep('email');
    } catch {
      setEmailFlowError('Could not verify your password.');
    } finally {
      setIsVerifyingPassword(false);
    }
  };

  const saveEmail = () => {
    const nextEmail = emailDraft.trim();
    if (!nextEmail) {
      setEmailFlowError('Please enter an email address.');
      return;
    }
    onSaveUserSettings({ ...userSettings, email: nextEmail });
    cancelEmailFlow();
  };

  const handlePasswordKeyDown = (event) => {
    if (event.key === 'Enter') verifyPasswordForEmail();
    if (event.key === 'Escape') cancelEmailFlow();
  };

  const handleEmailKeyDown = (event) => {
    if (event.key === 'Enter') saveEmail();
    if (event.key === 'Escape') cancelEmailFlow();
  };

  const updateUserSetting = (key, value) => {
    const updated = { ...userSettings, [key]: value };
    if (key === 'name') {
      updated.initials = getInitials(value);
    }
    onSaveUserSettings(updated);
  };

  const updateCanvasSetting = (key, value) => {
    onSaveCanvasSettings({ ...canvasSettings, [key]: value });
  };

  const toggleCanvasGrid = (style) => {
    updateCanvasSetting('gridStyle', canvasSettings.gridStyle === style ? 'none' : style);
  };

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

  const Toggle = ({ checked, onChange, variant = 'orange' }) => (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`relative h-[20px] w-[38px] rounded-full transition-colors ${
        checked
          ? variant === 'green' ? 'bg-[#57c96a]' : 'bg-[#ff5a2a]'
          : useLightModal ? 'bg-[#cfd4da]' : 'bg-[#393939]'
      }`}
    >
      <span
        className={`absolute top-[2px] h-[16px] w-[16px] rounded-full transition-transform ${checked || useLightModal ? 'bg-white' : 'bg-[#9a9a9a]'}`}
        style={{ left: 2, transform: checked ? 'translateX(18px)' : 'translateX(0)' }}
      />
    </button>
  );

  const ShortcutHint = ({ keys }) => (
    <div className="flex items-center gap-[4px]" aria-hidden="true">
      {keys.map((key, index) => (
        key === 'or'
          ? <span key={`${key}-${index}`} className={`px-[1px] text-[11px] ${useLightModal ? 'text-[#9aa1aa]' : 'text-[#bdbdbd]'}`}>or</span>
          : (
            <span
              key={`${key}-${index}`}
              className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[2px] border px-[6px] text-[11px] leading-none ${
                useLightModal
                  ? 'border-[#cfd4da] bg-white text-[#8b949e]'
                  : 'border-[#6e6e6e] bg-[#464646] text-[#bdbdbd]'
              }`}
            >
              {key}
            </span>
          )
      ))}
    </div>
  );

  const updateAppearanceSetting = (key, value) => {
    const updated = { ...appearanceSettings, [key]: value };
    setAppearanceSettings(updated);
    onSaveUserSettings?.({ ...userSettings, [key]: value });
  };

  const updatePreferenceSetting = (key, value) => {
    const updated = { ...preferenceSettings, [key]: value };
    setPreferenceSettings(updated);
    onSaveUserSettings?.({ ...userSettings, [key]: value });
  };

  const updatePrivacySetting = (key, value) => {
    const updated = { ...privacySettings, [key]: value };
    setPrivacySettings(updated);
    if (key === 'saveViewingHistory') {
      onSaveUserSettings?.({ ...userSettings, [key]: value });
    }
  };

  const PreferenceRow = ({ title = '', description, checked, onChange, compact = false }) => (
    <div className={`flex items-start justify-between gap-8 ${compact ? 'min-h-[28px]' : 'min-h-[53px]'}`}>
      <div className="min-w-0">
        {title && <div className="text-[15px] font-bold leading-[18px] text-[#eeeeee]">{title}</div>}
        <div className={`${title ? 'mt-[8px]' : ''} text-[13px] leading-[18px] text-[#b8b8b8]`}>{description}</div>
      </div>
      <div className="shrink-0 pt-[2px]">
        <Toggle checked={checked} onChange={onChange} variant="green" />
      </div>
    </div>
  );

  const LocalizationSelect = ({ label, value, onChange, options, icon = null }) => (
    <div className="grid items-center" style={{ gridTemplateColumns: '210px 249px', minHeight: 52 }}>
      <label className="text-[15px] font-bold text-[#eeeeee]">{label}</label>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute left-[12px] top-1/2 flex -translate-y-1/2 text-[#777777]">
            {icon}
          </span>
        )}
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`h-[31px] w-full appearance-none rounded-[3px] border border-[#555555] bg-[#303030] text-[13px] text-[#f1f1f1] outline-none transition-colors hover:border-[#666666] focus:border-[#7a7a7a] ${icon ? 'pl-[38px]' : 'pl-[11px]'} pr-[34px]`}
        >
          {options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
        <ChevronDown
          size={15}
          strokeWidth={2}
          className="pointer-events-none absolute right-[11px] top-1/2 -translate-y-1/2 text-[#666666]"
        />
      </div>
    </div>
  );

  const updateToolbarItems = (visibleItems) => {
    setToolbarSettings({ visibleItems });
    onSaveUserSettings?.({ ...userSettings, toolbarVisibleItems: visibleItems });
  };

  const renderToolbarTile = (item) => {
    const selected = toolbarSettings.visibleItems.includes(item.id);
    const Icon = item.icon;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          const nextItems = selected
            ? toolbarSettings.visibleItems.filter((id) => id !== item.id)
            : [...toolbarSettings.visibleItems, item.id];
          updateToolbarItems(nextItems);
        }}
        className={`flex h-[72px] w-[72px] flex-col items-center justify-center rounded-[7px] border text-center transition-colors ${
          selected
            ? 'border-[2px] border-[#e2e2e2] bg-[#3b3b3b] text-white'
            : 'border-transparent bg-[#373737] text-[#e2e2e2] hover:border-[#777777]'
        }`}
        aria-pressed={selected}
      >
        <span
          className={`mb-[6px] flex h-[31px] w-[31px] items-center justify-center rounded-[2px] ${item.iconBg || 'bg-[#4b4b4b]'} ${item.iconColor || 'text-[#dcdcdc]'}`}
        >
          {item.customIcon || <Icon size={20} strokeWidth={1.8} />}
        </span>
        <span className="max-w-full truncate px-[4px] text-[11px] leading-none text-[#f0f0f0]">{item.label}</span>
      </button>
    );
  };

  const InterfacePreview = ({ selected, onClick, scale = 1 }) => (
    <button
      type="button"
      onClick={onClick}
      className={`relative h-[112px] rounded-[7px] border text-left transition-colors ${
        useLightModal
          ? selected
            ? 'border-[2px] border-[#2d343b] bg-white'
            : 'border-[#d5dbe1] bg-white hover:border-[#9ba5af]'
          : selected
            ? 'border-[2px] border-[#e7e7e7] bg-[#4a4a4a] shadow-[0_0_0_1px_rgba(255,255,255,0.1)]'
            : 'border-[#747474] bg-[#4a4a4a] hover:border-[#969696]'
      }`}
      style={{ padding: '16px 18px', width: 160 }}
      aria-pressed={selected}
    >
      <div
        className={`font-bold ${useLightModal ? 'text-[#343a40]' : 'text-[#f1f1f1]'}`}
        style={{ fontFamily: 'Georgia, Times, serif', fontSize: 16 * scale, lineHeight: 1.05 }}
      >
        Dieter Rams
      </div>
      <div
        className={`mt-[8px] overflow-hidden ${useLightModal ? 'text-[#6d7680]' : 'text-[#d9d9d9]'}`}
        style={{ fontSize: 13 * scale, lineHeight: 1.28, maxHeight: 48 }}
      >
        Good design emphasizes the usefulness of a product while disregarding anything that could possibly detract.
      </div>
      {selected && (
        <span className="absolute right-[5px] top-[5px] flex h-[16px] w-[16px] items-center justify-center rounded-full bg-[#58c96a] text-white">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  );

  const ThemePreview = ({ mode, label, selected }) => {
    const isLight = mode === 'light';
    return (
      <button
        type="button"
        onClick={() => onChangeThemeMode?.(mode)}
        className={`relative h-[112px] rounded-[7px] border transition-colors ${
          selected
            ? `border-[2px] ${useLightModal ? 'border-[#22272c]' : 'border-[#e8e8e8]'}`
            : `${useLightModal ? 'border-transparent hover:border-[#aeb6bf]' : 'border-transparent hover:border-[#777777]'}`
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
          <span className="absolute right-[5px] top-[5px] flex h-[16px] w-[16px] items-center justify-center rounded-full bg-[#58c96a] text-white">
            <Check size={13} strokeWidth={3} />
          </span>
        )}
      </button>
    );
  };

  const NotificationRow = ({ label, desktopKey, emailKey }) => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', minHeight: 30 }}>
      <div className="text-[15px] text-[#eeeeee]">{label}</div>
      <div className="flex justify-center">
        <Toggle
          checked={Boolean(emailSettings[desktopKey])}
          onChange={(value) => setEmailSettings({ ...emailSettings, [desktopKey]: value })}
          variant="desktop"
        />
      </div>
      <div className="flex justify-center">
        <Toggle
          checked={Boolean(emailSettings[emailKey])}
          onChange={(value) => setEmailSettings({ ...emailSettings, [emailKey]: value })}
          variant="green"
        />
      </div>
    </div>
  );

  const SettingsRow = ({ label, children }) => (
    <div className="text-[14px]" style={rowStyle}>
      <div className="font-bold text-[#e7e7e7]">{label}</div>
      <div>{children}</div>
    </div>
  );

  const SectionDivider = () => <div className="h-px bg-[#5f5f5f]" style={{ margin: '34px 0 28px' }} />;

  const EmailFlowInput = (props) => (
    <input
      {...props}
      className="h-[39px] w-full rounded-[2px] border border-[#6c6c6c] bg-[#3f3f3f] px-[15px] text-[14px] text-[#f0f0f0] outline-none placeholder:text-[#9d9d9d] focus:border-[#9a9a9a]"
    />
  );

  const renderEmailPasswordScreen = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-white" style={{ marginBottom: 32, fontSize: 21 }}>
        Enter your password
      </h2>
      <div className="mb-[14px] text-[15px] text-[#f0f0f0]">To continue, please enter your password:</div>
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
      {emailFlowError && <div className="mt-[10px] text-[13px] text-[#ff795a]">{emailFlowError}</div>}
      <div className="mt-[32px] flex items-center gap-[24px]">
        <button
          type="button"
          className="h-[37px] w-[120px] rounded-[4px] bg-[#ff512a] text-[14px] font-bold text-white hover:bg-[#ff6845] disabled:cursor-not-allowed disabled:opacity-70"
          onClick={verifyPasswordForEmail}
          disabled={isVerifyingPassword}
        >
          {isVerifyingPassword ? 'Checking...' : 'Continue'}
        </button>
        <button
          type="button"
          className="text-[14px] font-bold text-[#e7e7e7] hover:text-white"
          onClick={cancelEmailFlow}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const renderEmailChangeScreen = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-white" style={{ marginBottom: 32, fontSize: 21 }}>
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
      {emailFlowError && <div className="mt-[10px] text-[13px] text-[#ff795a]">{emailFlowError}</div>}
      <div className="mt-[42px] flex items-center gap-[24px]">
        <button
          type="button"
          className="h-[37px] w-[120px] rounded-[4px] bg-[#ff512a] text-[14px] font-bold text-white hover:bg-[#ff6845]"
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

  const renderAccountSettings = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-white" style={{ marginBottom: 28, fontSize: 21 }}>
        Account settings
      </h2>

      <div className="text-[14px]" style={{ display: 'grid', gap: 18 }}>
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '54px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-[#e7e7e7]">Name:</div>
          {isEditingName ? (
            <>
              <div className="flex min-w-0 gap-[10px]">
                <input
                  className="h-[35px] min-w-0 flex-1 rounded-[3px] border border-[#787878] bg-[#3f3f3f] px-[10px] text-[14px] text-[#f0f0f0] outline-none focus:border-[#a2a2a2]"
                  value={nameDraft.firstName}
                  onChange={(event) => setNameDraft({ ...nameDraft, firstName: event.target.value })}
                  onKeyDown={handleNameKeyDown}
                  autoFocus
                  aria-label="First name"
                />
                <input
                  className="h-[35px] min-w-0 flex-1 rounded-[3px] border border-[#787878] bg-[#3f3f3f] px-[10px] text-[14px] text-[#f0f0f0] outline-none focus:border-[#a2a2a2]"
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
              <div className="truncate text-[#f0f0f0]">{displayName}</div>
              <button type="button" className={accentLink} onClick={updateName}>Change</button>
            </>
          )}
        </div>
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '54px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-[#e7e7e7]">Email:</div>
          <div className="truncate text-[#f0f0f0]">{displayEmail}</div>
          <button type="button" className={accentLink} onClick={updateEmail}>Change</button>
        </div>
        <div className="items-center" style={{ display: 'grid', gridTemplateColumns: '54px minmax(0, 1fr) 58px' }}>
          <div className="font-bold text-[#e7e7e7]">Password:</div>
          <div className="tracking-[3px] text-[#f0f0f0]">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</div>
          <button type="button" className={accentLink}>Reset</button>
        </div>
      </div>

      <div className="h-px bg-[#5f5f5f]" style={{ margin: '42px 0' }} />

      <div className="text-[15px] font-bold text-[#e6e6e6]">Danger zone!</div>
      <button
        className="mt-[24px] text-[14px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]"
        onClick={() => setShowDeleteConfirm(true)}
      >
        Delete your account
      </button>

      {showDeleteConfirm && (
        <div className="mt-4 flex items-center gap-3 text-[13px] text-[#cfcfcf]">
          <span>This is only a placeholder action.</span>
          <button className={accentLink} onClick={() => setShowDeleteConfirm(false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );

  const renderEmails = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-white" style={{ marginBottom: 29, fontSize: 22 }}>
        Emails & notifications
      </h2>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', marginBottom: 14 }}>
        <div className="text-[15px] font-bold text-[#f1f1f1]">We'll notify you when someone...</div>
        <div className="text-center text-[12px] font-bold text-[#929292]">Desktop</div>
        <div className="text-center text-[12px] font-bold text-[#f1f1f1]">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Invites you to a new board" desktopKey="inviteDesktop" emailKey="inviteEmail" />
        <NotificationRow label="Mentions you by name" desktopKey="mentionDesktop" emailKey="mentionEmail" />
        <NotificationRow label="Assigns a task to you" desktopKey="taskDesktop" emailKey="taskEmail" />
        <NotificationRow label="Adds a comment to a board you share" desktopKey="commentDesktop" emailKey="commentEmail" />
      </div>

      <div className="h-px bg-[#5f5f5f]" style={{ margin: '38px 0 31px' }} />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px 74px', alignItems: 'center', marginBottom: 14 }}>
        <div className="text-[15px] font-bold text-[#f1f1f1]">We'll send you...</div>
        <div className="text-center text-[12px] font-bold text-[#929292]">Desktop</div>
        <div className="text-center text-[12px] font-bold text-[#f1f1f1]">Email</div>
      </div>

      <div style={{ display: 'grid', gap: 0 }}>
        <NotificationRow label="Reminders for tasks" desktopKey="reminderDesktop" emailKey="reminderEmail" />
        <NotificationRow label="A daily summary of changes in boards you share" desktopKey="summaryDesktop" emailKey="summaryEmail" />
        <NotificationRow label="Feature announcements, tips & product news" desktopKey="productDesktop" emailKey="productEmail" />
      </div>

      <div className="mt-[31px] flex items-center rounded-[7px] bg-[#373737]" style={{ height: 91, padding: '0 28px' }}>
        <div className="mr-[24px] flex h-[46px] w-[46px] items-center justify-center text-[42px] opacity-90">🔕</div>
        <div>
          <div className="text-[15px] font-bold text-[#f2f2f2]">Desktop notifications are disabled</div>
          <button className="mt-[8px] text-[13px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]">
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
        <h2 className={`font-bold leading-none ${useLightModal ? 'text-[#3f4650]' : 'text-[#f0f0f0]'}`} style={{ marginBottom: 30, fontSize: 22 }}>Appearance</h2>

        <section>
          <div className="mb-[21px] flex items-center justify-between">
            <div className={`text-[15px] font-bold ${useLightModal ? 'text-[#48515c]' : 'text-[#eeeeee]'}`}>Interface</div>
            <ShortcutHint keys={['Ctrl', 'Shift', '<', 'or', '>']} />
          </div>
          <div className="grid grid-cols-3 gap-[26px]">
            {interfaceOptions.map((option) => (
              <div key={option.id}>
                <InterfacePreview
                  {...option}
                  selected={appearanceSettings.interfaceSize === option.id}
                  onClick={() => updateAppearanceSetting('interfaceSize', option.id)}
                />
                <div className={`mt-[8px] text-[13px] ${useLightModal ? 'text-[#8b949e]' : 'text-[#9d9d9d]'}`}>{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mt-[29px] flex items-center justify-between">
            <div>
              <div className={`text-[15px] font-bold ${useLightModal ? 'text-[#48515c]' : 'text-[#eeeeee]'}`}>Display headings in the Milaboard font</div>
              <div className={`mt-[8px] text-[13px] ${useLightModal ? 'text-[#7a838d]' : 'text-[#b8b8b8]'}`}>Disabling this will make Milaboard work better in some languages</div>
            </div>
            <Toggle
              checked={appearanceSettings.milaboardHeadings}
              onChange={(value) => updateAppearanceSetting('milaboardHeadings', value)}
              variant="green"
            />
          </div>
        </section>

        <div className={`h-px ${useLightModal ? 'bg-[#dfe3e7]' : 'bg-[#555555]'}`} style={{ margin: '34px 0 31px' }} />

        <section>
          <div className="mb-[21px] flex items-center justify-between">
            <div className={`text-[15px] font-bold ${useLightModal ? 'text-[#48515c]' : 'text-[#eeeeee]'}`}>Color scheme</div>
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
                />
                <div className={`mt-[8px] text-[13px] ${useLightModal ? 'text-[#8b949e]' : 'text-[#9d9d9d]'}`}>{option.label}</div>
              </div>
            ))}
          </div>

          <div className="mt-[30px] flex items-center justify-between">
            <div>
              <div className={`text-[15px] font-bold ${useLightModal ? 'text-[#48515c]' : 'text-[#eeeeee]'}`}>Match system theme</div>
              <div className={`mt-[8px] text-[13px] ${useLightModal ? 'text-[#7a838d]' : 'text-[#b8b8b8]'}`}>Milaboard will choose the theme that matches your operating system</div>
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
      <h2 className="font-bold leading-none text-[#f0f0f0]" style={{ marginBottom: 30, fontSize: 22 }}>
        Preferences
      </h2>

      <div className="grid gap-[18px]">
        <PreferenceRow
          title="Prevent cards from overlapping"
          description="Automatically move nearby cards when editing causes a card to grow"
          checked={preferenceSettings.preventOverlap}
          onChange={(value) => updatePreferenceSetting('preventOverlap', value)}
        />
        <PreferenceRow
          title="Enable 3D effects when dragging"
          description="Disabling will improve performance on older devices"
          checked={preferenceSettings.dragEffects3d}
          onChange={(value) => updatePreferenceSetting('dragEffects3d', value)}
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
          checked={preferenceSettings.templateSuggestions}
          onChange={(value) => updatePreferenceSetting('templateSuggestions', value)}
        />

        <div className="pt-[2px]">
          <div className="mb-[8px] text-[15px] font-bold leading-[18px] text-[#eeeeee]">Show "helpers" on cards</div>
          <div className="grid gap-[5px]">
            <PreferenceRow
              description='When a note is duplicated, ask "Keep this copy in sync?"'
              checked={preferenceSettings.syncDuplicateNotes}
              onChange={(value) => updatePreferenceSetting('syncDuplicateNotes', value)}
              compact
            />
            <PreferenceRow
              description='When a note becomes too long, ask "Convert to a document?"'
              checked={preferenceSettings.convertLongNotes}
              onChange={(value) => updatePreferenceSetting('convertLongNotes', value)}
              compact
            />
            <PreferenceRow
              description='When you create multiple to-do items, ask "Add a title to this list?"'
              checked={preferenceSettings.titleTodoLists}
              onChange={(value) => updatePreferenceSetting('titleTodoLists', value)}
              compact
            />
            <PreferenceRow
              description='When items are checked off a to-do list, ask "Delete completed tasks?"'
              checked={preferenceSettings.deleteCompletedTasks}
              onChange={(value) => updatePreferenceSetting('deleteCompletedTasks', value)}
              compact
            />
          </div>
        </div>

        <PreferenceRow
          title="Enable ink effect when drawing"
          description="Speed and pressure will affect the line thickness when you draw"
          checked={preferenceSettings.inkEffect}
          onChange={(value) => updatePreferenceSetting('inkEffect', value)}
        />
        <PreferenceRow
          title="Double click/tap to create new notes"
          description="Useful for quickly creating notes on the canvas, in columns etc."
          checked={preferenceSettings.doubleClickNotes}
          onChange={(value) => updatePreferenceSetting('doubleClickNotes', value)}
        />
        <PreferenceRow
          title="Show undo/redo arrows"
          description="A visual alternative to the standard ctrl+Z keyboard shortcut"
          checked={preferenceSettings.undoRedoArrows}
          onChange={(value) => updatePreferenceSetting('undoRedoArrows', value)}
        />
      </div>
    </div>
  );

  const renderLocalization = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-[#f0f0f0]" style={{ marginBottom: 27, fontSize: 22 }}>
        Localization
      </h2>
      <div className="grid" style={{ gap: 0 }}>
        <LocalizationSelect
          label="Language"
          value={localSettings.language}
          onChange={(value) => setLocalSettings({ ...localSettings, language: value })}
          options={['English', 'Deutsch', 'Français', 'Español']}
          icon={<Globe2 size={18} strokeWidth={1.8} />}
        />
        <LocalizationSelect
          label="Numbers & dates (in tables)"
          value={localSettings.numbersDates}
          onChange={(value) => setLocalSettings({ ...localSettings, numbersDates: value })}
          options={['Use browser language en-US', 'English (United States)', 'Deutsch (Deutschland)', 'Français (France)', 'Español (España)']}
        />
        <LocalizationSelect
          label="Currency"
          value={localSettings.currency}
          onChange={(value) => setLocalSettings({ ...localSettings, currency: value })}
          options={['Euro EUR', 'US Dollar USD', 'British Pound GBP', 'Japanese Yen JPY']}
        />
        <LocalizationSelect
          label="Time"
          value={localSettings.time}
          onChange={(value) => setLocalSettings({ ...localSettings, time: value })}
          options={['12 hour e.g. 10:10pm', '24 hour e.g. 22:10']}
        />
      </div>
    </div>
  );

  const renderToolbarOptions = () => {
    const mainItems = [
      { id: 'note', label: 'Note', icon: FileText, iconBg: 'bg-[#4d4d4d]' },
      { id: 'link', label: 'Link', icon: Link2, iconBg: 'bg-[#4d4d4d]' },
      { id: 'todo', label: 'To-do', icon: ListTodo, iconBg: 'bg-[#4d4d4d]' },
      { id: 'line', label: 'Line', icon: MousePointer2, iconBg: 'bg-[#4d4d4d]' },
      { id: 'board', label: 'Board', icon: Columns3, iconBg: 'bg-[#5f7cf8]', iconColor: 'text-white' },
      { id: 'column', label: 'Column', icon: Columns3, iconBg: 'bg-[#4d4d4d]' },
      { id: 'comment', label: 'Comment', icon: MessageSquare, iconBg: 'bg-[#315fa8]', iconColor: 'text-[#9fc0ff]' },
      { id: 'table', label: 'Table', icon: Table2, iconBg: 'bg-[#4b4b4b]' },
      { id: 'sketch', label: 'Sketch', icon: PenLine, iconBg: 'bg-[#343434]' },
      {
        id: 'color',
        label: 'Color',
        icon: Palette,
        iconBg: 'bg-[#404040]',
        customIcon: (
          <span className="relative h-[25px] w-[25px]">
            <span className="absolute left-[2px] top-[1px] h-[20px] w-[13px] -rotate-3 rounded-[1px] bg-[#4aa5ad]" />
            <span className="absolute bottom-[1px] right-[2px] h-[18px] w-[18px] rotate-3 rounded-[1px] bg-[#d85478]" />
          </span>
        )
      },
      { id: 'document', label: 'Document', icon: FileText, iconBg: 'bg-[#4d4d4d]' },
      { id: 'audio', label: 'Audio', icon: AudioLines, iconBg: 'bg-[#49ad5c]', iconColor: 'text-white' },
      {
        id: 'map',
        label: 'Map',
        icon: Map,
        iconBg: 'bg-[#4d4d4d]',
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
      { id: 'heading', label: 'Heading', icon: Heading1, iconBg: 'bg-[#424242]' }
    ];
    const actionItems = [
      { id: 'addImage', label: 'Add image', icon: Image, iconBg: 'bg-[#555555]' },
      { id: 'upload', label: 'Upload', icon: Upload, iconBg: 'bg-[#555555]' },
      { id: 'draw', label: 'Draw', icon: PenLine, iconBg: 'bg-[#555555]' }
    ];

    return (
      <div style={{ maxWidth: 532 }}>
        <h2 className="font-bold leading-none text-[#f0f0f0]" style={{ marginBottom: 31, fontSize: 22 }}>
          Toolbar options
        </h2>
        <div className="text-[15px] font-bold text-[#eeeeee]" style={{ marginBottom: 29 }}>
          Show these items in the main toolbar (if there's enough room)
        </div>

        <div className="grid grid-cols-6 gap-x-[16px] gap-y-[16px]">
          {mainItems.map((item) => renderToolbarTile(item))}
        </div>

        <div className="h-px bg-[#555555]" style={{ margin: '31px 0 32px' }} />

        <div className="flex gap-[16px]">
          {actionItems.map((item) => renderToolbarTile(item))}
        </div>

        <button
          type="button"
          onClick={() => updateToolbarItems(defaultToolbarItems)}
          className="mt-[28px] text-[13px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]"
        >
          Reset to default toolbar
        </button>
      </div>
    );
  };

  const renderPrivacy = () => (
    <div style={{ maxWidth: 532 }}>
      <h2 className="font-bold leading-none text-[#f0f0f0]" style={{ marginBottom: 30, fontSize: 22 }}>
        Privacy
      </h2>

      <div className="flex items-start justify-between gap-8">
        <div>
          <div className="text-[15px] font-bold leading-[18px] text-[#eeeeee]">Save viewing history</div>
          <div className="mt-[8px] text-[13px] leading-[18px] text-[#b8b8b8]">
            Let the owners of published boards see when you've viewed them
          </div>
        </div>
        <div className="shrink-0 pt-[2px]">
          <Toggle
            checked={privacySettings.saveViewingHistory}
            onChange={(value) => updatePrivacySetting('saveViewingHistory', value)}
            variant="green"
          />
        </div>
      </div>

      <div className="h-px bg-[#555555]" style={{ margin: '33px 0 31px' }} />

      <button
        type="button"
        className="mb-[31px] text-[14px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]"
      >
        Modify cookie settings...
      </button>

      <div style={sectionStyle}>
        <SettingsRow label="Analytics:">
          <Toggle checked={privacySettings.analytics} onChange={(value) => updatePrivacySetting('analytics', value)} />
        </SettingsRow>
        <SettingsRow label="Discoverable:">
          <Toggle checked={privacySettings.discoverable} onChange={(value) => updatePrivacySetting('discoverable', value)} />
        </SettingsRow>
        <SettingsRow label="Board backup:">
          <button className={accentLink} onClick={handleExportJSON}>Export JSON</button>
        </SettingsRow>
        <SettingsRow label="Restore board:">
          <div className="flex items-center gap-3">
            <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportJSON} />
            <button className={accentLink} onClick={() => fileInputRef.current?.click()}>Import JSON</button>
            {importError && <span className="text-[12px] text-[#ff795a]">{importError}</span>}
          </div>
        </SettingsRow>
      </div>
      <SectionDivider />
      <div className="text-[15px] font-bold text-[#e6e6e6]">Danger zone!</div>
      {!showDeleteConfirm ? (
        <button className="mt-[24px] text-[14px] font-bold text-[#ff5a2a] hover:text-[#ff7a50]" onClick={() => setShowDeleteConfirm(true)}>
          Clear this board
        </button>
      ) : (
        <div className="mt-[20px] flex items-center gap-4 text-[13px]">
          <button className={accentLink} onClick={clearBoard}>Confirm clear</button>
          <button className="font-bold text-[#e8e8e8] hover:text-white" onClick={() => setShowDeleteConfirm(false)}>Cancel</button>
        </div>
      )}
    </div>
  );

  const renderAccountPane = () => {
    if (emailFlowStep === 'password') return renderEmailPasswordScreen();
    if (emailFlowStep === 'email') return renderEmailChangeScreen();
    return renderAccountSettings();
  };

  const activeLabel = navItems.find((item) => item.id === activeTab)?.label || '';

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/70"
      style={{ zIndex: 100, padding: 24 }}
    >
      <div
        className={`relative flex overflow-hidden ${useLightModal ? 'bg-white text-[#4a5560]' : 'bg-[#3f3f3f] text-[#e8e8e8]'}`}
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
          className={`absolute z-10 flex items-center justify-center ${useLightModal ? 'text-[#9aa3ad] hover:text-[#4f5964]' : 'text-[#cfcfcf] hover:text-white'}`}
          style={{ right: 28, top: 27, width: 24, height: 24 }}
          title="Close"
        >
          <X size={19} strokeWidth={1.8} />
        </button>

        <nav className="shrink-0" style={{ width: 216, padding: '32px 24px 0' }}>
          <div style={{ display: 'grid', gap: 2 }}>
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id !== 'account') cancelEmailFlow();
                  onChangeActiveTab?.(item.id);
                }}
                className={`flex w-full items-center text-left ${
                  activeTab === item.id
                    ? useLightModal
                      ? 'bg-[#f0f2f4] text-[#303842]'
                      : 'bg-[#383838] text-white'
                    : useLightModal
                      ? 'text-[#5d6670] hover:bg-[#f5f6f7]'
                      : 'text-[#f0f0f0] hover:bg-[#464646]'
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
            scrollbarColor: useLightModal ? '#c5cbd2 #f2f4f6' : '#9b9b9b #333333'
          }}
        >
          {activeTab === 'account' && renderAccountPane()}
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
