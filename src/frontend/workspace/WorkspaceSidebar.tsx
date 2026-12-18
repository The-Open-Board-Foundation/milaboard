import type { GitHubLinkPreview } from '../../shared/domain/gitCard';
import { resolveLabelLocale } from '../../shared/domain/labelColor';
import Sidebar from '../components/Sidebar';
import { getColorSwatchHex } from '../../shared/domain/colorSwatch';
import { SECTION_UNSORTED } from '../../shared/domain/itemSections';
import { isValidLabelId } from '../../shared/domain/linkLabels';
import { FALLBACK_PICKER_HEX } from '../lib/colors';
import { getItemAccentColor, getNoteBackgroundColor } from '../../shared/domain/itemColor';
import { isContainerItem } from '../../shared/domain/itemTypes';
import SelectionToolbarActions from '../components/SelectionToolbarActions';
import { type SelectionAlignment } from '../features/boards/useWorkspaceSelectionActions';
import { cardMenus, defaultToolbarVisibleItems } from '../tools/registry';
import { getColorTargetData } from './workspacePlacement';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceSidebar({
  selectedItemPresentation, selectedItemPresentationData, selectedItemPresentationKey, allItems,
  selectedPresentationDefinition, activeEditorMode, selectedCommentAvailable, canEditLoadedBoard,
  commentActions, handleCommentSelectedItem, authState, coordinatorBoardKey, stableBoardId, sharedBoardMode,
  selectedColorTarget, coordinatorBoard, serverReadOnly, preserveToolbarDragSource, selectedItemSupportsGit,
  presentationActive, stateRef, finishActiveEditor, setItemActionNotice, closeContextMenu,
  clearAttachedThreadSelection, setEditingItemId, setSelectedItemIds, setNestedSelection,
  itemPresentationActions, boardRef, drawingMode, userSettings, selectedBoard, boardAttachmentPath,
  updateItemData, isReadOnly, nestedSelection, selectedItemIds, setContextMenu, selectedLines, handleLineChange,
  handleLineLabel, nestedMultiSelection, canWriteLoadedBoard, selectedNotes, canAlign, boardIdentity,
  authUserId, react, align, canConnect, connectSelectionWithLines, deleteSelection, bulkItemColorTarget,
  handleSelectedLinkAccentChange, selectedColorDisplay, selectedColorCaptionVisible, selectedColorSelectionKey,
  selectedLinkCaptionAvailable, selectedLinkCaptionVisible, handleToggleLinkCaption,
  selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred, handleToggleLinkDisplayInfo,
  selectedLinkPreviewAvailable, selectedLinkPreviewActive, handleToggleLinkPreview, selectedLinkRenameAvailable,
  handleRenameSelectedLink, selectedItemLabelsAvailable, linkLabelCatalog, linkLabelScopeKey,
  selectedItemLabelStates, linkLabelSuggestions, setLinkLabelPickerOpen, handleToggleLinkLabel,
  handleSubmitLinkLabel, handleRenameLinkLabel, handleRecolorLinkLabel, handleDeleteLinkLabel, boardLoaded,
  loadedBoardKey, setSearchLaunch, workspaceSearchActorKey, setIsSearchOpen, colorPickerScopeKey,
  handleColorDisplayChange, handleSelectedColorPickerCommit, handleToggleColorCaption, visualReadOnly,
  toolbarDragState, handleDragStart, handleToolbarDragEnd, createCardFromSidebar, createDocumentFromSidebar,
  uploadFiles, addImageFilesToCanvas, githubCanEdit, getSidebarGitHubProps, githubRefreshUrls,
  refreshBoardGitHub, addGitHubItems, openSettings, boardImages, startDrawing, isMoreToolbarOpen,
  setIsMoreToolbarOpen, setIsMoreToolbarDragging, draggedIds, isTrashOpen, canAccessTrash, trashPanel,
  setTrashOpenIdentity, trashIdentity, contextMenu
}: WorkspaceView['sidebar']) {
  function getSidebarItemPresentation() {
    return selectedItemPresentation && selectedItemPresentationData ? {
      ...selectedItemPresentation,
      key: selectedItemPresentationKey,
      type: selectedItemPresentation.type,
      reactions: selectedItemPresentationData.reactions,
      gitAttachmentsReadOnly: selectedItemPresentationData.locked === true || Boolean(selectedItemPresentation.containerId
        && allItems.find((item: any) => item.id === selectedItemPresentation.containerId)?.data?.locked),
      titleVisible: selectedItemPresentationData.showTitle === true,
      backgroundColor: (selectedPresentationDefinition?.background ?? (data => getNoteBackgroundColor(data.backgroundColor)))(selectedItemPresentationData),
      accentColor: getItemAccentColor(selectedItemPresentationData.color),
      collapsed: selectedItemPresentationData.collapsed === true,
      toggleTitle: selectedItemPresentation.toggleTitle,
      setBackground: selectedItemPresentation.setBackground,
      setAccent: selectedItemPresentation.setAccent,
      setCollapsed: selectedPresentationDefinition?.canCollapse?.(selectedItemPresentation)
        ? selectedItemPresentation.setCollapsed
        : undefined
    } : null;
  }

  function getSidebarTaskComment() {
    return selectedItemPresentation && selectedPresentationDefinition?.taskComment?.(selectedItemPresentation, activeEditorMode);
  }

  function canCommentFromSidebar() {
    return selectedCommentAvailable || Boolean(canEditLoadedBoard && commentActions.canWrite && getSidebarTaskComment());
  }

  function getSidebarCommentAction() {
    return getSidebarTaskComment() || handleCommentSelectedItem;
  }

  function getSidebarLabelScopeKey() {
    return `${authState?.userId || ''}\u0000${coordinatorBoardKey}\u0000${stableBoardId}\u0000${sharedBoardMode ? 'shared' : 'owner'}`;
  }

  function getSidebarColorPickerHex() {
    return getColorSwatchHex(getColorTargetData(allItems, selectedColorTarget)?.color) || FALLBACK_PICKER_HEX;
  }

  function getSidebarSuggestedColors() {
    return coordinatorBoard?.payload?.defaultColorPalette;
  }

  function shouldRenderSidebar() {
    return (!serverReadOnly || preserveToolbarDragSource || selectedItemSupportsGit) && !presentationActive;
  }

  async function returnToSidebarTools(trigger: HTMLButtonElement) {
    const source = stateRef.current;
    if (!source?.canSelectItems || !source.boardLoaded || source.loadedBoardKey !== source.boardKey) return;
    const isCurrentSelection = () => {
      const current = stateRef.current;
      return current?.canSelectItems && current.boardIdentity === source.boardIdentity
        && current.loadedBoardKey === source.boardKey && current.selectedItemIds === source.selectedItemIds
        && current.nestedSelection === source.nestedSelection
        && (!current.editingItemId || current.editingItemId === source.editingItemId);
    };
    try {
      if (await finishActiveEditor(source.boardIdentity) === false || !isCurrentSelection()) return;
      if (selectedItemPresentation && await selectedPresentationDefinition?.finishEditing?.(selectedItemPresentation) === false) return;
    } catch {
      if (isCurrentSelection()) setItemActionNotice('Finish the open editor before returning to tools.');
      return;
    }
    if (!isCurrentSelection()) return;
    closeContextMenu();
    clearAttachedThreadSelection();
    setEditingItemId(null);
    setSelectedItemIds([]);
    setNestedSelection(null);
    itemPresentationActions.setActiveItemPresentation(null);
    if (document.activeElement === trigger || document.activeElement === document.body) {
      boardRef.current?.focus({ preventScroll: true });
    }
  }

    if (!shouldRenderSidebar()) return null;
    const suggestedColors = getSidebarSuggestedColors();
    return (
      <div className="contents" inert={Boolean(drawingMode)} data-drawing-controls="Sidebar">
              <Sidebar
                visibleToolbarItems={userSettings.toolbarVisibleItems || defaultToolbarVisibleItems}
                selectedBoard={selectedBoard}
                attachmentBasePath={boardAttachmentPath}
                onSelectedBoardChange={(patch: any) => selectedBoard && updateItemData(selectedBoard.id, (data: any) => ({ ...data, ...patch }))}
                onRenameSelectedBoard={() => selectedBoard && setEditingItemId(selectedBoard.id)}
                onBackToTools={returnToSidebarTools}
                onRenameSelectedItem={() => {
                  if (selectedPresentationDefinition?.sidebarRename && !selectedItemPresentation.containerId) setEditingItemId(selectedItemPresentation.itemId);
                }}
                onMoreSelectedItem={(event: React.MouseEvent<HTMLElement>, fromSelectedCard = false) => {
                  if (!selectedItemPresentation || isReadOnly) return;
                  const { itemId, containerId, type } = selectedItemPresentation;
                  const menu = cardMenus[type];
                  if (!menu?.sidebar) return;
                  if (containerId && (menu.sidebar !== 'any' || nestedSelection?.columnId !== containerId || nestedSelection?.cardId !== itemId)) return;
                  if (fromSelectedCard && !containerId && (selectedItemIds.length !== 1 || selectedItemIds[0] !== itemId)) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setContextMenu({
                    visible: true,
                    x: rect.right + 4,
                    y: rect.top,
                    itemId,
                    columnId: containerId || null,
                    sidebarColumnMenu: isContainerItem(selectedItemPresentation),
                    sidebarCardAnchor: fromSelectedCard ? event.currentTarget : undefined
                  });
                }}
                onMoreSelectedBoard={(event: any) => {
                  if (!selectedBoard) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setContextMenu({ visible: true, x: rect.right + 4, y: rect.top, itemId: selectedBoard.id, columnId: null, sidebarBoardMenu: true });
                }}
                selectedLines={selectedLines}
                onLineChange={handleLineChange}
                onLineLabel={handleLineLabel}
                nestedMultiSelection={nestedMultiSelection}
                multiSelectionActive={nestedMultiSelection || (selectedItemIds.length > 1 && !nestedSelection)}
                multiSelectionActions={canWriteLoadedBoard && (nestedMultiSelection || selectedNotes || canAlign) ? (
                  <SelectionToolbarActions key={JSON.stringify([boardIdentity, selectedItemIds, nestedSelection])}
                    scope={JSON.stringify([boardIdentity, selectedItemIds, nestedSelection])} actorId={authUserId}
                    compactMore={nestedMultiSelection}
                    canReact={commentActions.canWriteItems} pending={commentActions.hasPending}
                    onReact={selectedNotes ? react : undefined}
                    canDistribute={canAlign && selectedItemIds.length >= 3}
                    onAlign={canAlign ? (direction: SelectionAlignment) => {
                      void align(direction).catch(() => setItemActionNotice('The selected cards could not be aligned.'));
                    } : undefined}
                    onConnect={canConnect ? connectSelectionWithLines : undefined}
                    onMore={(event: any) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      const group = nestedMultiSelection ? nestedSelection : null;
                      setContextMenu({
                        visible: true, x: rect.right + 4, y: rect.top,
                        itemId: group?.cardId ?? selectedItemIds[0], columnId: group?.columnId ?? null,
                        nestedGroup: group, sidebarCardAnchor: group ? event.currentTarget : undefined
                      });
                    }}
                    onTrash={nestedMultiSelection ? undefined : deleteSelection}
                  />
                ) : null}
                bulkItemColorTarget={bulkItemColorTarget}
                selectedItemPresentation={getSidebarItemPresentation()}
                itemReactionActorId={authUserId}
                itemReactionCanWrite={commentActions.canWriteItems}
                itemReactionPending={commentActions.hasPending}
                itemReactionScope={commentActions.scopeToken}
                onToggleItemReaction={(emoji: any) => selectedItemPresentation && commentActions.sendItemReaction?.({
                  itemId: selectedItemPresentation.containerId || selectedItemPresentation.itemId,
                  ...(selectedItemPresentation.containerId ? { cardId: selectedItemPresentation.itemId } : {}),
                  emoji
                })}
                selectedLinkAccentChange={handleSelectedLinkAccentChange}
                preferredColorDisplay={userSettings.preferredColorDisplay}
                selectedColorDisplay={selectedColorDisplay}
                selectedColorCaptionVisible={selectedColorCaptionVisible}
                selectedColorSelectionKey={selectedColorSelectionKey}
                hasSelectedLinkCaption={selectedLinkCaptionAvailable}
                selectedLinkCaptionVisible={selectedLinkCaptionVisible}
                onToggleLinkCaption={handleToggleLinkCaption}
                hasSelectedLinkDisplayInfo={selectedLinkDisplayInfoAvailable}
                selectedLinkMediaOnlyPreferred={selectedLinkMediaOnlyPreferred}
                onToggleLinkDisplayInfo={handleToggleLinkDisplayInfo}
                hasSelectedLinkPreview={selectedLinkPreviewAvailable}
                selectedLinkPreviewActive={selectedLinkPreviewActive}
                onToggleLinkPreview={handleToggleLinkPreview}
                hasSelectedLinkRename={selectedLinkRenameAvailable}
                onRenameSelectedLink={handleRenameSelectedLink}
                hasSelectedComment={canCommentFromSidebar()}
                onCommentSelectedItem={getSidebarCommentAction()}
                hasSelectedItemLabels={selectedItemLabelsAvailable}
                linkLabelLocale={resolveLabelLocale(userSettings.localization.language)}
                linkLabelSuggestedColors={suggestedColors}
                itemColorSuggestedColors={suggestedColors}
                linkLabelCatalog={linkLabelCatalog.labels}
                linkLabelScopeKey={linkLabelScopeKey}
                linkLabelUsageScopeKey={getSidebarLabelScopeKey()}
                selectedItemLabelStates={selectedItemLabelStates}
                linkLabelError={linkLabelCatalog.error}
                linkLabelSuggestionGroups={linkLabelSuggestions.groups}
                linkLabelSuggestionsLoading={linkLabelSuggestions.loading}
                linkLabelSuggestionsError={linkLabelSuggestions.error}
                onRetryLinkLabelSuggestions={linkLabelSuggestions.retry}
                onLinkLabelPickerOpenChange={setLinkLabelPickerOpen}
                onToggleLinkLabel={handleToggleLinkLabel}
                onSubmitLinkLabel={handleSubmitLinkLabel}
                onRenameLinkLabel={handleRenameLinkLabel}
                onRecolorLinkLabel={handleRecolorLinkLabel}
                onDeleteLinkLabel={handleDeleteLinkLabel}
                onSearchLinkLabel={(label: any) => {
                  const currentLabel: any = linkLabelCatalog.labels.find((item: any) => item.id === label?.id && item.readOnly !== true);
                  if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !authState?.userId
                      || !isValidLabelId(currentLabel?.id)) return;
                  setSearchLaunch({
                    labelId: currentLabel.id,
                    labelName: currentLabel.name,
                    actorKey: workspaceSearchActorKey,
                    boardId: stableBoardId,
                    boardKey: coordinatorBoardKey,
                    namespace: sharedBoardMode ? 'shared' : 'owner'
                  });
                  setIsSearchOpen(true);
                }}
                selectedColorScopeKey={colorPickerScopeKey}
                selectedColorInitialHex={getSidebarColorPickerHex()}
                onPreferredColorDisplayChange={handleColorDisplayChange}
                onSelectedColorPickerCommit={handleSelectedColorPickerCommit}
                onToggleColorCaption={handleToggleColorCaption}
                disabled={visualReadOnly}
                preserveToolbarDragType={preserveToolbarDragSource ? toolbarDragState?.type : null}
                onToolDragStart={handleDragStart}
                onToolDragEnd={handleToolbarDragEnd}
                onCreateCard={createCardFromSidebar}
                onCreateDocument={createDocumentFromSidebar}
                onUploadFiles={(files: any) => uploadFiles(files, { section: SECTION_UNSORTED })}
                onAddImageFiles={addImageFilesToCanvas}
                githubInspectorOnly={serverReadOnly && !preserveToolbarDragSource}
                githubBoardId={stableBoardId}
                githubCanEdit={githubCanEdit}
                selectedItemGitHub={getSidebarGitHubProps()}
                githubBoardScope={JSON.stringify([authUserId, coordinatorBoardKey])}
                onRefreshBoardGitHub={githubRefreshUrls.length ? refreshBoardGitHub : undefined}
                onAddGitHubCard={(preview: GitHubLinkPreview) => addGitHubItems([preview]) === 1}
                onAddGitHubColumn={(title: string, previews: GitHubLinkPreview[]) => addGitHubItems(previews, title)}
                onOpenIntegrationsSettings={() => void openSettings('integrations')}
                boardImages={boardImages}
                onStartDrawing={isReadOnly ? () => {} : startDrawing}
                isMoreToolbarOpen={isMoreToolbarOpen}
                onToggleMoreToolbar={() => setIsMoreToolbarOpen(prev => !prev)}
                onCloseMoreToolbar={() => setIsMoreToolbarOpen(false)}
                onMoreToolbarDragStateChange={setIsMoreToolbarDragging}
                selectedCount={selectedItemIds.length}
                isDraggingItems={Boolean(draggedIds)}
                isTrashOpen={isTrashOpen}
                onTrashClick={() => {
                  if (!canAccessTrash) return;
                  if (!isTrashOpen) trashPanel.onFreshOpen();
                  setTrashOpenIdentity(isTrashOpen ? null : trashIdentity);
                }}
                onPointerDown={() => { if (contextMenu.visible) closeContextMenu(); }}
              />
            </div>
    );
}
