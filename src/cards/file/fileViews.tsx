import { useContext, useRef } from 'react';
import { getGridImageFrameRatio } from '../../shared/domain/fileImageFrame';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { FileCardActionsContext } from '../../frontend/features/files/FileCardActionsContext';
import { Captions } from 'lucide-react';
import { FileCard } from '../../frontend/features/files/FileCard';
import { ContextMenuDivider, ContextMenuRow } from '../../frontend/components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from '../../frontend/components/ContextMenuActionRows';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import type { CardProps, ToolItem, SidebarControlProps, ItemMenuProps, CardSidebarSlots, ItemData } from '../../frontend/tools/cardConfiguration';

function FileCaptionControl({ presentation, disabled }: SidebarControlProps) {
  return presentation.toggleCaption ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled || !presentation.captionAvailable} onToggle={presentation.toggleCaption} /> : null;
}

const isImageFile = (item?: ToolItem) => Number.isFinite(item?.data?.imageAspectRatio) && item?.data?.imageAspectRatio > 0;

const FileAccessRows = ({ item, onDownload, onCopyLink }: ItemMenuProps) => <>
  <ContextMenuRow onClick={() => onDownload?.(item)}>{isImageFile(item) ? 'Download Original Image' : 'Download'}</ContextMenuRow>
  <ContextMenuRow onClick={() => onCopyLink?.(item)}>Copy Link to File</ContextMenuRow>
</>;

function ImageActionRows({ item, gridSize, frameWidth, update, onClose }: {
  item: ToolItem;
  gridSize?: number;
  frameWidth?: number;
  onClose?: () => void;
  update?: (change: (data: ItemData) => ItemData) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceImage = useContext(FileCardActionsContext)?.replaceImage;
  const { attachmentId, imageAspectRatio, imageFrameAspectRatio } = item.data;
  const ratio = getGridImageFrameRatio(frameWidth ?? getItemDimensions(item).width, imageAspectRatio, gridSize);
  const canCrop = ratio != null && Math.abs(ratio - imageAspectRatio) >= 0.000001;
  const toggleFrame = () => update?.(data => {
    if (data.attachmentId !== attachmentId || data.imageAspectRatio !== imageAspectRatio
        || data.imageFrameAspectRatio !== imageFrameAspectRatio) return data;
    const next = { ...data };
    if (imageFrameAspectRatio) delete next.imageFrameAspectRatio;
    else if (ratio) next.imageFrameAspectRatio = ratio;
    return next;
  });

  return <>
    {replaceImage && <>
      <ContextMenuRow onClick={() => inputRef.current?.click()}>Replace Image</ContextMenuRow>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,.png,.jpeg,.jpg,.gif,.webp" hidden onChange={event => {
        const { files } = event.currentTarget;
        if (!files?.length) return;
        replaceImage(item.id, attachmentId, files, { rasterOnly: true });
        event.currentTarget.value = '';
        onClose?.();
      }} />
    </>}
    {update && <ContextMenuRow onClick={toggleFrame} disabled={!imageFrameAspectRatio && !canCrop}>
      {imageFrameAspectRatio ? 'Restore Original Image Frame' : 'Crop Image to Fit Dot Grid'}
    </ContextMenuRow>}
  </>;
}

export function FileContextMenu({
  item,
  readOnly,
  nested,
  locked,
  gridSize,
  frameWidth,
  update,
  showTrashShortcut,
  selectionHasUnsorted,
  onRename,
  onClose,
  onDownload,
  onCopyLink,
  onCut,
  onCopy,
  onDuplicate,
  onDelete,
  onToggleLock,
  canPasteStyles,
  onPasteStyles,
  onMoveToBoard,
  onGroupIntoColumn,
  onSendToFront,
  onSendToBack
}: ItemMenuProps & { readOnly?: boolean; nested?: boolean; locked?: boolean; gridSize?: number; frameWidth?: number; update?: (change: (data: ItemData) => ItemData) => void; showTrashShortcut?: boolean; onGroupIntoColumn?: () => void; onClose?: () => void }) {
  const hasAttachment = typeof item?.data?.attachmentId === 'string' && Boolean(item.data.attachmentId);
  if (readOnly) {
    return <div className="w-full">
      {hasAttachment && <FileAccessRows item={item} onDownload={onDownload} onCopyLink={onCopyLink} />}
    </div>;
  }

  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} showTrashShortcut={showTrashShortcut} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      {hasAttachment && <>
        {!isImageFile(item) && <RenameActionRow item={item} onRename={onRename} />}
        <FileAccessRows item={item} onDownload={onDownload} onCopyLink={onCopyLink} />
        {item && !locked && !item.data?.locked && isImageFile(item) && <ImageActionRows item={item} gridSize={gridSize} frameWidth={frameWidth} update={update} onClose={onClose} />}
        <ContextMenuDivider margin={4} />
      </>}
      {onGroupIntoColumn && <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>}
      <LockActionRow locked={Boolean(item?.data?.locked)} onToggleLock={onToggleLock} />
      {!nested && <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted}
        onSendToFront={onSendToFront} onSendToBack={onSendToBack} />}
      <ItemMetadataFooter data={item?.data} />
    </div>
  );
}

// Looks up the attachment. A change to it remounts the card.
export function FileCardView({ item, ctx }: CardProps) {
  const attachment = ctx.attachments instanceof Map
    ? ctx.attachments.get(item.data?.attachmentId)
    : ctx.attachments?.[item.data?.attachmentId];
  return <FileCard key={`${item.id}:${item.data?.attachmentId || ''}:${attachment?.createdAt || 'missing'}:${ctx.attachmentBasePath || ''}`} item={item} ctx={ctx} attachment={attachment} />;
}

export function FileSelectedSidebar(slots: CardSidebarSlots) {
  return <><FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.shared}</>;
}

export function FileEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.shared}<FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.formatting}</>;
}
