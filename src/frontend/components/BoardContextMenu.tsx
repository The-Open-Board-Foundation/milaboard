import { getColumnCardContentWidth, getItemDimensions } from '../../shared/domain/itemGeometry';
import { hasProtectedNoteContent } from '../lib/noteTrashProtection';
import type { ItemData, ToolItem } from '../tools/cardConfiguration';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Check, ChevronRight
} from 'lucide-react';
import { cardMenus, contextMenuCreatables, filePlaceholderMenuAction, isSupportedUnsortedToolbarDrop } from '../tools/registry';
import { BoardNodeMenu } from '../../cards/board/boardViews';
import { NoteSidebarMenu } from '../../cards/note/noteViews';
import GitHubAttachmentsControl from '../features/items/GitHubAttachmentsControl';
import {
  ContextMenuDivider,
  ContextMenuRow,
  ContextMenuSurface
} from './ContextMenuPrimitives';
import {
  ClipboardActionRows,
  FlatLayerActionRows,
  ItemMetadataFooter,
  Kbd,
  LockActionRow,
  RenameActionRow
} from './ContextMenuActionRows';
import ContextMenuDisclosure from './ContextMenuDisclosure';
import BoardReferenceMenuRows from './BoardReferenceMenuRows';
import { ColumnNodeMenu } from '../../cards/column/columnViews';
import NestedCardContextMenu from './NestedCardContextMenu';
import { FileContextMenu } from '../../cards/file/fileViews';
import { LinkAddressContextMenuRow, LinkImageContextMenuRow } from '../../cards/link/linkViews';
import SelectionContextMenu from './SelectionContextMenu';
import { usePopupPosition } from '../hooks/usePopupPosition';
import { focusContextMenu, handleContextMenuKeyDown } from './contextMenuKeyboard';
import { ICON_SIZE } from '../lib/uiScale';
import { FALLBACK_PICKER_HEX } from '../lib/colors';
import { isBoardReferenceType } from '../tools/cardCapabilities';

const UNSORTED_CREATABLES = contextMenuCreatables.filter(entry => isSupportedUnsortedToolbarDrop(entry.type));

const BOARD_BG_SWATCHES = ['#292929', '#f4f4f0', '#313f4a', '#353535', '#4f4f4f'];

function TypeConversionRow({ item, onConvert }: any) {
  const label = cardMenus[item?.type]?.conversionLabel;
  if (!label || !onConvert) return null;
  return <ContextMenuRow onClick={() => onConvert(item)}>{label}</ContextMenuRow>;
}

const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i;

const getBoardColorInputValue = (boardBackgroundColor: any) => {
  if (HEX_COLOR_PATTERN.test(boardBackgroundColor || '')) return boardBackgroundColor;
  const defaultBoardColor = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--mila-board-bg').trim();
  return HEX_COLOR_PATTERN.test(defaultBoardColor) ? defaultBoardColor : FALLBACK_PICKER_HEX;
};

const getMenuAriaLabel = (isNestedMenu: boolean, isItemMenu: boolean) => {
  if (isNestedMenu) return 'Card actions';
  return isItemMenu ? 'Item actions' : 'Board actions';
};

export default function BoardContextMenu({
  contextMenu, contextItem, boardBackgroundColor, gridStyle, onClose, onUndo, canUndo, onRedo, canRedo,
  selectedItems = [], selectionHasUnsorted = false, selectionCanStack = true, selectionCanGroup = false, selectionCanConnectWithLines = false, selectionAllLocked = false, nestedGroupHasLockedContainer = false,
  onUpdateItemData, onSendToFront, onSendToBack, onDuplicate, onCreateSyncedCopy, onDelete, onSelectAll,
  onCreateItem, doubleClickNotes = true, onSetBoardBackground, onToggleDotGrid, onResetBoardBackground, canResetBoardBackground = false, onOpenInNewTab, onCopy,
  onCut, onRename, onConvertColumn, onToggleLock, onGroupIntoColumn, onConnectWithLines, onCreateShortcut, readOnly = false,
  onCopyBoardLink, onFindOriginalBoard, boardReferenceAvailable = false, onDownloadFile, onCopyFileLink, onCopyLinkAddress,
  onConvertNoteOrDocument, onCopyToDocument, onMoveToBoard, canPaste = false, onPaste, canPasteStyles = false, onPasteStyles,
  canChangeBoardTemplate = false, getBoardTemplateState, onSetBoardTemplate, boardImages = [], gridSize,
  contextContainer, allowTrashShortcut = true, sidebarCardGitHub, sidebarTodoTaskActions, sidebarLinkActions
}: any) {
  const isUnsortedMenu = contextMenu.unsorted === true;
  const openerRef = useRef<HTMLElement | null>(null);
  const handedOffFocus = useRef(false);
  const createItem = (type: string, data?: ItemData, options?: { selectOnCreate: boolean }) => {
    handedOffFocus.current = true;
    const target = contextMenu.creationFocusTarget ?? openerRef.current;
    if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
    onCreateItem(type, data, options);
  };
  const contextContainerLocked = Boolean(contextContainer?.data?.locked);
  const stackBlocked = selectionHasUnsorted || !selectionCanStack;
  const [submenu, setSubmenu] = useState<'create' | 'background' | null>(null);
  const submenuProps = (id: 'create' | 'background') => ({
    open: submenu === id,
    onEscape: onClose,
    onOpenChange: (open: boolean) => setSubmenu(current => open ? id : current === id ? null : current)
  });
  const updateContextData = (change: (data: ItemData) => ItemData) => {
    const { columnId, itemId } = contextMenu;
    if (readOnly || contextContainerLocked || contextItem?.data?.locked || !itemId || !onUpdateItemData) return;
    const updated = onUpdateItemData(columnId || itemId, (data: ItemData) => {
      if (data.locked) return data;
      if (!columnId) return change(data);
      if (!Array.isArray(data.cards)) return data;
      let changed = false;
      const cards = data.cards.map((card: ToolItem) => {
        if (card.id !== itemId || card.type !== contextItem.type || card.data.locked) return card;
        const next = change(card.data);
        if (next === card.data) return card;
        changed = true;
        return { ...card, data: { ...next, modifiedAt: Date.now() } };
      });
      return changed ? { ...data, cards } : data;
    });
    if (updated !== false) onClose();
  };
  const showTrashShortcut = allowTrashShortcut && !contextMenu.sidebarColumnMenu && !contextMenu.sidebarBoardMenu
    && !hasProtectedNoteContent(contextItem);
  const linkImageAction = !contextContainerLocked && onUpdateItemData
    ? <LinkImageContextMenuRow item={contextItem} images={boardImages} update={updateContextData} /> : null;
  const renderMenuRows = () => {
    if (contextMenu.nestedGroup && sidebarCardAnchor && !readOnly && selectedItems.length > 1
        && selectedItems.every((item: ToolItem) => item.type === 'note')) return (
      <>
        {onCopyToDocument && <ContextMenuRow onClick={onCopyToDocument}>Copy Notes to New Document</ContextMenuRow>}
        <LockActionRow locked={selectionAllLocked} disabled={nestedGroupHasLockedContainer}
          lockedLabel="Unlock Position" onToggleLock={onToggleLock} />
      </>
    );
    if (contextMenu.nestedGroup) return !readOnly && selectedItems.length > 1 ? (
      <SelectionContextMenu onCopy={onCopy} onCut={onCut} onDuplicate={onDuplicate} onDelete={onDelete}
        onMoveToBoard={onMoveToBoard} onCopyToDocument={onCopyToDocument}
        showTrashShortcut={showTrashShortcut && !selectedItems.some(hasProtectedNoteContent)}
        selectionAllLocked={selectionAllLocked} onToggleLock={onToggleLock}
        lockDisabled={nestedGroupHasLockedContainer} lockedLabel="Unlock Position"
        cutDisabled={nestedGroupHasLockedContainer || selectedItems.some((item: ToolItem) => item.data?.locked)} selectionHasUnsorted />
    ) : null;
    if (readOnly && isBoardItemMenu) return (
      <BoardReferenceMenuRows item={contextItem} available={boardReferenceAvailable} onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} />
    );
    if (isMultiSelectionMenu) return (
      <SelectionContextMenu showTrashShortcut={showTrashShortcut && !selectedItems.some(hasProtectedNoteContent)} onMoveToBoard={onMoveToBoard} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        canPaste={canPaste && selectedItems.every((item: any) => item.type === 'column')} onPaste={onPaste}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} selectionCanGroup={selectionCanGroup}
        selectionCanConnectWithLines={selectionCanConnectWithLines} onConnectWithLines={onConnectWithLines} onCopyToDocument={onCopyToDocument}
        onGroupIntoColumn={onGroupIntoColumn} selectionAllLocked={selectionAllLocked} onToggleLock={onToggleLock}
        selectionHasUnsorted={stackBlocked} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    );
    if (isFileItemMenu) return (
      <FileContextMenu showTrashShortcut={showTrashShortcut} locked={contextContainerLocked} gridSize={gridSize}
        frameWidth={contextContainer ? getColumnCardContentWidth(getItemDimensions(contextContainer).width) : undefined}
        update={onUpdateItemData ? updateContextData : undefined} onClose={onClose} item={contextItem} onMoveToBoard={onMoveToBoard} readOnly={readOnly} nested={Boolean(contextMenu.columnId)}
        onGroupIntoColumn={selectionCanGroup ? onGroupIntoColumn : undefined}
        selectionHasUnsorted={stackBlocked} onRename={onRename} onDownload={onDownloadFile}
        onCopyLink={onCopyFileLink} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate}
        onDelete={onDelete} onToggleLock={onToggleLock} canPasteStyles={canPasteStyles}
        onPasteStyles={onPasteStyles} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    );
    if (readOnly && contextItem?.type === 'link') return (
      <div className="w-full">
        <LinkAddressContextMenuRow item={contextItem} onCopy={onCopyLinkAddress} withDivider={false} />
        <ItemMetadataFooter data={contextItem?.data} />
      </div>
    );
    if (readOnly && isItemMenu) return (
      <div className="w-full"><ItemMetadataFooter data={contextItem?.data} /></div>
    );
    return renderEditableMenuRows();
  };

  const renderEditableMenuRows = () => {
    if (sidebarCardAnchor && contextItem?.type === 'link') return (
      <div className="w-full">
        {linkImageAction}
        <LinkAddressContextMenuRow item={contextItem} onCopy={onCopyLinkAddress} withDivider={false} />
        <LockActionRow locked={Boolean(contextItem.data?.locked)} disabled={contextContainerLocked} onToggleLock={onToggleLock} />
        <FlatLayerActionRows selectionHasUnsorted={stackBlocked} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
        {(sidebarLinkActions?.onPreview || sidebarLinkActions?.onDisplayInfo || sidebarCardGitHub) && <ContextMenuDivider />}
        {sidebarLinkActions?.onPreview && <ContextMenuRow role="menuitemcheckbox" aria-checked={sidebarLinkActions.previewActive}
          onClick={() => { sidebarLinkActions.onPreview(); onClose(); }}>Preview</ContextMenuRow>}
        {sidebarLinkActions?.onDisplayInfo && <ContextMenuRow role="menuitemcheckbox" aria-checked={sidebarLinkActions.infoVisible}
          onClick={() => { sidebarLinkActions.onDisplayInfo(); onClose(); }}>Link info</ContextMenuRow>}
        {sidebarCardGitHub && <GitHubAttachmentsControl {...sidebarCardGitHub} menu />}
        <ItemMetadataFooter data={contextItem.data} />
      </div>
    );
    if (sidebarCardAnchor && (contextItem?.type === 'table' || contextItem?.type === 'todo')) return (
      <div className="w-full">
        <LockActionRow locked={Boolean(contextItem.data?.locked)} disabled={contextContainerLocked} onToggleLock={onToggleLock} />
        <FlatLayerActionRows selectionHasUnsorted={stackBlocked} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
        {sidebarTodoTaskActions && <>
          <ContextMenuDivider />
          {sidebarTodoTaskActions.onToggleDueDate && <ContextMenuRow
            disabled={sidebarTodoTaskActions.disabled || contextContainerLocked}
            onClick={() => { sidebarTodoTaskActions.onToggleDueDate(!sidebarTodoTaskActions.dueVisible); onClose(); }}>
            Due date
          </ContextMenuRow>}
          {sidebarTodoTaskActions.onAssign && <ContextMenuRow disabled={sidebarTodoTaskActions.disabled || contextContainerLocked}
            onClick={() => { sidebarTodoTaskActions.onAssign(); onClose(); }}>Assign</ContextMenuRow>}
        </>}
        {sidebarCardGitHub && <><ContextMenuDivider /><GitHubAttachmentsControl {...sidebarCardGitHub} menu /></>}
        <ItemMetadataFooter data={contextItem.data} />
      </div>
    );
    if (sidebarCardAnchor && contextItem?.type === 'note' && !isNestedMenu) return (
      <NoteSidebarMenu item={contextItem} onConvert={onConvertNoteOrDocument} onToggleLock={onToggleLock}
        selectionHasUnsorted={stackBlocked} onSendToFront={onSendToFront} onSendToBack={onSendToBack}
        github={sidebarCardGitHub && <GitHubAttachmentsControl {...sidebarCardGitHub} menu />} />
    );
    if (isNestedMenu) return <>
      {sidebarCardGitHub && <GitHubAttachmentsControl {...sidebarCardGitHub} menu />}
      <NestedCardContextMenu showTrashShortcut={showTrashShortcut} linkImageAction={linkImageAction} item={contextItem} onMoveToBoard={onMoveToBoard} boardReferenceAvailable={boardReferenceAvailable}
        onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} onCut={onCut} onCopy={onCopy}
      onDuplicate={onDuplicate} onCreateSyncedCopy={onCreateSyncedCopy} onDelete={onDelete} onToggleLock={onToggleLock}
      onCopyLinkAddress={onCopyLinkAddress}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} onConvertNoteOrDocument={onConvertNoteOrDocument} onRename={onRename}
        templateMenuActive={contextMenu.visible} canChangeBoardTemplate={canChangeBoardTemplate}
        getBoardTemplateState={getBoardTemplateState} onSetBoardTemplate={onSetBoardTemplate} />
    </>;
    if (isBoardItemMenu) return (
      <BoardNodeMenu showTrashShortcut={showTrashShortcut} contextItem={contextItem} onMoveToBoard={onMoveToBoard} templateMenuActive={contextMenu.visible} sidebarMenu={contextMenu.sidebarBoardMenu}
        canChangeBoardTemplate={canChangeBoardTemplate} getBoardTemplateState={getBoardTemplateState} onSetBoardTemplate={onSetBoardTemplate}
        boardReferenceAvailable={boardReferenceAvailable} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} selectionHasUnsorted={stackBlocked} canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} onUpdateItemData={onUpdateItemData} onOpenInNewTab={onOpenInNewTab} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} onRename={onRename} onGroupIntoColumn={selectionCanGroup ? onGroupIntoColumn : undefined} onToggleLock={onToggleLock} onSendToFront={onSendToFront} onSendToBack={onSendToBack} onCreateShortcut={onCreateShortcut} />
    );
    if (isColumnItemMenu) return (
      <ColumnNodeMenu showTrashShortcut={showTrashShortcut} item={contextItem} sidebarMenu={contextMenu.sidebarColumnMenu} onMoveToBoard={onMoveToBoard} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        onRename={onRename} onConvertColumn={onConvertColumn} onToggleLock={onToggleLock}
        onSendToFront={onSendToFront} onSendToBack={onSendToBack} selectionHasUnsorted={stackBlocked}
        canPaste={canPaste} onPaste={onPaste} canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
    );
    if (isItemMenu) return renderItemActionRows();
    return renderBoardActionRows();
  };

  const renderItemActionRows = () => (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} showTrashShortcut={showTrashShortcut}
        onCreateSyncedCopy={itemMenu?.syncedCopy ? onCreateSyncedCopy : undefined} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      {itemMenu?.copyLinkAddress && <>
        <ContextMenuDivider margin={4} />
        {linkImageAction}
        <LinkAddressContextMenuRow item={contextItem} onCopy={onCopyLinkAddress} withDivider={false} />
      </>}
      {itemMenu?.rename && <>
        <ContextMenuDivider margin={4} />
        <RenameActionRow item={contextItem} onRename={onRename} />
      </>}
      {selectionCanGroup && <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>}
      {itemMenu?.conversionLabel && <>
        <ContextMenuDivider margin={4} />
        <TypeConversionRow item={contextItem} onConvert={onConvertNoteOrDocument} />
      </>}
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={selectionAllLocked} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={stackBlocked} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
      <ItemMetadataFooter data={contextItem?.data} />
    </div>
  );

  const renderBoardActionRows = () => (
    <div className="w-full">
      {canPaste && <ContextMenuRow onClick={onPaste}><span>Paste</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>V</Kbd></span></ContextMenuRow>}
      {canUndo && <ContextMenuRow onClick={onUndo}><span>Undo</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>Z</Kbd></span></ContextMenuRow>}
      {canRedo && <ContextMenuRow onClick={onRedo}><span>Redo</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>⇧</Kbd><Kbd>Z</Kbd></span></ContextMenuRow>}
      {(canPaste || canUndo || canRedo) && <ContextMenuDivider margin={6} />}
      {onSelectAll && <>
        <ContextMenuRow onClick={onSelectAll}><span>Select All</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>A</Kbd></span></ContextMenuRow>
        <ContextMenuDivider margin={6} />
      </>}
      <ContextMenuDisclosure {...submenuProps('create')} label={<><span>Create New…</span><ChevronRight size={ICON_SIZE.sm} /></>}>
        {(isUnsortedMenu ? UNSORTED_CREATABLES : contextMenuCreatables).map(entry => <ContextMenuRow key={entry.type} onClick={() => createItem(entry.type)}>
          <span>{entry.label}</span>
          {!isUnsortedMenu && entry.type === 'note' && doubleClickNotes && <span className="ml-auto text-ui-xs"><Kbd>Double-click</Kbd></span>}
        </ContextMenuRow>)}
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={() => createItem(filePlaceholderMenuAction.type, filePlaceholderMenuAction.data, {
          selectOnCreate: filePlaceholderMenuAction.selectOnCreate
        })}>{filePlaceholderMenuAction.label}</ContextMenuRow>
      </ContextMenuDisclosure>
      {!isUnsortedMenu && <>
        <ContextMenuDivider margin={6} />
        <ContextMenuDisclosure {...submenuProps('background')} id="board-background-options" label={<><span>Change Board Background</span><ChevronRight size={ICON_SIZE.sm} /></>}>
          <div className="flex items-center gap-1.25 px-1 py-1">
            {BOARD_BG_SWATCHES.map((color) => <button type="button" role="menuitem" tabIndex={-1} key={color} aria-label={`Set board background ${color}`} aria-pressed={boardBackgroundColor === color} className={`h-5 w-5 rounded-full border border-[var(--mila-ctx-border)] ${boardBackgroundColor === color ? 'ring-2 ring-accent ring-offset-1' : ''}`} style={{ backgroundColor: color }} onClick={() => onSetBoardBackground(color)} />)}
          </div>
          <label className="relative flex h-7 w-full cursor-pointer items-center px-2 text-left text-ui-md focus-within:outline focus-within:outline-2 focus-within:outline-accent">
            Choose Custom Color...
            <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Choose custom board background color" value={boardColorInputValue} onChange={(event) => onSetBoardBackground(event.target.value)} />
          </label>
          <ContextMenuDivider />
          <ContextMenuRow onClick={onToggleDotGrid}><span>Show Dot Grid</span>{gridStyle === 'dots' && <Check size={ICON_SIZE.md} className="ml-auto" />}</ContextMenuRow>
          {canResetBoardBackground && <><ContextMenuDivider /><ContextMenuRow onClick={onResetBoardBackground}>Revert to Default</ContextMenuRow></>}
        </ContextMenuDisclosure>
      </>}
    </div>
  );

  const menuRef = useRef(null);
  const sidebarCardAnchor = contextMenu.sidebarCardAnchor as HTMLElement | undefined;
  usePopupPosition({
    popupRef: menuRef, anchorElement: sidebarCardAnchor, gap: 4, x: contextMenu.x, y: contextMenu.y,
    placement: contextMenu.fromPoint ? 'point' : undefined
  });
  const isBoardItemMenu = Boolean(contextMenu.itemId && isBoardReferenceType(contextItem?.type));
  const isNestedMenu = Boolean(contextMenu.columnId);
  const isItemMenu = Boolean(contextMenu.itemId);
  const isFileItemMenu = isItemMenu && contextItem?.type === 'file';
  const isColumnItemMenu = isItemMenu && contextItem?.type === 'column';
  const isMultiSelectionMenu = !readOnly && isItemMenu && !isNestedMenu && selectedItems.length > 1;
  const itemMenu = cardMenus[contextItem?.type];
  const boardColorInputValue = isUnsortedMenu ? undefined : getBoardColorInputValue(boardBackgroundColor);
  useLayoutEffect(() => {
    const opener = sidebarCardAnchor ?? document.activeElement;
    openerRef.current = opener instanceof HTMLElement ? opener : null;
    handedOffFocus.current = false;
    focusContextMenu(menuRef.current, contextMenu.pointerOpened === true);
    return () => {
      if (handedOffFocus.current) return;
      const restoreFocus = () => {
        if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) {
          opener.focus({ preventScroll: true });
        }
      };
      if (sidebarCardAnchor) queueMicrotask(restoreFocus);
      else requestAnimationFrame(restoreFocus);
    };
  }, [sidebarCardAnchor, contextMenu]);

  const handleMenuKeyDown = (event: any) => handleContextMenuKeyDown(event, menuRef.current, { onClose });

  return (
    <>
      <div className="fixed inset-0 z-panel" onPointerDown={onClose} onContextMenu={(event) => { event.preventDefault(); onClose(); }} />
      <ContextMenuSurface ref={menuRef} className="fixed z-float" aria-label={contextMenu.nestedGroup ? 'Selected card actions' : sidebarCardAnchor ? contextItem?.type === 'table' ? 'Table actions' : contextItem?.type === 'todo' ? 'To-do actions' : contextItem?.type === 'link' ? 'Link actions' : 'Note actions' : isUnsortedMenu ? 'Unsorted actions' : getMenuAriaLabel(isNestedMenu, isItemMenu)} onKeyDown={handleMenuKeyDown} onPointerDown={(event) => event.stopPropagation()}>
        <div className="mila-menu-collection">{renderMenuRows()}</div>
      </ContextMenuSurface>
    </>
  );
}
