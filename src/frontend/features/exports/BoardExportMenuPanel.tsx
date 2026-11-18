import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import ToggleIndicator from '../../components/ToggleIndicator';

export default function BoardExportMenuPanel({ onExport, busy = false, error = '', onDismissError, disabled = false, attachmentCount = 0, includeSubboards, onIncludeSubboardsChange, triggerRef, onClose }: any) {
  const menuRef = useRef<any>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    focusFirstMenuControl(menuRef.current);
  }, []);

  useEffect(() => {
    const outside = (event: any) => {
      if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [onClose, triggerRef]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <ContextMenuSurface
      ref={menuRef}
      id="board-export-menu"
      aria-label="Export board"
      className="fixed w-[calc(290px*var(--mila-ui-scale))]"
      style={{ zIndex: 50 }}
      onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, { onClose, onEscape: () => { onClose(); triggerRef.current?.focus({ preventScroll: true }); } })}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="px-[calc(16px*var(--mila-ui-scale))] pb-1 pt-2 text-[calc(11px*var(--mila-ui-scale))] font-semibold uppercase tracking-wide opacity-65">Convert to a linear document</div>
      <ContextMenuRow role="menuitemcheckbox" aria-checked={includeSubboards} disabled={disabled || busy} onClick={() => onIncludeSubboardsChange((value: any) => !value)} className="justify-between">
        <span>Include sub-boards</span>
        <ToggleIndicator checked={includeSubboards} compact />
      </ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'docx', includeSubboards }); }}>Word document</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'markdown', includeSubboards }); }}>Markdown</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'text', includeSubboards }); }}>Plain text</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <ContextMenuRow disabled={disabled || busy || attachmentCount === 0} onClick={() => { void onExport?.({ format: 'attachments' }); }}>Download all images and files</ContextMenuRow>
      {attachmentCount === 0 && <ContextMenuRow disabled>No files found on this board</ContextMenuRow>}
      {error && <>
        <ContextMenuDivider margin={4} />
        <div className="px-4 py-2 text-xs text-danger" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss export error" className="ml-2 underline" onClick={onDismissError}>Dismiss</button>
        </div>
      </>}
      {busy && <div className="px-4 py-2 text-xs opacity-70" role="status" aria-live="polite">Preparing export…</div>}
    </ContextMenuSurface>, document.body
  );
}
