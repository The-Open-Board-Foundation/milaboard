import { useCallback, useLayoutEffect, useRef } from 'react';

// Auto-growing textarea used for editing note text. Pass `compact` for the
// smaller padding/rows used by cards nested inside a column.
export const AutoResizingTextarea = ({ value, onChange, onBlur, compact = false, autoGrow = true, centerSingleLine = false, onContentHeightChange = null }: any) => {
  const ref = useRef<any>(null);

  const resize = useCallback(() => {
    if (!ref.current || !autoGrow) return;
    ref.current.style.height = 'auto';
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  }, [autoGrow]);

  // Textarea height affects the card's geometry. Measure before the browser
  // paints so neither the default two-row height nor an old line count flashes.
  useLayoutEffect(() => {
    resize();
  }, [resize, value, centerSingleLine]);

  const handleChange = (event: any) => {
    onChange(event.target.value);
    if (!autoGrow) return;
    event.target.style.height = 'auto';
    event.target.style.height = `${event.target.scrollHeight}px`;
    onContentHeightChange?.(event.target.scrollHeight);
  };

  return (
    <textarea
      ref={ref}
      autoFocus
      rows={1}
      className={`w-full resize-none outline-none text-sm bg-transparent block select-text overflow-hidden ${autoGrow ? '' : 'h-full'} ${compact ? 'p-3 placeholder:opacity-60' : centerSingleLine ? 'px-6 py-0 placeholder:text-[var(--mila-card-placeholder)]' : 'p-4 placeholder:text-[var(--mila-card-placeholder)]'}`}
      style={compact
        ? { color: 'var(--mila-column-card-text)' }
        : {
            minHeight: centerSingleLine ? 0 : '100%',
            color: 'var(--mila-card-text)',
            ...(centerSingleLine ? { lineHeight: '20px' } : {})
          }}
      value={value}
      onChange={handleChange}
      onBlur={onBlur}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={compact ? (event) => event.stopPropagation() : undefined}
      placeholder="Start typing..."
    />
  );
};
