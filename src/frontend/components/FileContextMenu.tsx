import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import {
  ClipboardActionRows,
  FlatLayerActionRows,
  ItemMetadataFooter,
  LockActionRow,
  RenameActionRow
} from './ContextMenuActionRows';

const FileAccessRows = ({ item, onDownload, onCopyLink }: any) => <>
  <ContextMenuRow onClick={() => onDownload?.(item)}>Download</ContextMenuRow>
  <ContextMenuRow onClick={() => onCopyLink?.(item)}>Copy Link to File</ContextMenuRow>
</>;

export default function FileContextMenu({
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
