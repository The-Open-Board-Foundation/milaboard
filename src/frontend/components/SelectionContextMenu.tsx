import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, Kbd, LockActionRow } from './ContextMenuActionRows';

export default function SelectionContextMenu({
  onCut, onCopy, onDuplicate, onDelete, showTrashShortcut, onMoveToBoard, canPaste, onPaste, canPasteStyles, onPasteStyles,
  selectionCanGroup, onGroupIntoColumn, selectionAllLocked, onToggleLock, lockDisabled, lockedLabel, cutDisabled,
  selectionHasUnsorted, onSendToFront, onSendToBack,
  selectionCanConnectWithLines, onConnectWithLines, onCopyToDocument
}: any) {
  return (
    <div className="w-full">
      {canPaste && <ContextMenuRow onClick={onPaste}><span>Paste</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>V</Kbd></span></ContextMenuRow>}
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} showTrashShortcut={showTrashShortcut} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} cutDisabled={cutDisabled} />
      {selectionCanGroup && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>
      </>}
      {onCopyToDocument && <ContextMenuRow onClick={onCopyToDocument}>Copy Notes to New Document</ContextMenuRow>}
      {selectionCanConnectWithLines && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={onConnectWithLines}>Connect with Lines</ContextMenuRow>
      </>}
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={selectionAllLocked} disabled={lockDisabled} onToggleLock={onToggleLock} lockedLabel={lockedLabel} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    </div>
  );
}
