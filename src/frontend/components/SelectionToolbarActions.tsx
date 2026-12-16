import { AlignCenter, Ellipsis, Link2, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SelectionAlignment } from '../features/boards/useWorkspaceSelectionActions';
import ItemReactionControl from '../features/items/ItemReactionControl';
import { usePopupPosition } from '../hooks/usePopupPosition';
import { ICON_SIZE } from '../lib/uiScale';
import { ContextMenuRow, ContextMenuSurface } from './ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from './contextMenuKeyboard';
import SidebarMoreIcon from './SidebarMoreIcon';
import { useDismissNoteToolbarPopup } from '../features/notes/noteToolbarPopups';

const ALIGNMENTS: { value: SelectionAlignment; label: string }[] = [
  { value: 'left', label: 'Align left edges' },
  { value: 'center', label: 'Center horizontally' },
  { value: 'right', label: 'Align right edges' },
  { value: 'top', label: 'Align top edges' },
  { value: 'middle', label: 'Center vertically' },
  { value: 'bottom', label: 'Align bottom edges' }
];

const buttonClass = 'mila-link-toolbar-control flex w-full flex-col items-center text-center focus-visible:outline focus-visible:outline-2 disabled:opacity-50';

function ToolbarLabel({ icon: Icon, label }: { icon: typeof AlignCenter; label: string }) {
  return <>
    <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center">
      <Icon aria-hidden="true" size={ICON_SIZE.lg} />
    </span>
    <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">{label}</span>
  </>;
}

export default function SelectionToolbarActions({ scope, actorId, canReact, pending, onReact, onAlign, onConnect, onMore, onTrash, compactMore = false }: any) {
  const dismissPopup = useDismissNoteToolbarPopup();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [alignmentOpen, setAlignmentOpen] = useState(false);
  usePopupPosition({ open: alignmentOpen, popupRef, anchorRef: triggerRef, gap: 6 });
  const closeAlignment = (restoreFocus = false) => {
    setAlignmentOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (alignmentOpen) focusFirstMenuControl(popupRef.current);
  }, [alignmentOpen]);
  useEffect(() => {
    if (!alignmentOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!popupRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setAlignmentOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [alignmentOpen]);

  return (
    <div className="mila-link-toolbar-controls" data-note-toolbar>
      {onReact && <ItemReactionControl mode="toolbar" actorId={actorId} scopeKey={scope} pending={pending}
        canReact={canReact} onToggleReaction={onReact} />}
      {onAlign && <button type="button" ref={triggerRef} className={buttonClass} aria-haspopup="menu" aria-expanded={alignmentOpen}
        onClick={() => setAlignmentOpen(open => !open)}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          setAlignmentOpen(true);
        }}>
        <ToolbarLabel icon={AlignCenter} label="Alignment" />
      </button>}
      {onConnect && <button type="button" className={buttonClass} onClick={onConnect}><ToolbarLabel icon={Link2} label="Connect" /></button>}
      {compactMore ? <button type="button" className="mila-sidebar-more-button" aria-label="More selection actions"
        title="More selection actions" aria-haspopup="menu"
        onClick={event => { if (dismissPopup?.() !== false) onMore(event); }}><SidebarMoreIcon /></button>
        : <button type="button" className={buttonClass} aria-haspopup="menu" onClick={onMore}><ToolbarLabel icon={Ellipsis} label="More" /></button>}
      {onTrash && <button type="button" className={buttonClass} onClick={onTrash}><ToolbarLabel icon={Trash2} label="Trash" /></button>}
      {alignmentOpen && onAlign && createPortal(
        <ContextMenuSurface ref={popupRef} className="fixed z-menu-top w-52" aria-label="Align selected cards"
          onKeyDown={event => handleContextMenuKeyDown(event, popupRef.current, {
            onClose: () => closeAlignment(true), onTab: () => closeAlignment(true)
          })}>
          {ALIGNMENTS.map(({ value, label }) => <ContextMenuRow key={value} onClick={() => {
            closeAlignment(true);
            onAlign(value);
          }}>{label}</ContextMenuRow>)}
        </ContextMenuSurface>, document.body
      )}
    </div>
  );
}
