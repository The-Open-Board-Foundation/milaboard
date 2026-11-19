import { useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { authPasswordResetConfirmPath } from '../../shared/api/routes';
import { ICON_SIZE } from '../lib/uiScale';

const inputClass = 'w-full h-10 px-3 bg-white border border-c-300 rounded-ui-sm text-ink text-sm outline-none transition focus:border-c-500 focus:ring-1 focus:ring-c-500/20';

export default function ResetPasswordPage() {
  const tokenRef = useRef<any>(null);
  const tokenReadRef = useRef(false);
  const [tokenReady, setTokenReady] = useState(false);
  const [tokenAvailable, setTokenAvailable] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useLayoutEffect(() => {
    if (tokenReadRef.current) return;
    tokenReadRef.current = true;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    tokenRef.current = fragment.get('token');
    fragment.delete('token');
    const remainingHash = fragment.toString();
    const cleanUrl = `${window.location.pathname}${window.location.search}${remainingHash ? `#${remainingHash}` : ''}`;
    window.history.replaceState(window.history.state, '', cleanUrl);
    setTokenAvailable(Boolean(tokenRef.current));
    setTokenReady(true);
  }, []);

  const handleSubmit = async (event: any) => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    if (!tokenRef.current) {
      setError('This reset link is invalid or has expired. Request a new link.');
      return;
    }
    setLoading(true);
    try {
      await api.post(authPasswordResetConfirmPath, { token: tokenRef.current, password });
      tokenRef.current = null;
      setSubmitted(true);
      setPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      if (err.status === 400) {
        tokenRef.current = null;
        setTokenAvailable(false);
        setError('This reset link is invalid or has expired. Request a new link.');
      } else if (err.status === 429) {
        setError('Too many reset attempts. Wait a short time before you try again. If you think your password changed, try logging in first.');
      } else {
        setError('We could not confirm the reset result. Try logging in. If your password did not change, submit this form again while this page is open.');
      }
    } finally {
      setLoading(false);
    }
  };

  return <main className="flex min-h-screen w-full items-center justify-center bg-c-500 px-4 py-8 font-sans">
    <section className="w-full max-w-[352px] rounded-ui-2xl bg-white px-8 py-8 shadow-[var(--mila-shadow-modal)]">
      <div className="mb-5 flex justify-center"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-ink" aria-label="Milaboard">
        <svg viewBox="0 0 30 30" className="h-6 w-6" fill="none" aria-hidden="true"><path d="M7 9.5 15 17l8-7.5v11H7v-11Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /><path d="m8 9 7-4 7 4" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /></svg>
      </div></div>
      <h1 className="text-center font-serif text-[22px] font-bold leading-tight text-ink" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>{submitted ? 'Password updated' : 'Reset your password'}</h1>
      {!tokenReady ? <p role="status" className="mt-5 text-center text-sm text-c-600">Checking reset link…</p> : submitted ? <>
        <p role="status" className="mt-3 text-center text-sm leading-relaxed text-c-600">Your password has been updated. You can now log in.</p>
        <a href="/login" className="mt-6 flex h-10 w-full items-center justify-center rounded-ui-md bg-accent text-sm font-bold text-white hover:bg-accent">Go to login</a>
      </> : !tokenAvailable ? <>
        <p className="mt-3 text-center text-sm leading-relaxed text-c-600">This reset link is invalid or has expired. Request a new link.</p>
        <a href="/forgotten-password" className="mt-6 flex h-10 w-full items-center justify-center rounded-ui-md bg-accent text-sm font-bold text-white hover:bg-accent">Request a new link</a>
      </> : <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div><label htmlFor="reset-password" className="mb-1.5 block text-ui-md font-medium text-c-600">New password</label>
          <input id="reset-password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={event => { setPassword(event.target.value); setError(''); }} className={inputClass} /></div>
        <div><label htmlFor="reset-password-confirm" className="mb-1.5 block text-ui-md font-medium text-c-600">Confirm new password</label>
          <input id="reset-password-confirm" name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmPassword} onChange={event => { setConfirmPassword(event.target.value); setError(''); }} className={inputClass} /></div>
        {error && <div role="alert" className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-ui-md text-[var(--mila-danger-text)]">{error}</div>}
        <button type="submit" disabled={loading} className="flex h-10 w-full items-center justify-center gap-2 rounded-ui-md bg-accent text-sm font-bold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60">
          {loading && <Loader2 size={ICON_SIZE.md} className="animate-spin" />}{loading ? 'Updating…' : 'Update password'}
        </button>
      </form>}
      {!submitted && <p className="mt-6 text-center text-ui-md"><a href="/login" className="font-semibold text-accent hover:underline">Return to login</a></p>}
      <p className="mt-6 text-center text-ui-xs leading-relaxed text-c-400">Self-hosted · Your data stays on your server</p>
    </section>
  </main>;
}
