import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives.jsx';
import {
  ClipboardActionRows,
  FlatLayerActionRows,
  ItemMetadataFooter,
  LockActionRow,
  RenameActionRow
} from './ContextMenuActionRows.jsx';

export default function ColumnNodeMenu({
  item, onCut, onCopy, onDuplicate, onDelete, onRename, onConvertColumn, onToggleLock,
  onSendToFront, onSendToBack, selectionHasUnsorted, canPasteStyles, onPasteStyles
}) {
  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      <RenameActionRow item={item} onRename={onRename} />
      <ContextMenuDivider margin={4} />
      <ContextMenuRow onClick={() => onConvertColumn(item)}>Convert to Board</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(item.data?.locked)} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
      <ItemMetadataFooter data={item.data} />
    </div>
  );
}
