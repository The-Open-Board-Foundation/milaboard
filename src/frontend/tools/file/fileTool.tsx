import { cardCapabilities } from '../cardCapabilities';
import { Captions, FileText, FileUp, ImagePlus } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { FileCard } from '../../features/files/FileCard';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from '../../components/ContextMenuActionRows';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardProps, CardDefinition, CardSidebarDefinition, ToolContext, ToolItem, SidebarControlProps, ItemMenuProps } from '../cardConfiguration';

export const imageToolbar = { type: 'image', label: 'Add image', icon: ImagePlus, draggable: false, action: 'image', available: true, settingsGroup: 'actions' } as const;
export const fileToolbar = { type: 'upload', label: 'Upload', icon: FileUp, draggable: false, action: 'upload', available: true, settingsGroup: 'actions' } as const;
export const fileSidebar: CardSidebarDefinition = { colorControl: 'none',
  selected: slots => <><FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.shared}</>,
  editing: slots => <>{slots.shared}<FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.formatting}</>
};

export function FileCaptionControl({ presentation, disabled }: SidebarControlProps) {
  return presentation.toggleCaption ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled || !presentation.captionAvailable} onToggle={presentation.toggleCaption} /> : null;
}

export class FileTool extends BoardTool {
  constructor() { super('file', 'File', <FileText size={ICON_SIZE.xl} />); }

  getInitialData() { return { ...getDefaultItemDimensions(this.type), width: 338, height: 103, attachmentId: null, title: '' }; }

  onDoubleClick() {}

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
  onSendToFront,
  onSendToBack
}: ItemMenuProps & { readOnly?: boolean; nested?: boolean }) {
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

export const fileCard: CardDefinition = { type: 'file', capabilities: cardCapabilities.file, component: FileCardView, sidebar: fileSidebar, createTool: () => new FileTool(), toolbar: fileToolbar };
