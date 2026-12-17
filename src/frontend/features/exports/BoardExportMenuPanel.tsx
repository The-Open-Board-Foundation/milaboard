import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { Button, Checkbox, Spinner } from '@the-open-board-foundation/milaboard-design/react';

const LAYOUT_EXPORTS = [
  { label: 'PDF standard', detail: 'Small file size', format: 'layout-pdf', quality: 'normal' },
  { label: 'PDF high quality', detail: 'Large file size', format: 'layout-pdf', quality: 'high' },
  { label: 'PNG image', format: 'layout-png', quality: 'normal' },
  { label: 'PNG image (high quality)', format: 'layout-png', quality: 'high' }
] as const;

function formatAttachmentSize(bytes: number) {
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export default function BoardExportMenuPanel({ id, onExport, busy = false, error = '', notice = '', onDismissError, disabled = false, attachmentCount = 0, attachmentBytes, includeSubboards, onIncludeSubboardsChange, triggerRef, anchorRef, onClose }: any) {
  const menuRef = useRef<any>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef, placement: 'bottom-end', gap: 4 });

  useLayoutEffect(() => {
    focusFirstMenuControl(menuRef.current);
  }, [busy]);

  useEffect(() => {
    const outside = (event: any) => {
      if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)
          || anchorRef.current?.contains(event.target)) return;
      onClose();
    };
    const dismissFromAnchor = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing
          || !(event.target instanceof Node) || !anchorRef.current?.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', dismissFromAnchor, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', dismissFromAnchor, true);
    };
  }, [anchorRef, onClose, triggerRef]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <ContextMenuSurface
      ref={menuRef}
      id={id}
      data-board-export-popup
      aria-label="Export board"
      className="fixed w-72.5 max-w-[var(--mila-popup-max-width)]"
      style={{ zIndex: 'var(--z-float)', maxHeight: 'var(--mila-popup-max-height, calc(100dvh - 16px))', overflowY: 'auto' }}
      onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, { onClose, onEscape: () => onClose(true) })}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold opacity-70">Export the current board layout</div>
      {LAYOUT_EXPORTS.map(choice => <ContextMenuRow key={choice.label} disabled={disabled || busy}
        onClick={() => { void onExport?.({ format: choice.format, quality: choice.quality }); }}>
        <span>{choice.label}</span>
        {'detail' in choice && <span className="ml-auto text-ui-2xs opacity-65">{choice.detail}</span>}
      </ContextMenuRow>)}
      <ContextMenuDivider margin={4} />
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold opacity-70">Convert to a linear document</div>
      <Checkbox checked={includeSubboards} disabled={disabled || busy} onCheckedChange={onIncludeSubboardsChange}
        label="Include sub-boards" className="mx-3 my-2" />
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'pdf', includeSubboards }); }}>Text PDF</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'docx', includeSubboards }); }}>Word document</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'markdown', includeSubboards }); }}>Markdown</ContextMenuRow>
      <ContextMenuRow disabled={disabled || busy} onClick={() => { void onExport?.({ format: 'text', includeSubboards }); }}>Plain text</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <div className="px-4 pb-1 pt-2 text-ui-xs font-semibold opacity-70">Download all images and files</div>
      <ContextMenuRow disabled={disabled || busy || attachmentCount === 0} onClick={() => { void onExport?.({ format: 'attachments' }); }}>
        Generate ZIP file{attachmentCount > 0 && typeof attachmentBytes === 'number' && ` (${formatAttachmentSize(attachmentBytes)})`}
      </ContextMenuRow>
      {attachmentCount === 0 && <ContextMenuRow disabled>No files found on this board</ContextMenuRow>}
      {notice && <p className="px-4 py-2 text-xs" role="status">{notice}</p>}
      {error && <>
        <ContextMenuDivider margin={4} />
        <div className="text-danger-text px-4 py-2 text-xs" role="alert">
          <span>{error}</span>
          <Button type="button" variant="link" size="small" aria-label="Dismiss export error" className="ml-2 underline" onClick={onDismissError}>Dismiss</Button>
        </div>
      </>}
      {busy && <>
        <div className="flex items-center gap-2 px-4 py-2 text-xs opacity-70" role="status"><Spinner size="sm" />Preparing export…</div>
        <ContextMenuRow onClick={() => { void onExport?.({ action: 'cancel' }); }}>Cancel export</ContextMenuRow>
      </>}
    </ContextMenuSurface>, document.body
  );
}
