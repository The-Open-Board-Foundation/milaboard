import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { getSafeAuthReturnTo } from '../lib/authNavigation';

const inputClass = 'w-full h-10 px-3 bg-white border border-[#c8cdd2] rounded-[3px] text-[#343c45] text-sm outline-none transition focus:border-[#8d969f] focus:ring-1 focus:ring-[#8d969f]/20';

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
      await api.post('/api/auth/password-reset/request', { email: email.trim() });
      setSubmitted(true);
    } catch {
      setError('We could not process your request. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  return <main className="flex min-h-screen w-full items-center justify-center bg-[#7d8792] px-4 py-8 font-sans">
    <section className="w-full max-w-[352px] rounded-[12px] bg-white px-8 py-8 shadow-[0_16px_36px_rgba(28,35,42,0.22)]">
      <div className="mb-5 flex justify-center"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#343d47]" aria-label="Milaboard">
        <svg viewBox="0 0 30 30" className="h-6 w-6" fill="none" aria-hidden="true"><path d="M7 9.5 15 17l8-7.5v11H7v-11Z" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /><path d="m8 9 7-4 7 4" stroke="white" strokeWidth="1.8" strokeLinejoin="round" /></svg>
      </div></div>
      <h1 className="text-center font-serif text-[22px] font-bold leading-tight text-[#343c45]" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>Forgot your password?</h1>
      {!passwordResetEnabled ? <div className="mt-5 space-y-3 text-center text-sm text-[#6f7881]">
        <p>Password reset by email is not enabled on this server.</p>
        <p>Ask your server administrator to reset your password.</p>
      </div> : submitted ? <p role="status" className="mt-5 text-center text-sm leading-relaxed text-[#535d68]">If an account uses that email address, a password reset link will be sent.</p> : <>
        <p className="mt-2 text-center text-[13px] leading-relaxed text-[#89919a]">Enter your email address to request a password reset link.</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div><label htmlFor="reset-request-email" className="mb-1.5 block text-[13px] font-medium text-[#535d68]">Email address</label>
            <input id="reset-request-email" name="email" type="email" autoComplete="email" required value={email} onChange={event => { setEmail(event.target.value); setError(''); }} className={inputClass} /></div>
          {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-[#c73c31]">{error}</div>}
          <button type="submit" disabled={loading} className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#ff5127] text-sm font-bold text-white transition-colors hover:bg-[#ed4620] disabled:cursor-not-allowed disabled:opacity-60">
            {loading && <Loader2 size={16} className="animate-spin" />}{loading ? 'Sending…' : 'Request reset link'}
          </button>
        </form>
      </>}
      <p className="mt-6 text-center text-[13px]"><a href={loginHref} className="font-semibold text-[#f4512a] hover:underline">Return to login</a></p>
      <p className="mt-6 text-center text-[11px] leading-relaxed text-[#a0a6ad]">Self-hosted · Your data stays on your server</p>
    </section>
  </main>;
}
