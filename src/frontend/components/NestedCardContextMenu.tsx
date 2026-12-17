import { useEffect, useState } from 'react';
import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { ClipboardActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from './ContextMenuActionRows';
import BoardReferenceMenuRows from './BoardReferenceMenuRows';
import { LinkAddressContextMenuRow } from '../../cards/link/linkViews';
import { cardMenus } from '../tools/registry';

export default function NestedCardContextMenu({
  item,
  onCopyLinkAddress,
  linkImageAction,
  boardReferenceAvailable,
  onOpenInNewTab,
  onCopyBoardLink,
  onFindOriginalBoard,
  onCut,
  onCopy,
  onDuplicate,
  onCreateSyncedCopy,
  onDelete, showTrashShortcut,
  onToggleLock,
  canPasteStyles,
  onPasteStyles,
  onMoveToBoard,
  onConvertNoteOrDocument,
  onRename,
  templateMenuActive,
  canChangeBoardTemplate,
  getBoardTemplateState,
  onSetBoardTemplate
}: any) {
  const menu = cardMenus[item?.type];
  const [templateState, setTemplateState] = useState<any>(null);
  useEffect(() => {
    let current = true;
    if (!templateMenuActive || !canChangeBoardTemplate || !menu?.template
        || typeof getBoardTemplateState !== 'function') return () => { current = false; };
    Promise.resolve(getBoardTemplateState(item.id)).then(state => {
      if (current) setTemplateState(state ? { ...state, boardId: item.id } : null);
    }).catch(() => { if (current) setTemplateState(null); });
    return () => { current = false; };
  }, [canChangeBoardTemplate, getBoardTemplateState, item?.id, menu?.template, templateMenuActive]);
  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} showTrashShortcut={showTrashShortcut} onMoveToBoard={onMoveToBoard}
        onCreateSyncedCopy={menu?.syncedCopy ? onCreateSyncedCopy : undefined}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      {menu?.copyLinkAddress && <>
        <ContextMenuDivider margin={4} />
        {linkImageAction}
        <LinkAddressContextMenuRow item={item} onCopy={onCopyLinkAddress} withDivider={false} />
      </>}
      {menu?.rename && <>
        <ContextMenuDivider margin={4} />
        <RenameActionRow item={item} onRename={onRename} />
      </>}
      {menu?.conversionLabel && onConvertNoteOrDocument && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={() => onConvertNoteOrDocument(item)}>{menu.conversionLabel}</ContextMenuRow>
      </>}
      {menu?.boardReference && <>
        <ContextMenuDivider />
        <BoardReferenceMenuRows item={item} available={boardReferenceAvailable}
          onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} />
      </>}
      {canChangeBoardTemplate && menu?.template && <>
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
