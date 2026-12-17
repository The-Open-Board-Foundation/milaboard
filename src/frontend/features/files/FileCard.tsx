import { useContext, type SyntheticEvent } from 'react';
import type { Attachment, CardProps, ItemData } from '../../tools/cardConfiguration';
import { Download, FileText, UploadCloud } from 'lucide-react';
import { attachmentDownloadUrl } from './attachmentTransport';
import { ResizeGrabber } from '../../tools/shared';
import { MAX_FILE_CARD_TITLE_LENGTH } from '../../../shared/domain/itemValidation';
import ItemTitleEditor from '../items/ItemTitleEditor';
import { FileCardActionsContext } from './FileCardActionsContext';
import ImageFileCard from './ImageFileCard';
import { isRasterImageMime } from './rasterImageUtils';
import { useFileDropTarget } from './useFileDropTarget';
import AttachedComments from '../comments/AttachedComments';
import { ICON_SIZE } from '../../lib/uiScale';
import { getAvailableWidth } from '../../tools/toolContext';
import type { FileData } from './fileTypes';

const formatSize = (size: unknown) => {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function getFileUrl(item: CardProps['item'], ctx: CardProps['ctx'], attachment?: Attachment) {
  const route = ctx.attachmentBasePath || '';
  if (!attachment?.id || attachment.pendingUpload || !route) return '';
  return ctx.getFileDownloadUrl?.(item, attachment) || attachmentDownloadUrl(route, attachment.id);
}

function getFileDimensions(item: CardProps['item'], ctx: CardProps['ctx']) {
  return ctx.getItemDimensions?.(item) || { width: 288, height: 96 };
}

export function FileCard({ item, ctx, attachment }: CardProps & { attachment?: Attachment }) {
  const fileData: FileData = item.data;
  const fileActions = useContext(FileCardActionsContext);
  const uploadPlaceholder = fileActions?.uploadPlaceholder;
  const { readOnly, isSelected, isEditing, updateItemData, setEditing } = ctx;
  const title = fileData.title || attachment?.name || 'File';
  const canEdit = !readOnly && !ctx.isPreview;
  const downloadUrl = getFileUrl(item, ctx, attachment);
  const dimensions = getFileDimensions(item, ctx);
  const availableWidth = ctx.isUnsorted && !ctx.isColumnCard ? getAvailableWidth(ctx) : null;
  const displayWidth = availableWidth === null ? dimensions.width : Math.min(dimensions.width, availableWidth);
  const placeholderDrop = useFileDropTarget({
    enabled: canEdit && fileData.attachmentId === null && Boolean(uploadPlaceholder),
    onFiles: files => uploadPlaceholder?.(item.id, files)
  });

  const openPreview = (event: SyntheticEvent) => {
    event.stopPropagation();
    if (attachment?.pendingUpload) return;
    ctx.onOpenFilePreview?.(ctx.columnId ? { ...item, columnId: ctx.columnId } : item, event);
  };

  const commitTitle = (value: string) => {
    if (!canEdit) return;
    updateItemData?.(item.id, (current: ItemData) => ({ ...current, title: value.trim() || undefined }));
  };

  const renderResizeGrabber = () => canEdit && isSelected && !ctx.isColumnCard && ctx.onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => ctx.onResizeStart?.(event, item)} />;

  const renderPlaceholder = () => {
    const canUpload = canEdit && Boolean(uploadPlaceholder);
    const sendFiles = (files: FileList | null) => {
      if (canUpload && files?.length) uploadPlaceholder?.(item.id, files);
    };
    const namedPlaceholder = Boolean(fileData.title?.trim());
    const renderPlaceholderIcon = () => {
      if (!namedPlaceholder) return <UploadCloud width={54} height={44} strokeWidth={1} aria-hidden="true" />;
      const extension = fileData.title!.trim().match(/\.([a-z0-9]{1,6})$/i)?.[1]?.toLowerCase();
      return (
        <div className="relative flex h-14 w-12 items-center justify-center" style={{ color: 'var(--mila-file-placeholder-icon)' }}>
          <FileText width={44} height={44} strokeWidth={1.25} aria-hidden="true" />
          {extension && (
            <span className="absolute bottom-1 rounded px-1 py-0.5 text-ui-2xs font-bold uppercase leading-none" style={{ backgroundColor: 'var(--mila-file-placeholder-bg)', color: 'var(--mila-card-text)' }}>
              {extension}
            </span>
          )}
        </div>
      );
    };
    return (
      <div data-image-replacement-target={item.id} className={`relative flex flex-col items-center justify-center border shadow-sm ${namedPlaceholder ? 'px-3 py-3 text-center' : ''} ${isSelected ? 'mila-card-selected' : ''}`}
        style={{
          width: displayWidth,
          minHeight: dimensions.height,
          height: namedPlaceholder ? undefined : dimensions.height,
          backgroundColor: 'var(--mila-file-placeholder-bg)',
          borderColor: 'var(--mila-card-border)',
          color: namedPlaceholder ? 'var(--mila-card-text)' : 'var(--mila-file-placeholder-icon)'
        }}
        {...placeholderDrop.handlers}>
        {placeholderDrop.ready && <span aria-hidden="true" className="mila-file-drop-outline" />}
        {namedPlaceholder ? (
          <div className="relative flex w-full flex-col items-center justify-center gap-2">
            {renderPlaceholderIcon()}
            <div className="max-w-full break-words text-xs font-semibold leading-4" style={{ color: 'var(--mila-card-text)' }}>
              {fileData.title}
            </div>
            {canUpload && <input type="file" multiple aria-label={`Upload replacement for ${fileData.title}`}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              onPointerDown={event => event.stopPropagation()}
              onChange={event => { sendFiles(event.target.files); event.target.value = ''; }} />}
          </div>
        ) : (
          <div className={`relative flex h-20 w-20 items-center justify-center ${availableWidth === null ? '' : 'max-w-full'}`}>
            {renderPlaceholderIcon()}
            {canUpload && <input type="file" multiple aria-label="Upload files to placeholder"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              onPointerDown={event => event.stopPropagation()}
              onChange={event => { sendFiles(event.target.files); event.target.value = ''; }} />}
          </div>
        )}
        <AttachedComments item={item} ctx={ctx} />
        {renderResizeGrabber()}
      </div>
    );
  };

  const renderFile = () => {
    const editing = Boolean(canEdit && isEditing);
    const showDownloadLinks = ctx.showDownloadLinks !== false;
    return (
      <>
        <div className={`group/file relative flex min-h-[96px] flex-col justify-center px-4 py-3 ${ctx.isUnsorted && !ctx.isColumnCard ? 'mila-column-inset' : 'border shadow-sm bg-[var(--mila-card-bg)]'} ${isSelected ? 'mila-card-selected' : ''}`}
          style={{ width: displayWidth, minHeight: dimensions.height, borderColor: 'var(--mila-card-border)', color: 'var(--mila-card-text)' }}
          onDoubleClick={openPreview}
          onContextMenu={event => {
            if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
            event.preventDefault();
            event.stopPropagation();
            ctx.onShowContextMenu(event, item, isSelected);
          }}>
          <div className="flex min-w-0 items-center gap-3">
            <FileText width={50} height={60} className="shrink-0" style={{ color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {editing ? (
                <ItemTitleEditor value={fileData.title} defaultTitle={attachment?.name || 'File'} ariaLabel="File name"
                  className="w-full border-b border-current/30 bg-transparent mila-icon-title outline-none select-text"
                  maxLength={MAX_FILE_CARD_TITLE_LENGTH}
                  onCommit={commitTitle}
                  onFinish={() => setEditing?.(false)} />
              ) : (
                <button type="button" disabled={attachment?.pendingUpload} className="mila-icon-title line-clamp-2 max-w-full break-words text-left" title={ctx.publicFileDetailNavigation ? `Select ${title}. Double-click to open.` : `Preview ${title}`}
                  onPointerDown={event => event.stopPropagation()}
                  onKeyDown={event => {
                    if (!ctx.publicFileDetailNavigation || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    openPreview(event);
                  }}
                  onClick={openPreview}>{title}</button>
              )}
              <div className="mt-1 text-xs opacity-70">{attachment ? formatSize(attachment.size) : 'File details unavailable'}</div>
            </div>
            {downloadUrl && showDownloadLinks && <a href={downloadUrl} download={attachment?.name || title} referrerPolicy="no-referrer" aria-label={`Download ${title}`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
              onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}><Download size={ICON_SIZE.lg} /></a>}
          </div>
          <AttachedComments item={item} ctx={ctx} />
          {renderResizeGrabber()}
        </div>
      </>
    );
  };

  if (fileData.attachmentId === null) return renderPlaceholder();

  if (attachment && downloadUrl && isRasterImageMime(attachment.mimeType)) {
    const imageDimensions = displayWidth < dimensions.width
      ? { width: displayWidth, height: dimensions.height * (displayWidth / dimensions.width) }
      : dimensions;
    return <ImageFileCard item={item} ctx={ctx} attachment={attachment} downloadUrl={downloadUrl} title={title}
      dimensions={imageDimensions} onPasswordRequired={fileActions?.onPasswordRequired} onOpenPreview={openPreview} onReplaceImage={fileActions?.replaceImage} />;
  }

  return renderFile();
}
