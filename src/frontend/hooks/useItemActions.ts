import { captureLegacyLineCurves, applyLegacyLineCurves } from '../features/lines/legacyLineCurves';
import { toolRegistry, resolveDropSpec } from '../tools/registry';
import { createId } from '../../shared/id';
import { groupItemsIntoColumn } from '../../shared/domain/boardItems';
import { planLineConnections } from '../../shared/domain/lineConnections';
import { canBeColumnCard } from '../../shared/domain/itemTypes';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { findBoardReference, getAvailableBoardReferenceId } from '../lib/boardReferences';
import { getItemSize as measureItem } from '../features/canvas/interactions/geometry';
import { createDefaultLineGeometry } from '../features/lines/defaultLineGeometry';
import { enumerateCommentReplyDraftScopesForItem, checkCommentDraftScopeChange } from '../features/comments/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../features/notes/editorDraftRecovery';
import { selectBoardAutoColor } from '../../shared/domain/boardAutoColor';

const reorderUnlockedSelection = (items: any, selectedIds: any, direction: any) => {
  const selectedSet = new Set<any>(selectedIds);
  const positions: any[] = [];
  const unlocked: any[] = [];
  items.forEach((item: any, index: any) => {
    if (item.data?.locked === true) return;
    positions.push(index);
    unlocked.push(item);
  });
  if (!unlocked.some(item => selectedSet.has(item.id))) return items;

  let next = [...unlocked];
  if (direction === 'front') {
    next = [...unlocked.filter(item => !selectedSet.has(item.id)), ...unlocked.filter(item => selectedSet.has(item.id))];
  } else if (direction === 'back') {
    next = [...unlocked.filter(item => selectedSet.has(item.id)), ...unlocked.filter(item => !selectedSet.has(item.id))];
  } else if (direction === 'forward') {
    for (let index = next.length - 2; index >= 0; index -= 1) {
      if (!selectedSet.has(next[index]?.id) || selectedSet.has(next[index + 1]?.id)) continue;
      [next[index], next[index + 1]] = [next[index + 1], next[index]];
    }
  } else if (direction === 'backward') {
    for (let index = 1; index < next.length; index += 1) {
      if (!selectedSet.has(next[index]?.id) || selectedSet.has(next[index - 1]?.id)) continue;
      [next[index], next[index - 1]] = [next[index - 1], next[index]];
    }
  }

  if (next.every((item, index) => item === unlocked[index])) return items;
  const reordered = [...items];
  positions.forEach((position, index) => { reordered[position] = next[index]; });
  return reordered;
};

// Actions triggered from the board context menu. These only run on explicit
// user clicks, so they intentionally stay simple closures over current state.
export function useItemActions({
  items,
  allItems = items,
  setItems,
  setAllItems = setItems,
  selectedItemIds,
  setSelectedItemIds,
  setEditingItemId,
  contextMenu,
  closeContextMenu,
  gridSize,
  snapToGrid,
  toWorld,
  deleteItems,
  copyCommands,
  stateRef,
  boardRef,
  transform,
  getItemDimensions,
  columnLineCache,
  interfaceScale,
  boardKey,
  actorKey,
  boardLoaded = true,
  readOnly = false,
  onNotice
}: any) {
  const editorDraftRecovery = useEditorDraftRecovery();
  const getContextMenuWorldPoint = () => toWorld({ clientX: contextMenu.x, clientY: contextMenu.y });

  // 'arrow' creates a free-standing arrow; everything else resolves through the
  // tool registry.
  const createFromContextMenu = (rawType: any, dataOverrides: Record<string, any> = {}, { selectOnCreate = true }: any = {}) => {
    const current = stateRef.current;
    if (readOnly || !boardLoaded || !current || current.isReadOnly || !current.boardLoaded
        || current.boardKey !== boardKey || current.loadedBoardKey !== boardKey
        || current.actorIdentity !== actorKey) {
      closeContextMenu();
      return;
    }
    const point = getContextMenuWorldPoint();
    let newItem;
    let editOnCreate = false;

    if (rawType === 'arrow') {
      const { x, y, startPoint, endPoint } = createDefaultLineGeometry(point, 10, snapToGrid);
      newItem = {
        id: createId(),
        type: 'arrow',
        x,
        y,
        data: { ...toolRegistry.arrow.getInitialData(), startPoint, endPoint }
      };
    } else {
      const spec = resolveDropSpec(rawType);
      const tool = toolRegistry[spec.type];
      if (!tool) return;

      const initialData: Record<string, any> = { ...tool.getInitialData(), ...spec.dataOverrides, ...dataOverrides, createdAt: Date.now() };
      if (spec.type === 'board' && initialData.label?.trim()) {
        Object.assign(initialData, selectBoardAutoColor({ title: initialData.label, locale: current.locale,
          createdAt: current.createdAt, palette: current.defaultColorPalette, items: current.allItems || current.items }));
      }
      const { w: itemWidth, h: itemHeight } = measureItem({ type: spec.type, data: initialData }, gridSize);
      newItem = {
        id: createId(),
        type: spec.type,
        x: snapToGrid(point.x - itemWidth / 2),
        y: snapToGrid(point.y - itemHeight / 2),
        data: initialData
      };
      editOnCreate = tool.editOnCreate;
    }

    setItems((prev: any) => [...prev, newItem]);
    setSelectedItemIds(selectOnCreate ? [newItem.id] : []);
    setEditingItemId(editOnCreate ? newItem.id : null);
    closeContextMenu();
  };

  const selectAllItems = () => {
    setSelectedItemIds(items.map((item: any) => item.id));
    closeContextMenu();
  };

  const sendSelectionToFront = () => {
    setItems((prev: any) => {
      return reorderUnlockedSelection(prev, selectedItemIds, 'front');
    });
    closeContextMenu();
  };

  const sendSelectionToBack = () => {
    setItems((prev: any) => {
      return reorderUnlockedSelection(prev, selectedItemIds, 'back');
    });
    closeContextMenu();
  };

  const moveSelectionForward = () => {
    setItems((prev: any) => {
      return reorderUnlockedSelection(prev, selectedItemIds, 'forward');
    });
    closeContextMenu();
  };

  const moveSelectionBackward = () => {
    setItems((prev: any) => {
      return reorderUnlockedSelection(prev, selectedItemIds, 'backward');
    });
    closeContextMenu();
  };

  const nudgeSelection = (dx: any, dy: any) => {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return false;
    const selectedSet = new Set<any>(selectedItemIds);
    const isMovable = (item: any) => {
      if (item.data?.locked === true) return false;
      if (item.type !== 'arrow') return Number.isFinite(item.x) && Number.isFinite(item.y);
      const hasAttachedEndpoint = Boolean(item.data?.startId || item.data?.endId);
      return !hasAttachedEndpoint && Number.isFinite(item.x) && Number.isFinite(item.y)
        && Number.isFinite(item.data?.startPoint?.x)
        && Number.isFinite(item.data?.startPoint?.y)
        && Number.isFinite(item.data?.endPoint?.x)
        && Number.isFinite(item.data?.endPoint?.y);
    };
    if (!items.some((item: any) => selectedSet.has(item.id) && isMovable(item))) return false;
    const movedIds = items.filter((item: any) => selectedSet.has(item.id) && item.type !== 'arrow' && isMovable(item)).map((item: any) => item.id);
    const promotions = captureLegacyLineCurves(allItems, movedIds, { board: boardRef?.current, transform, getDimensions: getItemDimensions, cache: columnLineCache, interfaceScale });

    setItems((prev: any) => {
      let changed = false;
      const next = applyLegacyLineCurves(prev, promotions).map((item: any) => {
        if (!selectedSet.has(item.id) || item.data?.locked === true) return item;
        if (item.type !== 'arrow') {
          if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return item;
          changed = true;
          return { ...item, x: item.x + dx, y: item.y + dy };
        }

        const hasAttachedEndpoint = Boolean(item.data?.startId || item.data?.endId);
        const { startPoint, endPoint } = item.data || {};
        if (hasAttachedEndpoint
            || !Number.isFinite(item.x) || !Number.isFinite(item.y)
            || !Number.isFinite(startPoint?.x) || !Number.isFinite(startPoint?.y)
            || !Number.isFinite(endPoint?.x) || !Number.isFinite(endPoint?.y)) return item;
        const nextX = item.x + dx;
        const nextY = item.y + dy;
        const nextStartPoint = { ...startPoint, x: startPoint.x + dx, y: startPoint.y + dy };
        const nextEndPoint = { ...endPoint, x: endPoint.x + dx, y: endPoint.y + dy };
        if (![nextX, nextY, nextStartPoint.x, nextStartPoint.y, nextEndPoint.x, nextEndPoint.y].every(Number.isFinite)) return item;
        changed = true;
        return {
          ...item,
          x: nextX,
          y: nextY,
          data: {
            ...item.data,
            startPoint: nextStartPoint,
            endPoint: nextEndPoint
          }
        };
      });
      return changed ? next : prev;
    });
    return true;
  };

  const duplicateSelection = () => copyCommands?.run(copyCommands.duplicate());

  const deleteSelection = () => {
    deleteItems(selectedItemIds);
    closeContextMenu();
  };

  const copySelection = () => copyCommands?.copy();

  const cutSelection = () => copyCommands?.cut();

  // Creates an alias item on the CURRENT board pointing at `item`'s board
  // (or, if `item` is itself a shortcut, at its existing target; shortcuts
  // never chain). Offset one grid cell down-right, same pattern as
  // duplicateSelection, so the new item lands next to its source.
  const createShortcut = (item: any) => {
    const current = stateRef?.current;
    const live = findBoardReference(current?.allItems, item?.id);
    const targetBoardId = getAvailableBoardReferenceId(live, current?.childCounts);
    if (readOnly || !boardLoaded || current?.isReadOnly || !current?.boardLoaded
        || current.boardKey !== boardKey || current.loadedBoardKey !== boardKey
        || current.actorIdentity !== actorKey || !targetBoardId) return closeContextMenu();
    item = live;
    const newItem = {
      id: createId(),
      type: 'shortcut',
      x: item.x + gridSize,
      y: item.y + gridSize,
      data: {
        ...toolRegistry.shortcut.getInitialData(),
        targetBoardId,
        label: item.data.label,
        color: item.data.color,
        secondaryColor: item.data.secondaryColor,
        icon: item.data.icon,
        createdAt: Date.now()
      }
    };
    setAllItems((prev: any) => {
      const state = stateRef.current;
      if (state?.boardKey !== boardKey || state.loadedBoardKey !== boardKey || !state.boardLoaded
          || state.actorIdentity !== actorKey || state.isReadOnly
          || getAvailableBoardReferenceId(findBoardReference(prev, item.id), state.childCounts) !== targetBoardId) return prev;
      return [...prev, newItem];
    });
    setSelectedItemIds([newItem.id]);
    closeContextMenu();
  };

  const renameItem = (item: any) => {
    setEditingItemId(item.id);
    closeContextMenu();
  };

  // Toggles data.locked on every selected item: if all are currently locked,
  // unlock them all; otherwise lock everything in the selection.
  const toggleLockSelection = () => {
    if (readOnly || !boardLoaded || selectedItemIds.length === 0) return closeContextMenu();
    const selectedSet = new Set<any>(selectedItemIds);
    const expectedBoardKey = boardKey;
    const expectedActor = actorKey;
    setAllItems((prev: any) => {
      const current = stateRef?.current;
      if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
        || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded
        || current.selectedItemIds.length !== selectedSet.size
        || current.selectedItemIds.some((id: any) => !selectedSet.has(id))) return prev;
      const selected = prev.filter((i: any) => selectedSet.has(i.id));
      if (selected.length !== selectedSet.size) return prev;
      const allLocked = selected.every((i: any) => i.data?.locked === true);
      const nextLocked = !allLocked;
      return prev.map((i: any) => selectedSet.has(i.id) ? { ...i, data: { ...i.data, locked: nextLocked } } : i);
    });
    closeContextMenu();
  };

  const canGroupSelection = (selection = selectedItemIds, sourceItems = allItems) => {
    if (!Array.isArray(selection) || selection.length === 0) return false;
    const selectedSet = new Set<any>(selection);
    const selected = sourceItems.filter((i: any) => selectedSet.has(i.id));
    return selected.length === selection.length
      && selected.every((item: any) => canBeColumnCard(item) && !item.data?.locked);
  };

  const connectSelectionWithLines = () => {
    const expectedBoardKey = boardKey;
    const expectedActor = actorKey;
    const selectedIds = [...selectedItemIds];
    const current = stateRef?.current;
    const initialPlan = planLineConnections(current?.allItems, selectedIds);
    if (readOnly || !boardLoaded || !current || current.boardKey !== expectedBoardKey
      || current.loadedBoardKey !== expectedBoardKey || current.actorIdentity !== expectedActor
      || current.isReadOnly || !current.boardLoaded
      || current.selectedItemIds.length !== selectedIds.length
      || current.selectedItemIds.some((id: any, index: any) => id !== selectedIds[index])
      || !initialPlan?.length) {
      closeContextMenu();
      return;
    }

    const arrowIds = initialPlan.map(() => createId());
    setAllItems((prev: any) => {
      const live = stateRef?.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || live.selectedItemIds.length !== selectedIds.length
        || live.selectedItemIds.some((id: any, index: any) => id !== selectedIds[index])) return prev;
      const plan = planLineConnections(prev, selectedIds);
      if (!plan || plan.length !== arrowIds.length) return prev;
      const arrows = plan.map(({ startId, endId }: any, index) => ({
        id: arrowIds[index],
        type: 'arrow',
        x: 0,
        y: 0,
        data: { startId, endId, startPoint: null as any, endPoint: null as any, cpOffset: { x: 0, y: 0 }, endArrow: false }
      }));
      return [...prev, ...arrows];
    });
    closeContextMenu();
  };

  // Groups the full selection. If any selected item is Unsorted, the new column
  // remains in Unsorted and each child keeps its original data.
  const groupSelectionIntoColumn = () => {
    const expectedBoardKey = boardKey;
    const expectedActor = actorKey;
    const selectedSet = new Set<any>(selectedItemIds);
    const current = stateRef?.current;
    if (readOnly || !boardLoaded || !current || current.boardKey !== expectedBoardKey
      || current.loadedBoardKey !== expectedBoardKey || current.actorIdentity !== expectedActor
      || current.isReadOnly || !current.boardLoaded
      || current.selectedItemIds.length !== selectedItemIds.length
      || current.selectedItemIds.some((id: any) => !selectedSet.has(id))
      || !canGroupSelection(selectedItemIds, current.allItems)) {
      closeContextMenu();
      return;
    }
    const groupable = current.allItems.filter((i: any) => selectedSet.has(i.id));
    if (groupable.length === 0) {
      closeContextMenu();
      return;
    }

    const columnTool = toolRegistry.column;
    const columnId = createId();
    const newColumn = {
      id: columnId,
      type: 'column',
      ...(groupable.some((item: any) => itemSection(item) === SECTION_UNSORTED) ? { section: SECTION_UNSORTED } : {}),
      x: Math.min(...groupable.map((i: any) => Number.isFinite(i.x) ? i.x : 0)),
      y: Math.min(...groupable.map((i: any) => Number.isFinite(i.y) ? i.y : 0)),
      data: { ...columnTool.getInitialData(), cards: [], createdAt: Date.now() }
    };

    const boardScope = `${current.namespace === 'shared' ? 'shared:' : ''}${current.stableBoardId || ''}`;
    const scopesFor = (sourceItems: any) => {
      const sourceScopes: any[] = [];
      for (const item of sourceItems) {
        const scopes = enumerateCommentReplyDraftScopesForItem(item, { boardScope });
        if (!scopes) return null;
        sourceScopes.push(...scopes);
      }
      const grouped = groupItemsIntoColumn(sourceItems, selectedSet, newColumn);
      const destinationColumn = grouped.find((item: any) => item.id === columnId && item.type === 'column');
      if (!destinationColumn) return null;
      const destinationScopes = enumerateCommentReplyDraftScopesForItem(destinationColumn, { boardScope });
      return destinationScopes ? { sourceScopes, destinationScopes } : null;
    };
    const initialScopes = scopesFor(groupable);
    const initialScopeCheck = initialScopes
      ? checkCommentDraftScopeChange(current, initialScopes.sourceScopes, initialScopes.destinationScopes, editorDraftRecovery)
      : { safe: false, reason: 'invalid-scope' };
    if (!initialScopeCheck.safe) {
      onNotice?.(initialScopeCheck.reason === 'active-editor'
        ? 'Close the active comment editor before grouping these items into a Column.'
        : 'Resolve comment reply drafts before grouping these items into a Column.');
      closeContextMenu();
      return;
    }

    const promotions = captureLegacyLineCurves(current.allItems, [...selectedSet], { board: boardRef?.current, transform, getDimensions: getItemDimensions, cache: columnLineCache, interfaceScale });
    let grouped = false;
    setAllItems((prev: any) => {
      const live = stateRef?.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded
        || live.selectedItemIds.length !== selectedSet.size
        || live.selectedItemIds.some((id: any) => !selectedSet.has(id))
        || !canGroupSelection(selectedItemIds, prev)) return prev;
      const liveSources = prev.filter((item: any) => selectedSet.has(item.id));
      const liveScopes = scopesFor(liveSources);
      if (!liveScopes || !checkCommentDraftScopeChange(live, liveScopes.sourceScopes,
        liveScopes.destinationScopes, editorDraftRecovery).safe) return prev;
      grouped = true;
      return groupItemsIntoColumn(applyLegacyLineCurves(prev, promotions), selectedSet, newColumn);
    });
    if (!grouped) {
      onNotice?.('Board access or comment reply drafts changed. Resolve any draft and try grouping again.');
      closeContextMenu();
      return;
    }
    setSelectedItemIds([columnId]);
    setEditingItemId(columnId);
    closeContextMenu();
  };

  return {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    moveSelectionForward,
    moveSelectionBackward,
    nudgeSelection,
    duplicateSelection,
    deleteSelection,
    copySelection,
    cutSelection,
    renameItem,
    toggleLockSelection,
    connectSelectionWithLines,
    groupSelectionIntoColumn,
    createShortcut
  };
}
