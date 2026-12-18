import { resolveCardPlacement, updateCardPlacements } from '../features/boards/cardPlacements';
import type { ToolItem } from '../tools/toolContext';
import { getCurrentSelectedLabelTargets } from '../features/workspace/useSelectionInspector';
import { useCallback } from 'react';
import { isLabelableItemType } from '../../shared/domain/itemLabels';
import { getMountedEditorView } from '../features/notes/getMountedEditorView';
import { itemPresentationKey, nestedItemPresentationKey } from '../features/items/itemPresentationKeys';
import { colorTargetsKey, getLabelTargetData } from './workspacePlacement';
import type { useWorkspaceAppearance } from './useWorkspaceAppearance';

interface WorkspaceLabelsOptions {
  selectedItemLabelTargets: ReturnType<typeof useWorkspaceAppearance>['selectedItemLabelTargets'];
  activeEditorMode: any;
  boardIdentity: string;
  activeEditorActions: any;
  activeEditor: any;
  finishActiveEditor: any;
  selectedItemLabelsAvailable: boolean;
  coordinatorBoardKey: string;
  stableBoardId: string;
  itemPresentationActorIdentity: string | null;
  selectedItemLabelSelectionKey: any;
  stateRef: React.RefObject<any>;
  setAllItems: (updater: any, imported?: boolean) => any;
  operationCoordinator: any;
  linkLabelCatalog: ReturnType<typeof useWorkspaceAppearance>['linkLabelCatalog'];
  labelCatalogCanWrite: any;
}

export function useWorkspaceLabels({
  selectedItemLabelTargets, activeEditorMode, boardIdentity, activeEditorActions, activeEditor,
  finishActiveEditor, selectedItemLabelsAvailable, coordinatorBoardKey, stableBoardId,
  itemPresentationActorIdentity, selectedItemLabelSelectionKey, stateRef, setAllItems, operationCoordinator,
  linkLabelCatalog, labelCatalogCanWrite
}: WorkspaceLabelsOptions) {
  const prepareLabelChange = useCallback(() => {
    const [target] = selectedItemLabelTargets;
    if (activeEditorMode === 'todo' && selectedItemLabelTargets.length === 1 && target) {
      const key = 'columnId' in target ? nestedItemPresentationKey(boardIdentity, target.columnId, target.itemId)
        : itemPresentationKey(boardIdentity, target.itemId);
      if (key === activeEditorActions.itemPresentationKey) {
        const view = getMountedEditorView(activeEditor);
        return Boolean(view?.dom.isConnected && !view.composing);
      }
    }
    return finishActiveEditor(boardIdentity);
  }, [activeEditor, activeEditorActions.itemPresentationKey, activeEditorMode, boardIdentity, finishActiveEditor, selectedItemLabelTargets]);
  const commitSelectedLinkLabel = useCallback(async (label: any, { addOnly = false }: any = {}) => {
    if (!selectedItemLabelsAvailable || !label?.id || label.readOnly === true) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    const initial: any = stateRef.current;
    if (!isCurrent(initial)) return false;
    const targets = getCurrentSelectedLabelTargets(initial).map(target => ({
      ...target, expectedType: resolveCardPlacement(initial.allItems, target, isLabelableItemType)?.card.type
    }));
    const initialData = targets.map(target => getLabelTargetData(initial.allItems, target)).filter(Boolean);
    if (!initialData.length) return false;
    const removeFromAll = !addOnly && initialData.every((data: any) => Array.isArray(data.labels) && data.labels.includes(label.id));
    if (await prepareLabelChange() === false) return false;
    const live = stateRef.current;
    if (!isCurrent(live)) return false;
    const modifiedAt = Date.now();
    setAllItems((previous: any) => {
      const current = stateRef.current;
      if (!isCurrent(current)) return previous;
      if (colorTargetsKey(getCurrentSelectedLabelTargets({ ...current, allItems: previous })) !== expectedSelectionKey) return previous;
      return updateCardPlacements(previous, targets, isLabelableItemType, data => {
        const labels = Array.isArray(data.labels) ? data.labels : [];
        if (labels.includes(label.id) !== removeFromAll) return data;
        const nextLabels = removeFromAll ? labels.filter(id => id !== label.id) : [...labels, label.id];
        const nextData: ToolItem['data'] = { ...data, modifiedAt };
        if (nextLabels.length) nextData.labels = nextLabels;
        else delete nextData.labels;
        return nextData;
      });
    });
    return true;
  }, [coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, setAllItems, stableBoardId, stateRef]);
  const handleToggleLinkLabel = useCallback((label: any) => commitSelectedLinkLabel(label), [commitSelectedLinkLabel]);
  const handleSubmitLinkLabel = useCallback(async (matchOrDraft: any, rawValue: any) => {
    if (!selectedItemLabelsAvailable) return false;
    if (matchOrDraft?.id) {
      if (matchOrDraft.readOnly === true) return false;
      return commitSelectedLinkLabel(matchOrDraft, { addOnly: true });
    }
    const initial = stateRef.current;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    if (!isCurrent(initial)) return false;
    if (await prepareLabelChange() === false) return false;
    if (!isCurrent(stateRef.current)) return false;
    void rawValue;
    const targets = getCurrentSelectedLabelTargets(stateRef.current)
      .map((target: any) => ({ itemId: target.itemId, ...(target.type === 'nested' ? { containerId: target.columnId } : {}) }));
    return operationCoordinator.createAndAssignLinkLabel(coordinatorBoardKey, matchOrDraft, targets, {
      isCurrent: () => isCurrent(stateRef.current)
    });
  }, [commitSelectedLinkLabel, coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, operationCoordinator, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, stableBoardId, stateRef]);
  const runLabelRecordAction = useCallback(async (label: any, action: any) => {
    if (!label || label.readOnly === true || !selectedItemLabelsAvailable) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const expectedSelectionKey = selectedItemLabelSelectionKey;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole)
      && colorTargetsKey(getCurrentSelectedLabelTargets(current)) === expectedSelectionKey);
    if (!isCurrent(stateRef.current) || await prepareLabelChange() === false || !isCurrent(stateRef.current)) return false;
    return action();
  }, [coordinatorBoardKey, prepareLabelChange, itemPresentationActorIdentity, selectedItemLabelSelectionKey, selectedItemLabelsAvailable, stableBoardId, stateRef]);
  const handleRenameLinkLabel = useCallback((label: any, name: any) => runLabelRecordAction(label, () => linkLabelCatalog.rename(label.id, name)), [linkLabelCatalog, runLabelRecordAction]);
  const handleRecolorLinkLabel = useCallback((label: any, color: any) => runLabelRecordAction(label, () => linkLabelCatalog.recolor(label.id, color)), [linkLabelCatalog, runLabelRecordAction]);
  const handleDeleteLinkLabel = useCallback((label: any) => runLabelRecordAction(label, () => linkLabelCatalog.remove(label.id)), [linkLabelCatalog, runLabelRecordAction]);
  const renameCatalogLabel = linkLabelCatalog.rename;
  const handleInlineRenameLinkLabel = useCallback(async (label: any, name: any) => {
    if (!label || label.readOnly === true || !labelCatalogCanWrite) return false;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedBoardId = stableBoardId;
    const expectedActor = itemPresentationActorIdentity;
    const isCurrent = (current: any) => Boolean(current && current.boardKey === expectedBoardKey
      && current.loadedBoardKey === expectedBoardKey && current.stableBoardId === expectedBoardId
      && current.actorIdentity === expectedActor && current.boardLoaded && !current.isReadOnly
      && ['owner', 'editor'].includes(current.accessRole));
    if (!isCurrent(stateRef.current) || await finishActiveEditor(boardIdentity) === false || !isCurrent(stateRef.current)) return false;
    await renameCatalogLabel(label.id, name);
    return true;
  }, [boardIdentity, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, labelCatalogCanWrite, renameCatalogLabel, stableBoardId, stateRef]);

  return {
    handleInlineRenameLinkLabel, handleToggleLinkLabel, handleSubmitLinkLabel, handleRenameLinkLabel,
    handleRecolorLinkLabel, handleDeleteLinkLabel
  };
}
