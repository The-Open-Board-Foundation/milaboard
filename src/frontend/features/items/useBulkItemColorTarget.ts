import { useCallback, useMemo } from 'react';
import { getNestedCardIds } from '../boards/nestedSelection';
import { resolveNestedCommandSelection, sameNestedCommandSelection } from '../boards/nestedSelectionCommands';
import { areItemColorsEqual, isItemAccentColor, isNoteBackgroundColor } from '../../../shared/domain/itemColor';

const sameSelection = (left: any, right: any) => {
  if (!Array.isArray(left) || left.length !== right.length || left[0] !== right[0]) return false;
  const selected = new Set<any>(left);
  return right.every((id: any) => selected.has(id));
};

function summarizeColors(items: any, field: any) {
  const values = items.map((item: any) => item.data?.[field] ?? null);
  const mixed = values.some((value: any) => !areItemColorsEqual(value, values[0]));
  return { value: values[0], mixed };
}

export function useBulkItemColorTarget({ selectedIds, nestedSelection, items, setItems, scopeKey, actorKey, isReadOnly, boardReady, liveStateRef }: any) {
  const selectedItems: any = useMemo(() => {
    if (nestedSelection) {
      if (getNestedCardIds(nestedSelection).length < 2) return null;
      const selection = resolveNestedCommandSelection(items, nestedSelection);
      return selection?.cards.every(item => item.type === 'note') ? selection.cards : null;
    }
    if (!Array.isArray(selectedIds) || selectedIds.length < 2 || new Set<any>(selectedIds).size !== selectedIds.length) return null;
    const byId = new Map<any, any>((Array.isArray(items) ? items : []).map(item => [item.id, item]));
    const resolved = selectedIds.map(id => byId.get(id));
    if (resolved.some(item => !item || (item.type !== 'note' && item.type !== 'todo' && item.type !== 'link'))) return null;
    return resolved;
  }, [items, nestedSelection, selectedIds]);

  const capturedIds = useMemo(() => selectedItems?.map((item: any) => item.id) || [], [selectedItems]);
  const allNotes = Boolean(selectedItems?.length) && selectedItems.every((item: any) => item.type === 'note');
  const accent = useMemo(() => selectedItems ? summarizeColors(selectedItems, 'color') : null, [selectedItems]);
  const background = useMemo(() => allNotes && selectedItems ? summarizeColors(selectedItems, 'backgroundColor') : null, [allNotes, selectedItems]);

  const apply = useCallback((field: any, value: any) => {
    if (field === 'backgroundColor' ? !allNotes || !isNoteBackgroundColor(value) : field !== 'color' || (value !== null && !isItemAccentColor(value))) return;
    if (isReadOnly || capturedIds.length < 2) return;

    const expectedIds = [...capturedIds];
    setItems((currentItems: any) => {
      const current = liveStateRef?.current;
      if (!current || current.boardKey !== scopeKey || current.loadedBoardKey !== scopeKey || current.actorIdentity !== actorKey
        || current.isReadOnly || !current.boardLoaded || !Array.isArray(currentItems)) return currentItems;
      const selectedSet = new Set<any>(expectedIds);
      const modifiedAt = Date.now();
      const patchColor = (item: any) => selectedSet.has(item.id) && !areItemColorsEqual(item.data?.[field] ?? null, value)
        ? { ...item, data: { ...item.data, [field]: value, modifiedAt } } : item;
      if (nestedSelection) {
        if (!sameNestedCommandSelection(nestedSelection, current.nestedSelection)) return currentItems;
        const selection = resolveNestedCommandSelection(currentItems, nestedSelection);
        if (!selection || selection.cards.some(item => item.type !== 'note')) return currentItems;
        const cards = selection.column.data!.cards!.map(patchColor);
        if (cards.every((card, index) => card === selection.column.data!.cards![index])) return currentItems;
        return currentItems.map(item => item === selection.column ? { ...item, data: { ...item.data, cards } } : item);
      }
      if (current.nestedSelection || !sameSelection(current.selectedItemIds, expectedIds)) return currentItems;
      const byId = new Map<any, any>(currentItems.map(item => [item.id, item]));
      const selectedNow = expectedIds.map(id => byId.get(id));
      if (selectedNow.some(item => !item || (item.type !== 'note' && item.type !== 'todo' && item.type !== 'link'))
        || (field === 'backgroundColor' && selectedNow.some(item => item.type !== 'note'))) return currentItems;

      const nextItems = currentItems.map(patchColor);
      return nextItems.some((item, index) => item !== currentItems[index]) ? nextItems : currentItems;
    });
  }, [actorKey, allNotes, capturedIds, isReadOnly, liveStateRef, nestedSelection, scopeKey, setItems]);

  const setBackground = useCallback((value: any) => apply('backgroundColor', value), [apply]);
  const setAccent = useCallback((value: any) => apply('color', value), [apply]);
  if (!selectedItems || isReadOnly || !boardReady) return null;

  return {
    key: `bulk:${scopeKey}:${nestedSelection?.columnId || ''}:${capturedIds.join(',')}:${allNotes ? 'notes' : 'mixed'}`,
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
