import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';

const modeFromPath = (pathname) =>
  pathname === '/register' || pathname === '/register/' ? 'register' : 'login';

export default function LoginPage({ onLogin }) {
  const [mode, setMode] = useState(() => modeFromPath(window.location.pathname)); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Normalize the URL on mount so any unauthenticated path shows /login or /register.
  useEffect(() => {
    window.history.replaceState({}, '', mode === 'register' ? '/register' : '/login');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Browser back/forward toggles between the login and register pages.
  useEffect(() => {
    const onPopState = () => {
      setMode(modeFromPath(window.location.pathname));
      setError('');
      setPassword('');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setPassword('');
    window.history.pushState({}, '', next === 'register' ? '/register' : '/login');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';

    try {
      const data = await api.post(endpoint, { username: username.trim(), password });
      onLogin({ username: data.username, homeBoardId: data.homeBoardId });
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isLogin = mode === 'login';

  return (
    <div className="flex items-center justify-center min-h-screen w-full bg-[#7c8691] font-sans">
      <div className="w-full max-w-[400px] mx-4 bg-white rounded-lg shadow-xl shadow-black/20 px-10 py-10">
        {/* Logo */}
        <div className="flex justify-center mb-5">
          <div className="w-14 h-14 rounded-full bg-[#2f3a45] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-6 h-6 text-white fill-current">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" opacity="0.5" />
            </svg>
          </div>
        </div>

        {/* Heading */}
        <h1 className="text-center font-serif font-semibold text-[26px] text-[#2f3a45]" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>
          {isLogin ? 'Log in to Milaboard' : 'Sign up to Milaboard'}
        </h1>
        {!isLogin && (
          <p className="text-center text-sm text-[#8a9199] mt-1.5">
            Free, self-hosted, yours
          </p>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          {/* Username */}
          <div>
            <label htmlFor="login-username" className="block text-sm font-medium text-[#4a545e] mb-1.5">
              Username
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              autoFocus
              required
              value={username}
              onChange={(e) => { setUsername(e.target.value); setError(''); }}
              className="w-full py-2.5 px-3 bg-white border border-[#d4d8dc] rounded text-[#2f3a45] text-sm outline-none transition-colors duration-150 focus:border-[#9aa3ac]"
            />
          </div>

          {/* Password */}
          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-[#4a545e] mb-1.5">
              {isLogin ? 'Password' : 'Choose a password'}
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                required
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                className="w-full py-2.5 px-3 pr-10 bg-white border border-[#d4d8dc] rounded text-[#2f3a45] text-sm outline-none transition-colors duration-150 focus:border-[#9aa3ac]"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8a9199] hover:text-[#4a545e] transition-colors p-0.5"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Error message */}
          {error && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded text-[#d93025] text-sm">
              {error}
            </div>
          )}

          {/* Submit button */}
          <button
            id="login-submit"
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded bg-[#f4581c] hover:bg-[#e04e15] text-white font-bold text-sm transition-colors duration-150 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {isLogin ? 'Logging in…' : 'Registering…'}
              </>
            ) : (
              isLogin ? 'Log in' : 'Register'
            )}
          </button>

          {/* Switch mode hint */}
          <p className="text-center text-sm text-[#4a545e]">
            {isLogin ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => switchMode(isLogin ? 'register' : 'login')}
              className="text-[#f4581c] font-semibold hover:underline"
            >
              {isLogin ? 'Sign up now' : 'Log in'}
            </button>
          </p>
        </form>

        {/* Footer note */}
        <p className="text-center text-xs text-[#8a9199] mt-7">
          Self-hosted · Your data stays on your server
        </p>
      </div>
    </div>
  );
}
