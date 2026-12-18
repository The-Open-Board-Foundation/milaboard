import UnsortedPanel from '../components/UnsortedPanel';
import { SECTION_UNSORTED } from '../../shared/domain/itemSections';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceUnsortedPanel({
  drawingMode, coordinatorBoardKey, interfaceScale, use24HourTime, tableLocale, currencyDefault, userSettings,
  isSpacePressed, showUnsortedPanel, presence, presentationActive, presentationSettings, presentationFocusItem,
  onFocusPresentationItem, onClearPresentationFocus, boardIdentity, taskAssignmentCopySource, setIsUnsortedOpen,
  closeUnsortedPanel, visibleUnsortedItems, dragVisualInput, columnDisplay, draggedTodoTask, draggedColumnCard,
  nestedSelection, setColumnCardSelection, setDrawingMode, boardRef, transform, gridSize, snapToGrid,
  canvasSettings, beginContentInteraction, endContentInteraction, isReadOnly, handleCardPointerDown,
  selectedItemIds, canSelectItems, handleUnsortedItemPointerDown, prepareUnsortedItemPointerDown,
  clearUnsortedSelection, boardAttachments, commentActions, boardAttachmentPath, filePreviewNavigation,
  childCounts, isDraggingOverUnsorted, unsortedItemDropPreview, openBoard, handleBoardReferenceGesture, theme,
  visualReadOnly, uploadFiles, handleTrashRestoreDrop, createUnsortedItemFromToolbar,
  createUnsortedColumnToolbarItem, setDropTargetColumnId, columnDropCard, dropTargetColumnId,
  dropTargetColumnIndex, handleUnsortedBoardToolbarDrop, updateBoardDropHover, clearBoardDropHover,
  commentToolbarDrop, toolbarEdgeScroll, activeToolbarDragType, activeToolbarDropType, activeToolbarDragToken,
  dropTargetBoardItemId, showItemContextMenu, canOpenUnsortedMenu, showUnsortedMenu, unsortedReveal,
  itemPresentationActorIdentity, showCardContextMenu, editingItemId, setAnyEditingItem, updateAnyItemData,
  deleteItem, searchNavigation
}: WorkspaceView['unsortedPanel']) {
  return (
    <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="UnsortedPanel">
            <UnsortedPanel
              key={coordinatorBoardKey}
              interfaceScale={interfaceScale}
              use24HourTime={use24HourTime}
              tableLocale={tableLocale}
              currencyDefault={currencyDefault}
              titleTodoLists={userSettings.titleTodoLists !== false}
              deleteCompletedTasks={userSettings.deleteCompletedTasks !== false}
              doubleClickNotes={userSettings.doubleClickNotes !== false}
              isSpacePressed={isSpacePressed}
              isOpen={showUnsortedPanel}
              reserveCanvasSpace
              onlineCount={new Set(Object.values<any>(presence || {}).map(member => member.userId)).size}
              presentationActive={presentationActive}
              presentationSettings={presentationSettings}
              presentationFocusItem={presentationFocusItem}
              onFocusPresentationItem={presentationActive ? onFocusPresentationItem : undefined}
              onClearPresentationFocus={onClearPresentationFocus}
              itemPresentationScope={boardIdentity}
              taskAssignmentCopySource={taskAssignmentCopySource}
              onOpen={() => setIsUnsortedOpen(true)}
              onClose={closeUnsortedPanel}
              items={visibleUnsortedItems}
              dragSlots={dragVisualInput?.unsortedSlots}
              columnDisplay={columnDisplay}
              draggedTodoTask={draggedTodoTask}
              draggedColumnCard={draggedColumnCard}
              nestedSelection={nestedSelection}
              setNestedSelection={setColumnCardSelection}
              drawingMode={drawingMode}
              setDrawingMode={setDrawingMode}
              boardRef={boardRef}
              transform={transform}
              resizeContext={{ gridSize, snapDelta: snapToGrid, snapEnabled: canvasSettings.snapToGrid, viewportScale: interfaceScale }}
              beginContentInteraction={beginContentInteraction}
              endContentInteraction={endContentInteraction}
              onCardDragStart={isReadOnly ? undefined : handleCardPointerDown}
              selectedItemIds={selectedItemIds}
              canSelectItems={canSelectItems}
              onItemPointerDown={canSelectItems ? handleUnsortedItemPointerDown : () => {}}
              onPrepareUnsortedItemPointerDown={prepareUnsortedItemPointerDown}
              onClearUnsortedSelection={clearUnsortedSelection}
              attachments={boardAttachments}
              commentActions={commentActions}
              attachmentBasePath={boardAttachmentPath}
              onOpenFilePreview={filePreviewNavigation.openFile}
              childCounts={childCounts}
              isDraggingOver={isDraggingOverUnsorted}
              itemDropPreview={unsortedItemDropPreview}
              openBoard={openBoard}
              onBoardReferenceGesture={handleBoardReferenceGesture}
              theme={theme}
              readOnly={visualReadOnly}
              onFilesDrop={isReadOnly ? undefined : (files: any) => uploadFiles(files, { section: SECTION_UNSORTED })}
              onTrashRestoreDrop={isReadOnly ? undefined : (event: any) => { void handleTrashRestoreDrop(event, SECTION_UNSORTED); }}
              onToolDrop={isReadOnly ? undefined : createUnsortedItemFromToolbar}
              onColumnToolDrop={isReadOnly ? undefined : createUnsortedColumnToolbarItem}
              onColumnToolHover={setDropTargetColumnId}
              columnDropCard={columnDropCard}
              dropTargetColumnId={dropTargetColumnId}
              dropTargetColumnIndex={dropTargetColumnIndex}
              onBoardToolbarDrop={isReadOnly ? undefined : handleUnsortedBoardToolbarDrop}
              onBoardToolbarDragHover={isReadOnly ? undefined : updateBoardDropHover}
              onClearBoardToolbarDragHover={clearBoardDropHover}
              onCommentToolbarDragHover={commentToolbarDrop.hover}
              onCommentToolbarDrop={commentToolbarDrop.drop}
              onClearCommentToolbarDragHover={commentToolbarDrop.clear}
              toolbarEdgeScroll={toolbarEdgeScroll}
              activeToolbarDragType={activeToolbarDragType}
              activeToolbarDropType={activeToolbarDropType}
              activeToolbarDragToken={activeToolbarDragToken}
              toolbarDropTargetItemId={dropTargetBoardItemId}
              onShowContextMenu={showItemContextMenu}
              onShowBlankContextMenu={canOpenUnsortedMenu ? showUnsortedMenu : undefined}
              revealTarget={unsortedReveal?.boardKey === coordinatorBoardKey && unsortedReveal?.actor === itemPresentationActorIdentity
                ? unsortedReveal : null}
              onShowCardContextMenu={showCardContextMenu}
              editingItemId={editingItemId}
              onSetEditingItem={setAnyEditingItem}
              onUpdateItemData={updateAnyItemData}
              onDeleteItem={deleteItem}
              searchContext={searchNavigation.searchContext}
            />
          </div>
  );
}
