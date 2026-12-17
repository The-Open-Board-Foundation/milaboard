import { useEffect, useRef, useState } from 'react';
import { getNoteForegroundColor } from '../../shared/domain/itemColor';
import { MAX_LINE_LABEL_LENGTH } from '../../shared/domain/lineStyle';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { compileCanvasSearchQuery, findCanvasSearchRanges } from '../../frontend/features/search/canvasSearchQuery';

function highlightedLabel(text: any, query: any) {
  const ranges = findCanvasSearchRanges(text, compileCanvasSearchQuery(query, 'word', 'gi'));
  if (!ranges.length) return text;
  const parts: any[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    if (range.from > cursor) parts.push(text.slice(cursor, range.from));
    parts.push(<span className="mila-search-text-match" key={index}>{text.slice(range.from, range.to)}</span>);
    cursor = range.to;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

export default function LineLabel({ line, item, locked = false, x, y, editing, selected, readOnly, onEdit, onFinish, onChange, onDrag }: any) {
  const { searchContext } = useLinkLabelContext();
  const [draft, setDraft] = useState(line.label);
  const input = useRef<any>(null);
  const value = useRef(line.label);
  const done = useRef(false);
  const selectedAtPointerDown = useRef(false);
  useEffect(() => {
    if (!editing) return;
    done.current = false;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [editing, item.id]);
  useEffect(() => {
    if (!editing) return undefined;
    const finishBeforeOutsidePointer = (event: any) => {
      if (event.target instanceof Node && input.current?.contains(event.target)) return;
      input.current?.blur();
    };
    document.addEventListener('pointerdown', finishBeforeOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', finishBeforeOutsidePointer, true);
  }, [editing]);
  if (!editing && !line.labelVisible) return null;
  const finish = () => {
    if (done.current) return;
    done.current = true;
    const text = value.current;
    onChange?.(item.id, (current: any) => text.trim()
      ? { ...current, lineLabel: text, lineLabelEnabled: true }
      : { ...current, lineLabelEnabled: false });
    onFinish?.();
  };
  return <div className="mila-line-label" style={{ left: x, top: y, backgroundColor: line.color || 'var(--mila-line-default)', color: line.color ? (getNoteForegroundColor(line.color) || '#fff') : 'var(--mila-line-label-default-text)' }}
    onPointerDown={event => {
      selectedAtPointerDown.current = selected;
      if (editing || (selected && !readOnly)) event.stopPropagation();
      if (selected && !editing && !readOnly && !locked) onDrag?.(event, item);
    }}
    onClick={event => { if (selectedAtPointerDown.current && selected && !readOnly && !editing) { event.stopPropagation(); onEdit?.(true); } }}>
    {editing && !readOnly ? <textarea ref={input} aria-label="Line label" rows={1} maxLength={MAX_LINE_LABEL_LENGTH} placeholder="Label"
      value={draft} onChange={event => { value.current = event.target.value; setDraft(event.target.value); }}
      onBlur={finish} onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => { event.stopPropagation(); if (!event.nativeEvent.isComposing && (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey))) { event.preventDefault(); finish(); } }} />
      : <span>{highlightedLabel(line.label, searchContext?.labelId ? null : searchContext?.query)}</span>}
  </div>;
}
