import { AlignCenter, AlignHorizontalDistributeCenter, Ellipsis, Link2, Trash2 } from 'lucide-react';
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

const DISTRIBUTIONS: typeof ALIGNMENTS = [
  { value: 'horizontal', label: 'Distribute horizontally' },
  { value: 'vertical', label: 'Distribute vertically' }
];

function LayoutMenu({ icon, label, options, onAlign }: {
  icon: typeof AlignCenter;
  label: string;
  options: typeof ALIGNMENTS;
  onAlign: (value: SelectionAlignment) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  usePopupPosition({ open, popupRef, anchorRef: triggerRef, gap: 6 });
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (open) focusFirstMenuControl(popupRef.current);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!popupRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [open]);

  return <>
    <button type="button" ref={triggerRef} className={buttonClass} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(open => !open)}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        setOpen(true);
      }}>
      <ToolbarLabel icon={icon} label={label} />
    </button>
    {open && createPortal(
      <ContextMenuSurface ref={popupRef} className="fixed z-menu-top w-52" aria-label={label}
        onKeyDown={event => handleContextMenuKeyDown(event, popupRef.current, {
          onClose: () => close(true), onTab: () => close(true)
        })}>
        {options.map(({ value, label }) => <ContextMenuRow key={value} onClick={() => {
          close(true);
          onAlign(value);
        }}>{label}</ContextMenuRow>)}
      </ContextMenuSurface>, document.body
    )}
  </>;
}

export default function SelectionToolbarActions({ scope, actorId, canReact, pending, onReact, canDistribute, onAlign, onConnect, onMore, onTrash, compactMore = false }: any) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return (
    <div className="mila-link-toolbar-controls" data-note-toolbar>
      {onReact && <ItemReactionControl mode="toolbar" actorId={actorId} scopeKey={scope} pending={pending}
        canReact={canReact} onToggleReaction={onReact} />}
      {onAlign && <LayoutMenu icon={AlignCenter} label="Alignment" options={ALIGNMENTS} onAlign={onAlign} />}
      {canDistribute && onAlign && <LayoutMenu icon={AlignHorizontalDistributeCenter} label="Distribute" options={DISTRIBUTIONS} onAlign={onAlign} />}
      {onConnect && <button type="button" className={buttonClass} onClick={onConnect}><ToolbarLabel icon={Link2} label="Connect" /></button>}
      {compactMore ? <button type="button" className="mila-sidebar-more-button" aria-label="More selection actions"
        title="More selection actions" aria-haspopup="menu"
        onClick={event => { if (dismissPopup?.() !== false) onMore(event); }}><SidebarMoreIcon /></button>
        : <button type="button" className={buttonClass} aria-haspopup="menu" onClick={onMore}><ToolbarLabel icon={Ellipsis} label="More" /></button>}
      {onTrash && <button type="button" className={buttonClass} onClick={onTrash}><ToolbarLabel icon={Trash2} label="Trash" /></button>}
    </div>
  );
}
