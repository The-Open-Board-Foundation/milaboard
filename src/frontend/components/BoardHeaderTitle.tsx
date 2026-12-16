import { useEffect, useRef, useState, type RefObject } from 'react';

interface BoardHeaderTitleProps {
  title: string;
  renameTriggerRef?: RefObject<HTMLButtonElement | null>;
  onEditingChange?: (editing: boolean) => void;
  onRename?: (title: string, expectedTitle: string) => Promise<void>;
}

export default function BoardHeaderTitle({ title, renameTriggerRef, onEditingChange, onRename }: BoardHeaderTitleProps) {
  const [edit, setEdit] = useState<{ baseline: string; value: string } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const localTriggerRef = useRef<HTMLButtonElement>(null);
  const triggerRef = renameTriggerRef ?? localTriggerRef;
  const openerRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (edit?.baseline !== undefined) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    }
  }, [edit?.baseline]);

  useEffect(() => () => onEditingChange?.(false), [onEditingChange]);

  const close = () => {
    onEditingChange?.(false);
    setEdit(null);
    setError('');
    requestAnimationFrame(() => {
      const opener = openerRef.current?.isConnected ? openerRef.current : triggerRef.current;
      opener?.focus({ preventScroll: true });
    });
  };
  if (!edit) return (
    <h1 className="min-w-0 truncate">
      {onRename ? <button ref={triggerRef} type="button" className="max-w-full truncate rounded hover:underline focus-visible:outline focus-visible:outline-2"
        title="Rename board" aria-label="Rename board"
        onClick={() => {
          openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement : null;
          onEditingChange?.(true);
          setEdit({ baseline: title, value: title });
        }}>{title}</button>
        : title}
    </h1>
  );

  return (
    <form className="relative flex min-w-0 items-center gap-2" onSubmit={async event => {
      event.preventDefault();
      event.stopPropagation();
      if (!onRename || sending.current) return;
      if (edit.value === edit.baseline) { close(); return; }
      sending.current = true;
      setSaving(true);
      setError('');
      try {
        await onRename(edit.value.trim(), edit.baseline);
        close();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'The board title could not be saved.');
      } finally {
        sending.current = false;
        setSaving(false);
      }
    }} onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || sending.current) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
      <input ref={inputRef} aria-label="Board title" aria-invalid={Boolean(error)} value={edit.value}
        readOnly={saving} className="min-w-0 max-w-full rounded border border-current px-1 text-inherit focus-visible:outline"
        onChange={event => setEdit({ ...edit, value: event.target.value })} />
      <button type="submit" className="text-ui-xs underline" disabled={saving || !onRename}>{saving ? 'Saving…' : 'Save'}</button>
      <button type="button" className="text-ui-xs underline" disabled={saving} onClick={close}>Cancel</button>
      {error && <span role="alert" className="absolute left-0 top-full z-float mt-1 w-max max-w-[75vw] rounded bg-ink px-2 py-1 text-ui-xs text-white">{error}</span>}
    </form>
  );
}
