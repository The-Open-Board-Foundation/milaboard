import { useCallback, useEffect, useLayoutEffect, useRef, type ElementType } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { Clipboard, ClipboardPaste, Copy, Scissors, Trash2 } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { ICON_SIZE } from '../../lib/uiScale';

type TableAction = (...args: unknown[]) => unknown;

/** The table presentation entry. The actions are functions found by name. */
interface TableMenuPresentation {
  type: string;
  canDeleteRow?: boolean;
  canDeleteColumn?: boolean;
  canInsertRow?: boolean;
  canInsertColumn?: boolean;
  selectedRows?: number;
  selectedColumns?: number;
  [action: string]: unknown;
}

interface TableCellContextMenuProps {
  x: number;
  y: number;
  sessionKey: object | null | undefined;
  presentation: TableMenuPresentation | null | undefined;
  onClose?: (options: { restoreFocus: boolean }) => void;
}

const ACTIONS: [string, string, ElementType, string?][] = [
  ['cutCells', 'Cut', Scissors, 'X'],
  ['copyCells', 'Copy', Copy, 'C'],
  ['pasteCells', 'Paste', Clipboard, 'V'],
  ['pasteValues', 'Paste values', ClipboardPaste]
];

export default function TableCellContextMenu({ x, y, sessionKey, presentation, onClose }: TableCellContextMenuProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const sessionRef = useRef<object | null>(null);
  usePopupPosition({ popupRef: surfaceRef, x, y });

  const closeMenu = useCallback(({ restoreFocus = false }: { restoreFocus?: boolean } = {}) => {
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
    const closeOutside = (event: Event) => {
      // Document pointer events always target a DOM node.
      if (!surfaceRef.current?.contains(event.target as Node | null)) closeMenu();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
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

  const actionOf = (name: string): TableAction | null => {
    const action = presentation[name];
    // Presentation entries hold their actions as functions.
    return typeof action === 'function' ? action as TableAction : null;
  };
  const run = async (name: string, ...args: unknown[]) => {
    const session = sessionRef.current;
    if (!session || !mountedRef.current) return;
    try {
      const result = await actionOf(name)?.(...args);
      if (!mountedRef.current || sessionRef.current !== session) return;
      if (result !== false) closeMenu({ restoreFocus: true });
    } catch {
      // Keep the menu open when the requested action fails.
    }
  };
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  const rowLabel = (presentation.selectedRows ?? 1) > 1 ? 'rows' : 'row';
  const columnLabel = (presentation.selectedColumns ?? 1) > 1 ? 'columns' : 'column';
  const row = (name: string, label: string, Icon: ElementType | null, unavailable = false, args: string[] = [], shortcut?: string) => (
    <ContextMenuRow key={`${name}-${args.join('-')}`} disabled={unavailable || actionOf(name) === null} onClick={() => run(name, ...args)}>
      {Icon && <Icon size={ICON_SIZE.md} />}{label}
      {shortcut && <kbd className="ml-auto text-ui-2xs opacity-60">{shortcut}</kbd>}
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
      {ACTIONS.map(([name, label, Icon, key]) => row(name, label, Icon, false, [], key && modifier + key))}
      <ContextMenuDivider />
      {row('insertRow', `Add ${rowLabel} above`, null, !presentation.canInsertRow, ['above'], 'Alt+↑')}
      {row('insertRow', `Add ${rowLabel} below`, null, !presentation.canInsertRow, ['below'], 'Alt+↓')}
      {row('insertColumn', `Add ${columnLabel} left`, null, !presentation.canInsertColumn, ['left'], 'Alt+←')}
      {row('insertColumn', `Add ${columnLabel} right`, null, !presentation.canInsertColumn, ['right'], 'Alt+→')}
      <ContextMenuDivider />
      {row('clearCells', rowLabel === 'row' && columnLabel === 'column' ? 'Clear cell' : 'Clear cells', Trash2, false, [], 'Delete')}
      {row('deleteRow', `Delete ${rowLabel}`, Trash2, !presentation.canDeleteRow)}
      {row('deleteColumn', `Delete ${columnLabel}`, Trash2, !presentation.canDeleteColumn)}
    </ContextMenuSurface>,
    document.body
  );
}
