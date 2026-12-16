import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import SidebarMoreIcon from '../../components/SidebarMoreIcon';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { NoteToolbarPopupScope } from './NoteToolbarPopupScope';
import { useHasNoteToolbarPopup, useNoteToolbarPopup } from './noteToolbarPopups';
import './noteFormattingToolbar.css';

type MorePanelProps = {
  actions?: ReactNode;
  children?: ReactNode;
  id: string;
  label: string;
  zIndex?: number;
  compact?: boolean;
  focusOnOpen: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  anchor: RefObject<HTMLDivElement | null>;
  close: (restoreFocus?: boolean) => void;
};

function MorePanel({ actions, children, id, label, zIndex, compact, focusOnOpen, trigger, anchor, close }: MorePanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const insideEvents = useRef(new WeakSet<Event>());
  const hasChildPopup = useHasNoteToolbarPopup();
  usePopupPosition({ popupRef: panel, anchorRef: anchor, placement: 'right-center', gap: 8 });

  useLayoutEffect(() => {
    if (focusOnOpen) focusFirstMenuControl(panel.current);
  }, [focusOnOpen]);

  useEffect(() => {
    const pending = new Set<number>();
    const onOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || panel.current?.contains(event.target) || trigger.current?.contains(event.target)) return;
      // Child controls can render in their own portals. Their pointer event still
      // passes through the React capture handler on this panel.
      const timer = window.setTimeout(() => {
        pending.delete(timer);
        if (!insideEvents.current.has(event)) close();
      }, 0);
      pending.add(timer);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || hasChildPopup?.()) return;
      event.preventDefault();
      event.stopPropagation();
      close(panel.current?.contains(document.activeElement));
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      pending.forEach(timer => window.clearTimeout(timer));
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [close, hasChildPopup, trigger]);

  return createPortal(
    <ContextMenuSurface ref={panel} id={id} role="group" aria-label={label}
      data-note-toolbar data-note-toolbar-menu data-compact={compact || undefined}
      className="mila-note-more-panel fixed" style={{ zIndex }}
      onPointerDownCapture={event => {
        insideEvents.current.add(event.nativeEvent);
        if (event.target instanceof Element && event.currentTarget.contains(event.target) && event.target.closest('button')) {
          event.preventDefault();
        }
      }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        if (event.target instanceof Element && event.target.closest('[data-note-card-actions], button[aria-label="Card actions"]')) close();
      }}
      onKeyDown={event => {
        if (event.defaultPrevented || hasChildPopup?.() || !event.currentTarget.contains(event.target as Node)
            || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Tab') {
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'))
            .filter(control => control.getClientRects().length > 0 && control.getAttribute('aria-disabled') !== 'true');
          const index = controls.indexOf(document.activeElement as HTMLElement);
          const next = index + (event.key === 'ArrowLeft' || event.shiftKey ? -1 : 1);
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Tab' && !controls[next]) close(true);
          else controls[(next + controls.length) % controls.length]?.focus();
          return;
        }
        handleContextMenuKeyDown(event, panel.current, { onEscape: () => close(true) });
      }}>
      {actions && <div className="mila-note-more-grid" role="group" aria-label="Additional formatting">{actions}</div>}
      {children && <div className="mila-note-more-extra" role="group" aria-label="Card actions">{children}</div>}
    </ContextMenuSurface>, document.body);
}

export default function NoteToolbarMore({ actions, children, portalZIndex, compact, label = 'More note actions' }: {
  actions?: ReactNode;
  children?: ReactNode;
  portalZIndex?: number;
  label?: string;
  compact?: boolean;
}) {
  const [opening, setOpening] = useState<'pointer' | 'keyboard' | null>(null);
  const expanded = opening !== null;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();

  const close = useCallback((restoreFocus = false) => {
    setOpening(null);
    releasePopup();
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }, [releasePopup]);

  return <div ref={anchor} data-note-toolbar className="mila-note-more-trigger-row">
    <button ref={trigger} type="button" className="mila-toolbar-tool mila-note-more-trigger flex items-center justify-center" data-note-more-trigger
      aria-label={label} aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      title={label} onClick={event => {
        if (expanded) close(true);
        else if (claimPopup(close)) setOpening(event.detail === 0 ? 'keyboard' : 'pointer');
      }} onPointerDown={event => event.preventDefault()}>
      <SidebarMoreIcon />
    </button>
    {expanded && <NoteToolbarPopupScope>
      <MorePanel actions={actions} id={id} label={label} trigger={trigger} anchor={anchor} close={close} zIndex={portalZIndex} compact={compact} focusOnOpen={opening === 'keyboard'}>{children}</MorePanel>
    </NoteToolbarPopupScope>}
  </div>;
}
