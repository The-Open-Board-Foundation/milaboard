import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { Clipboard, Copy, Scissors, Trash2 } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { ICON_SIZE } from '../../lib/uiScale';

const ACTIONS = [
  ['copyCells', 'Copy cells', Copy],
  ['cutCells', 'Cut cells', Scissors],
  ['pasteCells', 'Paste cells', Clipboard]
];

export default function TableCellContextMenu({ x, y, sessionKey, presentation, onClose }: any) {
  const surfaceRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const sessionRef = useRef(null);
  usePopupPosition({ popupRef: surfaceRef, x, y });

  const closeMenu = useCallback(({ restoreFocus = false }: any = {}) => {
    sessionRef.current = null;
    onClose?.({ restoreFocus });
  }, [onClose]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const session = sessionKey || {};
    sessionRef.current = session;
    return () => {
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [sessionKey]);

  useLayoutEffect(() => {
    focusFirstMenuControl(surfaceRef.current);
  }, [x, y]);

  useEffect(() => {
    const closeOutside = (event: any) => {
      if (!surfaceRef.current?.contains(event.target)) closeMenu();
    };
    const closeOnEscape = (event: any) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu({ restoreFocus: true });
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [closeMenu]);

  if (!presentation || presentation.type !== 'table') return null;

  const run = async (name: any, ...args: any[]) => {
    const session = sessionRef.current;
    if (!session || !mountedRef.current) return;
    try {
      const result = await presentation[name]?.(...args);
      if (!mountedRef.current || sessionRef.current !== session) return;
      if (result !== false) closeMenu({ restoreFocus: true });
    } catch {
      // Keep the menu open when the requested action fails.
    }
  };
  const row = (name: any, label: any, Icon: any, unavailable = false, args: any[] = []) => (
    <ContextMenuRow key={`${name}-${args.join('-')}`} disabled={unavailable || typeof presentation[name] !== 'function'} onClick={() => run(name, ...args)}>
      {Icon && <Icon size={ICON_SIZE.md} />}{label}
    </ContextMenuRow>
  );

  return createPortal(
    <ContextMenuSurface ref={surfaceRef} data-note-toolbar className="fixed z-menu w-60"
      aria-label="Table cell actions"
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => handleContextMenuKeyDown(event, surfaceRef.current, {
        onClose: closeMenu,
        onEscape: () => closeMenu({ restoreFocus: true }),
        onTab: () => closeMenu({ restoreFocus: true })
      })}>
      {ACTIONS.map(([name, label, Icon]) => row(name, label, Icon))}
      <ContextMenuDivider />
      {row('insertRow', 'Add row above', null, false, ['above'])}
      {row('insertRow', 'Add row below', null, false, ['below'])}
      {row('insertColumn', 'Add column left', null, false, ['left'])}
      {row('insertColumn', 'Add column right', null, false, ['right'])}
      <ContextMenuDivider />
      {row('clearCells', 'Clear cell(s)', Trash2)}
      {row('deleteRow', 'Delete row', Trash2, !presentation.canDeleteRow)}
      {row('deleteColumn', 'Delete column', Trash2, !presentation.canDeleteColumn)}
    </ContextMenuSurface>,
    document.body
  );
}
