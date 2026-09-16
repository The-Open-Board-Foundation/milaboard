import  { useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

const modeFromPath = (pathname, registrationAllowed) =>
  registrationAllowed && (pathname === '/register' || pathname === '/register/') ? 'register' : 'login';

export default function LoginPage({ onLogin, registrationAllowed = false }) {
  const [mode, setMode] = useState(() => modeFromPath(window.location.pathname, registrationAllowed));
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Keep invitation links intact while the recipient signs in. App reads
    // the token and stable board ID after authentication.
    const query = new URLSearchParams(window.location.search);
    if (query.has('p') || query.has('invite')) return;
    window.history.replaceState({}, '', mode === 'register' ? '/register' : '/login');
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

  const switchMode = (next) => {
    if (next === 'register' && !registrationAllowed) return;
    setMode(next);
    setError('');
    setPassword('');
    window.history.pushState({}, '', next === 'register' ? '/register' : '/login');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload = { email: email.trim(), password };
      if (mode === 'register') {
        payload.firstName = firstName.trim();
        payload.lastName = lastName.trim();
      }
      const data = await api.post(`/api/auth/${mode}`, payload);
      onLogin({
        username: data.username,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        settings: data.settings,
        homeBoardId: data.homeBoardId
      });
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isLogin = mode === 'login';
  const clearError = () => setError('');
  const inputClass = 'w-full h-10 px-3 bg-white border border-[#c8cdd2] rounded-[3px] text-[#343c45] text-sm outline-none transition focus:border-[#8d969f] focus:ring-1 focus:ring-[#8d969f]/20';

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#7d8792] px-4 py-8 font-sans">
      <section className={`w-full max-w-[352px] rounded-[12px] bg-white px-8 shadow-[0_16px_36px_rgba(28,35,42,0.22)] ${isLogin ? 'py-8' : 'py-7'}`}>
        <div className="mb-5 flex justify-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#343d47]" aria-label="Milaboard">
            <svg viewBox="0 0 30 30" className="h-6 w-6" fill="none" aria-hidden="true">
              <path d="M7 9.5 15 17l8-7.5v11H7v-11Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="m8 9 7-4 7 4" stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <h1 className="text-center font-serif text-[22px] font-bold leading-tight text-[#343c45]" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
          {isLogin ? 'Log in to Milaboard' : 'Sign up to Milaboard'}
        </h1>
        {!isLogin && <p className="mt-1.5 text-center text-[13px] text-[#89919a]">Free with no time limit</p>}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {!isLogin && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="first-name" className="mb-1.5 block text-[13px] font-medium text-[#535d68]">First name</label>
                <input id="first-name" type="text" autoComplete="given-name" autoFocus required maxLength={50} value={firstName} onChange={(e) => { setFirstName(e.target.value); clearError(); }} className={inputClass} />
              </div>
              <div>
                <label htmlFor="last-name" className="mb-1.5 block text-[13px] font-medium text-[#535d68]">Last name</label>
                <input id="last-name" type="text" autoComplete="family-name" maxLength={50} value={lastName} onChange={(e) => { setLastName(e.target.value); clearError(); }} className={inputClass} />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="email" className="mb-1.5 block text-[13px] font-medium text-[#535d68]">Email address</label>
            <input id="email" type="email" inputMode="email" autoComplete="email" autoFocus={isLogin} required value={email} onChange={(e) => { setEmail(e.target.value); clearError(); }} className={inputClass} />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-[13px] font-medium text-[#535d68]">{isLogin ? 'Password' : 'Choose a password'}</label>
            <div className="relative">
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} required minLength={isLogin ? undefined : 12} maxLength={128} value={password} onChange={(e) => { setPassword(e.target.value); clearError(); }} className={`${inputClass} pr-10`} />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((shown) => !shown)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#9aa1a8] hover:text-[#535d68]">
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-[#c73c31]">{error}</div>}

          <button id="login-submit" type="submit" disabled={loading} className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#ff5127] text-sm font-bold text-white transition-colors hover:bg-[#ed4620] disabled:cursor-not-allowed disabled:opacity-60">
            {loading && <Loader2 size={16} className="animate-spin" />}
            {loading ? (isLogin ? 'Logging in…' : 'Registering…') : (isLogin ? 'Log in' : 'Register')}
          </button>

          {registrationAllowed && <p className="text-center text-[13px] text-[#6f7881]">
            {isLogin ? "Don't have an account? " : 'Already have an account? '}
            <button type="button" onClick={() => switchMode(isLogin ? 'register' : 'login')} className="font-semibold text-[#f4512a] hover:underline">
              {isLogin ? 'Sign up now' : 'Log in'}
            </button>
          </p>}
        </form>

        <p className="mt-6 text-center text-[11px] leading-relaxed text-[#a0a6ad]">Self-hosted · Your data stays on your server</p>
      </section>
    </main>
  );
}
