import { placementData, resolveCardPlacement } from '../features/boards/cardPlacements';
import type { NestedSelection } from '../tools/toolContext';
import { getSelectedLinkTargets } from '../features/workspace/useSelectionInspector';
import { useRef, useCallback, useMemo } from 'react';
import { getNoteText } from '../../shared/domain/noteContent';
import { getTodoTaskText } from '../../shared/domain/todoContent';
import { canToggleLinkPreview, isLinkMediaOnlyPreferred } from '../../shared/domain/linkMediaDisplay';
import { getNestedCardIds } from '../features/boards/nestedSelection';
import { supportsGitAttachments } from '../../shared/domain/itemTypes';
import { cardPresentations, cardSidebars } from '../tools/registry';
import { createId } from '../../shared/id';
import { createCommentContent } from '../../shared/domain/commentContent';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { itemPresentationKey, nestedItemPresentationKey, itemPresentationKeyMatchesScope } from '../features/items/itemPresentationKeys';
import { colorTargetsKey, getLinkTargetData, isSelectedCommentHost, getSelectedCommentTargets, getCommentTargetData, getLinkTargetWidthGU, isLinkCaptionAvailable, isLinkDetailsVisible, isLinkCaptionVisible, canToggleRichLinkInfo } from './workspacePlacement';
import { getColorTargetPresentationKey } from './workspaceScope';
import type { useWorkspaceAppearance } from './useWorkspaceAppearance';
import type { useWorkspacePreferences } from './useWorkspacePreferences';

interface WorkspaceCardPresentationOptions {
  nestedSelection: NestedSelection | null;
  allItems: any;
  boardIdentity: string;
  itemPresentationActions: any;
  activeEditorActions: any;
  boardLoaded: boolean;
  loadedBoardKey: any;
  coordinatorBoardKey: string;
  selectedColorTarget: ReturnType<typeof useWorkspaceAppearance>['selectedColorTarget'];
  selectedLinkColorTarget: ReturnType<typeof useWorkspaceAppearance>['selectedLinkColorTarget'];
  nestedMultiSelection: boolean;
  selectedItemIds: any;
  isReadOnly: boolean;
  accessRole: any;
  userSettings: ReturnType<typeof useWorkspacePreferences>['userSettings'];
  selectedLinkCaptionTargets: ReturnType<typeof useWorkspaceAppearance>['selectedLinkCaptionTargets'];
  interfaceScale: number;
  editingItemId: any;
  canEditLoadedBoard: boolean;
  commentActions: any;
  itemPresentationActorIdentity: string | null;
  stateRef: React.RefObject<any>;
  finishActiveEditor: any;
  setAllItems: (updater: any, imported?: boolean) => any;
  linkCaptionScopeKey: string;
  selectedLinkCaptionSelectionKey: any;
  linkCaptionEdit: any;
}

export function useWorkspaceCardPresentation({
  nestedSelection, allItems, boardIdentity, itemPresentationActions, activeEditorActions, boardLoaded,
  loadedBoardKey, coordinatorBoardKey, selectedColorTarget, selectedLinkColorTarget, nestedMultiSelection,
  selectedItemIds, isReadOnly, accessRole, userSettings, selectedLinkCaptionTargets, interfaceScale,
  editingItemId, canEditLoadedBoard, commentActions, itemPresentationActorIdentity, stateRef, finishActiveEditor,
  setAllItems, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, linkCaptionEdit
}: WorkspaceCardPresentationOptions) {
  const selectedItemPresentationKey = (() => {
    function getNestedPresentationKey() {
      if (!nestedSelection || getNestedCardIds(nestedSelection).length !== 1) return null;
      const { columnId, cardId } = nestedSelection;
      const placement = resolveCardPlacement(allItems, { columnId, itemId: cardId });
      if (placement && cardPresentations[placement.card.type]?.selection === 'any') {
        return nestedItemPresentationKey(boardIdentity, columnId, cardId);
      }
      return null;
    }

    function getActivePresentationKey() {
      const activeKey = itemPresentationActions.getActiveItemPresentationKey();
      if (itemPresentationKeyMatchesScope(activeKey, boardIdentity) && itemPresentationActions.getItemPresentation(activeKey)) return activeKey;
      const editorKey = activeEditorActions?.itemPresentationKey;
      if (itemPresentationKeyMatchesScope(editorKey, boardIdentity) && itemPresentationActions.getItemPresentation(editorKey)) return editorKey;
    }

    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey) return null;
    const colorTargetKey = getColorTargetPresentationKey(boardIdentity, selectedColorTarget)
      ?? getColorTargetPresentationKey(boardIdentity, selectedLinkColorTarget);
    if (colorTargetKey) return colorTargetKey;
    if (nestedSelection) return nestedMultiSelection ? null : getNestedPresentationKey();
    const activePresentationKey = getActivePresentationKey();
    if (activePresentationKey) return activePresentationKey;
    if (selectedItemIds.length > 0) {
      if (selectedItemIds.length !== 1) return null;
      const selected: any = allItems.find((item: any) => item.id === selectedItemIds[0]);
      return cardPresentations[selected?.type]?.selection ? itemPresentationKey(boardIdentity, selected.id) : null;
    }
    return null;
  })();
  const selectedItemPresentation = (() => selectedItemPresentationKey
    ? itemPresentationActions.getItemPresentation(selectedItemPresentationKey)
      || (selectedColorTarget ? {
        key: selectedItemPresentationKey,
        type: 'color',
        itemId: selectedColorTarget.itemId,
        ...(selectedColorTarget.type === 'nested' ? { containerId: selectedColorTarget.columnId } : {})
      } : selectedLinkColorTarget ? {
        key: selectedItemPresentationKey,
        type: 'link',
        itemId: selectedLinkColorTarget.itemId,
        ...(selectedLinkColorTarget.type === 'nested' ? { containerId: selectedLinkColorTarget.columnId } : {})
      } : null)
    : null)();
  const selectedPresentationDefinition = cardPresentations[selectedItemPresentation?.type];
  const selectedItemPresentationData = selectedItemPresentation && placementData(allItems, {
    itemId: selectedItemPresentation.itemId, columnId: selectedItemPresentation.containerId
  }, card => card.type === selectedItemPresentation.type);
  const selectedItemSupportsGit = (() => supportsGitAttachments(selectedItemPresentation?.type) && Boolean(selectedItemPresentationData))();
  const githubCanEdit = (() => !isReadOnly && boardLoaded && loadedBoardKey === coordinatorBoardKey
    && (accessRole === 'owner' || accessRole === 'editor'))();
  const selectedItemDraftText = () => {
    const data = selectedItemPresentationData;
    const body = selectedItemPresentation?.type === 'todo'
      ? (Array.isArray(data?.tasks) ? data.tasks.map(getTodoTaskText).filter(Boolean).join('\n') : '')
      : getNoteText(data);
    const title = typeof data?.title === 'string' ? data.title.trim() : '';
    return { title: (title || body.trim().split(/\r?\n/, 1)[0]).slice(0, 256), body: body.trim().slice(0, 2048) };
  };
  const selectedColorDisplay = selectedItemPresentation?.type === 'color'
    ? cardSidebars.color.appearance?.display.read(selectedItemPresentationData || {})
    : userSettings.preferredColorDisplay;
  const selectedColorCaptionVisible = selectedItemPresentation?.type === 'color'
    ? cardSidebars.color.captionVisible?.(selectedItemPresentationData) ?? true : true;

  function getSelectedLinkPresentation() {
    const firstSelectedLinkCaptionData = getLinkTargetData(allItems, selectedLinkCaptionTargets[0]);
    const selectedLinkCaptionVisible = isLinkCaptionVisible(firstSelectedLinkCaptionData);
    const selectedLinkCaptionAvailable = selectedLinkCaptionTargets.length > 0
      && selectedLinkCaptionTargets.every((target: any) => {
        const data = getLinkTargetData(allItems, target);
        return isLinkCaptionAvailable(data, getLinkTargetWidthGU(allItems, target, data, interfaceScale));
      });
    const selectedLinkDisplayInfoTargets = selectedLinkCaptionTargets.filter((target: any) => canToggleRichLinkInfo(allItems, target, interfaceScale));
    const selectedLinkDisplayInfoAvailable = selectedLinkCaptionTargets.length > 0
      && selectedLinkDisplayInfoTargets.length === selectedLinkCaptionTargets.length;
    const selectedLinkMediaOnlyPreferred = isLinkMediaOnlyPreferred(firstSelectedLinkCaptionData);
    const selectedLinkPreviewAvailable = selectedLinkCaptionTargets.length === 1
      && canToggleLinkPreview(firstSelectedLinkCaptionData)
      && isLinkDetailsVisible(firstSelectedLinkCaptionData, getLinkTargetWidthGU(allItems, selectedLinkCaptionTargets[0], firstSelectedLinkCaptionData, interfaceScale));
    const selectedLinkPreviewActive = firstSelectedLinkCaptionData?.showMedia !== false;
    const selectedLinkRenameAvailable = selectedLinkCaptionTargets.length === 1
      && Boolean(firstSelectedLinkCaptionData?.url)
      && isLinkDetailsVisible(firstSelectedLinkCaptionData, getLinkTargetWidthGU(allItems, selectedLinkCaptionTargets[0], firstSelectedLinkCaptionData, interfaceScale))
      && editingItemId !== selectedLinkCaptionTargets[0]?.itemId;
    return { selectedLinkCaptionVisible, selectedLinkCaptionAvailable, selectedLinkDisplayInfoTargets, selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred, selectedLinkPreviewAvailable, selectedLinkPreviewActive, selectedLinkRenameAvailable };
  }

  const { selectedLinkCaptionVisible, selectedLinkCaptionAvailable, selectedLinkDisplayInfoAvailable, selectedLinkMediaOnlyPreferred, selectedLinkPreviewAvailable, selectedLinkPreviewActive, selectedLinkRenameAvailable } = getSelectedLinkPresentation();
  const selectedCommentTargets = useMemo(
    () => getSelectedCommentTargets(allItems, selectedItemIds, nestedSelection),
    [allItems, selectedItemIds, nestedSelection]
  );
  const selectedCommentSelectionKey = colorTargetsKey(selectedCommentTargets);
  function getSelectedCommentAvailable() {
    return selectedCommentTargets.length === 1
      && canEditLoadedBoard && commentActions.canWrite === true;
  }
  const selectedCommentAvailable = getSelectedCommentAvailable();
  const commentActionInFlightRef = useRef(false);
  const handleCommentSelectedItem = useCallback(async () => {
    if (!selectedCommentAvailable || selectedCommentTargets.length !== 1 || isReadOnly || commentActionInFlightRef.current) return;
    commentActionInFlightRef.current = true;
    try {
      const target: any = selectedCommentTargets[0];
      const expectedBoardKey = coordinatorBoardKey;
      const expectedActor = itemPresentationActorIdentity;
      const expectedSelectionKey = selectedCommentSelectionKey;
      const initial: any = stateRef.current;
      const eligible = (state: any) => Boolean(state && state.boardKey === expectedBoardKey
        && state.loadedBoardKey === expectedBoardKey && state.actorIdentity === expectedActor
        && state.boardLoaded && !state.isReadOnly && state.canWriteComments === true
        && colorTargetsKey(getSelectedCommentTargets(state.allItems, state.selectedItemIds, state.nestedSelection)) === expectedSelectionKey);
      if (!eligible(initial) || !getCommentTargetData(initial.allItems, target)) return;
      if (await finishActiveEditor(boardIdentity) === false) return;
      const live: any = stateRef.current;
      if (!eligible(live)) return;
      const liveData = getCommentTargetData(live.allItems, target);
      if (!liveData) return;
      const isCardThread = (entry: any) => entry?.type === 'comment' && !entry.taskId;
      const firstThread = Array.isArray(liveData.attachedComments)
        ? liveData.attachedComments.find((thread: any) => isCardThread(thread) && typeof thread.id === 'string')
        : null;
      const thread = firstThread || {
        id: createId(),
        type: 'comment',
        data: { ...createCommentContent(), ...getDefaultItemDimensions('comment'), creatorId: commentActions.actorId }
      };
      if (!firstThread) {
        const created = setAllItems((previous: any) => {
          const current = stateRef.current;
          if (!eligible(current)) return previous;
          let updated = false;
          const next = previous.map((item: any) => {
            if (target.type === 'top-level' && isSelectedCommentHost(item) && item.id === target.itemId) {
              const attachedComments = Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : [];
              if (attachedComments.some(isCardThread)) return item;
              updated = true;
              return { ...item, data: { ...item.data, attachedComments: [...attachedComments, thread] } };
            }
            if (target.type !== 'nested' || item.type !== 'column' || item.id !== target.columnId) return item;
            let changed = false;
            const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
              if (card?.id !== target.itemId || !isSelectedCommentHost(card)) return card;
              const attachedComments = Array.isArray(card.data?.attachedComments) ? card.data.attachedComments : [];
              if (attachedComments.some(isCardThread)) return card;
              changed = true;
              updated = true;
              return { ...card, data: { ...card.data, attachedComments: [...attachedComments, thread] } };
            });
            return changed ? { ...item, data: { ...item.data, cards } } : item;
          });
          return updated ? next : previous;
        });
        if (created === false) return;
      }
      commentActions.requestAttachedThread?.({
        rootItemId: target.type === 'nested' ? target.columnId : target.itemId,
        ...(target.type === 'nested' ? { cardId: target.itemId } : {}),
        hostItemId: target.itemId,
        threadId: thread.id
      });
    } finally {
      commentActionInFlightRef.current = false;
    }
  }, [boardIdentity, commentActions, coordinatorBoardKey, finishActiveEditor, isReadOnly, itemPresentationActorIdentity, selectedCommentSelectionKey, selectedCommentTargets, selectedCommentAvailable, setAllItems, stateRef]);
  const handleRenameSelectedLink = useCallback(async () => {
    if (!selectedLinkRenameAvailable || selectedLinkCaptionTargets.length !== 1 || isReadOnly) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const expectedScopeKey = linkCaptionScopeKey;
    const expectedSelectionKey = selectedLinkCaptionSelectionKey;
    const target = selectedLinkCaptionTargets[0];
    if (linkCaptionEdit.isTitleEditing(expectedScopeKey, expectedSelectionKey)) return;
    const initial: any = stateRef.current;
    const initialData = getLinkTargetData(initial?.allItems || [], target);
    const targetIsEligible = (items: any, data: any) => Boolean(data?.url)
      && isLinkDetailsVisible(data, getLinkTargetWidthGU(items, target, data, interfaceScale));
    if (!initial || initial.boardKey !== expectedBoardKey || initial.loadedBoardKey !== expectedBoardKey
        || initial.actorIdentity !== expectedActor || initial.isReadOnly || !initial.boardLoaded
        || initial.editingItemId === target.itemId
        || colorTargetsKey(getSelectedLinkTargets(initial.allItems, initial.selectedItemIds, initial.nestedSelection)) !== expectedSelectionKey
        || !targetIsEligible(initial.allItems, initialData)) return;
    const finished = await finishActiveEditor(boardIdentity);
    if (finished === false) return;
    const live: any = stateRef.current;
    if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || live.editingItemId === target.itemId
        || colorTargetsKey(getSelectedLinkTargets(live.allItems, live.selectedItemIds, live.nestedSelection)) !== expectedSelectionKey
        || linkCaptionEdit.getCurrentContext().scopeKey !== expectedScopeKey
        || linkCaptionEdit.getCurrentContext().selectionKey !== expectedSelectionKey
        || !targetIsEligible(live.allItems, getLinkTargetData(live.allItems, target))
        || linkCaptionEdit.isTitleEditing(expectedScopeKey, expectedSelectionKey)) return;
    const presentationKey = target.type === 'nested'
      ? nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId)
      : itemPresentationKey(boardIdentity, target.itemId);
    linkCaptionEdit.requestEdit({ scopeKey: expectedScopeKey, selectionKey: expectedSelectionKey, presentationKey, action: 'title-edit' });
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, interfaceScale, isReadOnly, itemPresentationActorIdentity, linkCaptionEdit, linkCaptionScopeKey, selectedLinkCaptionSelectionKey, selectedLinkCaptionTargets, selectedLinkRenameAvailable, stateRef]);

  return {
    selectedItemPresentation, selectedItemSupportsGit, githubCanEdit, selectedLinkCaptionAvailable,
    selectedLinkDisplayInfoAvailable, selectedLinkPreviewAvailable, selectedPresentationDefinition,
    selectedItemPresentationData, selectedItemDraftText, selectedLinkPreviewActive, selectedLinkMediaOnlyPreferred,
    selectedItemPresentationKey, selectedCommentAvailable, handleCommentSelectedItem, selectedColorDisplay,
    selectedColorCaptionVisible, selectedLinkCaptionVisible, selectedLinkRenameAvailable, handleRenameSelectedLink
  };
}
