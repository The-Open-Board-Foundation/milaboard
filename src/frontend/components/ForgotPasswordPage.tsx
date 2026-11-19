import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { getSafeAuthReturnTo } from '../lib/authNavigation';
import { authPasswordResetRequestPath } from '../../shared/api/routes';
import { ICON_SIZE } from '../lib/uiScale';

const inputClass = 'w-full h-10 px-3 bg-white border border-c-300 rounded-ui-sm text-ink text-sm outline-none transition focus:border-c-500 focus:ring-1 focus:ring-c-500/20';

export default function ForgotPasswordPage({ passwordResetEnabled = false }: any) {
  const returnTo = getSafeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
  const loginHref = returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : '/login';
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: any) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post(authPasswordResetRequestPath, { email: email.trim() });
      setSubmitted(true);
    } catch {
      setError('We could not process your request. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  return <main className="flex min-h-screen w-full items-center justify-center bg-c-500 px-4 py-8 font-sans">
    <section className="w-full max-w-[352px] rounded-ui-2xl bg-white px-8 py-8 shadow-[var(--mila-shadow-modal)]">
      <div className="mb-5 flex justify-center"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-ink" aria-label="Milaboard">
        <svg viewBox="0 0 30 30" className="h-6 w-6" fill="none" aria-hidden="true"><path d="M7 9.5 15 17l8-7.5v11H7v-11Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /><path d="m8 9 7-4 7 4" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /></svg>
      </div></div>
      <h1 className="text-center font-serif text-[22px] font-bold leading-tight text-ink" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>Forgot your password?</h1>
      {!passwordResetEnabled ? <div className="mt-5 space-y-3 text-center text-sm text-c-600">
        <p>Password reset by email is not enabled on this server.</p>
        <p>Ask your server administrator to reset your password.</p>
      </div> : submitted ? <p role="status" className="mt-5 text-center text-sm leading-relaxed text-c-600">If an account uses that email address, a password reset link will be sent.</p> : <>
        <p className="mt-2 text-center text-ui-md leading-relaxed text-c-500">Enter your email address to request a password reset link.</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div><label htmlFor="reset-request-email" className="mb-1.5 block text-ui-md font-medium text-c-600">Email address</label>
            <input id="reset-request-email" name="email" type="email" autoComplete="email" required value={email} onChange={event => { setEmail(event.target.value); setError(''); }} className={inputClass} /></div>
          {error && <div role="alert" className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-ui-md text-[var(--mila-danger-text)]">{error}</div>}
          <button type="submit" disabled={loading} className="flex h-10 w-full items-center justify-center gap-2 rounded-ui-md bg-accent text-sm font-bold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60">
            {loading && <Loader2 size={ICON_SIZE.md} className="animate-spin" />}{loading ? 'Sending…' : 'Request reset link'}
          </button>
        </form>
      </>}
      <p className="mt-6 text-center text-ui-md"><a href={loginHref} className="font-semibold text-accent hover:underline">Return to login</a></p>
      <p className="mt-6 text-center text-ui-xs leading-relaxed text-c-400">Self-hosted · Your data stays on your server</p>
    </section>
  </main>;
}
