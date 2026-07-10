import { toolRegistry, resolveDropSpec } from '../tools/registry.jsx';
import { createId } from '../../shared/id.js';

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
  deleteItems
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

      const initialData = { ...tool.getInitialData(), ...spec.dataOverrides, ...dataOverrides };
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
    const selectedSet = new Set(selectedItemIds);
    const duplicates = items
      .filter(i => selectedSet.has(i.id))
      .map(item => ({ ...item, id: createId(), x: item.x + gridSize, y: item.y + gridSize }));
    setItems(prev => [...prev, ...duplicates]);
    setSelectedItemIds(duplicates.map(d => d.id));
    closeContextMenu();
  };

  const deleteSelection = () => {
    deleteItems(selectedItemIds);
    closeContextMenu();
  };

  return {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    duplicateSelection,
    deleteSelection
  };
}
