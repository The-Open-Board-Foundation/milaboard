import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CircleHelp, Keyboard } from 'lucide-react';
import { TopBarButton } from '@the-open-board-foundation/milaboard-design/react';
import { usePopupPosition } from '../hooks/usePopupPosition';
import { ICON_SIZE } from '../lib/uiScale';
import { ContextMenuRow, ContextMenuSurface } from './ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from './contextMenuKeyboard';
import { onDemandDialog } from './onDemandDialog';

const WorkspaceGuide = onDemandDialog(() => import('./WorkspaceGuide'), 'Workspace guide', props => props.onClose());

export default function TopBarHelp({ onOpenKeyboardShortcuts }: { onOpenKeyboardShortcuts: () => void }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  usePopupPosition({ open: menuOpen, anchorRef: triggerRef, popupRef: menuRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    if (menuOpen) focusFirstMenuControl(menuRef.current);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, [menuOpen]);

  const closeMenu = () => {
    setMenuOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  return <>
    <TopBarButton ref={triggerRef} type="button" aria-label="Help" title="Help"
      aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
      className="flex h-[44px] w-[40px] items-center justify-center rounded text-topbar-icon hover:bg-white/10 aria-expanded:bg-white/10"
      onClick={() => setMenuOpen(open => !open)}
      onKeyDown={event => {
        if (event.key === 'Escape' && guideOpen) {
          event.preventDefault();
          event.stopPropagation();
          setGuideOpen(false);
        } else if (event.key === 'ArrowDown' && !menuOpen) {
          event.preventDefault();
          setMenuOpen(true);
        }
      }}>
      <CircleHelp size={24} strokeWidth={1.8} />
    </TopBarButton>
    {menuOpen && createPortal(
      <ContextMenuSurface ref={menuRef} id={menuId} aria-label="Help" className="fixed z-menu w-56"
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== triggerRef.current) setMenuOpen(false);
        }}
        onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, { onClose: closeMenu, onEscape: closeMenu, onTab: closeMenu })}>
        <ContextMenuRow onClick={() => { closeMenu(); onOpenKeyboardShortcuts(); }}>
          <Keyboard size={ICON_SIZE.md} /> Keyboard shortcuts <kbd className="ml-auto">/</kbd>
        </ContextMenuRow>
        <ContextMenuRow onClick={() => { closeMenu(); setGuideOpen(true); }}>
          <BookOpen size={ICON_SIZE.md} /> Workspace guide
        </ContextMenuRow>
      </ContextMenuSurface>, document.body)}
    {guideOpen && <WorkspaceGuide onClose={() => setGuideOpen(false)} />}
  </>;
}
