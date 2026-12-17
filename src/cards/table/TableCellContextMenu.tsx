import { useCallback, useEffect, useLayoutEffect, useRef, type ElementType } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import { Clipboard, ClipboardPaste, Copy, Scissors, Trash2 } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../frontend/components/ContextMenuPrimitives';
import { Kbd } from '../../frontend/components/ContextMenuActionRows';
import { focusContextMenu, handleContextMenuKeyDown } from '../../frontend/components/contextMenuKeyboard';
import { ICON_SIZE } from '../../frontend/lib/uiScale';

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
  pointerOpened: boolean;
  presentation: TableMenuPresentation | null | undefined;
  onClose?: (options: { restoreFocus: boolean }) => void;
}

const ACTIONS: [string, string, ElementType][] = [
  ['cutCells', 'Cut', Scissors],
  ['copyCells', 'Copy', Copy],
  ['pasteCells', 'Paste', Clipboard],
  ['pasteValues', 'Paste Values', ClipboardPaste]
];

export default function TableCellContextMenu({ x, y, sessionKey, pointerOpened, presentation, onClose }: TableCellContextMenuProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const sessionRef = useRef<object | null>(null);
  usePopupPosition({ popupRef: surfaceRef, x, y, placement: 'point' });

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
    focusContextMenu(surfaceRef.current, pointerOpened);
  }, [pointerOpened, sessionKey]);

  useEffect(() => {
    const closeOutside = (event: Event) => {
      // Document pointer events always target a DOM node.
      if (!surfaceRef.current?.contains(event.target as Node | null)) closeMenu();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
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
      if (result !== false) closeMenu({ restoreFocus: name !== 'focusGridResize' });
    } catch {
      // Keep the menu open when the requested action fails.
    }
  };
  const altKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌥' : 'Alt';
  const rowLabel = (presentation.selectedRows ?? 1) > 1 ? 'Rows' : 'Row';
  const columnLabel = (presentation.selectedColumns ?? 1) > 1 ? 'Columns' : 'Column';
  const row = (name: string, label: string, Icon: ElementType | null, unavailable = false, args: string[] = [], shortcut?: string) => (
    <ContextMenuRow key={`${name}-${args.join('-')}`} disabled={unavailable || actionOf(name) === null} onClick={() => run(name, ...args)}>
      {Icon && <Icon size={ICON_SIZE.md} />}{label}
      {shortcut && <span className="ml-auto flex gap-1"><Kbd>{altKey}</Kbd><Kbd>{shortcut}</Kbd></span>}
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
      <ContextMenuDivider margin={6} />
      {row('insertRow', `Add ${rowLabel} Above`, null, !presentation.canInsertRow, ['above'], '↑')}
      {row('insertRow', `Add ${rowLabel} Below`, null, !presentation.canInsertRow, ['below'], '↓')}
      <ContextMenuDivider margin={6} />
      {row('insertColumn', `Add ${columnLabel} Left`, null, !presentation.canInsertColumn, ['left'], '←')}
      {row('insertColumn', `Add ${columnLabel} Right`, null, !presentation.canInsertColumn, ['right'], '→')}
      <ContextMenuDivider margin={6} />
      {row('clearCells', rowLabel === 'Row' && columnLabel === 'Column' ? 'Clear Cell' : 'Clear Cells', Trash2)}
      {row('deleteRow', `Delete ${rowLabel}`, Trash2, !presentation.canDeleteRow)}
      {row('deleteColumn', `Delete ${columnLabel}`, Trash2, !presentation.canDeleteColumn)}
      {actionOf('selectRow') && <>
        <ContextMenuDivider margin={6} />
        {row('selectRow', 'Select Row', null)}
        {row('selectColumn', 'Select Column', null)}
        {actionOf('narrowColumn') && row('narrowColumn', 'Narrow Column', null)}
        {actionOf('widenColumn') && row('widenColumn', 'Widen Column', null)}
        {actionOf('focusGridResize') && row('focusGridResize', 'Resize Table with Arrow Keys', null)}
      </>}
    </ContextMenuSurface>,
    document.body
  );
}
