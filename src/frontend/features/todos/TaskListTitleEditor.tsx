import { forwardRef, useCallback, useLayoutEffect, useRef, type FocusEvent } from 'react';

type TaskListTitleEditorProps = {value?: string, ownerId?: string, onChange?: (value: string) => void, onEnter?: () => void, onFocus?: () => void, onBlur?: (event: FocusEvent<HTMLTextAreaElement>) => void, readOnly?: boolean};

const TaskListTitleEditor: import('react').ForwardRefExoticComponent<TaskListTitleEditorProps & import('react').RefAttributes<HTMLTextAreaElement>> = forwardRef(function TaskListTitleEditor(props, forwardedRef) {
  const { value, ownerId, onChange, onEnter, onFocus, onBlur, readOnly = false } = props;
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const setRef = useCallback((node: HTMLTextAreaElement | null) => {
    localRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }, [forwardedRef]);

  useLayoutEffect(() => {
    const input = localRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [value]);

  useLayoutEffect(() => {
    const input = localRef.current;
    if (!input || typeof ResizeObserver === 'undefined') return undefined;
    let previousWidth = input.clientWidth;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry?.contentRect?.width ?? input.clientWidth;
      if (Math.abs(nextWidth - previousWidth) < 0.5) return;
      previousWidth = nextWidth;
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea ref={setRef} data-note-toolbar data-todo-owner-id={ownerId} aria-label="Task list title" rows={1} readOnly={readOnly}
      className="block min-h-[46px] w-full resize-none overflow-hidden bg-transparent px-6 pb-2 pt-[18px] text-ui-lg font-semibold leading-5 outline-none select-text"
      style={{ color: 'var(--mila-card-text)' }} value={value || ''} placeholder="List title"
      onChange={event => { if (!readOnly) onChange?.(event.target.value); }}
      onFocus={onFocus} onBlur={onBlur}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
        if (event.key === 'Enter' && !event.shiftKey && !readOnly && !composing) {
          event.preventDefault();
          onEnter?.();
        }
      }} />
  );
});

export default TaskListTitleEditor;
