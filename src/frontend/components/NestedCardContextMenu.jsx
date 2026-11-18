import { useEffect, useState } from 'react';
import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives.jsx';
import { ClipboardActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from './ContextMenuActionRows.jsx';
import BoardReferenceMenuRows from './BoardReferenceMenuRows.jsx';
import LinkAddressContextMenuRow from './LinkAddressContextMenuRow.jsx';

export default function NestedCardContextMenu({
  item,
  onCopyLinkAddress,
  boardReferenceAvailable,
  onOpenInNewTab,
  onCopyBoardLink,
  onFindOriginalBoard,
  onCut,
  onCopy,
  onDuplicate,
  onCreateSyncedCopy,
  onDelete,
  onToggleLock,
  canPasteStyles,
  onPasteStyles,
  onConvertNoteOrDocument,
  onRename,
  templateMenuActive,
  canChangeBoardTemplate,
  getBoardTemplateState,
  onSetBoardTemplate
}) {
  const isBoardReference = item?.type === 'board' || item?.type === 'shortcut';
  const [templateState, setTemplateState] = useState(null);
  useEffect(() => {
    let current = true;
    if (!templateMenuActive || !canChangeBoardTemplate || item?.type !== 'board'
        || typeof getBoardTemplateState !== 'function') return () => { current = false; };
    Promise.resolve(getBoardTemplateState(item.id)).then(state => {
      if (current) setTemplateState(state ? { ...state, boardId: item.id } : null);
    }).catch(() => { if (current) setTemplateState(null); });
    return () => { current = false; };
  }, [canChangeBoardTemplate, getBoardTemplateState, item?.id, item?.type, templateMenuActive]);
  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        onCreateSyncedCopy={['note', 'document'].includes(item?.type) ? onCreateSyncedCopy : undefined}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      {item?.type === 'link' && onCopyLinkAddress && <LinkAddressContextMenuRow item={item} onCopy={onCopyLinkAddress} />}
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
          onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} />
      </>}
      {canChangeBoardTemplate && item?.type === 'board' && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow disabled={templateState?.boardId !== item.id || typeof onSetBoardTemplate !== 'function'}
          title={templateState?.boardId !== item.id ? 'Board status is loading or unavailable' : undefined}
          onClick={() => onSetBoardTemplate(item.id, !templateState.isTemplate, templateState.isTemplate)}>
          {templateState?.boardId === item.id && templateState.isTemplate ? 'Revert Template to Board' : 'Convert to Template'}
        </ContextMenuRow>
      </>}
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(item?.data?.locked)} onToggleLock={onToggleLock} />
      <ItemMetadataFooter data={item?.data} />
    </div>
  );
}
