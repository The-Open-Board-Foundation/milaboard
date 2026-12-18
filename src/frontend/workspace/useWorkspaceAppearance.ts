import { isCurrentCardBoard, placementData, updateCardPlacements } from '../features/boards/cardPlacements';
import type { NestedSelection, ToolItem } from '../tools/toolContext';
import { getSelectedColorTargets, getSelectedLinkTargets, useSelectionInspector } from '../features/workspace/useSelectionInspector';
import { useState, useLayoutEffect, useCallback, useMemo } from 'react';
import { useLabelCatalog } from '../features/labels/useLabelCatalog';
import { useLinkLabelSuggestions } from '../features/labels/useLinkLabelSuggestions';
import { cardSidebars } from '../tools/registry';
import { colorTargetsKey, getLabelTargetData, makeColorPickerScopeKey } from './workspacePlacement';

interface WorkspaceAppearanceOptions {
  allItems: any;
  selectedItemIds: any;
  nestedSelection: NestedSelection | null;
  itemPresentationActions: any;
  boardIdentity: string;
  confirmedAttachments: any;
  itemPresentationActorIdentity: string | null;
  canEditLoadedBoard: boolean;
  canWriteLoadedBoard: boolean;
  authUserId: any;
  stableBoardId: string;
  coordinatorBoardKey: string;
  currentBoardLoaded: boolean;
  operationCoordinator: any;
  handleUnauthorized: () => any;
  breadcrumbs: any;
  sharedBoardMode: boolean;
  linkCaptionEdit: any;
  isReadOnly: boolean;
  stateRef: React.RefObject<any>;
  finishActiveEditor: any;
  setAllItems: (updater: any, imported?: boolean) => any;
}

export function useWorkspaceAppearance({
  allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, confirmedAttachments,
  itemPresentationActorIdentity, canEditLoadedBoard, canWriteLoadedBoard, authUserId, stableBoardId,
  coordinatorBoardKey, currentBoardLoaded, operationCoordinator, handleUnauthorized, breadcrumbs, sharedBoardMode,
  linkCaptionEdit, isReadOnly, stateRef, finishActiveEditor, setAllItems
}: WorkspaceAppearanceOptions) {
  const { selectedIdSet, selectedItems: inspectorSelectedItems, selectedBoard, selectedColorTargets, selectedLinkCaptionTargets, selectedItemLabelTargets } = useSelectionInspector({ allItems, selectedItemIds, nestedSelection, itemPresentationActions, boardIdentity, attachments: confirmedAttachments });
  useLayoutEffect(() => {
    itemPresentationActions.setActiveItemPresentation(null);
  }, [itemPresentationActorIdentity, boardIdentity, itemPresentationActions]);

  const selectedLinkColorTarget = (() => canEditLoadedBoard && selectedLinkCaptionTargets.length === 1
    ? selectedLinkCaptionTargets[0]
    : null)();
  const selectedLinkCaptionSelectionKey = colorTargetsKey(selectedLinkCaptionTargets);
  const labelCatalogCanWrite = canWriteLoadedBoard;
  const linkLabelCatalog = useLabelCatalog({
    actorId: authUserId,
    boardId: stableBoardId,
    boardKey: coordinatorBoardKey,
    boardLoaded: currentBoardLoaded,
    canWrite: labelCatalogCanWrite,
    catalogVersion: operationCoordinator.labelCatalogVersion,
    onUnauthorized: handleUnauthorized
  });
  const selectedItemLabelStates = useMemo(() => {
    if (!linkLabelCatalog.labels.length || !selectedItemLabelTargets.length) return {};
    const matchesSelection = inspectorSelectedItems.length > 1
      && inspectorSelectedItems.length === selectedItemLabelTargets.length
      && selectedItemLabelTargets.every((target, index) =>
        target.type === 'top-level' && target.itemId === inspectorSelectedItems[index]?.id);
    const dataList = (matchesSelection
      ? inspectorSelectedItems.map(item => item.data)
      : selectedItemLabelTargets.map(target => getLabelTargetData(allItems, target))).filter(Boolean);
    if (!dataList.length) return {};
    return Object.fromEntries(linkLabelCatalog.labels.map((label: any) => {
      const count = dataList.reduce((total: any, data: any) => total + (Array.isArray(data.labels) && data.labels.includes(label.id) ? 1 : 0), 0);
      return [label.id, count === dataList.length ? 'all' : count ? 'some' : 'none'];
    }));
  }, [allItems, inspectorSelectedItems, linkLabelCatalog.labels, selectedItemLabelTargets]);
  const selectedItemLabelSelectionKey = colorTargetsKey(selectedItemLabelTargets);
  const linkLabelScopeKey = (() => `${itemPresentationActorIdentity || ''}:${coordinatorBoardKey}:${stableBoardId}:${selectedItemLabelSelectionKey}`)();
  const [linkLabelPickerOpen, setLinkLabelPickerOpen] = useState(false);
  const linkLabelSuggestions = useLinkLabelSuggestions({
    actorId: authUserId,
    boardId: stableBoardId,
    boardKey: coordinatorBoardKey,
    breadcrumbs,
    allItems,
    labels: linkLabelCatalog.labels,
    operationCoordinator,
    shared: sharedBoardMode,
    scopeKey: linkLabelScopeKey,
    open: linkLabelPickerOpen,
    catalogError: linkLabelCatalog.error,
    catalogLoading: linkLabelCatalog.loading,
    refreshCatalog: linkLabelCatalog.refresh,
    onUnauthorized: handleUnauthorized
  });
  const selectedItemLabelsAvailable = Boolean((() => canWriteLoadedBoard && selectedItemLabelTargets.length > 0)());
  const linkCaptionScopeKey = (() => `${itemPresentationActorIdentity || ''}\u0000${coordinatorBoardKey}`)();
  const setLinkCaptionContext = linkCaptionEdit.setContext;
  useLayoutEffect(() => {
    setLinkCaptionContext(linkCaptionScopeKey, selectedLinkCaptionSelectionKey);
  }, [setLinkCaptionContext, linkCaptionScopeKey, selectedLinkCaptionSelectionKey]);
  const selectedColorTarget = (() => selectedColorTargets[0] || null)();
  const selectedColorSelectionKey = colorTargetsKey(selectedColorTargets);
  const colorPickerScopeKey = makeColorPickerScopeKey(itemPresentationActorIdentity, coordinatorBoardKey,
    currentBoardLoaded, isReadOnly, selectedColorSelectionKey);
  const editSidebarAppearance = useCallback(async ({
    type, field, selectionKey, getValue, scopeKey, validate, originalHex
  }: {
    type: 'color' | 'link';
    field: string;
    selectionKey: string;
    getValue: (original: any) => unknown;
    scopeKey?: string;
    validate?: (items: ToolItem[], target: any) => boolean;
    originalHex?: string;
  }) => {
    const appearance = cardSidebars[type].appearance?.[field];
    if (!appearance || isReadOnly) return;
    const getTargets = (current: any) => (type === 'color' ? getSelectedColorTargets : getSelectedLinkTargets)(
      current.allItems, current.selectedItemIds, current.nestedSelection);
    const isCurrent = (current: any) => isCurrentCardBoard(current, coordinatorBoardKey, itemPresentationActorIdentity)
      && colorTargetsKey(getTargets(current)) === selectionKey
      && (type !== 'link' || !scopeKey || (linkCaptionEdit.getCurrentContext().scopeKey === scopeKey
        && linkCaptionEdit.getCurrentContext().selectionKey === selectionKey));
    const matches = (card: ToolItem) => card.type === type;
    const initial = stateRef.current;
    if (!isCurrent(initial)) return;
    const targets = getTargets(initial);
    const first = targets[0];
    const original = placementData(initial.allItems, first, matches);
    if (!original || (validate && !targets.every(target => validate(initial.allItems, target)))) return;
    const initialValue = appearance.read(original);
    if (originalHex !== undefined && String(initialValue).toUpperCase() !== originalHex.toUpperCase()) return;
    const value = getValue(initialValue);
    if (field !== 'swatch' && field !== 'display' && await finishActiveEditor(boardIdentity) === false) return;
    const modifiedAt = Date.now();
    const accepted = setAllItems((previous: ToolItem[]) => {
      if (!isCurrent(stateRef.current)) return previous;
      if (targets.some(target => {
        const before = placementData(initial.allItems, target, matches);
        const live = placementData(previous, target, matches);
        return !before || !live || !Object.is(appearance.read(before), appearance.read(live));
      })
          || (validate && !targets.every(target => validate(previous, target)))) return previous;
      return updateCardPlacements(previous, targets, matches, data => {
        const next = appearance.write(data, value);
        return next === data ? data : { ...next, modifiedAt };
      });
    });
    if (accepted && isCurrent(stateRef.current)) return { first, original, value, targets };
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, setAllItems, stateRef]);

  const handleSelectedLinkAccentChange = useCallback((value: unknown) => {
    if (!selectedLinkColorTarget) return;
    void editSidebarAppearance({ type: 'link', field: 'accent', selectionKey: selectedLinkCaptionSelectionKey, getValue: () => value });
  }, [editSidebarAppearance, selectedLinkCaptionSelectionKey, selectedLinkColorTarget]);

  return {
    selectedItemLabelTargets, selectedItemLabelsAvailable, selectedItemLabelSelectionKey, linkLabelCatalog,
    labelCatalogCanWrite, selectedColorTarget, selectedLinkColorTarget, selectedLinkCaptionTargets,
    linkCaptionScopeKey, selectedLinkCaptionSelectionKey, inspectorSelectedItems, selectedColorTargets,
    editSidebarAppearance, selectedColorSelectionKey, colorPickerScopeKey, linkLabelScopeKey, selectedBoard,
    handleSelectedLinkAccentChange, selectedItemLabelStates, linkLabelSuggestions, setLinkLabelPickerOpen,
    selectedIdSet
  };
}
