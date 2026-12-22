import { useEffect, useState } from 'react';
import { Button, Divider, Input, PasswordInput, Spinner } from '@the-open-board-foundation/milaboard-design/react';
import { api } from '../lib/api';
import { hasAuthDestinationInPath } from '../lib/routes';
import { authFromPayload } from '../lib/authPayload';
import { getAuthReturnTo, getSafeAuthReturnTo } from '../lib/authNavigation';
import { authFederatedStartPath, authAppleStartPath, authGoogleStartPath, authModePath } from '../../shared/api/routes';

const modeFromPath = (pathname: any, registrationAllowed: any) =>
  registrationAllowed && (pathname === '/register' || pathname === '/register/') ? 'register' : 'login';

const googleCallbackErrorMessage = (code: any) => (({
  account_exists: 'An account with this email already exists. Log in with your password, then link Google in account settings.',
  link_conflict: 'This Google account is already linked to another Milaboard account.'
} as any)[code] || 'Google sign-in could not be completed. Please try again.');

const appleCallbackErrorMessage = (code: any) => (({
  account_exists: 'An account with this email already exists. Log in with your password, then link Apple in account settings.',
  link_conflict: 'This Apple account is already linked to another Milaboard account.'
} as any)[code] || 'Apple sign-in could not be completed. Please try again.');

const getSubmitLabel = (loading: boolean, isLogin: boolean) => {
  if (loading) return isLogin ? 'Logging in…' : 'Registering…';
  return isLogin ? 'Log in' : 'Register';
};

export default function LoginPage({ onLogin, registrationAllowed = false, registrationRequiresCode = false, federationLoginEnabled = false, googleLoginEnabled = false, appleLoginEnabled = false }: any) {
  const renderModeSwitch = () => (
    <p className="text-center text-ui-md text-c-600">
      {isLogin ? "Don't have an account? " : 'Already have an account? '}
      <button type="button" onClick={() => switchMode(isLogin ? 'register' : 'login')} className="font-semibold text-accent hover:underline">
        {isLogin ? 'Sign up now' : 'Log in'}
      </button>
    </p>
  );
  const renderCredentialsForm = () => (
    <form onSubmit={handleSubmit} className={(googleLoginEnabled || appleLoginEnabled) && isLogin ? 'mt-4 space-y-5' : 'mt-6 space-y-5'}>
      {!isLogin && (
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="first-name" className="mb-1.5 block text-ui-lg font-medium text-auth-label">First name</label>
            <Input id="first-name" type="text" autoComplete="given-name" autoFocus required maxLength={50} value={firstName} onChange={(e) => { setFirstName(e.target.value); clearError(); }} className={inputClass} />
          </div>
          <div>
            <label htmlFor="last-name" className="mb-1.5 block text-ui-lg font-medium text-auth-label">Last name</label>
            <Input id="last-name" type="text" autoComplete="family-name" maxLength={50} value={lastName} onChange={(e) => { setLastName(e.target.value); clearError(); }} className={inputClass} />
          </div>
        </div>
      )}

      <div>
        <label htmlFor="email" className="mb-1.5 block text-ui-lg font-medium text-auth-label">Email address</label>
        <Input id="email" type="email" inputMode="email" autoComplete="email" autoFocus={isLogin} required value={email} onChange={(e) => { setEmail(e.target.value); clearError(); }} className={inputClass} />
      </div>

      {!isLogin && registrationRequiresCode && (
        <div>
          <label htmlFor="invite-code" className="mb-1.5 block text-ui-lg font-medium text-auth-label">Registration code</label>
          <Input id="invite-code" type="text" autoComplete="off" required maxLength={64} value={inviteCode} onChange={(e) => { setInviteCode(e.target.value); clearError(); }} className={inputClass} />
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="password" className="block text-ui-lg font-medium text-auth-label">{isLogin ? 'Password' : 'Choose a password'}</label>
          {isLogin && <a href={forgotHref} className="text-ui-sm font-medium text-auth-primary hover:underline">Forgot your password?</a>}
        </div>
        <PasswordInput id="password" autoComplete={isLogin ? 'current-password' : 'new-password'} required minLength={isLogin ? undefined : 12} maxLength={128} value={password} onChange={(e) => { setPassword(e.target.value); clearError(); }} className={inputClass} />
      </div>

      {error && <div role="alert" className="text-sm text-danger-text">{error}</div>}

      <Button id="login-submit" type="submit" variant="primary" disabled={loading} className="h-10 w-full rounded-ui-lg bg-auth-primary text-sm font-semibold text-white hover:opacity-90">
        {loading && <Spinner size="sm" />}
        {getSubmitLabel(loading, isLogin)}
      </Button>

      {registrationAllowed && renderModeSwitch()}
    </form>
  );

  const [mode, setMode] = useState(() => modeFromPath(window.location.pathname, registrationAllowed));
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('federationError') === 'federated_invite_required') {
      return 'Ask a board owner on this instance to invite your handle first.';
    }
    if (params.has('federationError')) return 'Milaboard sign-in failed or was cancelled. Try again.';
    if (params.has('googleError')) return googleCallbackErrorMessage(params.get('googleError'));
    return params.has('appleError') ? appleCallbackErrorMessage(params.get('appleError')) : '';
  });
  const [loading, setLoading] = useState(false);
  const [instance, setInstance] = useState('');
  const [federationLoading, setFederationLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);

  useEffect(() => {
    const current = new URL(window.location.href);
    if (!current.searchParams.has('googleError') && !current.searchParams.has('appleError')) return;
    current.searchParams.delete('googleError');
    current.searchParams.delete('appleError');
    window.history.replaceState(window.history.state, '', `${current.pathname}${current.search}${current.hash}`);
  }, []);

  useEffect(() => {
    if (hasAuthDestinationInPath()) return;
    const returnTo = getSafeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
    window.history.replaceState({}, '', `${mode === 'register' ? '/register' : '/login'}${query}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onPopState = () => {
      setMode(modeFromPath(window.location.pathname, registrationAllowed));
      setError('');
      setPassword('');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [registrationAllowed]);

  const switchMode = (next: any) => {
    if (next === 'register' && !registrationAllowed) return;
    setMode(next);
    setError('');
    setPassword('');
    if (!hasAuthDestinationInPath()) {
      const returnTo = getSafeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
      const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
      window.history.pushState({}, '', `${next === 'register' ? '/register' : '/login'}${query}`);
    }
  };

  const handleSubmit = async (event: any) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload: any = { email: email.trim(), password };
      if (mode === 'register') {
        payload.firstName = firstName.trim();
        payload.lastName = lastName.trim();
        if (registrationRequiresCode) payload.inviteCode = inviteCode.trim();
      }
      const data = await api.post(authModePath(mode), payload);
      const returnTo = getAuthReturnTo();
      if (returnTo) {
        window.location.assign(returnTo);
        return;
      }
      onLogin(authFromPayload(data));
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const startFederatedLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setFederationLoading(true);
    try {
      const result = await api.post(authFederatedStartPath, {
        instance: instance.trim(), returnTo: getSafeAuthReturnTo(getAuthReturnTo())
      });
      window.location.assign(result.authorizeUrl);
    } catch {
      setError('Could not start sign-in. Check the domain or handle and confirm that both servers allow federation.');
      setFederationLoading(false);
    }
  };

  const startGoogleLogin = () => {
    const returnTo = getSafeAuthReturnTo(getAuthReturnTo());
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
    setGoogleLoading(true);
    window.location.assign(`${authGoogleStartPath}${query}`);
  };

  const startAppleLogin = () => {
    const returnTo = getSafeAuthReturnTo(getAuthReturnTo());
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
    setAppleLoading(true);
    window.location.assign(`${authAppleStartPath}${query}`);
  };

  const isLogin = mode === 'login';
  const clearError = () => setError('');
  const inputClass = 'h-10 px-3.5 bg-white border-auth-input-border rounded-ui-md text-ink text-sm';
  const currentDestination = hasAuthDestinationInPath() ? getAuthReturnTo() : '';
  const forgotHref = currentDestination ? `/forgotten-password?returnTo=${encodeURIComponent(currentDestination)}` : '/forgotten-password';
  const enabledProviders = [
    { name: 'Google', enabled: googleLoginEnabled, loading: googleLoading, disabled: googleLoading || appleLoading || loading, onClick: startGoogleLogin },
    { name: 'Apple', enabled: appleLoginEnabled, loading: appleLoading, disabled: appleLoading || googleLoading || loading, onClick: startAppleLogin }
  ].filter(provider => provider.enabled);

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-shell-light px-4 py-8 font-sans">
      <section className="w-full max-w-110 rounded-auth bg-white px-10 py-8 shadow-[var(--mila-auth-shadow)]">
        <div className="mb-5 flex justify-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-ink" aria-label="Milaboard">
            <svg viewBox="0 0 30 30" className="h-6 w-6" fill="none" aria-hidden="true">
              <path d="M7 9.5 15 17l8-7.5v11H7v-11Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="m8 9 7-4 7 4" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <h1 className="text-center font-serif text-auth-heading font-semibold leading-8 text-ink" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
          {isLogin ? 'Log in to Milaboard' : 'Sign up to Milaboard'}
        </h1>
        {!isLogin && <p className="mt-1.5 text-center text-ui-md text-c-500">Free with no time limit</p>}

        {isLogin && enabledProviders.length > 0 && <div className="mt-6 space-y-3">
          {enabledProviders.map(provider => <Button key={provider.name} variant="secondary" onClick={provider.onClick} disabled={provider.disabled} className="h-10 w-full bg-white text-ink">
            {provider.loading && <Spinner size="sm" />}
            Log in with {provider.name}
          </Button>)}
          <Divider label="or" className="mt-4 text-ui-xs text-c-400" />
        </div>}

        {renderCredentialsForm()}
        {isLogin && federationLoginEnabled && <form onSubmit={startFederatedLogin} className="mt-5 space-y-3">
          <Divider label="or" className="text-ui-xs text-c-400" />
          <label htmlFor="instance" className="block text-sm font-medium text-auth-label">Instance domain or Milaboard handle</label>
          <Input id="instance" required maxLength={320} value={instance} autoCapitalize="none" spellCheck={false}
            placeholder="alice@milaboard.example.com" className={inputClass}
            onChange={event => { setInstance(event.target.value); clearError(); }} />
          <Button type="submit" variant="secondary" className="h-10 w-full" disabled={loading || federationLoading || !instance.trim()}>
            {federationLoading ? 'Connecting…' : 'Sign in with another Milaboard'}
          </Button>
        </form>}

        <p className="mt-6 text-center text-ui-xs leading-relaxed text-c-400">Self-hosted · Your data stays on your server</p>
      </section>
    </main>
  );
}
