import { forwardRef, useCallback, useLayoutEffect, useRef, type FocusEvent } from 'react';

import SearchHighlightText from '../../frontend/features/search/SearchHighlightText';

const titleLayout = 'w-full px-6 pb-2 pt-[18px] text-ui-lg font-semibold leading-5';

type TaskListTitleEditorProps = {value?: string, searchQuery?: string | null, ownerId?: string, onChange?: (value: string) => void, onEnter?: (atEnd: boolean) => void, onFocus?: () => void, onBlur?: (event: FocusEvent<HTMLTextAreaElement>) => void, readOnly?: boolean};

const TaskListTitleEditor: import('react').ForwardRefExoticComponent<TaskListTitleEditorProps & import('react').RefAttributes<HTMLTextAreaElement>> = forwardRef(function TaskListTitleEditor(props, forwardedRef) {
  const { value, searchQuery, ownerId, onChange, onEnter, onFocus, onBlur, readOnly = false } = props;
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

  const showHighlights = Boolean(searchQuery && value?.trim());
  return (
    <div className="relative text-[color:var(--mila-card-text)]">
      <textarea ref={setRef} data-note-toolbar data-todo-owner-id={ownerId} aria-label="Task list title" rows={1} readOnly={readOnly}
        className={`peer block min-h-[46px] resize-none overflow-hidden bg-transparent outline-none select-text ${titleLayout} ${showHighlights ? 'text-transparent focus:text-inherit' : 'text-inherit'}`} value={value || ''} placeholder="List title"
        onChange={event => { if (!readOnly) onChange?.(event.target.value); }}
        onFocus={onFocus} onBlur={onBlur}
        onPointerDown={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation();
          const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
          if (readOnly || composing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            onEnter?.(selectionStart === value.length && selectionEnd === value.length);
          }
        }} />
      {showHighlights && <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words peer-focus:invisible ${titleLayout}`}>
        <SearchHighlightText value={value} query={searchQuery} mode="word" />
      </div>}
    </div>
  );
});

export default TaskListTitleEditor;
