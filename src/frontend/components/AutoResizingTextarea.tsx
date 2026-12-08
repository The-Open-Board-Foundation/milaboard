import { Textarea } from '@the-open-board-foundation/milaboard-design/react';

// Auto-growing textarea used for editing note text. Pass `compact` for the
// smaller padding/rows used by cards nested inside a column.
export const AutoResizingTextarea = ({ value, onChange, onBlur, compact = false, autoGrow = true, centerSingleLine = false, onContentHeightChange = null }: any) => (
  <Textarea
    autoResize={autoGrow}
    onContentHeightChange={onContentHeightChange || undefined}
    autoFocus
    rows={1}
    className={`w-full resize-none border-0 outline-none text-sm bg-transparent block select-text overflow-hidden focus:border-0 focus:shadow-none ${autoGrow ? '' : 'h-full'} ${compact ? 'p-3 placeholder:opacity-60' : centerSingleLine ? 'px-6 py-0 placeholder:text-[var(--mila-card-placeholder)]' : 'p-4 placeholder:text-[var(--mila-card-placeholder)]'}`}
    style={compact
      ? { color: 'var(--mila-column-card-text)' }
      : {
          minHeight: centerSingleLine ? 0 : '100%',
          color: 'var(--mila-card-text)',
          ...(centerSingleLine ? { lineHeight: '20px' } : {})
        }}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    onBlur={onBlur}
    onPointerDown={(event) => event.stopPropagation()}
    onDoubleClick={compact ? (event) => event.stopPropagation() : undefined}
    placeholder="Start typing..."
  />
);
