import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from './lib/api';
import { useAuth } from './hooks/useAuth';
import './lib/editorLinkInvitation';
import { configPath } from '../shared/api/routes';

function PageLoadFailure() {
  return <main className="flex min-h-screen items-center justify-center px-6 text-center" style={{ backgroundColor: 'var(--mila-page-bg)', color: 'var(--mila-text-heading)' }}>
    <div className="max-w-md space-y-3"><h1 className="text-lg font-semibold">Milaboard could not load</h1>
      <p role="alert" className="text-sm text-body">A page file could not load. Reload the page to try again.</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover">Reload page</button>
    </div>
  </main>;
}
const LandingPage = lazy(() => import('./components/LandingPage').catch(() => ({ default: PageLoadFailure })));
const LoginPage = lazy(() => import('./components/LoginPage').catch(() => ({ default: PageLoadFailure })));
const ForgotPasswordPage = lazy(() => import('./components/ForgotPasswordPage').catch(() => ({ default: PageLoadFailure })));
const ResetPasswordPage = lazy(() => import('./components/ResetPasswordPage').catch(() => ({ default: PageLoadFailure })));
const AuthenticatedWorkspace = lazy(() => import('./AuthenticatedWorkspace').catch(() => ({ default: PageLoadFailure })));
const QuickNotesCapture = lazy(() => import('./features/quick-notes/QuickNotesCapture').catch(() => ({ default: PageLoadFailure })));
const PublicBoardViewer = lazy(() => import('./features/public-sharing/PublicBoardViewer').catch(() => ({ default: PageLoadFailure })));

const loadingView = <div className="min-h-screen w-full" style={{ backgroundColor: 'var(--mila-page-bg)' }} aria-busy="true" />;

function PublicRoutes({ registrationAllowed, registrationRequiresCode, passwordResetEnabled, googleLoginEnabled, appleLoginEnabled, onLogin }: any) {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: any) => {
    window.history.pushState({}, '', path);
    setPathname(window.location.pathname);
  };

  return <Suspense fallback={loadingView}>
    {pathname === '/' ? <LandingPage registrationAllowed={registrationAllowed} onNavigate={navigate} />
      : pathname === '/forgotten-password' ? <ForgotPasswordPage passwordResetEnabled={passwordResetEnabled} />
        : <LoginPage registrationAllowed={registrationAllowed} registrationRequiresCode={registrationRequiresCode} onLogin={onLogin} googleLoginEnabled={googleLoginEnabled} appleLoginEnabled={appleLoginEnabled} />}
  </Suspense>;
}

function AuthenticatedApp() {
  const { authState, setAuthState, logout, retryAuth, authError } = useAuth();
  const [registrationAllowed, setRegistrationAllowed] = useState<any>(null);
  const [registrationRequiresCode, setRegistrationRequiresCode] = useState(false);
  const [passwordResetEnabled, setPasswordResetEnabled] = useState(false);
  const [googleLoginEnabled, setGoogleLoginEnabled] = useState(false);
  const [appleLoginEnabled, setAppleLoginEnabled] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    api.get(configPath, { signal: controller.signal })
      .then(config => {
        if (active) {
          setRegistrationAllowed(config?.allowRegistration === true);
          setRegistrationRequiresCode(config?.registrationRequiresCode === true);
          setPasswordResetEnabled(config?.passwordResetEnabled === true);
          setGoogleLoginEnabled(config?.googleLoginEnabled === true);
          setAppleLoginEnabled(config?.appleLoginEnabled === true);
        }
      })
      .catch(() => { if (active) setRegistrationAllowed(false); });
    return () => { active = false; controller.abort(); };
  }, []);

  if (authState === null) {
    if (authError) return <main className="flex min-h-screen w-full flex-col items-center justify-center gap-4 px-6 text-center" style={{ backgroundColor: 'var(--mila-page-bg)' }}>
      <p role="alert" className="max-w-lg text-sm text-danger">{authError}</p>
      <button type="button" onClick={retryAuth} className="rounded bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover">Try again</button>
    </main>;
    return loadingView;
  }

  if (authState === false) {
    if (registrationAllowed === null) return loadingView;
    return <PublicRoutes registrationAllowed={registrationAllowed} registrationRequiresCode={registrationRequiresCode} passwordResetEnabled={passwordResetEnabled} googleLoginEnabled={googleLoginEnabled} appleLoginEnabled={appleLoginEnabled} onLogin={setAuthState} />;
  }

  const actorKey = authState.homeBoardId || authState.email || authState.username;
  if (window.location.pathname === '/quick-notes') {
    const query = new URLSearchParams(window.location.search);
    const requestedReturn = query.get('returnTo') || '';
    const validReturn = requestedReturn === '/' || /^\/(?:shared\/[0-9A-Za-z_-]{1,128}|[0-9A-Za-z_-]{1,128}\/[a-z0-9-]+)(?:[?#].*)?$/.test(requestedReturn);
    const returnTo = validReturn ? requestedReturn : (authState.homeBoardId ? `/${encodeURIComponent(authState.homeBoardId)}/home` : '/');
    return <Suspense fallback={loadingView}>
      <QuickNotesCapture
        key={actorKey}
        userId={authState.userId}
        themeMode={authState.settings?.themeMode || 'system'}
        onBack={() => { window.location.assign(returnTo); }}
      />
    </Suspense>;
  }
  return <Suspense fallback={loadingView}>
    <AuthenticatedWorkspace key={actorKey} authState={authState} setAuthState={setAuthState} logout={logout} authError={authError} />
  </Suspense>;
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const isPreviewBoardRoute = /^\/publish-preview\//.test(pathname);
  if (isPreviewBoardRoute) return <Suspense fallback={loadingView}><PublicBoardViewer mode="preview" /></Suspense>;
  const isPublicBoardRoute = /^\/publish\//.test(pathname);
  if (isPublicBoardRoute) return <Suspense fallback={loadingView}><PublicBoardViewer mode="public" /></Suspense>;
  if (pathname === '/reset-password') return <Suspense fallback={loadingView}><ResetPasswordPage /></Suspense>;
  return <AuthenticatedApp />;
}
