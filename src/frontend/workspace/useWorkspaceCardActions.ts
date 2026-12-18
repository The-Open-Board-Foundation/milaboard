import { isCurrentCardBoard, resolveCardPlacement, updateCardPlacements } from '../features/boards/cardPlacements';
import type { ToolItem } from '../tools/toolContext';
import { isValidGitAttachments } from '../../shared/domain/gitCard';
import type { GitAttachment } from '../../shared/domain/gitCard';
import { useCallback, useMemo } from 'react';
import { getColorSwatchCaptionText } from '../../shared/domain/itemText';
import { getLinkCaptionText } from '../../shared/domain/linkContent';
import { canToggleLinkPreview } from '../../shared/domain/linkMediaDisplay';
import { getLineStyle } from '../../shared/domain/lineStyle';
import { isArrowItem, supportsGitAttachments } from '../../shared/domain/itemTypes';
import { updateItemDataInList, getLinkTargetData, canToggleRichLinkInfo } from './workspacePlacement';
import { findWorkspaceItem } from './workspaceDrop';
import { getColorTargetPresentationKey } from './workspaceScope';
import type { useWorkspaceAppearance } from './useWorkspaceAppearance';

interface WorkspaceCardActionsOptions {
  isReadOnly: boolean;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  setAllItems: (updater: any, imported?: boolean) => any;
  stateRef: React.RefObject<any>;
  selectedItemPresentation: any;
  selectedItemSupportsGit: boolean;
  githubCanEdit: any;
  inspectorSelectedItems: any[];
  editingItemId: any;
  setEditingItemId: React.Dispatch<any>;
  selectedColorTargets: ReturnType<typeof useWorkspaceAppearance>['selectedColorTargets'];
  setPreferredColorDisplay: (preferredColorDisplay: any) => void;
  editSidebarAppearance: ReturnType<typeof useWorkspaceAppearance>['editSidebarAppearance'];
  selectedColorSelectionKey: any;
  colorPickerScopeKey: string;
  selectedLinkCaptionAvailable: boolean;
  linkCaptionScopeKey: string;
  selectedLinkCaptionSelectionKey: any;
  linkCaptionEdit: any;
  boardIdentity: string;
  selectedLinkDisplayInfoAvailable: boolean;
  interfaceScale: number;
  selectedLinkPreviewAvailable: boolean;
  boardLoaded: boolean;
  operationCoordinator: any;
}

export function useWorkspaceCardActions({
  isReadOnly, coordinatorBoardKey, itemPresentationActorIdentity, setAllItems, stateRef, selectedItemPresentation,
  selectedItemSupportsGit, githubCanEdit, inspectorSelectedItems, editingItemId, setEditingItemId,
  selectedColorTargets, setPreferredColorDisplay, editSidebarAppearance, selectedColorSelectionKey,
  colorPickerScopeKey, selectedLinkCaptionAvailable, linkCaptionScopeKey, selectedLinkCaptionSelectionKey,
  linkCaptionEdit, boardIdentity, selectedLinkDisplayInfoAvailable, interfaceScale, selectedLinkPreviewAvailable,
  boardLoaded, operationCoordinator
}: WorkspaceCardActionsOptions) {
  const updateItemData = useCallback((id: any, newData: any) => {
    if (isReadOnly) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    return setAllItems((prev: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
        || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return prev;
      return updateItemDataInList(prev, id, newData, {
        locale: current.locale,
        createdAt: current.createdAt,
        defaultColorPalette: current.defaultColorPalette,
        items: prev
      });
    });
  }, [coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, setAllItems, stateRef]);
  const updateSelectedItemGitAttachments = (update: (current: GitAttachment[]) => GitAttachment[]) => {
    const target = selectedItemPresentation;
    const current: any = stateRef.current;
    if (!target || !selectedItemSupportsGit || !githubCanEdit || !current?.canWriteBoardItems
      || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
      || current.actorIdentity !== itemPresentationActorIdentity) return false;
    const placement = { itemId: target.itemId, columnId: target.containerId };
    const matches = (item: ToolItem) => item.type === target.type && supportsGitAttachments(item);
    const resolved = resolveCardPlacement(current.allItems, placement, matches);
    if (!resolved || resolved.card.data?.locked || resolved.parent?.data?.locked) return false;
    return setAllItems((previous: ToolItem[]) => {
      const live = stateRef.current;
      if (!live?.canWriteBoardItems || !isCurrentCardBoard(live, coordinatorBoardKey, itemPresentationActorIdentity)) return previous;
      return updateCardPlacements(previous, [placement], matches, (data, _card, parent) => {
        const previousAttachments = isValidGitAttachments(data.gitAttachments) ? data.gitAttachments : [];
        const next = update(previousAttachments);
        if (next === previousAttachments) return data;
        return { ...data, gitAttachments: next, ...(parent ? { modifiedAt: Date.now() } : {}) };
      });
    });
  };
  const selectedLines = useMemo(() => inspectorSelectedItems.every(isArrowItem)
    ? inspectorSelectedItems : [], [inspectorSelectedItems]);
  const handleLineChange = useCallback((patch: any) => {
    const ids = new Set(selectedLines.map((item: any) => item.id));
    const expectedKey = coordinatorBoardKey, expectedActor = itemPresentationActorIdentity;
    if (!ids.size || isReadOnly) return;
    setAllItems((previous: any) => {
      const current: any = stateRef.current;
      if (!current || current.isReadOnly || !current.boardLoaded || current.boardKey !== expectedKey
          || current.loadedBoardKey !== expectedKey || current.actorIdentity !== expectedActor || current.nestedSelection
          || current.selectedItemIds.length !== selectedLines.length) return previous;
      const currentIds = new Set(current.selectedItemIds);
      for (const id of ids) if (!currentIds.has(id)) return previous;
      return previous.map((item: any) => ids.has(item.id) && isArrowItem(item)
        ? { ...item, data: { ...item.data, ...patch, modifiedAt: Date.now() } } : item);
    });
  }, [coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, selectedLines, setAllItems, stateRef]);
  const handleLineLabel = useCallback(() => {
    if (selectedLines.length !== 1 || isReadOnly) return;
    const line: any = selectedLines[0];
    if (getLineStyle(line.data).labelVisible || editingItemId === line.id) {
      handleLineChange({ lineLabelEnabled: false });
      setEditingItemId(null);
    } else setEditingItemId(line.id);
  }, [editingItemId, handleLineChange, isReadOnly, selectedLines, setEditingItemId]);

  const handleColorDisplayChange = useCallback((display: string) => {
    if (!selectedColorTargets.length || !['HEX', 'RGB', 'HSL', 'Off'].includes(display) || isReadOnly
        || !isCurrentCardBoard(stateRef.current, coordinatorBoardKey, itemPresentationActorIdentity)) return;
    setPreferredColorDisplay(display);
    void editSidebarAppearance({ type: 'color', field: 'display', selectionKey: selectedColorSelectionKey, getValue: () => display });
  }, [coordinatorBoardKey, editSidebarAppearance, isReadOnly, itemPresentationActorIdentity, selectedColorSelectionKey, selectedColorTargets, setPreferredColorDisplay, stateRef]);

  const handleSelectedColorPickerCommit = useCallback((hex: string, scopeKey: string, selectionKey: string, originalHex?: string) => {
    if (scopeKey !== colorPickerScopeKey || selectionKey !== selectedColorSelectionKey) return;
    void editSidebarAppearance({ type: 'color', field: 'swatch', selectionKey, getValue: () => hex, originalHex });
  }, [colorPickerScopeKey, editSidebarAppearance, selectedColorSelectionKey]);

  const handleToggleColorCaption = useCallback(async () => {
    const edit = await editSidebarAppearance({
      type: 'color', field: 'caption', selectionKey: selectedColorSelectionKey, getValue: visible => !visible
    });
    if (!edit) return;
    if (edit.value && edit.targets.length === 1 && !getColorSwatchCaptionText(edit.original)) {
      setEditingItemId(edit.first.itemId);
    } else if (!edit.value) {
      const ids = new Set(edit.targets.map(target => target.itemId));
      setEditingItemId((editing: string) => ids.has(editing) ? null : editing);
    }
  }, [editSidebarAppearance, selectedColorSelectionKey, setEditingItemId]);

  const handleToggleLinkCaption = useCallback(async () => {
    if (!selectedLinkCaptionAvailable) return;
    const edit = await editSidebarAppearance({
      type: 'link', field: 'caption', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: visible => !visible
    });
    if (!edit || (edit.value && (edit.targets.length !== 1 || getLinkCaptionText(edit.original)))) return;
    linkCaptionEdit.requestEdit({
      scopeKey: linkCaptionScopeKey, selectionKey: selectedLinkCaptionSelectionKey,
      presentationKey: getColorTargetPresentationKey(boardIdentity, edit.first),
      action: edit.value ? 'edit' : 'finish'
    });
  }, [boardIdentity, editSidebarAppearance, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionAvailable, selectedLinkCaptionSelectionKey]);

  const handleToggleLinkDisplayInfo = useCallback(() => {
    if (!selectedLinkDisplayInfoAvailable) return;
    void editSidebarAppearance({
      type: 'link', field: 'info', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: mediaOnly => !mediaOnly,
      validate: (items, target) => canToggleRichLinkInfo(items, target, interfaceScale)
    });
  }, [editSidebarAppearance, interfaceScale, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkDisplayInfoAvailable]);

  const handleToggleLinkPreview = useCallback(() => {
    if (!selectedLinkPreviewAvailable) return;
    void editSidebarAppearance({
      type: 'link', field: 'preview', scopeKey: linkCaptionScopeKey,
      selectionKey: selectedLinkCaptionSelectionKey, getValue: showMedia => showMedia === false,
      validate: (items, target) => canToggleLinkPreview(getLinkTargetData(items, target))
    });
  }, [editSidebarAppearance, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkPreviewAvailable]);
  const updateAnyItemData = updateItemData;
  const updateDocumentData = useCallback((id: any, dataPatch: any) => {
    if (isReadOnly || !boardLoaded || typeof id !== 'string' || !id) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    setAllItems((prev: any) => {
      const current: any = stateRef.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return prev;
      const itemInState = findWorkspaceItem(prev, id);
      const coordinatorItems = operationCoordinator.getBoard(expectedBoardKey)?.items;
      const itemInCoordinator = findWorkspaceItem(coordinatorItems, id);
      if (itemInState?.type !== 'document' || (coordinatorItems && itemInCoordinator?.type !== 'document')) return prev;
      let changed = false;
      const next = prev.map((item: any) => {
        if (item.id === id) {
          changed = true;
          return { ...item, data: { ...item.data, ...dataPatch, modifiedAt: Date.now() } };
        }
        if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
        const cards = item.data.cards.map((card: any) => {
          if (card.id !== id) return card;
          changed = true;
          return { ...card, data: { ...card.data, ...dataPatch, modifiedAt: Date.now() } };
        });
        return cards.some((card: any, index: any) => card !== item.data.cards[index])
          ? { ...item, data: { ...item.data, cards } }
          : item;
      });
      return changed ? next : prev;
    });
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, operationCoordinator, setAllItems, stateRef]);

  return {
    updateItemData, updateSelectedItemGitAttachments, updateDocumentData, handleToggleLinkPreview,
    handleToggleLinkDisplayInfo, selectedLines, handleLineChange, handleLineLabel, handleToggleLinkCaption,
    handleColorDisplayChange, handleSelectedColorPickerCommit, handleToggleColorCaption, updateAnyItemData
  };
}
