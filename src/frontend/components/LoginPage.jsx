import React, { useState } from 'react';
import { Lock, User, Eye, EyeOff, Loader2, ArrowRight, LogIn, UserPlus } from 'lucide-react';

// Animated floating orbs for the background
const FloatingOrb = ({ className }) => (
  <div className={`absolute rounded-full blur-3xl opacity-20 animate-pulse pointer-events-none ${className}`} />
);

export default function LoginPage({ onLogin }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setPassword('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
        credentials: 'same-origin',
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Something went wrong. Please try again.');
      } else {
        onLogin({ username: data.username });
      }
    } catch {
      setError('Cannot reach the server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const isLogin = mode === 'login';

  return (
    <div className="relative flex items-center justify-center min-h-screen w-full overflow-hidden bg-zinc-950 font-sans">
      {/* Animated background orbs */}
      <FloatingOrb className="w-96 h-96 bg-violet-600 -top-24 -left-24 animation-delay-0" />
      <FloatingOrb className="w-80 h-80 bg-rose-500 -bottom-20 -right-20 animation-delay-1000" />
      <FloatingOrb className="w-64 h-64 bg-cyan-500 top-1/2 left-1/4 -translate-y-1/2 animation-delay-2000" />

      {/* Subtle grid overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.03]"
        style={{
          backgroundImage: `radial-gradient(circle, #ffffff 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
      />

      {/* Card */}
      <div className="relative z-10 w-full max-w-md mx-4">
        {/* Logo / brand area */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-rose-500 shadow-2xl shadow-violet-500/30 mb-4">
            <svg viewBox="0 0 24 24" className="w-7 h-7 text-white fill-current">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" opacity="0.5" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Milaboard</h1>
          <p className="text-zinc-400 text-sm mt-1">Your personal infinite canvas</p>
        </div>

        {/* Glass card */}
        <div
          className="rounded-2xl border border-white/10 shadow-2xl shadow-black/60 overflow-hidden"
          style={{ background: 'rgba(24, 24, 27, 0.85)', backdropFilter: 'blur(20px)' }}
        >
          {/* Tab switcher */}
          <div className="flex border-b border-white/10">
            {(['login', 'register']).map((tab) => (
              <button
                key={tab}
                onClick={() => switchMode(tab)}
                className={`flex-1 py-3.5 text-sm font-semibold tracking-wide transition-all duration-200 flex items-center justify-center gap-2 ${
                  mode === tab
                    ? 'text-white border-b-2 border-violet-400 bg-white/5'
                    : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.03]'
                }`}
              >
                {tab === 'login' ? <LogIn size={14} /> : <UserPlus size={14} />}
                {tab === 'login' ? 'Sign In' : 'Register'}
              </button>
            ))}
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-8 space-y-5">
            <div className="space-y-4">
              {/* Username */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Username
                </label>
                <div className="relative group">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-violet-400 transition-colors duration-200">
                    <User size={16} />
                  </div>
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    required
                    value={username}
                    onChange={(e) => { setUsername(e.target.value); setError(''); }}
                    placeholder="Enter your username"
                    className="w-full pl-10 pr-4 py-3 bg-zinc-800/60 border border-zinc-700/70 rounded-xl text-white placeholder-zinc-600 text-sm outline-none transition-all duration-200 focus:border-violet-500/70 focus:ring-2 focus:ring-violet-500/20 focus:bg-zinc-800"
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Password
                </label>
                <div className="relative group">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-violet-400 transition-colors duration-200">
                    <Lock size={16} />
                  </div>
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    required
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                    placeholder={isLogin ? 'Enter your password' : 'Choose a password (min. 6 chars)'}
                    className="w-full pl-10 pr-11 py-3 bg-zinc-800/60 border border-zinc-700/70 rounded-xl text-white placeholder-zinc-600 text-sm outline-none transition-all duration-200 focus:border-violet-500/70 focus:ring-2 focus:ring-violet-500/20 focus:bg-zinc-800"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors p-0.5"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Error message */}
            {error && (
              <div className="flex items-start gap-2.5 px-3.5 py-3 bg-red-950/50 border border-red-500/30 rounded-xl text-red-300 text-sm">
                <span className="mt-0.5 shrink-0">⚠</span>
                <span>{error}</span>
              </div>
            )}

            {/* Submit button */}
            <button
              id="login-submit"
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl font-semibold text-sm text-white transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.98] shadow-lg"
              style={{
                background: loading
                  ? 'linear-gradient(135deg, #6d28d9, #9f1239)'
                  : 'linear-gradient(135deg, #7c3aed, #db2777)',
                boxShadow: loading ? 'none' : '0 4px 24px rgba(124, 58, 237, 0.35)',
              }}
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {isLogin ? 'Signing in…' : 'Creating account…'}
                </>
              ) : (
                <>
                  {isLogin ? 'Sign In' : 'Create Account'}
                  <ArrowRight size={16} />
                </>
              )}
            </button>

            {/* Switch mode hint */}
            <p className="text-center text-xs text-zinc-500">
              {isLogin ? "Don't have an account?" : 'Already have an account?'}{' '}
              <button
                type="button"
                onClick={() => switchMode(isLogin ? 'register' : 'login')}
                className="text-violet-400 hover:text-violet-300 font-semibold transition-colors"
              >
                {isLogin ? 'Register' : 'Sign in'}
              </button>
            </p>
          </form>
        </div>

        {/* Footer note */}
        <p className="text-center text-xs text-zinc-600 mt-6">
          Self-hosted · Your data stays on your server
        </p>
      </div>
    </div>
  );
}
