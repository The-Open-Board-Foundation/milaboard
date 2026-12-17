import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd, AlignVerticalJustifyStart, FunctionSquare,
  PaintBucket, SlidersHorizontal, SquarePlus, TableColumnsSplit, Type, type LucideIcon
} from 'lucide-react';
import { TABLE_CELL_TYPES } from '../../shared/domain/tableContent';
import { ITEM_ACCENT_PRESETS } from '../../shared/domain/itemColor';
import { getTableCellFormat, isTableNumericCellType } from '../../shared/domain/tableCellFormat';
import ContextMenuSurface from '../../frontend/components/ContextMenuSurface';
import { ContextMenuDivider, ContextMenuRow } from '../../frontend/components/ContextMenuPrimitives';
import { Kbd } from '../../frontend/components/ContextMenuActionRows';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../frontend/components/contextMenuKeyboard';
import TableNumberFormatControls from './TableNumberFormatControls';
import TableDateFormatControls from './TableDateFormatControls';
import TextMarkPalette from '../../frontend/features/notes/TextMarkPalette';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardSidebarSlots, SidebarPresentation } from '../../frontend/tools/cardConfiguration';
import type { TableCellFormat } from './tableTypes';

const CELL_TYPE_LABELS: Record<string, string> = Object.freeze({
  auto: 'Auto', number: 'Number', currency: 'Currency', percentage: 'Percentage',
  text: 'Text', datetime: 'Date & Time', checkbox: 'Checkbox'
});

interface TableToolPopoverProps {
  name: string;
  open: boolean;
  anchorRef: RefObject<HTMLButtonElement | null>;
  onClose?: (restoreFocus?: boolean) => void;
  children: ReactNode;
}

function TableToolPopover({ name, open, anchorRef, onClose, children }: TableToolPopoverProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  usePopupPosition({ open, popupRef: surfaceRef, anchorRef });
  useLayoutEffect(() => {
    if (open && !surfaceRef.current?.contains(document.activeElement)) focusFirstMenuControl(surfaceRef.current);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && (surfaceRef.current?.contains(event.target) || anchorRef.current?.contains(event.target))) return;
      onClose?.();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose?.(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchorRef, onClose, open]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <ContextMenuSurface ref={surfaceRef} data-note-toolbar className="fixed z-menu w-60 max-w-[var(--mila-popup-max-width)] overflow-y-auto"
      style={{ maxHeight: 'var(--mila-popup-max-height)' }}
      aria-label={`${name} options`}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => handleContextMenuKeyDown(event, surfaceRef.current, { onClose: () => onClose?.() })}>
      {children}
    </ContextMenuSurface>,
    document.body
  );
}

type TableActionName = 'setCellTextColor' | 'setCellHighlight' | 'setCellType' | 'setCellNumberFormat'
  | 'setCellDateFormat' | 'setCellBackground' | 'editFormula' | 'setCellAlignment' | 'insertColumn' | 'insertRow'
  | 'clearCells' | 'deleteRow' | 'deleteColumn';
type TableMenuName = 'text-style' | 'cell-type' | 'color' | 'alignment' | 'structure';
type TableToolName = TableActionName | TableMenuName;
type TableActions = { [name in TableActionName]?: (...args: unknown[]) => unknown };

interface TablePresentation extends SidebarPresentation, TableActions {
  key?: string;
  itemId?: string;
  selectionSignature?: string;
  selectedRows?: number;
  selectedColumns?: number;
  canDeleteRow?: boolean;
  canDeleteColumn?: boolean;
  canInsertRow?: boolean;
  canInsertColumn?: boolean;
  cellType?: string;
  cellTextColor?: string | null;
  cellHighlight?: string | null;
  cellFormat?: TableCellFormat;
  tableLocale?: string;
  numericFormatEnabled?: boolean;
  numberFormatMixed?: boolean;
  mixedNumberFormatFields?: string[];
  currencyFormatEnabled?: boolean;
  mixedDateFormatFields?: string[];
  dateFormatEnabled?: boolean;
  canSetDateFormatNone?: boolean;
  canSetTimeFormatNone?: boolean;
  backgroundColor?: string | null;
  textAlign?: string;
  verticalAlign?: string;
  focusSelection?: () => void;
}

const MENU_NAMES = new Set<TableToolName>(['text-style', 'cell-type', 'color', 'alignment', 'structure']);
const isMenuName = (name: TableToolName): name is TableMenuName => MENU_NAMES.has(name);

/** Actions that leave their menu open after they apply. */
const KEEP_MENU_OPEN_ACTIONS = new Set<TableActionName>(['setCellNumberFormat', 'setCellDateFormat', 'setCellType', 'setCellTextColor', 'setCellHighlight']);

const getPresentationIdentity = (presentation: TablePresentation | undefined) => {
  const scope = presentation?.key || `${presentation?.itemId || ''}:${presentation?.containerId || ''}`;
  return `${scope}:${presentation?.selectionSignature || ''}`;
};

/** Returns the format control to focus when a type change shows new format controls. */
const typeChangeFocusSelector = (name: TableActionName, args: unknown[], previousType: string | undefined) => {
  if (name !== 'setCellType') return null;
  const selectedType = args[0];
  if (isTableNumericCellType(selectedType) && !isTableNumericCellType(previousType)) return '[data-table-number-format-decimals]';
  if (selectedType === 'datetime' && previousType !== 'datetime') return '[data-table-format-control="date-format"]';
  return null;
};

type ApplyMenuAction = (name: TableActionName, ...args: unknown[]) => Promise<boolean>;

const cellTypeLabel = (cellType: string) => CELL_TYPE_LABELS[cellType] || 'Auto';

function CellTypeMenu({ presentation, presentationIdentity, applyMenuAction }: { presentation: TablePresentation; presentationIdentity: string; applyMenuAction: ApplyMenuAction }) {
  const locale = presentation.tableLocale || 'en-US';
  return <>
    {TABLE_CELL_TYPES.map(type => <ContextMenuRow key={type} aria-checked={presentation.cellType === type} role="menuitemradio"
      onClick={() => applyMenuAction('setCellType', type)}>{cellTypeLabel(type)}</ContextMenuRow>)}
    {isTableNumericCellType(presentation.cellType) && presentation.numericFormatEnabled !== false && <TableNumberFormatControls
      key={`${presentationIdentity}:${presentation.cellType}`} type={presentation.cellType || 'auto'}
      locale={locale}
      format={presentation.cellFormat || getTableCellFormat(presentation.cellType)}
      numberFormatMixed={presentation.numberFormatMixed === true}
      mixedFields={presentation.mixedNumberFormatFields || []}
      currencyFormatEnabled={presentation.currencyFormatEnabled !== false}
      onChange={patch => applyMenuAction('setCellNumberFormat', patch)} />}
    {presentation.cellType === 'datetime' && <TableDateFormatControls
      locale={locale}
      format={presentation.cellFormat || getTableCellFormat('datetime')}
      mixedFields={presentation.mixedDateFormatFields || []}
      dateFormatEnabled={presentation.dateFormatEnabled !== false}
      canSetDateFormatNone={presentation.canSetDateFormatNone === true}
      canSetTimeFormatNone={presentation.canSetTimeFormatNone === true}
      onChange={patch => applyMenuAction('setCellDateFormat', patch)} />}
  </>;
}

interface CellColorMenuProps {
  backgroundColor: string | null | undefined;
  customColor: string;
  setCustomColor: (color: string) => void;
  applyMenuAction: ApplyMenuAction;
}

function CellColorMenu({ backgroundColor, customColor, setCustomColor, applyMenuAction }: CellColorMenuProps) {
  const colorValue = /^#[\da-f]{6}$/i.test(backgroundColor || '') ? backgroundColor ?? customColor : customColor;
  return <>
    <ContextMenuRow aria-pressed={!backgroundColor} onClick={() => applyMenuAction('setCellBackground', null)}>No color</ContextMenuRow>
    <ContextMenuDivider />
    <div className="grid grid-cols-5 gap-2 px-4 py-2" aria-label="Cell background colors">
      {ITEM_ACCENT_PRESETS.map(preset => <button key={preset.name} type="button" data-note-toolbar aria-label={preset.name} title={preset.name}
        aria-pressed={backgroundColor?.toLowerCase() === preset.value.toLowerCase()}
        className="h-6 w-6 rounded border focus-visible:outline focus-visible:outline-2"
        style={{ backgroundColor: preset.value, borderColor: 'var(--mila-ctx-border)' }}
        onClick={() => applyMenuAction('setCellBackground', preset.value)} />)}
    </div>
    <ContextMenuDivider />
    <label className="flex items-center gap-2 px-4 py-2 text-sm">
      <input type="color" aria-label="Custom cell color" value={colorValue}
        onChange={event => { setCustomColor(event.currentTarget.value); applyMenuAction('setCellBackground', event.currentTarget.value); }} />
      Custom color…
    </label>
  </>;
}

/** Table cell actions are supplied by the selected table-cell presentation. */
export default function TableCellToolbar({ presentation, EditorFormatMenu }: {
  presentation: TablePresentation;
  EditorFormatMenu?: CardSidebarSlots['TableEditorFormatMenu'];
}) {
  const [openMenu, setOpenMenu] = useState<{ name: TableMenuName; identity: string; session: number } | null>(null);
  const [customColor, setCustomColor] = useState('#ffffff');
  const [openLink, setOpenLink] = useState(false);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const textStyleAnchor = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef(false);
  const popoverSessionRef = useRef(0);
  const presentationIdentity = getPresentationIdentity(presentation);
  const { activeEditor, activeEditorMode, activeEditorActions } = useNoteEditing();
  const cellEditor = EditorFormatMenu && activeEditorMode === 'table'
    && activeEditorActions.itemPresentationKey === presentation.key ? activeEditor : null;
  const [renderedIdentity, setRenderedIdentity] = useState(presentationIdentity);
  if (renderedIdentity !== presentationIdentity) {
    setRenderedIdentity(presentationIdentity);
    setOpenMenu(null);
    setOpenLink(false);
  }
  const presentationIdentityRef = useRef(presentationIdentity);
  useLayoutEffect(() => {
    if (presentationIdentityRef.current !== presentationIdentity) {
      popoverSessionRef.current += 1;
      restoreFocusRef.current = false;
    }
    presentationIdentityRef.current = presentationIdentity;
  }, [presentationIdentity]);

  const closeMenu = useCallback((restoreFocus = false) => {
    popoverSessionRef.current += 1;
    restoreFocusRef.current = restoreFocus;
    setOpenMenu(null);
    setOpenLink(false);
  }, []);
  useLayoutEffect(() => {
    if (openMenu || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    anchorRef.current?.focus({ preventScroll: true });
  }, [openMenu]);

  useEffect(() => {
    if (!cellEditor) return;
    const openEditorLink = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.editor !== cellEditor || !textStyleAnchor.current) return;
      anchorRef.current = textStyleAnchor.current;
      const session = ++popoverSessionRef.current;
      setOpenLink(true);
      setOpenMenu({ name: 'text-style', identity: presentationIdentity, session });
    };
    window.addEventListener('milaboard:note-link', openEditorLink);
    return () => window.removeEventListener('milaboard:note-link', openEditorLink);
  }, [cellEditor, presentationIdentity]);

  if (!presentation || presentation.type !== 'table' || !presentation.cellSelected) return null;
  const effectiveOpenMenu = renderedIdentity === presentationIdentity
    && openMenu?.identity === presentationIdentity ? openMenu.name : null;

  const disabled = (name: TableActionName) => typeof presentation[name] !== 'function';
  const insertRowDisabled = disabled('insertRow') || !presentation.canInsertRow;
  const insertColumnDisabled = disabled('insertColumn') || !presentation.canInsertColumn;
  const rowLabel = (presentation.selectedRows ?? 1) > 1 ? 'rows' : 'row';
  const columnLabel = (presentation.selectedColumns ?? 1) > 1 ? 'columns' : 'column';
  const toggleMenu = (name: TableMenuName, event: MouseEvent<HTMLButtonElement>) => {
    anchorRef.current = event.currentTarget;
    setOpenLink(false);
    const session = ++popoverSessionRef.current;
    setOpenMenu(current => current?.identity === presentationIdentity
      && current.session === session - 1 && current.name === name
      ? null
      : { name, identity: presentationIdentity, session });
  };
  const run = async (name: TableActionName, ...args: unknown[]) => {
    try {
      const result = await presentation[name]?.(...args);
      if (result !== false) closeMenu();
    } catch {
      // Keep the menu open when the requested action fails.
    }
  };
  const toolButton = (name: TableToolName, label: string, Icon: LucideIcon, isDisabled = false, args: unknown[] = []) => (
    <SidebarActionControl key={name} label={label} title={label} Icon={Icon} disabled={isDisabled} preserveFocus
      buttonRef={name === 'text-style' ? textStyleAnchor : undefined}
      menuExpanded={isMenuName(name) ? effectiveOpenMenu === name : undefined}
      onToggle={(event: MouseEvent<HTMLButtonElement>) => {
        if (isMenuName(name)) toggleMenu(name, event);
        else void run(name, ...args);
      }} />
  );
  const applyMenuAction = async (name: TableActionName, ...args: unknown[]) => {
    const session = popoverSessionRef.current;
    const actionIdentity = presentationIdentity;
    const keepMenuOpen = KEEP_MENU_OPEN_ACTIONS.has(name);
    const focusControlAfterTypeChange = typeChangeFocusSelector(name, args, presentation.cellType);
    const focusBefore = document.activeElement;
    try {
      const result = await presentation[name]?.(...args);
      if (result === false || session !== popoverSessionRef.current || presentationIdentityRef.current !== actionIdentity) return false;
      if (!keepMenuOpen) {
        closeMenu();
        presentation.focusSelection?.();
      } else if (focusControlAfterTypeChange) {
        requestAnimationFrame(() => {
          if (session !== popoverSessionRef.current || presentationIdentityRef.current !== actionIdentity) return;
          const active = document.activeElement;
          if (active !== document.body && active !== focusBefore) return;
          const control = document.querySelector(focusControlAfterTypeChange);
          if (control instanceof HTMLElement) control.focus({ preventScroll: true });
        });
      }
      return true;
    } catch {
      // Keep the menu open when the requested action fails.
      return false;
    }
  };
  return (
    <div className="mila-table-rail" role="group" aria-label="Table cell tools" data-note-toolbar>
      {toolButton('text-style', 'Text style', Type, !cellEditor && (disabled('setCellTextColor') || disabled('setCellHighlight')))}
      <TableToolPopover name="Text style" open={effectiveOpenMenu === 'text-style'} anchorRef={anchorRef} onClose={closeMenu}>
        {cellEditor && EditorFormatMenu ? <EditorFormatMenu editor={cellEditor} openLink={openLink} onClose={closeMenu} />
          : <TextMarkPalette variant="table" textColor={presentation.cellTextColor} highlight={presentation.cellHighlight}
          onTextColor={(color: string | null) => applyMenuAction('setCellTextColor', color)}
          onHighlight={(color: string | null) => applyMenuAction('setCellHighlight', presentation.cellHighlight === color ? null : color)} />}
      </TableToolPopover>
      {toolButton('cell-type', 'Cell type', SlidersHorizontal, disabled('setCellType'))}
      <TableToolPopover name="Cell type" open={effectiveOpenMenu === 'cell-type'} anchorRef={anchorRef} onClose={closeMenu}>
        <CellTypeMenu presentation={presentation} presentationIdentity={presentationIdentity} applyMenuAction={applyMenuAction} />
      </TableToolPopover>

      {toolButton('color', 'Color', PaintBucket, disabled('setCellBackground'))}
      <TableToolPopover name="Cell color" open={effectiveOpenMenu === 'color'} anchorRef={anchorRef} onClose={closeMenu}>
        <CellColorMenu backgroundColor={presentation.backgroundColor} customColor={customColor} setCustomColor={setCustomColor} applyMenuAction={applyMenuAction} />
      </TableToolPopover>

      {toolButton('editFormula', 'Formula', FunctionSquare, disabled('editFormula'))}
      {toolButton('alignment', 'Alignment', AlignCenter, disabled('setCellAlignment'))}
      <TableToolPopover name="Cell alignment" open={effectiveOpenMenu === 'alignment'} anchorRef={anchorRef} onClose={closeMenu}>
        {([
          { Icon: AlignLeft, text: 'Align left', axis: 'textAlign', value: 'left' },
          { Icon: AlignCenter, text: 'Align center', axis: 'textAlign', value: 'center' },
          { Icon: AlignRight, text: 'Align right', axis: 'textAlign', value: 'right' },
          { Icon: AlignVerticalJustifyStart, text: 'Align top', axis: 'verticalAlign', value: 'top' },
          { Icon: AlignVerticalJustifyCenter, text: 'Align middle', axis: 'verticalAlign', value: 'middle' },
          { Icon: AlignVerticalJustifyEnd, text: 'Align bottom', axis: 'verticalAlign', value: 'bottom' }
        ] as const).map(({ Icon, text, axis, value }) => <ContextMenuRow key={`${axis}-${value}`}
          aria-checked={presentation[axis] === value} role="menuitemradio"
          onClick={() => applyMenuAction('setCellAlignment', axis, value)}><Icon size={ICON_SIZE.md} />{text}</ContextMenuRow>)}
      </TableToolPopover>

      {toolButton('insertColumn', `Add ${columnLabel}`, TableColumnsSplit, insertColumnDisabled, ['right'])}
      {toolButton('insertRow', `Add ${rowLabel}`, SquarePlus, insertRowDisabled, ['below'])}
      <button type="button" className="mila-sidebar-more-button" aria-label="More table cell actions" title="More table cell actions"
        aria-haspopup="menu" aria-expanded={effectiveOpenMenu === 'structure'}
        disabled={insertRowDisabled && insertColumnDisabled && disabled('clearCells')}
        onPointerDown={event => event.preventDefault()} onClick={event => toggleMenu('structure', event)}>
        <SidebarMoreIcon />
      </button>
      <TableToolPopover name="Table structure" open={effectiveOpenMenu === 'structure'} anchorRef={anchorRef} onClose={closeMenu}>
        <ContextMenuRow disabled={insertRowDisabled} aria-keyshortcuts="Alt+ArrowUp" onClick={() => applyMenuAction('insertRow', 'above')}>
          <span>Add {rowLabel} above</span><span className="ml-auto"><Kbd>Alt</Kbd> <Kbd>↑</Kbd></span>
        </ContextMenuRow>
        <ContextMenuRow disabled={insertColumnDisabled} aria-keyshortcuts="Alt+ArrowLeft" onClick={() => applyMenuAction('insertColumn', 'left')}>
          <span>Add {columnLabel} left</span><span className="ml-auto"><Kbd>Alt</Kbd> <Kbd>←</Kbd></span>
        </ContextMenuRow>
        <ContextMenuDivider />
        <ContextMenuRow disabled={disabled('clearCells')} onClick={() => applyMenuAction('clearCells')}>
          {presentation.selectedRows === 1 && presentation.selectedColumns === 1 ? 'Clear cell' : 'Clear cells'}
        </ContextMenuRow>
        <ContextMenuRow disabled={!presentation.canDeleteRow || disabled('deleteRow')} onClick={() => applyMenuAction('deleteRow')}>
          Delete {rowLabel}
        </ContextMenuRow>
        <ContextMenuRow disabled={!presentation.canDeleteColumn || disabled('deleteColumn')} onClick={() => applyMenuAction('deleteColumn')}>
          Delete {columnLabel}
        </ContextMenuRow>
      </TableToolPopover>
    </div>
  );
}
