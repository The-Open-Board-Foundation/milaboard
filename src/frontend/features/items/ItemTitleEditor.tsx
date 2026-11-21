import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';


export default function ItemTitleEditor({ value = '', defaultTitle, ariaLabel, className, style, maxLength, addAnotherType, itemId, containerId, multiline = false, autoGrowBox = false, shiftEnterInsertsNewline = false, preserveOnRenameBlur = false, onCommit, onFinish }: {value?: string, defaultTitle: string, ariaLabel: string, className?: string, style?: any, maxLength?: number, addAnotherType?: string, itemId?: string, containerId?: string, multiline?: boolean, autoGrowBox?: boolean, shiftEnterInsertsNewline?: boolean, preserveOnRenameBlur?: boolean, onCommit: (value: string) => void, onFinish: () => void}) {
  const initialValue = value || defaultTitle;
  const [draft, setDraft] = useState(initialValue);
  const inputRef = useRef(null);
  const Input = multiline ? 'textarea' : 'input';
  const draftRef = useRef(initialValue);
  const dirtyRef = useRef(false);
  const finishedRef = useRef(false);
  const preserveOnRenameBlurRef = useRef(false);
  const preservedAfterRenameRef = useRef(false);
  const finishRef = useRef<any>(null);

  useEffect(() => {
    const blurBeforeOutsidePointer = (event: any) => {
      const input: any = inputRef.current;
      if (!input) return;
      if (event.target instanceof Node && input.contains(event.target)) return;
      const isRenamePointer = preserveOnRenameBlur && event.target instanceof Element
        && Boolean(event.target.closest('[data-link-rename]'));
      if (isRenamePointer) {
        preservedAfterRenameRef.current = true;
        if (document.activeElement !== input) return;
        preserveOnRenameBlurRef.current = true;
        input.blur();
        return;
      }
      if (preservedAfterRenameRef.current) {
        preservedAfterRenameRef.current = false;
        finishRef.current?.(draftRef.current);
      } else if (document.activeElement === input) input.blur();
    };

    document.addEventListener('pointerdown', blurBeforeOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', blurBeforeOutsidePointer, true);
  }, [preserveOnRenameBlur]);

  useLayoutEffect(() => {
    const input: any = inputRef.current;
    if (!multiline || autoGrowBox || !(input instanceof HTMLTextAreaElement)) return;
    const resize = () => {
      input.style.height = 'auto';
      const computed = getComputedStyle(input);
      const verticalBorders = Number.parseFloat(computed.borderTopWidth) + Number.parseFloat(computed.borderBottomWidth);
      const verticalPadding = Number.parseFloat(computed.paddingTop) + Number.parseFloat(computed.paddingBottom);
      const height = input.scrollHeight + (computed.boxSizing === 'border-box' ? verticalBorders : -verticalPadding);
      input.style.height = `${Math.max(0, height)}px`;
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return undefined;
    let observedWidth = input.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = input.getBoundingClientRect().width;
      if (nextWidth === observedWidth) return;
      observedWidth = nextWidth;
      resize();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [autoGrowBox, draft, multiline]);

  const finish = useCallback((nextValue: any) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (dirtyRef.current && nextValue.trim()) onCommit(nextValue);
    onFinish();
  }, [onCommit, onFinish]);
  useLayoutEffect(() => { finishRef.current = finish; }, [finish]);

  if (autoGrowBox) {
    return (
      <span
        className={`relative inline-block max-w-full rounded-ui-xs ${className || ''}`}
        style={{
          backgroundColor: 'var(--mila-surface-raised)',
          ...style,
          padding: 0
        }}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
      >
        <span
          aria-hidden="true"
          className="invisible block whitespace-pre-wrap"
          style={{
            wordBreak: 'break-word',
            minWidth: '1ch',
            padding: 'calc(3px / var(--mila-interface-scale, 1)) calc(3px / var(--mila-interface-scale, 1)) calc(2px / var(--mila-interface-scale, 1))'
          }}
        >
          {`${draft || ' '}\u200b`}
        </span>
        <textarea
          ref={inputRef}
          autoFocus
          rows={1}
          className="absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent text-inherit outline-none"
          style={{
            textAlign: 'inherit',
            font: 'inherit',
            letterSpacing: 'inherit',
            lineHeight: 'inherit',
            color: 'inherit',
            wordBreak: 'break-word',
            padding: 'calc(3px / var(--mila-interface-scale, 1)) calc(3px / var(--mila-interface-scale, 1)) calc(2px / var(--mila-interface-scale, 1))'
          }}
          value={draft}
          aria-label={ariaLabel}
          data-add-another-item-type={addAnotherType}
          data-add-another-item-id={itemId}
          data-add-another-item-container-id={containerId}
          maxLength={maxLength}
          onFocus={event => event.currentTarget.select()}
          onChange={event => {
            const nextValue = event.currentTarget.value;
            draftRef.current = nextValue;
            dirtyRef.current = true;
            setDraft(nextValue);
          }}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          onBlur={() => {
            if (preserveOnRenameBlurRef.current) {
              preserveOnRenameBlurRef.current = false;
              return;
            }
            finish(draftRef.current);
          }}
          onKeyDown={event => {
            event.stopPropagation();
            if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
            if (shiftEnterInsertsNewline && multiline && event.key === 'Enter' && event.shiftKey) return;
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault();
              finish(event.currentTarget.value);
            }
          }}
        />
      </span>
    );
  }

  return (
    <Input
      ref={inputRef}
      autoFocus
      {...(multiline ? { rows: 1 } : {})}
      className={className}
      style={multiline ? { ...style, resize: 'none', overflow: 'hidden' } : style}
      value={draft}
      aria-label={ariaLabel}
      data-add-another-item-type={addAnotherType}
      data-add-another-item-id={itemId}
      data-add-another-item-container-id={containerId}
      maxLength={maxLength}
      onFocus={event => event.currentTarget.select()}
      onChange={event => {
        const nextValue = event.currentTarget.value;
        draftRef.current = nextValue;
        dirtyRef.current = true;
        setDraft(nextValue);
      }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onBlur={() => {
        if (preserveOnRenameBlurRef.current) {
          preserveOnRenameBlurRef.current = false;
          return;
        }
        finish(draftRef.current);
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
        if (shiftEnterInsertsNewline && multiline && event.key === 'Enter' && event.shiftKey) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          finish(event.currentTarget.value);
        }
      }}
    />
  );
}
