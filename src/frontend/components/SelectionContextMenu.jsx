import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives.jsx';
import { ClipboardActionRows, FlatLayerActionRows, LockActionRow } from './ContextMenuActionRows.jsx';

export default function SelectionContextMenu({
  onCut, onCopy, onDuplicate, onDelete, canPasteStyles, onPasteStyles,
  selectionCanGroup, onGroupIntoColumn, selectionAllLocked, onToggleLock,
  selectionHasUnsorted, onSendToFront, onSendToBack,
  selectionCanConnectWithLines, onConnectWithLines
}) {
  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      {selectionCanGroup && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>
      </>}
      {selectionCanConnectWithLines && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={onConnectWithLines}>Connect with Lines</ContextMenuRow>
      </>}
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={selectionAllLocked} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    </div>
  );
}
