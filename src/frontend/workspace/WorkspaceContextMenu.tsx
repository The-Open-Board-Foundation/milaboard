import BoardContextMenu from '../components/BoardContextMenu';
import { getAvailableBoardReferenceId } from '../lib/boardReferences';
import { sameNestedCommandSelection } from '../features/boards/nestedSelectionCommands';
import { SECTION_CANVAS, SECTION_UNSORTED, selectSectionItems } from '../../shared/domain/itemSections';
import { isArrowItem } from '../../shared/domain/itemTypes';
import { cardMenus } from '../tools/registry';
import { hasMenuInReadOnlyBoard } from '../tools/cardCapabilities';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceContextMenu({
  contextMenu, canOpenUnsortedMenu, coordinatorBoardKey, itemPresentationActorIdentity, visibleUnsortedItems,
  closeContextMenu, canUndo, historyReadOnly, runUnsortedAction, handleUndo, canRedo, handleRedo,
  clearAttachedThreadSelection, setNestedSelection, setSelectedItemIds, stateRef, createUnsortedItemFromToolbar,
  canPasteContextMenu, trashClipboard, copyCommands, contextItem, selectedItemPresentation,
  selectedPresentationDefinition, presentationActive, isReadOnly, contextSelection, contextSelectionHasUnsorted,
  contextSelectionCanGroup, canConnect, contextSelectionCanStack, contextSelectionAllLocked,
  nestedGroupHasLockedContainer, boardBackgroundColor, boardBackground, gridSize, boardImages, allItems,
  getSidebarGitHubProps, selectedLinkPreviewActive, selectedLinkPreviewAvailable, handleToggleLinkPreview,
  selectedLinkMediaOnlyPreferred, selectedLinkDisplayInfoAvailable, handleToggleLinkDisplayInfo, commentActions,
  drawingMode, boardTemplates, getBoardKeyboardShortcutsDisabled, updateItemData, sendSelectionToFront,
  sendSelectionToBack, duplicateSelection, deleteNestedCard, deleteSelection, selectAllItems,
  createFromContextMenu, userSettings, setBoardBackgroundColor, toggleDotGrid, resetBoardBackground,
  canvasSettings, backgroundValue, openBoardInNewTab, copyBoardLink, findOriginalBoard, childCounts,
  sharedBoardMode, accessRole, boardTrashed, getBoardTemplateState, setBoardTemplate, copySelection,
  cutSelection, renameItem, convertColumn, convertNoteOrDocument, copyToDocument, openMovePicker,
  toggleNestedCardLock, toggleLockSelection, groupSelectionIntoColumn, connectSelectionWithLines,
  createShortcut, downloadFile, copyFileLink, copyLinkAddress, canPasteStyles, toWorld
}: WorkspaceView['contextMenu']) {
  if (contextMenu.unsorted) {
    if (!contextMenu.visible || !canOpenUnsortedMenu || contextMenu.boardKey !== coordinatorBoardKey
        || contextMenu.actor !== itemPresentationActorIdentity) return null;
    const canSelectUnsorted = visibleUnsortedItems.some((item: any) => !isArrowItem(item));
    return <BoardContextMenu contextMenu={contextMenu} onClose={closeContextMenu}
      canUndo={canUndo && !historyReadOnly} onUndo={() => runUnsortedAction(handleUndo)}
      canRedo={canRedo && !historyReadOnly} onRedo={() => runUnsortedAction(handleRedo)}
      onSelectAll={canSelectUnsorted ? () => runUnsortedAction(() => {
        clearAttachedThreadSelection();
        setNestedSelection(null);
        setSelectedItemIds(selectSectionItems(stateRef.current.allItems, SECTION_UNSORTED)
          .filter(item => !isArrowItem(item)).map(item => item.id));
      }) : undefined}
      onCreateItem={(type: string, dataOverrides?: Record<string, unknown>, options?: { selectOnCreate?: boolean }) => {
        const initialFocus = document.activeElement;
        return runUnsortedAction(() => {
          createUnsortedItemFromToolbar(type, null, null, {
            dataOverrides, selectOnCreate: options?.selectOnCreate, reveal: true,
            focusEditor: document.activeElement === initialFocus
          });
        });
      }}
      canPaste={canPasteContextMenu}
      onPaste={() => {
        if (trashClipboard.tryPaste({ section: SECTION_UNSORTED })) {
          closeContextMenu();
        } else {
          void runUnsortedAction(() => {
            if (copyCommands.canPasteItems(null, SECTION_UNSORTED)) {
              copyCommands.run(copyCommands.paste({ section: SECTION_UNSORTED }));
            }
          });
        }
      }} />;
  }
  const matchesSidebarCard = contextMenu.sidebarCardAnchor && contextItem?.id === selectedItemPresentation?.itemId;
  const sidebarMenu = matchesSidebarCard ? cardMenus[contextItem?.type] : undefined;
  const taskActions = sidebarMenu?.sidebarTask && selectedItemPresentation
    ? selectedPresentationDefinition?.taskActions?.(selectedItemPresentation) : undefined;
  return (
    contextMenu.visible && !presentationActive && (!isReadOnly || hasMenuInReadOnlyBoard(contextItem?.type)) && (
            <BoardContextMenu
              contextMenu={contextMenu}
              contextItem={contextItem}
              selectedItems={contextSelection}
              selectionHasUnsorted={contextSelectionHasUnsorted}
              selectionCanGroup={contextSelectionCanGroup}
              selectionCanConnectWithLines={canConnect}
              selectionCanStack={contextSelectionCanStack}
              selectionAllLocked={contextSelectionAllLocked}
              nestedGroupHasLockedContainer={nestedGroupHasLockedContainer}
              boardBackgroundColor={boardBackgroundColor}
              gridStyle={boardBackground.gridStyle}
              gridSize={gridSize}
              boardImages={boardImages}
              contextContainer={contextMenu.columnId && allItems.find((item: any) => item.id === contextMenu.columnId)}
              sidebarCardGitHub={sidebarMenu?.sidebarGitHub
                ? getSidebarGitHubProps() : undefined}
              sidebarLinkActions={sidebarMenu?.sidebarLink ? {
                  previewActive: Boolean(selectedLinkPreviewActive),
                  onPreview: selectedLinkPreviewAvailable ? () => { void handleToggleLinkPreview(); } : undefined,
                  infoVisible: !selectedLinkMediaOnlyPreferred,
                  onDisplayInfo: selectedLinkDisplayInfoAvailable ? () => { void handleToggleLinkDisplayInfo(); } : undefined
                } : undefined}
              sidebarTodoTaskActions={taskActions ? {
                ...taskActions, disabled: !commentActions.canWriteItems || commentActions.hasPending
              } : undefined}
              allowTrashShortcut={!drawingMode && !boardTemplates.open && !getBoardKeyboardShortcutsDisabled(true)}
              onClose={closeContextMenu}
              onUndo={() => { handleUndo(); closeContextMenu(); }}
              canUndo={canUndo && !historyReadOnly && !drawingMode}
              onRedo={() => { handleRedo(); closeContextMenu(); }}
              canRedo={canRedo && !historyReadOnly && !drawingMode}
              onUpdateItemData={updateItemData}
              onSendToFront={sendSelectionToFront}
              onSendToBack={sendSelectionToBack}
              onDuplicate={() => {
                if (!contextMenu.nestedGroup || sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) duplicateSelection();
              }}
              onCreateSyncedCopy={cardMenus[contextItem?.type]?.syncedCopy
                ? () => copyCommands.run(copyCommands.createSyncedCopy(contextItem, contextMenu.columnId))
                : undefined}
              onDelete={contextMenu.nestedGroup || contextMenu.columnId
                ? () => { deleteNestedCard(contextMenu.nestedGroup ?? { columnId: contextMenu.columnId, cardId: contextMenu.itemId }); closeContextMenu(); }
                : deleteSelection}
              onSelectAll={selectAllItems}
              onCreateItem={createFromContextMenu}
              doubleClickNotes={userSettings.doubleClickNotes !== false}
              onSetBoardBackground={setBoardBackgroundColor}
              onToggleDotGrid={toggleDotGrid}
              onResetBoardBackground={resetBoardBackground}
              canResetBoardBackground={boardBackground.gridStyle !== canvasSettings.gridStyle || Boolean(backgroundValue?.color)}
              onOpenInNewTab={openBoardInNewTab}
              onCopyBoardLink={copyBoardLink}
              onFindOriginalBoard={findOriginalBoard}
              boardReferenceAvailable={Boolean(getAvailableBoardReferenceId(contextItem, childCounts))}
              canChangeBoardTemplate={!isReadOnly && !sharedBoardMode && accessRole === 'owner'
                && !boardTrashed && !presentationActive}
              getBoardTemplateState={getBoardTemplateState}
              onSetBoardTemplate={setBoardTemplate}
              onCopy={() => {
                if (contextMenu.nestedGroup && !sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) return;
                if (copySelection()) void copyCommands.writeClipboardToSystem();
              }}
              onCut={() => {
                if (contextMenu.nestedGroup && !sameNestedCommandSelection(contextMenu.nestedGroup, stateRef.current?.nestedSelection)) return;
                if (cutSelection()) void copyCommands.writeClipboardToSystem();
              }}
              onRename={contextMenu.columnId ? contextMenu.onRenameNested : renameItem}
              onConvertColumn={convertColumn}
              onConvertNoteOrDocument={convertNoteOrDocument}
              onCopyToDocument={copyToDocument}
              onMoveToBoard={!sharedBoardMode && accessRole === 'owner' ? openMovePicker : undefined}
              onToggleLock={contextMenu.nestedGroup || contextMenu.columnId
                ? () => { toggleNestedCardLock(contextMenu.nestedGroup ?? { columnId: contextMenu.columnId, cardId: contextMenu.itemId }); closeContextMenu(); }
                : toggleLockSelection}
              onGroupIntoColumn={groupSelectionIntoColumn}
              onConnectWithLines={connectSelectionWithLines}
              onCreateShortcut={createShortcut}
              onDownloadFile={downloadFile}
              onCopyFileLink={copyFileLink}
              onCopyLinkAddress={copyLinkAddress}
              canPasteStyles={canPasteStyles}
              canPaste={canPasteContextMenu}
              onPaste={() => {
                const options = contextMenu.itemId
                  ? { fromContextMenu: true, columnId: contextMenu.columnId ?? (contextItem?.type === 'column' ? contextItem.id : null) }
                  : { section: SECTION_CANVAS, point: toWorld({ clientX: contextMenu.x, clientY: contextMenu.y }), forceCanvas: true } as const;
                if (contextMenu.itemId || !trashClipboard.tryPaste(options)) copyCommands.run(copyCommands.paste(options));
                closeContextMenu();
              }}
              onPasteStyles={() => {
                copyCommands.run(copyCommands.pasteStyles());
                closeContextMenu();
              }}
              readOnly={isReadOnly}
            />
          )
  );
}
