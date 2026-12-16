import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

interface BoardHeaderTitleProps {
  title: string;
  renameTriggerRef?: RefObject<HTMLButtonElement | null>;
  onEditingChange?: (editing: boolean, pendingSave?: Promise<boolean>) => void;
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
  const closing = useRef(false);
  const restoreFocus = useRef(false);
  const editing = edit !== null;

  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      if (document.activeElement !== document.body) return;
      const opener = openerRef.current?.isConnected ? openerRef.current : triggerRef.current;
      opener?.focus({ preventScroll: true });
    }
  }, [editing, triggerRef]);

  useLayoutEffect(() => () => {
    closing.current = true;
    onEditingChange?.(false);
  }, [onEditingChange]);

  const close = (keyboard: boolean) => {
    closing.current = true;
    restoreFocus.current = keyboard && document.activeElement === inputRef.current;
    onEditingChange?.(false);
    setEdit(null);
    setError('');
  };

  const commit = (value: string, keyboard: boolean) => {
    if (!edit || sending.current || closing.current) return;
    const nextTitle = value.trim();
    if (value === edit.baseline || nextTitle === edit.baseline) {
      close(keyboard);
      return;
    }
    if (!onRename) {
      setError('The board cannot be renamed here.');
      return;
    }
    sending.current = true;
    setSaving(true);
    setError('');
    const pendingSave = (async () => {
      try {
        await onRename(nextTitle, edit.baseline);
      } catch (cause) {
        if (closing.current) return false;
        sending.current = false;
        setSaving(false);
        setError(cause instanceof Error ? cause.message : 'The board title could not be saved.');
        onEditingChange?.(true);
        return false;
      }
      if (closing.current) return false;
      sending.current = false;
      setSaving(false);
      close(keyboard);
      return true;
    })();
    onEditingChange?.(true, pendingSave);
  };

  if (!edit) return (
    <h1 className="min-w-0 truncate">
      {onRename ? <button ref={triggerRef} type="button" className="max-w-full truncate rounded hover:underline focus-visible:outline focus-visible:outline-2"
        title="Rename board" aria-label="Rename board"
        onClick={() => {
          openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement : null;
          closing.current = false;
          onEditingChange?.(true);
          setEdit({ baseline: title, value: title });
        }}>{title}</button>
        : title}
    </h1>
  );

  return (
    <h1 className="relative min-w-0 flex-1">
      <input ref={inputRef} aria-label="Board title" aria-invalid={Boolean(error)} aria-busy={saving}
        value={edit.value} readOnly={saving}
        className="block w-full min-w-0 rounded bg-transparent text-inherit ring-1 ring-inset ring-current [text-align:inherit] focus-visible:outline"
        onChange={event => {
          setEdit({ ...edit, value: event.target.value });
          if (error) setError('');
        }}
        onBlur={event => commit(event.currentTarget.value, false)}
        onKeyDown={event => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (sending.current) return;
          if (event.key === 'Escape') close(true);
          else commit(event.currentTarget.value, true);
        }} />
      {error && <span role="alert" className="absolute left-0 top-full z-float mt-1 w-max max-w-[75vw] rounded bg-ink px-2 py-1 text-ui-xs text-white">{error}</span>}
    </h1>
  );
}
