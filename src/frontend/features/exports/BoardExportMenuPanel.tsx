import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { Banner, Button, Checkbox, Spinner } from '@the-open-board-foundation/milaboard-design/react';

export default function BoardExportMenuPanel({ onExport, busy = false, error = '', notice = '', quality, onQualityChange, onDismissError, disabled = false, attachmentCount = 0, includeSubboards, onIncludeSubboardsChange, triggerRef, onClose }: any) {
  const menuRef = useRef<any>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    focusFirstMenuControl(menuRef.current);
  }, [busy]);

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
      className="fixed w-72.5"
      style={{ zIndex: 'var(--z-float)', maxHeight: 'var(--mila-popup-max-height, calc(100dvh - 16px))', overflowY: 'auto' }}
      onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, { onClose, onEscape: () => { onClose(); triggerRef.current?.focus({ preventScroll: true }); } })}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold uppercase tracking-wide opacity-65">Board layout</div>
      <label className="mx-4 my-2 flex items-center justify-between gap-2 text-sm">
        <span>Layout quality</span>
        <select value={quality} disabled={disabled || busy} onChange={event => onQualityChange(event.target.value)}
          onKeyDown={event => { if (event.key.startsWith('Arrow')) event.stopPropagation(); }}
          className="rounded border border-current/20 bg-transparent px-2 py-1">
          <option value="normal">Normal</option>
          <option value="high">High (2×)</option>
        </select>
      </label>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'layout-png', quality }); }}>Layout PNG</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'layout-pdf', quality }); }}>Layout PDF</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold uppercase tracking-wide opacity-65">Text and documents</div>
      <Checkbox checked={includeSubboards} disabled={disabled || busy} onCheckedChange={onIncludeSubboardsChange} label="Include sub-boards" className="mx-3 my-2" />
      <ContextMenuDivider margin={4} />
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'pdf', includeSubboards }); }}>Text PDF</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'docx', includeSubboards }); }}>Word document</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'markdown', includeSubboards }); }}>Markdown</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'text', includeSubboards }); }}>Plain text</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <ContextMenuRow disabled={disabled || busy || attachmentCount === 0} onClick={() => { void onExport?.({ format: 'attachments' }); }}>Download all images and files</ContextMenuRow>
      {attachmentCount === 0 && <ContextMenuRow disabled>No files found on this board</ContextMenuRow>}
      {notice && <p className="px-4 py-2 text-xs" role="status">{notice}</p>}
      {error && <>
        <ContextMenuDivider margin={4} />
        <Banner variant="err" className="px-4 py-2 text-xs">
          <span>{error}</span>
          <Button type="button" variant="link" size="small" aria-label="Dismiss export error" className="ml-2 underline" onClick={onDismissError}>Dismiss</Button>
        </Banner>
      </>}
      {busy && <>
        <div className="flex items-center gap-2 px-4 py-2 text-xs opacity-70" role="status"><Spinner size="sm" />Preparing export…</div>
        <ContextMenuRow onClick={() => { void onExport?.({ action: 'cancel' }); }}>Cancel export</ContextMenuRow>
      </>}
    </ContextMenuSurface>, document.body
  );
}
