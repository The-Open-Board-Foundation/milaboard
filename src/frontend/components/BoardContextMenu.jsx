import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check, ChevronRight, Palette
} from 'lucide-react';
import { contextMenuCreatables, filePlaceholderMenuAction } from '../tools/registry.jsx';
import { boardIconOptions, boardColorOptions } from '../lib/boardOptions.js';
import {
  ContextMenuDivider,
  ContextMenuRow,
  ContextMenuSurface
} from './ContextMenuPrimitives.jsx';
import {
  ClipboardActionRows,
  FlatLayerActionRows,
  ItemMetadataFooter,
  Kbd,
  LockActionRow,
  RenameActionRow
} from './ContextMenuActionRows.jsx';
import ContextMenuDisclosure from './ContextMenuDisclosure.jsx';
import BoardReferenceMenuRows from './BoardReferenceMenuRows.jsx';
import ColumnNodeMenu from './ColumnNodeMenu.jsx';
import NestedCardContextMenu from './NestedCardContextMenu.jsx';
import FileContextMenu from './FileContextMenu.jsx';
import LinkAddressContextMenuRow from './LinkAddressContextMenuRow.jsx';
import SelectionContextMenu from './SelectionContextMenu.jsx';
import { usePopupPosition } from '../hooks/usePopupPosition.js';
import { focusFirstMenuControl, handleContextMenuKeyDown } from './contextMenuKeyboard.js';

const BOARD_BG_SWATCHES = ['#292929', '#f4f4f0', '#313f4a', '#353535', '#4f4f4f'];

function BoardNodeMenu({
  contextItem, onUpdateItemData, onOpenInNewTab, onCopyBoardLink, boardReferenceAvailable, onCut, onCopy, onDuplicate,
  onFindOriginalBoard, onDelete, onRename, onGroupIntoColumn, onToggleLock, onSendToFront,
  onSendToBack, onCreateShortcut, selectionHasUnsorted, canPasteStyles, onPasteStyles,
  templateMenuActive, canChangeBoardTemplate, getBoardTemplateState, onSetBoardTemplate
}) {
  const data = contextItem.data || {};
  const [templateState, setTemplateState] = useState(null);

  useEffect(() => {
    let current = true;
    if (!templateMenuActive || !canChangeBoardTemplate || contextItem.type !== 'board'
        || typeof getBoardTemplateState !== 'function') return () => { current = false; };
    Promise.resolve(getBoardTemplateState(contextItem.id)).then(state => {
      if (current) setTemplateState(state || null);
    }).catch(() => { if (current) setTemplateState(null); });
    return () => { current = false; };
  }, [canChangeBoardTemplate, contextItem.id, contextItem.type, getBoardTemplateState, templateMenuActive]);

  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      <RenameActionRow item={contextItem} onRename={onRename} />
      <BoardReferenceMenuRows item={contextItem} available={boardReferenceAvailable} onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onCreateShortcut={onCreateShortcut} onFindOriginalBoard={onFindOriginalBoard} />
      <ContextMenuDivider margin={4} />
      <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(data.locked)} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
      <ContextMenuDivider margin={4} />
      <ContextMenuDisclosure id="board-icon-color-options" label={<><span>Edit Icon &amp; Color</span><ChevronRight size={14} /></>}>
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ opacity: 0.7 }}><Palette size={13} /> Color</div>
          <div className="grid grid-cols-8 gap-1.5">
            {boardColorOptions.map((color) => (
              <button type="button" role="menuitem" tabIndex={-1} key={color} aria-label={`Set board color ${color}`} aria-pressed={data.color === color} className={`h-6 w-6 rounded-full border border-transparent hover:scale-110 ${data.color === color ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`} style={{ backgroundColor: color }} onClick={() => onUpdateItemData(contextItem.id, { ...data, color, secondaryColor: null, autoColorIndex: null })} />
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ opacity: 0.7 }}>Icon</div>
          <div className="grid grid-cols-4 gap-1.5">
            {boardIconOptions.map((option) => {
              const Icon = option.icon;
              return <button type="button" role="menuitem" tabIndex={-1} key={option.value} aria-label={`Set board icon ${option.label}`} aria-pressed={data.icon === option.value} className={`flex h-8 items-center justify-center rounded border ${data.icon === option.value ? 'border-blue-400 text-blue-400' : 'border-transparent'}`} onClick={() => onUpdateItemData(contextItem.id, { ...data, icon: option.value })}><Icon size={16} /></button>;
            })}
          </div>
        </div>
      </ContextMenuDisclosure>
      <ContextMenuDivider margin={4} />
      {canChangeBoardTemplate && contextItem.type === 'board' && <ContextMenuRow
        disabled={!templateState || typeof onSetBoardTemplate !== 'function'}
        title={!templateState ? 'Board status is loading or unavailable' : undefined}
        onClick={() => onSetBoardTemplate(contextItem.id, !templateState.isTemplate, templateState.isTemplate)}
      >{templateState?.isTemplate ? 'Revert Template to Board' : 'Convert to Template'}</ContextMenuRow>}
      <ItemMetadataFooter data={data} />
    </div>
  );
}

function TypeConversionRow({ item, onConvert }) {
  if (!['note', 'document'].includes(item?.type) || !onConvert) return null;
  return <ContextMenuRow onClick={() => onConvert(item)}>{item.type === 'note' ? 'Convert to Document' : 'Convert to Note'}</ContextMenuRow>;
}

export default function BoardContextMenu({
  contextMenu, contextItem, boardBackgroundColor, gridStyle, onClose, onUndo, canUndo, onRedo, canRedo,
  selectedItems = [], selectionHasUnsorted = false, selectionCanGroup = false, selectionCanConnectWithLines = false, selectionAllLocked = false,
  onUpdateItemData, onSendToFront, onSendToBack, onDuplicate, onCreateSyncedCopy, onDelete, onSelectAll,
  onCreateItem, onSetBoardBackground, onToggleDotGrid, onResetBoardBackground, canResetBoardBackground = false, onOpenInNewTab, onCopy,
  onCut, onRename, onConvertColumn, onToggleLock, onGroupIntoColumn, onConnectWithLines, onCreateShortcut, readOnly = false,
  onCopyBoardLink, onFindOriginalBoard, boardReferenceAvailable = false, onDownloadFile, onCopyFileLink, onCopyLinkAddress,
  onConvertNoteOrDocument, canPaste = false, onPaste, canPasteStyles = false, onPasteStyles,
  canChangeBoardTemplate = false, getBoardTemplateState, onSetBoardTemplate
}) {
  const menuRef = useRef(null);
  usePopupPosition({ popupRef: menuRef, x: contextMenu.x, y: contextMenu.y });
  const isBoardItemMenu = Boolean(contextMenu.itemId && (contextItem?.type === 'board' || contextItem?.type === 'shortcut'));
  const isNestedMenu = Boolean(contextMenu.columnId);
  const isItemMenu = Boolean(contextMenu.itemId);
  const isFileItemMenu = isItemMenu && contextItem?.type === 'file';
  const isColumnItemMenu = isItemMenu && contextItem?.type === 'column';
  const isMultiSelectionMenu = !readOnly && isItemMenu && !isNestedMenu && selectedItems.length > 1;
  const boardColorInputValue = /^#[\da-f]{6}$/i.test(boardBackgroundColor || '') ? boardBackgroundColor : '#292929';
  useLayoutEffect(() => {
    focusFirstMenuControl(menuRef.current);
  }, []);

  const handleMenuKeyDown = (event) => handleContextMenuKeyDown(event, menuRef.current, { onClose });

  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} onContextMenu={(event) => { event.preventDefault(); onClose(); }} />
      <ContextMenuSurface ref={menuRef} className="fixed z-50 w-[calc(256px*var(--mila-ui-scale))]" aria-label={isNestedMenu ? 'Card actions' : isItemMenu ? 'Item actions' : 'Board actions'} onKeyDown={handleMenuKeyDown} onPointerDown={(event) => event.stopPropagation()}>
        {readOnly && isBoardItemMenu ? (
          <BoardReferenceMenuRows item={contextItem} available={boardReferenceAvailable} onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} />
        ) : isMultiSelectionMenu ? (
          <SelectionContextMenu onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
            canPaste={canPaste && selectedItems.every(item => item.type === 'column')} onPaste={onPaste}
            canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} selectionCanGroup={selectionCanGroup}
            selectionCanConnectWithLines={selectionCanConnectWithLines} onConnectWithLines={onConnectWithLines}
            onGroupIntoColumn={onGroupIntoColumn} selectionAllLocked={selectionAllLocked} onToggleLock={onToggleLock}
            selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
        ) : isFileItemMenu ? (
          <FileContextMenu item={contextItem} readOnly={readOnly} nested={Boolean(contextMenu.columnId)}
            selectionHasUnsorted={selectionHasUnsorted} onRename={onRename} onDownload={onDownloadFile}
            onCopyLink={onCopyFileLink} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate}
            onDelete={onDelete} onToggleLock={onToggleLock} canPasteStyles={canPasteStyles}
            onPasteStyles={onPasteStyles} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
        ) : readOnly && contextItem?.type === 'link' ? (
          <div className="w-full">
            <LinkAddressContextMenuRow item={contextItem} onCopy={onCopyLinkAddress} withDivider={false} />
            <ItemMetadataFooter data={contextItem?.data} />
          </div>
        ) : readOnly && isItemMenu ? (
          <div className="w-full"><ItemMetadataFooter data={contextItem?.data} /></div>
        ) : isNestedMenu ? (
          <NestedCardContextMenu item={contextItem} boardReferenceAvailable={boardReferenceAvailable}
            onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} onCut={onCut} onCopy={onCopy}
          onDuplicate={onDuplicate} onCreateSyncedCopy={onCreateSyncedCopy} onDelete={onDelete} onToggleLock={onToggleLock}
          onCopyLinkAddress={onCopyLinkAddress}
            canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} onConvertNoteOrDocument={onConvertNoteOrDocument} onRename={onRename}
            templateMenuActive={contextMenu.visible} canChangeBoardTemplate={canChangeBoardTemplate}
            getBoardTemplateState={getBoardTemplateState} onSetBoardTemplate={onSetBoardTemplate} />
        ) : isBoardItemMenu ? (
          <BoardNodeMenu contextItem={contextItem} templateMenuActive={contextMenu.visible}
            canChangeBoardTemplate={canChangeBoardTemplate} getBoardTemplateState={getBoardTemplateState} onSetBoardTemplate={onSetBoardTemplate}
            boardReferenceAvailable={boardReferenceAvailable} onCopyBoardLink={onCopyBoardLink} onFindOriginalBoard={onFindOriginalBoard} selectionHasUnsorted={selectionHasUnsorted} canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} onUpdateItemData={onUpdateItemData} onOpenInNewTab={onOpenInNewTab} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} onRename={onRename} onGroupIntoColumn={onGroupIntoColumn} onToggleLock={onToggleLock} onSendToFront={onSendToFront} onSendToBack={onSendToBack} onCreateShortcut={onCreateShortcut} />
        ) : isColumnItemMenu ? (
          <ColumnNodeMenu item={contextItem} onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
            onRename={onRename} onConvertColumn={onConvertColumn} onToggleLock={onToggleLock}
            onSendToFront={onSendToFront} onSendToBack={onSendToBack} selectionHasUnsorted={selectionHasUnsorted}
            canPaste={canPaste} onPaste={onPaste} canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
        ) : isItemMenu ? (
          <div className="w-full">
            <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete}
              onCreateSyncedCopy={['note', 'document'].includes(contextItem?.type) ? onCreateSyncedCopy : undefined}
              canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
            {contextItem?.type === 'link' && onCopyLinkAddress && <LinkAddressContextMenuRow item={contextItem} onCopy={onCopyLinkAddress} />}
            {contextItem?.type === 'document' && <>
              <ContextMenuDivider margin={4} />
              <RenameActionRow item={contextItem} onRename={onRename} />
            </>}
            {['note', 'document'].includes(contextItem?.type) && <>
              <ContextMenuDivider margin={4} />
              <TypeConversionRow item={contextItem} onConvert={onConvertNoteOrDocument} />
            </>}
            <ContextMenuDivider margin={4} />
            <LockActionRow locked={selectionAllLocked} onToggleLock={onToggleLock} />
            <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
            <ItemMetadataFooter data={contextItem?.data} />
          </div>
        ) : (
          <div className="w-full">
            {canPaste && <ContextMenuRow onClick={onPaste}><span>Paste</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>V</Kbd></span></ContextMenuRow>}
            {canUndo && <ContextMenuRow onClick={onUndo}><span>Undo</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>Z</Kbd></span></ContextMenuRow>}
            {canRedo && <ContextMenuRow onClick={onRedo}><span>Redo</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>⇧</Kbd><Kbd>Z</Kbd></span></ContextMenuRow>}
            <ContextMenuRow onClick={onSelectAll}><span>Select All</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>A</Kbd></span></ContextMenuRow>
            <ContextMenuDivider margin={4} />
            {contextMenuCreatables.map((entry) => <ContextMenuRow key={entry.label} onClick={() => onCreateItem(entry.type)}>{entry.label}</ContextMenuRow>)}
            <ContextMenuDivider />
            <ContextMenuDisclosure id="board-background-options" label={<><span>Change Board Background...</span><ChevronRight size={14} /></>}>
              <div className="flex items-center gap-[calc(5px*var(--mila-ui-scale))] px-1 py-1">
                {BOARD_BG_SWATCHES.map((color) => <button type="button" role="menuitem" tabIndex={-1} key={color} aria-label={`Set board background ${color}`} aria-pressed={boardBackgroundColor === color} className={`h-5 w-5 rounded-full border border-[var(--mila-ctx-border)] ${boardBackgroundColor === color ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`} style={{ backgroundColor: color }} onClick={() => onSetBoardBackground(color)} />)}
              </div>
              <label className="relative flex h-[calc(28px*var(--mila-ui-scale))] w-full cursor-pointer items-center px-2 text-left text-[calc(13px*var(--mila-ui-scale))] focus-within:outline focus-within:outline-2 focus-within:outline-blue-400">
                Choose Custom Color...
                <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Choose custom board background color" value={boardColorInputValue} onChange={(event) => onSetBoardBackground(event.target.value)} />
              </label>
              <ContextMenuDivider />
              <ContextMenuRow onClick={onToggleDotGrid}><span>Show Dot Grid</span>{gridStyle === 'dots' && <Check size={15} className="ml-auto" />}</ContextMenuRow>
              {canResetBoardBackground && <><ContextMenuDivider /><ContextMenuRow onClick={onResetBoardBackground}>Revert to Default</ContextMenuRow></>}
            </ContextMenuDisclosure>
            <ContextMenuDivider />
            <ContextMenuRow onClick={() => onCreateItem(filePlaceholderMenuAction.type, filePlaceholderMenuAction.data, { selectOnCreate: filePlaceholderMenuAction.selectOnCreate })}>{filePlaceholderMenuAction.label}</ContextMenuRow>
          </div>
        )}
      </ContextMenuSurface>
    </>
  );
}
