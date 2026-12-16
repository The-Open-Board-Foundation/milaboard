import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Input, Switch } from '@the-open-board-foundation/milaboard-design/react';
import { normalizeDesktopNotificationSettings, type DesktopNotificationPreference } from '../../../shared/domain/settings';
import { notificationEmailPath } from '../../../shared/api/routes';
import { api, ApiError } from '../../lib/api';
import { DESKTOP_ALERTS, getDesktopNotificationPermission } from '../notifications/desktopNotificationTypes';

const rows = [
  { ...DESKTOP_ALERTS.mention, email: 'mention' },
  { ...DESKTOP_ALERTS['task-assignment'], email: 'assignment' },
  { ...DESKTOP_ALERTS['task-reminder'], email: 'reminder' },
  { ...DESKTOP_ALERTS['board-change'], email: 'boardChange' }
] as const;

type EmailPreference = typeof rows[number]['email'];
type EmailPreferences = Record<EmailPreference, boolean>;

interface EmailNotificationSettings {
  available: boolean;
  verified: boolean;
  pending: boolean;
  preferences: EmailPreferences;
}

type EmailAction = { type: 'load' } | { type: 'request' } | { type: 'verify'; code: string }
  | { type: 'save'; preferences: EmailPreferences };
type EmailProblem = { message: string; retry?: EmailAction };

const emailErrorMessages = {
  load: 'Could not load email alert settings.',
  request: 'Could not send a verification code. Try again.',
  verify: 'Could not confirm the code. Check it or request a new one.',
  save: 'Could not save email alert settings.'
};

const VERIFICATION_RESEND_DELAY_MS = 60_000;
const CODE_PATTERN = /^[0-9]{8}$/;

function readEmailSettings(value: unknown): EmailNotificationSettings {
  if (!value || typeof value !== 'object') throw new Error('Invalid email alert settings.');
  const result = value as Partial<EmailNotificationSettings>;
  const { available, verified, pending, preferences } = result;
  if (typeof available !== 'boolean' || typeof verified !== 'boolean' || typeof pending !== 'boolean'
      || !preferences || typeof preferences !== 'object' || rows.some(({ email }) => typeof preferences[email] !== 'boolean')) {
    throw new Error('Invalid email alert settings.');
  }
  return { available, verified, pending, preferences };
}

function sendEmailAction(action: EmailAction, signal: AbortSignal) {
  const options = { signal, cache: 'no-store' };
  switch (action.type) {
    case 'load': return api.get(notificationEmailPath, options);
    case 'request': return api.post(notificationEmailPath, { action: 'request' }, options);
    case 'verify': return api.post(notificationEmailPath, { action: 'verify', code: action.code }, options);
    case 'save': return api.put(notificationEmailPath, { preferences: action.preferences }, options);
  }
}

function useEmailNotificationSettings() {
  const [settings, setSettings] = useState<EmailNotificationSettings | null>(null);
  const [working, setWorking] = useState<EmailAction['type'] | null>('load');
  const [problem, setProblem] = useState<EmailProblem | null>(null);
  const [resendBlocked, setResendBlocked] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  const resendTimer = useRef<number | null>(null);

  const blockResend = useCallback(() => {
    if (resendTimer.current !== null) window.clearTimeout(resendTimer.current);
    setResendBlocked(true);
    resendTimer.current = window.setTimeout(() => {
      resendTimer.current = null;
      setResendBlocked(false);
    }, VERIFICATION_RESEND_DELAY_MS);
  }, []);

  const run = useCallback(async (action: EmailAction) => {
    if (!mounted.current || request.current || (action.type === 'request' && resendTimer.current !== null)) return;
    const controller = new AbortController();
    request.current = controller;
    setWorking(action.type);
    setProblem(null);
    setCodeSent(false);

    try {
      const next = readEmailSettings(await sendEmailAction(action, controller.signal));
      if (request.current !== controller || controller.signal.aborted) return;
      setSettings(next);
      if (action.type === 'request' && next.available && !next.verified && next.pending) {
        setCodeSent(true);
        blockResend();
      }
    } catch (error) {
      if (request.current !== controller || controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        setSettings(null);
        setProblem({ message: 'Your session ended. Sign in again to change email alerts.' });
      } else if (error instanceof ApiError && error.status === 409) {
        setSettings(null);
        setProblem({ message: 'Your email alert settings changed. Reload them before you try again.', retry: { type: 'load' } });
      } else if (error instanceof ApiError && error.status === 429) {
        if (action.type === 'request') blockResend();
        setProblem({ message: 'Too many requests. Wait before you try again.' });
      } else if (error instanceof ApiError && error.status === 503 && action.type !== 'load') {
        if (action.type === 'request') blockResend();
        setSettings(null);
        setProblem({ message: emailErrorMessages[action.type], retry: { type: 'load' } });
      } else {
        const retry = action.type === 'load' || action.type === 'save' ? action : undefined;
        setProblem({ message: emailErrorMessages[action.type], retry });
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setWorking(null);
      }
    }
  }, [blockResend]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current?.abort();
      request.current = null;
      if (resendTimer.current !== null) window.clearTimeout(resendTimer.current);
      resendTimer.current = null;
    };
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void run({ type: 'load' }); });
    return () => { active = false; };
  }, [run]);

  return { settings, working, problem, resendBlocked, codeSent, run };
}

type EmailFocusAction = 'request' | 'verify' | 'save' | 'retry';

function useEmailFocusIntent() {
  const intent = useRef<{ action: EmailFocusAction; controller: AbortController } | null>(null);
  const cancel = useCallback(() => {
    intent.current?.controller.abort();
    intent.current = null;
  }, []);
  useLayoutEffect(() => cancel, [cancel]);

  const track = (action: EmailFocusAction) => {
    cancel();
    const controller = new AbortController();
    intent.current = { action, controller };
    const options = { signal: controller.signal, capture: true };
    document.addEventListener('pointerdown', cancel, options);
    document.addEventListener('wheel', cancel, { ...options, passive: true });
    document.addEventListener('focusin', event => {
      if (event.target !== document.body && event.target !== document.documentElement) cancel();
    }, options);
    document.addEventListener('keydown', event => {
      if (['Tab', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) cancel();
    }, options);
  };

  const take = useCallback(() => {
    const action = intent.current?.action;
    cancel();
    return action;
  }, [cancel]);
  return { track, take };
}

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

  const email = useEmailNotificationSettings();
  const [code, setCode] = useState('');
  const codeId = useId();
  const codeInput = useRef<HTMLInputElement>(null);
  const emailHeading = useRef<HTMLHeadingElement>(null);
  const emailConfirmed = useRef<HTMLParagraphElement>(null);
  const emailError = useRef<HTMLParagraphElement>(null);
  const { track: trackFocus, take: takeFocus } = useEmailFocusIntent();
  const emailSettings = email.settings;
  const emailReady = emailSettings?.available === true && emailSettings.verified;
  const emailBusy = email.working !== null;
  const retry = email.problem?.retry;

  useLayoutEffect(() => {
    if (emailBusy) return;
    const action = takeFocus();
    if (!action) return;
    const target = email.problem ? emailError.current
      : action === 'request' && email.codeSent ? codeInput.current
      : action === 'save' ? null : emailConfirmed.current ?? emailHeading.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [emailBusy, email.codeSent, email.problem, emailSettings, takeFocus]);

  const requestCode = () => {
    if (emailBusy || email.resendBlocked) return;
    setCode('');
    trackFocus('request');
    void email.run({ type: 'request' });
  };

  const verifyCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (emailBusy || !CODE_PATTERN.test(code)) return;
    trackFocus('verify');
    void email.run({ type: 'verify', code });
  };

  const updateEmailPreference = (key: EmailPreference, checked: boolean) => {
    if (emailSettings?.verified && (emailSettings.available || !checked) && !emailBusy) {
      trackFocus('save');
      void email.run({ type: 'save', preferences: { ...emailSettings.preferences, [key]: checked } });
    }
  };

  let emailStatus = 'Unavailable';
  if (email.working === 'load') emailStatus = 'Loading';
  else if (emailSettings?.available && !emailSettings.verified) emailStatus = 'Verify first';

  return (
    <div className="max-w-133">
      <h2 className="mb-5 text-ui-xl font-bold text-heading">Emails &amp; notifications</h2>

      <table className="w-full table-fixed border-collapse text-ui-sm">
        <caption className="sr-only">Notification preferences by type and delivery method</caption>
        <thead className="border-b border-edge text-label">
          <tr>
            <th scope="col" className="py-2 pr-1 text-left font-semibold">Notification</th>
            <th scope="col" className="w-16 px-1 py-2 text-center font-semibold sm:w-24">Desktop</th>
            <th scope="col" className="w-16 px-1 py-2 text-center font-semibold sm:w-24">Email</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-edge border-b border-edge">
          {rows.map(({ label, preference, email: key }) => (
            <tr key={key}>
              <th scope="row" className="break-words py-2 pr-1 text-left font-medium text-label">{label}</th>
              <td className="px-1 py-2 text-center">
                <Switch checked={saved[preference]} size="sm" ariaLabel={`${label} by desktop notification`}
                  disabled={!saved[preference] && (requestPending || permission === 'denied' || permission === 'unsupported')}
                  onCheckedChange={checked => update(preference, checked)} />
              </td>
              <td className="px-1 py-2 text-center">
                {emailSettings?.verified && (emailSettings.available || emailSettings.preferences[key]) ? (
                  <Switch checked={emailSettings.preferences[key]} size="sm" ariaLabel={`${label} by email`}
                    aria-disabled={emailBusy || undefined}
                    onCheckedChange={checked => updateEmailPreference(key, checked)} />
                ) : <span className="break-words text-ui-xs text-muted">{emailStatus}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section aria-labelledby="desktop-alert-settings" className="mt-4">
        <h3 id="desktop-alert-settings" className="text-ui-md font-bold text-label">Desktop alerts</h3>
        <p className="mt-1 text-ui-sm text-body" role="status">{permissionGuidance[permission]}</p>
        {permission === 'default' && rows.some(({ preference }) => saved[preference]) && (
          <Button type="button" variant="link" size="small" className="mt-1 underline" disabled={requestPending}
            onClick={() => { void allowNotifications(); }}>Allow desktop notifications</Button>
        )}
        {message && <p className="mt-2 text-ui-sm text-body" role="status">{message}</p>}
      </section>

      <section aria-labelledby="email-alert-settings" className="mt-4">
        <h3 ref={emailHeading} tabIndex={-1} id="email-alert-settings" className="text-ui-md font-bold text-label">Email alerts</h3>
        <div className="mt-1 space-y-2 text-ui-sm text-body">
          {email.working === 'load' && <p role="status">Loading email alert settings…</p>}
          {email.working === 'save' && <p role="status">Saving email alert settings…</p>}
          {emailSettings && !emailSettings.available && <p role="status">This server is not set up to send email alerts.</p>}
          {emailReady && <p ref={emailConfirmed} tabIndex={-1} role="status">Your email is verified. Choose which alerts to receive.</p>}
          {emailSettings?.available && !emailSettings.verified && <>
            <p>Verify your signed-in email address before you turn on email alerts.</p>
            {email.codeSent && <p role="status">A verification code was sent to your signed-in email address.</p>}
            {emailSettings.pending && (
              <form className="space-y-2" onSubmit={verifyCode}>
                <label htmlFor={codeId} className="block font-medium text-label">8-digit verification code</label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input ref={codeInput} id={codeId} type="text" inputMode="numeric" autoComplete="one-time-code"
                    required pattern="[0-9]{8}" className="w-full max-w-36" value={code}
                    onChange={event => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 8))} />
                  <Button type="submit" variant="primary" size="small" disabled={emailBusy || !CODE_PATTERN.test(code)}>
                    {email.working === 'verify' ? 'Confirming…' : 'Confirm code'}
                  </Button>
                </div>
              </form>
            )}
            <Button type="button" variant={emailSettings.pending ? 'link' : 'secondary'} size="small"
              disabled={emailBusy || email.resendBlocked} onClick={requestCode}>
              {email.working === 'request' ? 'Sending…' : emailSettings.pending ? 'Send a new code' : 'Send verification code'}
            </Button>
            {email.resendBlocked && <p>You can send another code one minute after your last request.</p>}
          </>}
          {email.problem && <div className="flex flex-wrap items-center gap-2">
            <p ref={emailError} tabIndex={-1} role="alert" className="text-danger-text">{email.problem.message}</p>
            {retry && <Button type="button" variant="link" size="small" className="underline" disabled={emailBusy}
              onClick={() => { trackFocus('retry'); void email.run(retry); }}>Retry</Button>}
          </div>}
        </div>
      </section>
    </div>
  );
}
