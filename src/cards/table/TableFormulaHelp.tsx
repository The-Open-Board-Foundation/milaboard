import { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';

const FUNCTIONS = [
  { name: 'SUM', args: 'number, …', help: 'Add numbers.', example: 'SUM(A1:A4)' },
  { name: 'IF', args: 'test, ifTrue, ifFalse', help: 'Return a value based on a test.', example: 'IF(A1>0, "Yes", "No")' },
  { name: 'MIN', args: 'number, …', help: 'Find the smallest number.', example: 'MIN(A1:A4)' },
  { name: 'MAX', args: 'number, …', help: 'Find the largest number.', example: 'MAX(A1:A4)' },
  { name: 'COUNT', args: 'value, …', help: 'Count cells that contain numbers.', example: 'COUNT(A1:A4)' },
  { name: 'AVERAGE', args: 'number, …', help: 'Calculate the mean.', example: 'AVERAGE(A1:A4)' }
];

export default function TableFormulaHelp({ anchorRef, draft, onInsert }: {
  anchorRef: RefObject<HTMLDivElement | null>;
  draft: string;
  onInsert: (start: number, end: number, text: string) => void;
}) {
  const opening = /^=\s*([A-Z]+)\(/i.exec(draft);
  const current = FUNCTIONS.find(entry => entry.name === opening?.[1].toUpperCase());
  const partial = /(?:^=|[,(+*/^-])\s*([A-Z]*)$/i.exec(draft);
  const prefix = partial?.[1].toUpperCase() ?? '';
  const suggestions = partial ? FUNCTIONS.filter(entry => entry.name.startsWith(prefix)) : [];
  const popupRef = useRef<HTMLDivElement>(null);
  usePopupPosition({ popupRef, anchorRef, placement: 'bottom-start', gap: 4 });
  useEffect(() => {
    const anchor = anchorRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' || !event.altKey || event.isComposing) return;
      const button = popupRef.current?.querySelector('button');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      button.focus();
    };
    anchor?.addEventListener('keydown', onKeyDown, true);
    return () => anchor?.removeEventListener('keydown', onKeyDown, true);
  }, [anchorRef]);
  return createPortal(
    <div ref={popupRef} className="table-formula-help" aria-label="Formula help" data-note-toolbar
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <div role="status">
        {current ? <><strong>{current.name}({current.args})</strong><br />{current.help} Example <code>={current.example}</code></>
          : <>Use <code>A1</code> for a cell or <code>A1:A4</code> for a range.{suggestions.length > 0 && <> Press Alt+↓ to select a function.</>}</>}
      </div>
      {suggestions.map(({ name, args, help }) => (
        <button key={name} type="button" onPointerDown={event => event.preventDefault()}
          onClick={() => onInsert(draft.length - prefix.length, draft.length, `${name}(`)}>
          <strong>{name}({args})</strong><span>{help}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}
