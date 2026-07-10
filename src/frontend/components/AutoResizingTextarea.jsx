import { useEffect, useRef } from 'react';

// Auto-growing textarea used for editing note text. Pass `compact` for the
// smaller padding/rows used by cards nested inside a column.
export const AutoResizingTextarea = ({ value, onChange, onBlur, compact = false }) => {
  const ref = useRef(null);

  const resize = () => {
    if (!ref.current) return;
    ref.current.style.height = 'auto';
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  };

  useEffect(() => {
    resize();
  }, [value]);

  return (
    <textarea
      ref={ref}
      autoFocus
      rows={compact ? 1 : undefined}
      className={`w-full resize-none outline-none text-sm overflow-hidden bg-transparent block select-text ${compact ? 'p-3 placeholder:opacity-60' : 'p-4 placeholder:text-[var(--mila-card-placeholder)]'}`}
      style={compact ? { color: 'var(--mila-column-card-text)' } : { minHeight: '100%', color: 'var(--mila-card-text)' }}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={compact ? (event) => event.stopPropagation() : undefined}
      placeholder="Start typing..."
    />
  );
};
