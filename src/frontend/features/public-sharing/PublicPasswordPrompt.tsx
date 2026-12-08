import { useEffect, useRef } from 'react';
import { Button, PasswordInput } from '@the-open-board-foundation/milaboard-design/react';

export default function PublicPasswordPrompt({ busy = false, message = '', onSubmit }: any) {
  const inputRef = useRef<any>(null);

  useEffect(() => {
    if (busy || !message) return undefined;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [busy, message]);

  const submit = (event: any) => {
    event.preventDefault();
    const input: any = inputRef.current;
    if (!input || !input.value) {
      input?.focus();
      return;
    }
    const password = input.value;
    input.value = '';
    void onSubmit(password);
  };

  return <main className="flex min-h-screen items-center justify-center px-6" style={{ backgroundColor: 'var(--mila-board-bg)', color: 'var(--mila-note-text)' }}>
    <section className="w-full max-w-sm rounded border p-6 shadow-sm" style={{ backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-card-border)' }}>
      <h1 className="text-lg font-semibold">Password required</h1>
      <p className="mt-2 text-sm" style={{ color: 'var(--mila-text-secondary)' }}>Enter the password to view this board.</p>
      <form className="mt-5 space-y-3" onSubmit={submit}>
        <label className="block text-sm" htmlFor="public-board-password">Password</label>
        <PasswordInput
          ref={inputRef}
          id="public-board-password"
          name="password"
          autoComplete="current-password"
          maxLength={128}
          autoFocus
          required
          disabled={busy}
          aria-label="Password"
          className="w-full rounded border px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          style={{ backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-edge)' }}
        />
        {message && <p role="alert" className="text-sm text-danger-text">{message}</p>}
        <Button type="submit" variant="primary" fullWidth disabled={busy} className="text-sm font-semibold">
          {busy ? 'Checking…' : 'View board'}
        </Button>
      </form>
    </section>
  </main>;
}
