import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** @param {{value?: string, defaultTitle: string, ariaLabel: string, className?: string, style?: any, maxLength?: number, addAnotherType?: string, itemId?: string, containerId?: string, multiline?: boolean, shiftEnterInsertsNewline?: boolean, onCommit: (value: string) => void, onFinish: () => void}} props */
export default function ItemTitleEditor({ value = '', defaultTitle, ariaLabel, className, style, maxLength, addAnotherType, itemId, containerId, multiline = false, shiftEnterInsertsNewline = false, onCommit, onFinish }) {
  const initialValue = value || defaultTitle;
  const [draft, setDraft] = useState(initialValue);
  const inputRef = useRef(null);
  const Input = multiline ? 'textarea' : 'input';
  const draftRef = useRef(initialValue);
  const dirtyRef = useRef(false);
  const finishedRef = useRef(false);

  useEffect(() => {
    const blurBeforeOutsidePointer = event => {
      const input = inputRef.current;
      if (!input || document.activeElement !== input) return;
      if (event.target instanceof Node && input.contains(event.target)) return;
      input.blur();
    };

    document.addEventListener('pointerdown', blurBeforeOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', blurBeforeOutsidePointer, true);
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!multiline || !(input instanceof HTMLTextAreaElement)) return;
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
  }, [draft, multiline]);

  const finish = nextValue => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (dirtyRef.current && nextValue.trim()) onCommit(nextValue);
    onFinish();
  };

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
      onBlur={() => finish(draftRef.current)}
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
