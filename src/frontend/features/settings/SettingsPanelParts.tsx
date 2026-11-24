import { Check } from 'lucide-react';
import ToggleIndicator from '../../components/ToggleIndicator';
import { uiPx, ICON_SIZE } from '../../lib/uiScale';

const accentLink = 'text-ui-md font-bold text-accent hover:text-accent-hover';
const rowStyle = { display: 'grid', gridTemplateColumns: `${uiPx(156)} 1fr`, alignItems: 'center', gap: uiPx(14) };
const sectionStyle = { display: 'grid', gap: uiPx(18) };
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


export { AccountProviderLink, EmailFlowInput, Toggle, ShortcutHint, NotificationRow, SettingsRow, SectionDivider, InterfacePreview, ThemePreview, accentLink, sectionStyle };
