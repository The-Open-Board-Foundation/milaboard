import { useCallback, useMemo } from 'react';
import { areItemColorsEqual, isItemAccentColor, isNoteBackgroundColor } from '../../../shared/domain/itemColor.js';

const sameSelection = (left, right) => {
  if (!Array.isArray(left) || left.length !== right.length || left[0] !== right[0]) return false;
  const selected = new Set(left);
  return right.every(id => selected.has(id));
};

function summarizeColors(items, field) {
  const values = items.map(item => item.data?.[field] ?? null);
  const mixed = values.some(value => !areItemColorsEqual(value, values[0]));
  return { value: values[0], mixed };
}

export function useBulkItemColorTarget({ selectedIds, nestedSelection, items, setItems, scopeKey, actorKey, isReadOnly, boardReady, liveStateRef }) {
  const selectedItems = useMemo(() => {
    if (!Array.isArray(selectedIds) || selectedIds.length < 2 || new Set(selectedIds).size !== selectedIds.length) return null;
    const byId = new Map((Array.isArray(items) ? items : []).map(item => [item.id, item]));
    const resolved = selectedIds.map(id => byId.get(id));
    if (resolved.some(item => !item || (item.type !== 'note' && item.type !== 'todo' && item.type !== 'link'))) return null;
    return resolved;
  }, [items, selectedIds]);

  const capturedIds = useMemo(() => selectedItems?.map(item => item.id) || [], [selectedItems]);
  const allNotes = Boolean(selectedItems?.length) && selectedItems.every(item => item.type === 'note');
  const accent = useMemo(() => selectedItems ? summarizeColors(selectedItems, 'color') : null, [selectedItems]);
  const background = useMemo(() => allNotes && selectedItems ? summarizeColors(selectedItems, 'backgroundColor') : null, [allNotes, selectedItems]);

  const apply = useCallback((field, value) => {
    if (field === 'backgroundColor' ? !allNotes || !isNoteBackgroundColor(value) : field !== 'color' || (value !== null && !isItemAccentColor(value))) return;
    if (isReadOnly || capturedIds.length < 2) return;

    const expectedIds = [...capturedIds];
    setItems(currentItems => {
      const current = liveStateRef?.current;
      if (!current || current.boardKey !== scopeKey || current.loadedBoardKey !== scopeKey || current.actorIdentity !== actorKey
        || current.isReadOnly || !current.boardLoaded || current.nestedSelection
        || !sameSelection(current.selectedItemIds, expectedIds)) return currentItems;
      if (!Array.isArray(currentItems)) return currentItems;
      const byId = new Map(currentItems.map(item => [item.id, item]));
      const selectedNow = expectedIds.map(id => byId.get(id));
      if (selectedNow.some(item => !item || (item.type !== 'note' && item.type !== 'todo' && item.type !== 'link'))
        || (field === 'backgroundColor' && selectedNow.some(item => item.type !== 'note'))) return currentItems;

      let changed = false;
      const selectedSet = new Set(expectedIds);
      const nextItems = currentItems.map(item => {
        if (!selectedSet.has(item.id)) return item;
        const previous = item.data?.[field] ?? null;
        if (areItemColorsEqual(previous, value)) return item;
        changed = true;
        return { ...item, data: { ...item.data, [field]: value, modifiedAt: Date.now() } };
      });
      return changed ? nextItems : currentItems;
    });
  }, [actorKey, allNotes, capturedIds, isReadOnly, liveStateRef, scopeKey, setItems]);

  const setBackground = useCallback(value => apply('backgroundColor', value), [apply]);
  const setAccent = useCallback(value => apply('color', value), [apply]);
  if (!selectedItems || nestedSelection || isReadOnly || !boardReady) return null;

  return {
    key: `bulk:${scopeKey}:${capturedIds.join(',')}:${allNotes ? 'notes' : 'mixed'}`,
    type: allNotes ? 'note' : 'todo',
    count: selectedItems.length,
    supportsBackground: allNotes,
    backgroundColor: background?.value ?? null,
    backgroundMixed: background?.mixed ?? false,
    accentColor: accent?.value ?? null,
    accentMixed: accent?.mixed ?? false,
    setBackground,
    setAccent
  };
}
