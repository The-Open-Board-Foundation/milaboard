import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';
import { useDismissNoteToolbarPopup, useHasNoteToolbarPopup } from './noteToolbarPopups';

export default function NoteToolbarMore({ children, ownsEditorFocus }: { children: ReactNode; ownsEditorFocus?: (target: EventTarget | null) => boolean }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dismissPopup = useDismissNoteToolbarPopup();
  const hasOpenPopup = useHasNoteToolbarPopup();

  useEffect(() => {
    if (!expanded || !ownsEditorFocus) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229
          || !ownsEditorFocus(event.target) || hasOpenPopup?.()) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
    };
    document.addEventListener('keydown', onEscape, true);
    return () => document.removeEventListener('keydown', onEscape, true);
  }, [expanded, hasOpenPopup, ownsEditorFocus]);

  const toggle = () => {
    if (dismissPopup?.() === false) return;
    setExpanded(!expanded);
  };

  return <div data-note-toolbar className="w-full" onKeyDown={event => {
    if (!expanded || event.defaultPrevented || event.nativeEvent.isComposing || event.key !== 'Escape') return;
    if (dismissPopup?.() === false) return;
    event.preventDefault();
    event.stopPropagation();
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }}>
    <button ref={trigger} type="button" className="mila-editor-tool mila-editor-tool-labeled"
      aria-label="More note actions" aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      title="More note actions" onClick={toggle} onPointerDown={event => event.preventDefault()}>
      <Ellipsis size={ICON_SIZE.md} aria-hidden="true" /><span>More</span>
    </button>
    {expanded && <div id={id} role="group" aria-label="More note actions" className="mila-note-more-actions"
      onPointerDownCapture={event => {
        if (event.target instanceof Node && event.currentTarget.contains(event.target)
          && event.target instanceof Element && event.target.closest('button')) event.preventDefault();
      }}>
      {children}
    </div>}
  </div>;
}
