import { useLayoutEffect, useRef, useState } from 'react';
import { Button, PreferenceRow } from '@the-open-board-foundation/milaboard-design/react';
import { normalizeDesktopNotificationSettings, type DesktopNotificationPreference } from '../../../shared/domain/settings';
import { DESKTOP_ALERTS, getDesktopNotificationPermission } from '../notifications/desktopNotificationTypes';

const rows = Object.values(DESKTOP_ALERTS);

const permissionGuidance = {
  granted: 'Alerts can appear while Milaboard is open.',
  default: 'Turn on an alert and allow notifications when your browser asks. Alerts appear while Milaboard is open.',
  denied: 'Notifications are blocked. Allow them for this site in your browser settings, then return to Milaboard.',
  unsupported: 'Desktop alerts need a supported browser and a secure connection.'
};

type UserSettings = Record<string, unknown> & { notifications?: unknown };

export default function EmailsTab({ notifications, onSaveUserSettings }: {
  notifications: unknown;
  onSaveUserSettings: (update: (current: UserSettings) => UserSettings) => void;
}) {
  const saved = normalizeDesktopNotificationSettings(notifications);
  const [permission, setPermission] = useState(getDesktopNotificationPermission);
  const [requestPending, setRequestPending] = useState(false);
  const [message, setMessage] = useState('');
  const pendingRequest = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    const refresh = () => setPermission(getDesktopNotificationPermission());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      pendingRequest.current = null;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const setPreference = (key: DesktopNotificationPreference, enabled: boolean) => {
    onSaveUserSettings(current => ({
      ...current,
      notifications: { ...normalizeDesktopNotificationSettings(current.notifications), [key]: enabled }
    }));
  };

  const allowNotifications = async (preference?: DesktopNotificationPreference) => {
    setMessage('');
    if (pendingRequest.current) return;
    const available = getDesktopNotificationPermission();
    setPermission(available);
    if (available === 'granted') {
      if (preference) setPreference(preference, true);
      return;
    }
    if (available !== 'default') return;

    const request = Symbol();
    pendingRequest.current = request;
    setRequestPending(true);
    try {
      const result = await window.Notification.requestPermission();
      if (pendingRequest.current !== request) return;
      setPermission(result);
      if (result === 'granted' && preference) setPreference(preference, true);
      else if (result === 'default') setMessage('Permission was not granted. Try again when you want to receive alerts.');
    } catch {
      if (pendingRequest.current === request) {
        setPermission(getDesktopNotificationPermission());
        setMessage('The browser could not ask for permission. Check the notification settings for this site.');
      }
    } finally {
      if (pendingRequest.current === request) {
        pendingRequest.current = null;
        setRequestPending(false);
      }
    }
  };

  const update = (preference: DesktopNotificationPreference, checked: boolean) => {
    if (checked) void allowNotifications(preference);
    else {
      setMessage('');
      setPreference(preference, false);
    }
  };

  return (
    <div className="max-w-133">
      <h2 className="mb-6 text-ui-xl font-bold text-heading">Emails &amp; notifications</h2>
      <section aria-labelledby="desktop-alert-settings">
        <h3 id="desktop-alert-settings" className="text-ui-lg font-bold text-label">Desktop</h3>
        <p className="mb-2 mt-1 text-ui-sm text-body" role="status">{permissionGuidance[permission]}</p>
        {permission === 'default' && rows.some(({ preference }) => saved[preference]) && (
          <Button type="button" variant="link" size="small" className="mb-2 underline" disabled={requestPending}
            onClick={() => { void allowNotifications(); }}>Allow desktop notifications</Button>
        )}
        <div className="divide-y divide-edge border-y border-edge">
          {rows.map(({ label, preference }) => (
            <PreferenceRow key={preference} title={label} description={null} checked={saved[preference]} compact
              disabled={!saved[preference] && (requestPending || permission === 'denied' || permission === 'unsupported')}
              className="items-center py-1" onCheckedChange={checked => update(preference, checked)} />
          ))}
        </div>
        {message && <p className="mt-2 text-ui-sm text-body" role="status">{message}</p>}
      </section>
      <section aria-labelledby="email-alert-settings" className="mt-6">
        <h3 id="email-alert-settings" className="text-ui-lg font-bold text-label">Email</h3>
        <p className="mb-2 mt-1 text-ui-sm text-body">
          Automatic email alerts are unavailable. Invitation and account emails require email delivery on the server.
        </p>
        <div className="divide-y divide-edge border-y border-edge">
          {rows.map(({ label, preference }) => (
            <div key={preference} className="mila-preference-row mila-preference-row-compact items-center py-1">
              <span className="mila-preference-title">{label}</span>
              <span className="shrink-0 text-ui-sm text-muted">Unavailable</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
