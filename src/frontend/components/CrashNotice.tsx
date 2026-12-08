import { uiPx } from '../lib/uiScale';
import { Button, Card } from '@the-open-board-foundation/milaboard-design/react';

/** Full-page notice for an error that no smaller boundary caught. */
export default function CrashNotice({ error }: { error: Error }) {
  return (
    <div role="alert" className="flex h-screen w-screen items-center justify-center" style={{ backgroundColor: 'var(--mila-board-bg)' }}>
      <Card className="rounded-ui-xl border" style={{ maxWidth: uiPx(520), padding: uiPx(24), backgroundColor: 'var(--mila-white)', borderColor: 'var(--mila-line-default)', color: 'var(--mila-topbar-crumb)' }}>
        <h1 className="text-ui-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-ui-md" style={{ color: 'var(--mila-text-muted-ink)' }}>Your saved work is safe. Reload the page to continue.</p>
        <details className="mt-3 text-ui-sm">
          <summary className="cursor-pointer">Error details</summary>
          <pre className="mt-2 overflow-auto whitespace-pre-wrap">{error.message}{'\n'}{error.stack}</pre>
        </details>
        <Button type="button" variant="primary" size="default" onClick={() => window.location.reload()} className="mt-4 rounded-ui-lg font-semibold text-white"
          style={{ height: uiPx(40), padding: `0 ${uiPx(16)}`, backgroundColor: 'var(--mila-accent)' }}>Reload</Button>
      </Card>
    </div>
  );
}
