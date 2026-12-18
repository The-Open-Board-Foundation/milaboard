import BoardCanvas from '../components/BoardCanvas';
import type { TouchPoint } from '../features/canvas/useCanvasTouchNavigation';
import { noopCanvasEdit } from './workspacePlacement';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceCanvas({
  isReadOnly, handleCanvasDragOver, handleCanvasDragLeave, handleDrop, deleteItem, setEditingItemId,
  setDrawingMode, updateItemData, handleResizePointerDown, handleLinkPointerDown, handleCardPointerDown,
  handleArrowCurvePointerDown, handleArrowAnchorPointerDown, handleArrowMovePointerDown, boardRef, attachBoard,
  transform, visibleCanvasItems, allItems, boardTemplates, presentationActive, presentationSettings,
  presentationFocusItem, onFocusPresentationItem, onClearPresentationFocus, finishPresentationFocusEdit,
  boardIdentity, taskAssignmentCopySource, columnLineCache, use24HourTime, tableLocale, currencyDefault,
  userSettings, columnDisplay, draggedTodoTask, draggedColumnCard, getItemDimensions, getSnapshotItemDimensions,
  canvasResizeContext, beginContentInteraction, endContentInteraction, reportItemSize, geometryVersion,
  hasCurrentMeasurement, boardAttachments, commentActions, boardAttachmentPath, filePreviewNavigation, gridSize,
  viewMode, boardBackground, boardBackgroundColor, cursorMode, selectedIdSet, nestedSelection, editingItemId,
  columnDropCard, dropTargetColumnId, dropTargetColumnIndex, dropTargetBoardItemId, dropTargetBreadcrumbBoardId,
  isDraggingOverTrash, isDraggingOverUnsorted, dragVisualInput, draggedIds, dragPointerType, dragMovementX,
  dragMovementY, drawingMode, removeDrawingStrokes, adapt, theme, childCounts, marqueeRef, marqueeHits,
  liveLinkRef, liveStrokeRef, handleBoardWheel, handlePointerCancel, setTransform, canNavigateCanvas,
  moveTouchViewport, manualZoomMinScale, isTouchDragActive, documentSize, documentOrigin, panBy,
  handlePointerDown, handleSpacePanPointerDown, suppressSpacePanClick, suppressSpacePanDoubleClick,
  handleLivePointerMove, handlePointerUp, handleLivePointerLeave, handleDoubleClick, setNestedSelection,
  setContextMenu, canSelectItems, handleItemPointerDown, selectOverviewItem, showItemContextMenu,
  showCardContextMenu, setColumnCardSelection, openBoard, handleBoardReferenceGesture, presence, liveDrawings,
  visualReadOnly
}: WorkspaceView['canvas']) {
  const editingProps = isReadOnly ? {
    onDragEnter: undefined,
    onDragOver: undefined,
    onDragLeave: undefined,
    onDrop: undefined,
    onDeleteItem: undefined,
    setEditingItem: noopCanvasEdit,
    setDrawingMode: noopCanvasEdit,
    updateItemData: noopCanvasEdit,
    onResizeStart: noopCanvasEdit,
    onLinkStart: noopCanvasEdit,
    onCardDragStart: noopCanvasEdit,
    onArrowCurveStart: noopCanvasEdit,
    onArrowAnchorStart: noopCanvasEdit,
    onArrowMoveStart: noopCanvasEdit
  } : {
    onDragEnter: handleCanvasDragOver,
    onDragOver: handleCanvasDragOver,
    onDragLeave: handleCanvasDragLeave,
    onDrop: handleDrop,
    onDeleteItem: deleteItem,
    setEditingItem: setEditingItemId,
    setDrawingMode: setDrawingMode,
    updateItemData: updateItemData,
    onResizeStart: handleResizePointerDown,
    onLinkStart: handleLinkPointerDown,
    onCardDragStart: handleCardPointerDown,
    onArrowCurveStart: handleArrowCurvePointerDown,
    onArrowAnchorStart: handleArrowAnchorPointerDown,
    onArrowMoveStart: handleArrowMovePointerDown
  };
  return (
    <BoardCanvas
              {...editingProps}
              boardRef={boardRef}
              attachBoard={attachBoard}
              transform={transform}
              items={visibleCanvasItems}
              presentationItems={allItems}
              previewItems={boardTemplates.previewItems}
              presentationActive={presentationActive}
              presentationSettings={presentationSettings}
              presentationFocusItem={presentationFocusItem}
              onFocusPresentationItem={presentationActive ? onFocusPresentationItem : undefined}
              onClearPresentationFocus={onClearPresentationFocus}
              onFinishPresentationFocusEdit={finishPresentationFocusEdit}
              itemPresentationScope={boardIdentity}
              taskAssignmentCopySource={taskAssignmentCopySource}
              columnLineCache={columnLineCache}
              use24HourTime={use24HourTime}
              tableLocale={tableLocale}
              currencyDefault={currencyDefault}
              titleTodoLists={userSettings.titleTodoLists !== false}
              deleteCompletedTasks={userSettings.deleteCompletedTasks !== false}
              doubleClickNotes={userSettings.doubleClickNotes !== false}
              dragEffects3d={userSettings.dragEffects3d !== false}
              columnDisplay={columnDisplay}
              draggedTodoTask={draggedTodoTask}
              draggedColumnCard={draggedColumnCard}
              getItemDimensions={getItemDimensions}
              getSnapshotItemDimensions={getSnapshotItemDimensions}
              resizeContext={canvasResizeContext}
              beginContentInteraction={beginContentInteraction}
              endContentInteraction={endContentInteraction}
              reportItemSize={reportItemSize}
              geometryVersion={geometryVersion}
              hasCurrentMeasurement={hasCurrentMeasurement}
              attachments={boardTemplates.previewAttachments || boardAttachments}
              commentActions={commentActions}
              attachmentBasePath={boardTemplates.previewAttachmentBasePath || boardAttachmentPath}
              onOpenFilePreview={boardTemplates.previewAttachmentBasePath ? undefined : filePreviewNavigation.openFile}
              gridSize={gridSize}
              gridStyle={presentationActive || viewMode === 'fit' ? 'none' : boardBackground.gridStyle}
              boardBackgroundColor={boardBackgroundColor}
              cursorMode={cursorMode}
              selectedIdSet={selectedIdSet}
              nestedSelection={nestedSelection}
              editingItemId={editingItemId}
              columnDropCard={columnDropCard}
              dropTargetColumnId={dropTargetColumnId}
              dropTargetColumnIndex={dropTargetColumnIndex}
              dropTargetBoardItemId={dropTargetBoardItemId}
              isOverBoardDropTarget={Boolean(dropTargetBoardItemId || dropTargetBreadcrumbBoardId || isDraggingOverTrash)}
              isOverUnsorted={isDraggingOverUnsorted}
              dragOrigins={dragVisualInput?.origins}
              draggedIds={draggedIds}
              dragPointerType={dragPointerType}
              dragMovementX={dragMovementX}
              dragMovementY={dragMovementY}
              drawingMode={drawingMode}
              onEraseDrawingStrokes={removeDrawingStrokes}
              adapt={adapt}
              theme={theme}
              childCounts={childCounts}
              marqueeRef={marqueeRef}
              marqueeHits={marqueeHits}
              liveLinkRef={liveLinkRef}
              liveStrokeRef={liveStrokeRef}
              onWheel={handleBoardWheel}
              onTouchViewportStart={() => {
                handlePointerCancel();
                setTransform((current: any) => current);
              }}
              onTouchViewportMove={canNavigateCanvas ? (from: TouchPoint, to: TouchPoint, factor: number) => moveTouchViewport(from, to, factor, manualZoomMinScale) : undefined}
              isTouchDragActive={isTouchDragActive}
              documentSize={documentSize}
              documentOrigin={documentOrigin}
              onPanBy={panBy}
              onPointerDown={handlePointerDown}
              onPointerDownCapture={handleSpacePanPointerDown}
              onClickCapture={suppressSpacePanClick}
              onDoubleClickCapture={suppressSpacePanDoubleClick}
              onPointerMove={handleLivePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handleLivePointerLeave}
              onDoubleClick={isReadOnly ? undefined : handleDoubleClick}
              onContextMenu={isReadOnly ? undefined : (e: any) => {
                e.preventDefault();
                if (drawingMode) return;
                setNestedSelection(null);
                setContextMenu({ visible: true, x: e.clientX, y: e.clientY, fromPoint: true, pointerOpened: e.button === 2, itemId: null, columnId: null, creationFocusTarget: boardRef.current });
              }}
              onItemPointerDown={canSelectItems ? handleItemPointerDown : undefined}
              enableOverview
              onSelectOverviewItem={canSelectItems ? selectOverviewItem : undefined}
              onShowContextMenu={showItemContextMenu}
              onShowCardContextMenu={showCardContextMenu}
              setNestedSelection={setColumnCardSelection}
              openBoard={openBoard}
              onBoardReferenceGesture={handleBoardReferenceGesture}
              presence={presence}
              liveDrawings={liveDrawings}
              readOnly={visualReadOnly}
            />
  );
}
