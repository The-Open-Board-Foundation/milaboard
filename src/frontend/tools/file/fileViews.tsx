import { Captions } from 'lucide-react';
import { FileCard } from '../../features/files/FileCard';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from '../../components/ContextMenuActionRows';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardProps, ToolItem, SidebarControlProps, ItemMenuProps, CardSidebarSlots } from '../cardConfiguration';

function FileCaptionControl({ presentation, disabled }: SidebarControlProps) {
  return presentation.toggleCaption ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled || !presentation.captionAvailable} onToggle={presentation.toggleCaption} /> : null;
}

const isImageFile = (item?: ToolItem) => Number.isFinite(item?.data?.imageAspectRatio) && item?.data?.imageAspectRatio > 0;

const FileAccessRows = ({ item, onDownload, onCopyLink }: ItemMenuProps) => <>
  <ContextMenuRow onClick={() => onDownload?.(item)}>{isImageFile(item) ? 'Download Original Image' : 'Download'}</ContextMenuRow>
  <ContextMenuRow onClick={() => onCopyLink?.(item)}>Copy Link to File</ContextMenuRow>
</>;

export function FileContextMenu({
  item,
  readOnly,
  nested,
  selectionHasUnsorted,
  onRename,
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
}: ItemMenuProps & { readOnly?: boolean; nested?: boolean; onGroupIntoColumn?: () => void }) {
  const hasAttachment = typeof item?.data?.attachmentId === 'string' && Boolean(item.data.attachmentId);
  if (readOnly) {
    return <div className="w-full">
      {hasAttachment && <FileAccessRows item={item} onDownload={onDownload} onCopyLink={onCopyLink} />}
    </div>;
  }

  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      {hasAttachment && <>
        {!isImageFile(item) && <RenameActionRow item={item} onRename={onRename} />}
        <FileAccessRows item={item} onDownload={onDownload} onCopyLink={onCopyLink} />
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
