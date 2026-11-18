import { lazy, Suspense, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from './lib/api.js';
import { useAuth } from './hooks/useAuth.js';
import './lib/editorLinkInvitation.js';

function PageLoadFailure() {
  return <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-6 text-center text-white">
    <div className="max-w-md space-y-3"><h1 className="text-lg font-semibold">Milaboard could not load</h1>
      <p role="alert" className="text-sm text-zinc-300">A page file could not load. Reload the page to try again.</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded bg-violet-600 px-4 py-2 text-sm font-semibold hover:bg-violet-500">Reload page</button>
    </div>
  </main>;
}
const LandingPage = lazy(() => import('./components/LandingPage.jsx').catch(() => ({ default: PageLoadFailure })));
const LoginPage = lazy(() => import('./components/LoginPage.jsx').catch(() => ({ default: PageLoadFailure })));
const ForgotPasswordPage = lazy(() => import('./components/ForgotPasswordPage.jsx').catch(() => ({ default: PageLoadFailure })));
const ResetPasswordPage = lazy(() => import('./components/ResetPasswordPage.jsx').catch(() => ({ default: PageLoadFailure })));
const AuthenticatedWorkspace = lazy(() => import('./AuthenticatedWorkspace.jsx').catch(() => ({ default: PageLoadFailure })));
const QuickNotesCapture = lazy(() => import('./features/quick-notes/QuickNotesCapture.jsx').catch(() => ({ default: PageLoadFailure })));
const PublicBoardViewer = lazy(() => import('./features/public-sharing/PublicBoardViewer.jsx').catch(() => ({ default: PageLoadFailure })));

const loadingView = <div className="flex min-h-screen w-full items-center justify-center bg-zinc-950">
  <Loader2 size={28} className="animate-spin text-violet-400" />
</div>;

function PublicRoutes({ registrationAllowed, passwordResetEnabled, googleLoginEnabled, appleLoginEnabled, onLogin }) {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = path => {
    window.history.pushState({}, '', path);
    setPathname(window.location.pathname);
  };

  return <Suspense fallback={loadingView}>
    {pathname === '/' ? <LandingPage registrationAllowed={registrationAllowed} onNavigate={navigate} />
      : pathname === '/forgotten-password' ? <ForgotPasswordPage passwordResetEnabled={passwordResetEnabled} />
        : <LoginPage registrationAllowed={registrationAllowed} onLogin={onLogin} googleLoginEnabled={googleLoginEnabled} appleLoginEnabled={appleLoginEnabled} />}
  </Suspense>;
}

function AuthenticatedApp() {
  const { authState, setAuthState, logout, retryAuth, authError } = useAuth();
  const [registrationAllowed, setRegistrationAllowed] = useState(null);
  const [passwordResetEnabled, setPasswordResetEnabled] = useState(false);
  const [googleLoginEnabled, setGoogleLoginEnabled] = useState(false);
  const [appleLoginEnabled, setAppleLoginEnabled] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    api.get('/api/config', { signal: controller.signal })
      .then(config => {
        if (active) {
          setRegistrationAllowed(config?.allowRegistration === true);
          setPasswordResetEnabled(config?.passwordResetEnabled === true);
          setGoogleLoginEnabled(config?.googleLoginEnabled === true);
          setAppleLoginEnabled(config?.appleLoginEnabled === true);
        }
      })
      .catch(() => { if (active) setRegistrationAllowed(false); });
    return () => { active = false; controller.abort(); };
  }, []);

  if (authState === null) {
    if (authError) return <main className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-zinc-950 px-6 text-center text-white">
      <p role="alert" className="max-w-lg text-sm text-red-300">{authError}</p>
      <button type="button" onClick={retryAuth} className="rounded bg-violet-600 px-4 py-2 text-sm font-semibold hover:bg-violet-500">Try again</button>
    </main>;
    return loadingView;
  }

  if (authState === false) {
    if (registrationAllowed === null) return loadingView;
    return <PublicRoutes registrationAllowed={registrationAllowed} passwordResetEnabled={passwordResetEnabled} googleLoginEnabled={googleLoginEnabled} appleLoginEnabled={appleLoginEnabled} onLogin={setAuthState} />;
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
