import { toolRegistry, resolveDropSpec } from '../tools/registry.jsx';
import { createId } from '../../shared/id.js';
import { duplicateItems } from '../../shared/domain/boardItems.js';
import { keepRenderableArrows } from '../lib/items.js';
import { getBoardPathForId, getSharedBoardPath } from '../lib/routes.js';

// Actions triggered from the board context menu. These only run on explicit
// user clicks, so they intentionally stay simple closures over current state.
export function useItemActions({
  items,
  setItems,
  selectedItemIds,
  setSelectedItemIds,
  setEditingItemId,
  contextMenu,
  closeContextMenu,
  gridSize,
  snapToGrid,
  toWorld,
  deleteItems,
  clipboardRef,
  homeBoardId
  ,sharedBoardMode = false
}) {
  const getContextMenuWorldPoint = () => toWorld({ clientX: contextMenu.x, clientY: contextMenu.y });

  // 'line' creates a free-standing arrow; everything else resolves through the
  // tool registry.
  const createFromContextMenu = (rawType, dataOverrides = {}) => {
    const point = getContextMenuWorldPoint();
    let newItem;
    let editOnCreate = false;

    if (rawType === 'line') {
      const startPoint = { x: snapToGrid(point.x - gridSize * 2), y: snapToGrid(point.y) };
      const endPoint = { x: snapToGrid(point.x + gridSize * 2), y: snapToGrid(point.y) };
      newItem = {
        id: createId(),
        type: 'arrow',
        x: Math.min(startPoint.x, endPoint.x),
        y: Math.min(startPoint.y, endPoint.y),
        data: { ...toolRegistry.arrow.getInitialData(), startPoint, endPoint }
      };
    } else {
      const spec = resolveDropSpec(rawType);
      const tool = toolRegistry[spec.type];
      if (!tool) return;

      const initialData = { ...tool.getInitialData(), ...spec.dataOverrides, ...dataOverrides, createdAt: Date.now() };
      const itemWidth = initialData.width || gridSize * 5;
      const itemHeight = initialData.height || gridSize * 4;
      newItem = {
        id: createId(),
        type: spec.type,
        x: snapToGrid(point.x - itemWidth / 2),
        y: snapToGrid(point.y - itemHeight / 2),
        data: initialData
      };
      editOnCreate = spec.type === 'note' || spec.type === 'column';
    }

    setItems(prev => [...prev, newItem]);
    setSelectedItemIds([newItem.id]);
    setEditingItemId(editOnCreate ? newItem.id : null);
    closeContextMenu();
  };

  const selectAllItems = () => {
    setSelectedItemIds(items.map(item => item.id));
    closeContextMenu();
  };

  const sendSelectionToFront = () => {
    setItems(prev => {
      const selectedSet = new Set(selectedItemIds);
      return [...prev.filter(i => !selectedSet.has(i.id)), ...prev.filter(i => selectedSet.has(i.id))];
    });
    closeContextMenu();
  };

  const sendSelectionToBack = () => {
    setItems(prev => {
      const selectedSet = new Set(selectedItemIds);
      return [...prev.filter(i => selectedSet.has(i.id)), ...prev.filter(i => !selectedSet.has(i.id))];
    });
    closeContextMenu();
  };

  const duplicateSelection = () => {
    const duplicates = duplicateItems(items, selectedItemIds, gridSize);
    setItems(prev => [...prev, ...duplicates]);
    setSelectedItemIds(duplicates.map(d => d.id));
    closeContextMenu();
  };

  const deleteSelection = () => {
    deleteItems(selectedItemIds);
    closeContextMenu();
  };

  // Same filter as the Ctrl+C keydown handler: nodes only, no arrow links.
  const copySelection = () => {
    const selectedSet = new Set(selectedItemIds);
    clipboardRef.current = items.filter(i => selectedSet.has(i.id) && i.type !== 'arrow');
    closeContextMenu();
  };

  const cutSelection = () => {
    const selectedSet = new Set(selectedItemIds);
    clipboardRef.current = items.filter(i => selectedSet.has(i.id) && i.type !== 'arrow');
    deleteItems(selectedItemIds);
    closeContextMenu();
  };

  const openBoardInNewTab = (item) => {
    // Shortcuts open their TARGET board, not the alias item itself.
    const targetId = item.type === 'shortcut' ? item.data.targetBoardId : item.id;
    if (!targetId) { closeContextMenu(); return; }
    const path = sharedBoardMode ? getSharedBoardPath(targetId) : getBoardPathForId(targetId, item.data.label, homeBoardId);
    window.open(path, '_blank', 'noopener');
    closeContextMenu();
  };

  // Creates an alias item on the CURRENT board pointing at `item`'s board
  // (or, if `item` is itself a shortcut, at its existing target; shortcuts
  // never chain). Offset one grid cell down-right, same pattern as
  // duplicateSelection, so the new item lands next to its source.
  const createShortcut = (item) => {
    const targetBoardId = item.type === 'shortcut' ? item.data.targetBoardId : item.id;
    const newItem = {
      id: createId(),
      type: 'shortcut',
      x: item.x + gridSize,
      y: item.y + gridSize,
      data: {
        targetBoardId,
        label: item.data.label,
        color: item.data.color,
        icon: item.data.icon,
        width: 98,
        height: 139,
        createdAt: Date.now()
      }
    };
    setItems(prev => [...prev, newItem]);
    setSelectedItemIds([newItem.id]);
    closeContextMenu();
  };

  const renameItem = (item) => {
    setEditingItemId(item.id);
    closeContextMenu();
  };

  // Toggles data.locked on every selected item: if all are currently locked,
  // unlock them all; otherwise lock everything in the selection.
  const toggleLockSelection = () => {
    const selectedSet = new Set(selectedItemIds);
    const selected = items.filter(i => selectedSet.has(i.id));
    const allLocked = selected.length > 0 && selected.every(i => i.data.locked);
    const nextLocked = !allLocked;
    setItems(prev => prev.map(i => selectedSet.has(i.id) ? { ...i, data: { ...i.data, locked: nextLocked } } : i));
    closeContextMenu();
  };

  // Replaces the selected non-arrow, non-column items with one new column
  // positioned at the top-left of their bounding box, holding them as cards.
  const groupSelectionIntoColumn = () => {
    const selectedSet = new Set(selectedItemIds);
    const groupable = items.filter(i => selectedSet.has(i.id) && i.type !== 'arrow' && i.type !== 'column');
    if (groupable.length === 0) {
      closeContextMenu();
      return;
    }

    const sorted = [...groupable].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const minX = Math.min(...groupable.map(i => i.x));
    const minY = Math.min(...groupable.map(i => i.y));

    const cards = sorted.map((item) => {
      const rest = { ...item };
      delete rest.x;
      delete rest.y;
      return rest;
    });
    const columnTool = toolRegistry.column;
    const columnId = createId();
    const newColumn = {
      id: columnId,
      type: 'column',
      x: minX,
      y: minY,
      data: { ...columnTool.getInitialData(), cards, createdAt: Date.now() }
    };

    const groupedIds = new Set(groupable.map(i => i.id));
    setItems(prev => keepRenderableArrows([...prev.filter(i => !groupedIds.has(i.id)), newColumn]));
    setSelectedItemIds([columnId]);
    closeContextMenu();
  };

  return {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    duplicateSelection,
    deleteSelection,
    copySelection,
    cutSelection,
    openBoardInNewTab,
    renameItem,
    toggleLockSelection,
    groupSelectionIntoColumn,
    createShortcut
  };
}
