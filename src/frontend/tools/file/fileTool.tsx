import { Captions, FileText, FileUp } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { FileCard } from '../../features/files/FileCard';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from '../../components/ContextMenuActionRows';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardSidebarDefinition } from '../cardConfiguration';

export const fileToolbar = { type: 'upload', label: 'Upload', icon: FileUp, draggable: false, action: 'upload', available: true, settingsGroup: 'actions' } as const;
export const fileSidebar: CardSidebarDefinition = {
  selected: slots => <><FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.shared}</>,
  editing: slots => <>{slots.shared}<FileCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.formatting}</>
};

export function FileCaptionControl({ presentation, disabled }: any) {
  return presentation.toggleCaption ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled || !presentation.captionAvailable} onToggle={presentation.toggleCaption} /> : null;
}

export class FileTool extends BoardTool {
  constructor() { super('file', 'File', <FileText size={ICON_SIZE.xl} />); }

  getInitialData() { return { ...getDefaultItemDimensions(this.type), width: 338, height: 103, attachmentId: null, title: '' }; }

  onDoubleClick() {}

  render(item: any, ctx: any) {
    const attachment = ctx.attachments instanceof Map
      ? ctx.attachments.get(item.data?.attachmentId)
      : ctx.attachments?.[item.data?.attachmentId];
    return <FileCard key={`${item.id}:${item.data?.attachmentId || ''}:${attachment?.createdAt || 'missing'}:${ctx.attachmentBasePath || ''}`} item={item} ctx={ctx} attachment={attachment} />;
  }
}

const FileAccessRows = ({ item, onDownload, onCopyLink }: any) => <>
  <ContextMenuRow onClick={() => onDownload?.(item)}>Download</ContextMenuRow>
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
  onSendToFront,
  onSendToBack
}: any) {
  const hasAttachment = typeof item?.data?.attachmentId === 'string' && Boolean(item.data.attachmentId);
  if (readOnly) {
    return <div className="w-full">
      {hasAttachment && <FileAccessRows item={item} onDownload={onDownload} onCopyLink={onCopyLink} />}
    </div>;
  }

  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      {hasAttachment && <>
        <RenameActionRow item={item} onRename={onRename} />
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
