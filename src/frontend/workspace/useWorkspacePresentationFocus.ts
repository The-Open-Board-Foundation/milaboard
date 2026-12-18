import type { NestedSelection } from '../tools/toolContext';
import { useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { isPresentationFocusableItem } from '../features/presentation/presentationVisibility';
import { getPresentationHiddenItemIds } from '../features/presentation/presentationVisibility';

interface WorkspacePresentationFocusOptions {
  allItems: any;
  presentationActive: boolean;
  presentationSettings: { focusSelected: boolean; hideComments: boolean; preventEditing: boolean; };
  setSelectedItemIds: React.Dispatch<any>;
  setNestedSelection: React.Dispatch<React.SetStateAction<NestedSelection | null>>;
  items: any[];
  presentationFocusTarget: any;
  canResolvePresentationFocus: boolean;
  boardLoaded: boolean;
  loadedBoardKey: any;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  stableBoardId: string;
  setPresentationFocusTarget: React.Dispatch<any>;
  canSelectItems: boolean;
  presentationFocusIntentRef: React.RefObject<number>;
  finishActiveEditor: any;
  workspaceMountedRef: React.RefObject<boolean>;
  stateRef: React.RefObject<any>;
  setEditingItemId: React.Dispatch<any>;
  setPresentationMessage: React.Dispatch<React.SetStateAction<string>>;
  stopPresentationHook: () => any;
  updatePresentationSetting: (key: any, value: any) => Promise<boolean>;
  trashOpenIdentity: any;
  trashIdentity: string;
  canAccessTrash: boolean;
  setTrashOpenIdentity: React.Dispatch<any>;
}

export function useWorkspacePresentationFocus({
  allItems, presentationActive, presentationSettings, setSelectedItemIds, setNestedSelection, items,
  presentationFocusTarget, canResolvePresentationFocus, boardLoaded, loadedBoardKey, coordinatorBoardKey,
  itemPresentationActorIdentity, stableBoardId, setPresentationFocusTarget, canSelectItems,
  presentationFocusIntentRef, finishActiveEditor, workspaceMountedRef, stateRef, setEditingItemId,
  setPresentationMessage, stopPresentationHook, updatePresentationSetting, trashOpenIdentity, trashIdentity,
  canAccessTrash, setTrashOpenIdentity
}: WorkspacePresentationFocusOptions) {
  const presentationHiddenItemIds = useMemo(
    () => getPresentationHiddenItemIds(allItems, presentationActive, presentationSettings),
    [allItems, presentationActive, presentationSettings]
  );
  useLayoutEffect(() => {
    if (presentationHiddenItemIds.size === 0) return;
    // Keep hidden comments out of selection before browser input can act on it.

    setSelectedItemIds((previous: any) => {
      const visible = previous.filter((id: any) => !presentationHiddenItemIds.has(id));
      return visible.length === previous.length ? previous : visible;
    });
    setNestedSelection((previous: any) => previous && presentationHiddenItemIds.has(previous.cardId) ? null : previous);
  }, [presentationHiddenItemIds, setNestedSelection, setSelectedItemIds]);
  const presentationPointerItems = useMemo(() => presentationHiddenItemIds.size
    ? items.filter(item => !presentationHiddenItemIds.has(item.id))
    : items,
  [items, presentationHiddenItemIds]);
  const presentationFocusItem = useMemo(() => {
    const target: any = presentationFocusTarget;
    if (!presentationActive || !presentationSettings.focusSelected || !canResolvePresentationFocus
        || !boardLoaded || loadedBoardKey !== coordinatorBoardKey
        || target?.actorIdentity !== itemPresentationActorIdentity
        || target?.boardKey !== coordinatorBoardKey || target?.stableBoardId !== stableBoardId
        || presentationHiddenItemIds.has(target.itemId)) return null;
    if (target.containerId) {
      const column: any = allItems.find((item: any) => item.id === target.containerId && item.type === 'column');
      const child = Array.isArray(column?.data?.cards)
        ? column.data.cards.find((item: any) => item?.id === target.itemId)
        : null;
      return child ? { item: child, containerId: column.id } : null;
    }
    const selected = allItems.find((item: any) => item.id === target.itemId);
    return selected ? { item: selected, containerId: null } : null;
  }, [allItems, boardLoaded, canResolvePresentationFocus, coordinatorBoardKey, itemPresentationActorIdentity, loadedBoardKey, presentationActive, presentationFocusTarget, presentationSettings.focusSelected, presentationHiddenItemIds, stableBoardId]);
  useEffect(() => {
    if (!presentationFocusTarget) return;
    if (!presentationActive || !presentationSettings.focusSelected || !canResolvePresentationFocus
        || presentationFocusTarget.actorIdentity !== itemPresentationActorIdentity
        || presentationFocusTarget.boardKey !== coordinatorBoardKey
        || presentationFocusTarget.stableBoardId !== stableBoardId || !presentationFocusItem) {
      // The focus target is transient UI state. Clear it when its source item,
      // board, or access scope no longer resolves.

      setPresentationFocusTarget(null);
    }
  }, [canResolvePresentationFocus, coordinatorBoardKey, itemPresentationActorIdentity, presentationActive, presentationFocusItem, presentationFocusTarget, presentationSettings.focusSelected, setPresentationFocusTarget, stableBoardId]);
  const onFocusPresentationItem = useCallback((item: any, containerId: any = null, event: any = null) => {
    if (!presentationActive || !canSelectItems || !item?.id) return;
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const intent = ++presentationFocusIntentRef.current;
    const modifiedSelection = event?.shiftKey === true || event?.metaKey === true || event?.ctrlKey === true;
    const extendSelection = event?.shiftKey === true;
    const toggleSelection = event?.metaKey === true || event?.ctrlKey === true;
    void (async () => {
      if ((await finishActiveEditor?.()) === false) return;
      if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current) return;
      const current: any = stateRef.current;
      if (!current?.presentationActive || current.boardKey !== expectedBoardKey
          || current.actorIdentity !== expectedActor || !current.canSelectItems) return;
      const currentItem = containerId
        ? current.allItems?.find((entry: any) => entry.id === containerId)?.data?.cards?.find((entry: any) => entry?.id === item.id)
        : current.allItems?.find((entry: any) => entry.id === item.id);
      if (!currentItem) return;
      setEditingItemId(null);
      const focusEnabled = current.presentationSettings?.focusSelected === true;
      setPresentationFocusTarget(!modifiedSelection && focusEnabled && isPresentationFocusableItem(currentItem) ? {
        actorIdentity: expectedActor,
        boardKey: expectedBoardKey,
        stableBoardId: current.stableBoardId,
        itemId: item.id,
        containerId
      } : null);
      if (containerId) {
        const sameNested = current.nestedSelection?.columnId === containerId && current.nestedSelection?.cardId === item.id;
        if (toggleSelection && sameNested) setNestedSelection(null);
        else setNestedSelection({ columnId: containerId, cardId: item.id });
        setSelectedItemIds([]);
      } else {
        setNestedSelection(null);
        setSelectedItemIds((previous: any) => {
          if (toggleSelection && previous.includes(item.id)) return previous.filter((id: any) => id !== item.id);
          if (extendSelection || toggleSelection) return previous.includes(item.id) ? previous : [...previous, item.id];
          return [item.id];
        });
      }
    })();
  }, [canSelectItems, coordinatorBoardKey, finishActiveEditor, itemPresentationActorIdentity, presentationActive, presentationFocusIntentRef, setEditingItemId, setNestedSelection, setPresentationFocusTarget, setSelectedItemIds, stateRef, workspaceMountedRef]);
  const finishPresentationFocusEdit = useCallback(async (intent = ++presentationFocusIntentRef.current) => {
    const target: any = presentationFocusTarget;
    if (!target) return true;
    const expectedScope = `${target.actorIdentity}\u0000${target.boardKey}`;
    if ((await finishActiveEditor?.()) === false) {
      setPresentationMessage('Finish or save the current edit before closing the focused item. Your draft is still open.');
      return false;
    }
    const current: any = stateRef.current;
    if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current
        || `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}` !== expectedScope) return false;
    return true;
  }, [finishActiveEditor, presentationFocusIntentRef, presentationFocusTarget, setPresentationMessage, stateRef, workspaceMountedRef]);
  const onClearPresentationFocus = useCallback(async () => {
    const target: any = presentationFocusTarget;
    if (!target) return true;
    const intent = ++presentationFocusIntentRef.current;
    if (!(await finishPresentationFocusEdit(intent))) return false;
    const current: any = stateRef.current;
    const expectedScope = `${target.actorIdentity}\u0000${target.boardKey}`;
    if (!workspaceMountedRef.current || intent !== presentationFocusIntentRef.current
        || `${current?.actorIdentity || ''}\u0000${current?.boardKey || ''}` !== expectedScope) return false;
    setPresentationFocusTarget(null);
    setPresentationMessage('');
    return true;
  }, [finishPresentationFocusEdit, presentationFocusIntentRef, presentationFocusTarget, setPresentationFocusTarget, setPresentationMessage, stateRef, workspaceMountedRef]);
  const stopPresentation = useCallback(async () => {
    const stopped = await stopPresentationHook();
    if (stopped) setPresentationFocusTarget(null);
    return stopped;
  }, [setPresentationFocusTarget, stopPresentationHook]);
  const updatePresentationOption = useCallback(async (key: any, value: any) => {
    return updatePresentationSetting(key, value);
  }, [updatePresentationSetting]);
  useEffect(() => {
    if (trashOpenIdentity !== null && (trashOpenIdentity !== trashIdentity || !canAccessTrash)) {

      setTrashOpenIdentity(null);
    }
  }, [canAccessTrash, setTrashOpenIdentity, trashIdentity, trashOpenIdentity]);

  return {
    presentationHiddenItemIds, presentationPointerItems, presentationFocusItem, stopPresentation,
    updatePresentationOption, onFocusPresentationItem, onClearPresentationFocus, finishPresentationFocusEdit
  };
}
