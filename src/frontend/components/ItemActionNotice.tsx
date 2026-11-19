export default function ItemActionNotice({ notice, onDismiss }: any) {
  if (!notice) return null;
  const { message, url } = typeof notice === 'string' ? { message: notice, url: null } : notice;
  return (
    <div role="status" className="fixed bottom-4 left-1/2 z-toast max-w-[min(480px,calc(100vw-32px))] -translate-x-1/2 rounded border px-3 py-2 text-xs shadow-lg" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)', borderColor: 'var(--mila-border)' }}>
      <span>{message}</span>
      <button type="button" className="ml-3 underline" onClick={onDismiss}>Dismiss</button>
      {url && <input aria-label="Link to copy" readOnly value={url} onFocus={event => event.currentTarget.select()} className="mt-2 block w-full rounded border p-2" />}
    </div>
  );
}
