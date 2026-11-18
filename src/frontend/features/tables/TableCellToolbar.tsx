import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Columns3, FunctionSquare,
  Palette, Rows3, Type
} from 'lucide-react';
import { TABLE_CELL_TYPES } from '../../../shared/domain/tableContent';
import { ITEM_ACCENT_PRESETS } from '../../../shared/domain/itemColor';
import { getTableCellFormat, isTableNumericCellType } from '../../../shared/domain/tableCellFormat';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import TableNumberFormatControls from './TableNumberFormatControls';
import TableDateFormatControls from './TableDateFormatControls';
import TextMarkPalette from '../notes/TextMarkPalette';

const CELL_TYPE_LABELS: Record<string, any> = Object.freeze({
  auto: 'Auto', number: 'Number', currency: 'Currency', percentage: 'Percentage',
  text: 'Text', datetime: 'Date & time', checkbox: 'Checkbox'
});

function TableToolPopover({ name, open, anchorRef, onClose, children }: any) {
  const surfaceRef = useRef<any>(null);
  usePopupPosition({ open, popupRef: surfaceRef, anchorRef });
  useLayoutEffect(() => {
    if (open) focusFirstMenuControl(surfaceRef.current);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: any) => {
      if (surfaceRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      onClose?.();
    };
    const onKeyDown = (event: any) => {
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
    <ContextMenuSurface ref={surfaceRef} data-note-toolbar className="fixed z-[120] w-[calc(240px*var(--mila-ui-scale))]"
      aria-label={`${name} options`}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => handleContextMenuKeyDown(event, surfaceRef.current, { onClose: () => onClose?.() })}>
      {children}
    </ContextMenuSurface>,
    document.body
  );
}

/** Table cell actions are supplied by the selected table-cell presentation. */
export default function TableCellToolbar({ presentation }: any) {
  const [openMenu, setOpenMenu] = useState<any>(null);
  const [customColor, setCustomColor] = useState('#ffffff');
  const toolbarRef = useRef(null);
  const anchorRef = useRef<any>(null);
  const restoreFocusRef = useRef(false);
  const popoverSessionRef = useRef(0);
  const presentationIdentity = `${presentation?.key || `${presentation?.itemId || ''}:${presentation?.containerId || ''}`}:${presentation?.selectionSignature || ''}`;
  const [renderedIdentity, setRenderedIdentity] = useState(presentationIdentity);
  if (renderedIdentity !== presentationIdentity) {
    setRenderedIdentity(presentationIdentity);
    setOpenMenu(null);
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
  }, []);
  useEffect(() => {
    if (openMenu || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    requestAnimationFrame(() => anchorRef.current?.focus({ preventScroll: true }));
  }, [openMenu]);

  if (!presentation || presentation.type !== 'table' || !presentation.cellSelected) return null;
  const effectiveOpenMenu = renderedIdentity === presentationIdentity
    && openMenu?.identity === presentationIdentity ? openMenu.name : null;

  const disabled = (name: any) => typeof presentation[name] !== 'function';
  const toggleMenu = (name: any, event: any) => {
    anchorRef.current = event.currentTarget;
    const session = ++popoverSessionRef.current;
    setOpenMenu((current: any) => current?.identity === presentationIdentity
      && current.session === session - 1 && current.name === name
      ? null
      : { name, identity: presentationIdentity, session });
  };
  const run = async (name: any, ...args: any[]) => {
    try {
      const result = await presentation[name]?.(...args);
      if (result !== false) closeMenu();
    } catch {
      // Keep the menu open when the requested action fails.
    }
  };
  const toolButton = (name: any, label: any, Icon: any, opensMenu: any, isDisabled = false, args: any[] = []) => (
    <button key={name} type="button" data-note-toolbar
      aria-label={label} title={label} aria-haspopup={opensMenu ? 'menu' : undefined}
      aria-expanded={opensMenu ? effectiveOpenMenu === name : undefined}
      disabled={isDisabled} onPointerDown={event => event.preventDefault()}
      onClick={event => opensMenu ? toggleMenu(name, event) : run(name, ...args)}
      className="flex h-[calc(40px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] shrink-0 flex-col items-center justify-center gap-0.5 rounded text-[calc(9px*var(--mila-ui-scale))] leading-[calc(10px*var(--mila-ui-scale))] hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40">
      <Icon size={17} strokeWidth={1.8} />
      <span>{label}</span>
    </button>
  );
  const applyMenuAction = async (name: any, ...args: any[]) => {
    const session = popoverSessionRef.current;
    const actionIdentity = presentationIdentity;
    const selectedType = name === 'setCellType' ? args[0] : presentation.cellType;
    const keepMenuOpen = name === 'setCellNumberFormat' || name === 'setCellDateFormat' || name === 'setCellType'
      || name === 'setCellTextColor' || name === 'setCellHighlight';
    const focusControlAfterTypeChange = name === 'setCellType'
      ? isTableNumericCellType(selectedType) && !isTableNumericCellType(presentation.cellType)
        ? '[data-table-number-format-decimals]'
        : selectedType === 'datetime' && presentation.cellType !== 'datetime'
          ? '[data-table-format-control="date-format"]'
          : null
      : null;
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
  const label = (cellType: any) => CELL_TYPE_LABELS[cellType] || 'Auto';

  return (
    <div ref={toolbarRef} className="flex w-full flex-col items-center gap-0.5" aria-label="Table cell tools" data-note-toolbar>
      {!presentation.editingCell && <>
        {toolButton('text-style', 'Text style', Type, true, disabled('setCellTextColor') || disabled('setCellHighlight'))}
        <TableToolPopover name="Text style" open={effectiveOpenMenu === 'text-style'} anchorRef={anchorRef} onClose={closeMenu}>
          <TextMarkPalette variant="table" textColor={presentation.cellTextColor} highlight={presentation.cellHighlight}
            onTextColor={(color: any) => applyMenuAction('setCellTextColor', color)}
            onHighlight={(color: any) => applyMenuAction('setCellHighlight', presentation.cellHighlight === color ? null : color)} />
        </TableToolPopover>
      </>}
      {toolButton('cell-type', 'Cell type', Type, true, disabled('setCellType'))}
      <TableToolPopover name="Cell type" open={effectiveOpenMenu === 'cell-type'} anchorRef={anchorRef} onClose={closeMenu}>
        {TABLE_CELL_TYPES.map(type => <ContextMenuRow key={type} aria-checked={presentation.cellType === type} role="menuitemradio"
          onClick={() => applyMenuAction('setCellType', type)}>{label(type)}</ContextMenuRow>)}
        {isTableNumericCellType(presentation.cellType) && presentation.numericFormatEnabled !== false && <TableNumberFormatControls
          key={`${presentationIdentity}:${presentation.cellType}`} type={presentation.cellType}
          locale={presentation.tableLocale || 'en-US'}
          format={presentation.cellFormat || getTableCellFormat(presentation.cellType)}
          numberFormatMixed={presentation.numberFormatMixed === true}
          mixedFields={presentation.mixedNumberFormatFields || []}
          currencyFormatEnabled={presentation.currencyFormatEnabled !== false}
          onChange={patch => applyMenuAction('setCellNumberFormat', patch)} />}
        {presentation.cellType === 'datetime' && <TableDateFormatControls
          locale={presentation.tableLocale || 'en-US'}
          format={presentation.cellFormat || getTableCellFormat('datetime')}
          mixedFields={presentation.mixedDateFormatFields || []}
          dateFormatEnabled={presentation.dateFormatEnabled !== false}
          canSetDateFormatNone={presentation.canSetDateFormatNone === true}
          canSetTimeFormatNone={presentation.canSetTimeFormatNone === true}
          onChange={patch => applyMenuAction('setCellDateFormat', patch)} />}
      </TableToolPopover>

      {toolButton('color', 'Color', Palette, true, disabled('setCellBackground'))}
      <TableToolPopover name="Cell color" open={effectiveOpenMenu === 'color'} anchorRef={anchorRef} onClose={closeMenu}>
        <ContextMenuRow aria-pressed={!presentation.backgroundColor} onClick={() => applyMenuAction('setCellBackground', null)}>No color</ContextMenuRow>
        <ContextMenuDivider />
        <div className="grid grid-cols-5 gap-2 px-4 py-2" aria-label="Cell background colors">
          {ITEM_ACCENT_PRESETS.map(preset => <button key={preset.name} type="button" data-note-toolbar aria-label={preset.name} title={preset.name}
            aria-pressed={presentation.backgroundColor?.toLowerCase() === preset.value.toLowerCase()}
            className="h-6 w-6 rounded border focus-visible:outline focus-visible:outline-2"
            style={{ backgroundColor: preset.value, borderColor: 'var(--mila-ctx-border)' }}
            onClick={() => applyMenuAction('setCellBackground', preset.value)} />)}
        </div>
        <ContextMenuDivider />
        <label className="flex items-center gap-2 px-4 py-2 text-sm">
          <input type="color" aria-label="Custom cell color" value={/^#[\da-f]{6}$/i.test(presentation.backgroundColor || '') ? presentation.backgroundColor : customColor}
            onChange={event => { setCustomColor(event.currentTarget.value); applyMenuAction('setCellBackground', event.currentTarget.value); }} />
          Custom color
        </label>
      </TableToolPopover>

      {toolButton('editFormula', 'Formula', FunctionSquare, false, disabled('editFormula'))}
      {toolButton('alignment', 'Alignment', AlignCenter, true, disabled('setCellAlignment'))}
      <TableToolPopover name="Cell alignment" open={effectiveOpenMenu === 'alignment'} anchorRef={anchorRef} onClose={closeMenu}>
        {[
          { Icon: AlignLeft, text: 'Align left', axis: 'textAlign', value: 'left' },
          { Icon: AlignCenter, text: 'Align center', axis: 'textAlign', value: 'center' },
          { Icon: AlignRight, text: 'Align right', axis: 'textAlign', value: 'right' },
          { Icon: AlignVerticalJustifyStart, text: 'Align top', axis: 'verticalAlign', value: 'top' },
          { Icon: AlignVerticalJustifyCenter, text: 'Align middle', axis: 'verticalAlign', value: 'middle' },
          { Icon: AlignVerticalJustifyEnd, text: 'Align bottom', axis: 'verticalAlign', value: 'bottom' }
        ].map(({ Icon, text, axis, value }: any) => <ContextMenuRow key={`${axis}-${value}`}
          aria-checked={presentation[axis] === value} role="menuitemradio"
          onClick={() => applyMenuAction('setCellAlignment', axis, value)}><Icon size={15} />{text}</ContextMenuRow>)}
      </TableToolPopover>

      {toolButton('insertColumn', 'Add column', Columns3, false, disabled('insertColumn'), ['right'])}
      {toolButton('insertRow', 'Add row', Rows3, false, disabled('insertRow'), ['below'])}
    </div>
  );
}
