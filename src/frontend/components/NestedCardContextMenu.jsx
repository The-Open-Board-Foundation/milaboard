import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives.jsx';
import { ClipboardActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from './ContextMenuActionRows.jsx';
import BoardReferenceMenuRows from './BoardReferenceMenuRows.jsx';

export default function NestedCardContextMenu({
  item,
  boardReferenceAvailable,
  onOpenInNewTab,
  onCopyBoardLink,
  onCut,
  onCopy,
  onDuplicate,
  onCreateSyncedCopy,
  onDelete,
  onToggleLock,
  canPasteStyles,
  onPasteStyles,
  onConvertNoteOrDocument,
  onRename
}) {
  const isBoardReference = item?.type === 'board' || item?.type === 'shortcut';
  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        onCreateSyncedCopy={['note', 'document'].includes(item?.type) ? onCreateSyncedCopy : undefined}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      {item?.type === 'document' && <>
        <ContextMenuDivider margin={4} />
        <RenameActionRow item={item} onRename={onRename} />
      </>}
      {['note', 'document'].includes(item?.type) && onConvertNoteOrDocument && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={() => onConvertNoteOrDocument(item)}>{item.type === 'note' ? 'Convert to Document' : 'Convert to Note'}</ContextMenuRow>
      </>}
      {isBoardReference && <>
        <ContextMenuDivider />
        <BoardReferenceMenuRows item={item} available={boardReferenceAvailable}
          onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} />
      </>}
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(item?.data?.locked)} onToggleLock={onToggleLock} />
      <ItemMetadataFooter data={item?.data} />
    </div>
  );
}
