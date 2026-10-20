import { Download, FileText } from 'lucide-react';
import { attachmentDownloadUrl } from './attachmentTransport.js';
import { ResizeGrabber } from '../../tools/shared.jsx';
import { MAX_FILE_CARD_TITLE_LENGTH } from '../../../shared/domain/itemValidation.js';
import ItemTitleEditor from '../items/ItemTitleEditor.jsx';

const formatSize = size => {
  if (!Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

export function FileCard({ item, ctx, attachment }) {
  const { readOnly, isSelected, isEditing, updateItemData, setEditing } = ctx;
  const title = item.data?.title || attachment?.name || 'File';
  const route = ctx.attachmentBasePath || '';
  const canEdit = !readOnly && !ctx.isPreview;
  const downloadUrl = attachment?.id && route
    ? (ctx.getFileDownloadUrl?.(item, attachment) || attachmentDownloadUrl(route, attachment.id))
    : '';
  const dimensions = ctx.getItemDimensions?.(item) || { width: 288, height: 96 };
  const editing = Boolean(canEdit && isEditing);

  const openPreview = event => {
    event?.stopPropagation?.();
    ctx.onOpenFilePreview?.(item, event);
  };

  const commitTitle = value => {
    if (!canEdit) return;
    updateItemData?.(item.id, current => ({ ...current, title: value.trim() || undefined }));
  };

  return (
    <>
      <div className={`group/file relative flex min-h-[96px] flex-col justify-center border px-4 py-3 shadow-sm ${isSelected ? 'outline outline-2 outline-white' : ''}`}
        style={{ width: dimensions.width, minHeight: dimensions.height, backgroundColor: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
        onDoubleClick={openPreview}
        onContextMenu={event => {
          if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
          event.preventDefault();
          event.stopPropagation();
          ctx.onShowContextMenu(event, item, isSelected);
        }}>
        <div className="flex min-w-0 items-center gap-3">
          <FileText size={27} className="shrink-0" style={{ color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {editing ? (
              <ItemTitleEditor value={item.data?.title} defaultTitle={attachment?.name || 'File'} ariaLabel="File name"
                className="w-full border-b border-current/30 bg-transparent text-sm font-semibold outline-none select-text"
                maxLength={MAX_FILE_CARD_TITLE_LENGTH}
                onCommit={commitTitle}
                onFinish={() => setEditing?.(false)} />
            ) : (
              <button type="button" className="block max-w-full truncate text-left text-sm font-semibold" title={`Preview ${title}`}
                onPointerDown={event => event.stopPropagation()} onClick={openPreview}>{title}</button>
            )}
            <div className="mt-1 text-xs opacity-70">{attachment ? formatSize(attachment.size) : 'File details unavailable'}</div>
          </div>
          {downloadUrl && <a href={downloadUrl} download={attachment?.name || title} referrerPolicy="no-referrer" aria-label={`Download ${title}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
            onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}><Download size={17} /></a>}
        </div>
        {canEdit && isSelected && !ctx.isColumnCard && ctx.onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => ctx.onResizeStart(event, item)} />}
      </div>
    </>
  );
}
