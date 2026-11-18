import { NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent';

function Swatches({ label, values, selected, onSelect, letter = false, variant = 'note', kind = 'text' }: any) {
  return <div className="grid grid-cols-6 gap-2 px-4 py-2" role="group" aria-label={label}>
    {Object.entries<any>(values).map(([name, color]) => {
      const value = color == null ? null : name;
      const active = selected === value || (value === null && selected == null);
      const table = variant === 'table';
      const letterColor = kind === 'text'
        ? (color || 'var(--mila-card-text, #323b4a)')
        : (name === 'darkgrey' ? '#fff' : '#323b4a');
      return <button key={name} type="button" data-note-toolbar aria-label={`${label} ${name}`} title={name}
        aria-pressed={active} className={`${table ? 'h-[calc(18px*var(--mila-ui-scale))] w-[calc(21px*var(--mila-ui-scale))] rounded-[calc(2px*var(--mila-ui-scale))]' : 'h-6 w-6 rounded-full'} border focus-visible:outline focus-visible:outline-2`}
        style={{ backgroundColor: table ? (kind === 'highlight' ? color : 'transparent') : (color || 'transparent'), borderColor: 'var(--mila-ctx-divider)', color: table ? letterColor : 'var(--mila-card-text, #323b4a)' }}
        onPointerDown={event => event.preventDefault()} onClick={() => onSelect?.(value)}>
        {letter && <span aria-hidden="true" className="text-[calc(11px*var(--mila-ui-scale))] font-semibold">A</span>}
      </button>;
    })}
  </div>;
}

export default function TextMarkPalette({ textColor, highlight, onTextColor, onHighlight, variant = 'note' }: any) {
  const table = variant === 'table';
  const highlightValues = table
    ? Object.fromEntries(Object.entries(NOTE_HIGHLIGHT_COLORS).filter(([name]) => name !== 'none'))
    : NOTE_HIGHLIGHT_COLORS;
  return <>
    <div className="px-4 py-2 text-xs font-semibold">{table ? 'Color' : 'Text color'}</div>
    <Swatches label="Text color" values={NOTE_TEXT_COLORS} selected={textColor} onSelect={onTextColor} letter={table} variant={variant} kind="text" />
    <div className="px-4 py-2 text-xs font-semibold">Highlight</div>
    <Swatches label="Highlight" values={highlightValues} selected={highlight} onSelect={onHighlight} letter={table} variant={variant} kind="highlight" />
  </>;
}
