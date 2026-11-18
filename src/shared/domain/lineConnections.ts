import { MAX_BOARD_ITEMS } from './limits';
import { SECTION_CANVAS, itemSection } from './itemSections';
import { ITEM_TYPES } from './itemTypes';

const pairKey = (startId: any, endId: any) => (
  JSON.stringify(startId < endId ? [startId, endId] : [endId, startId])
);

// Return the missing consecutive connections in selection order, or null when
// the selection cannot form a valid chain. Existing arrows count in either direction.
export function planLineConnections(items: any, selectedIds: any) {
  if (!Array.isArray(items) || !Array.isArray(selectedIds) || selectedIds.length < 2) return null;

  const itemById = new Map<any, any>(items.map(item => [item.id, item]));
  const selected: any[] = [];
  const selectedSet = new Set<any>();
  for (const id of selectedIds) {
    if (typeof id !== 'string' || selectedSet.has(id)) return null;
    selectedSet.add(id);
    const item = itemById.get(id);
    if (!item || itemSection(item) !== SECTION_CANVAS) return null;
    if (item.type !== ITEM_TYPES.ARROW) selected.push(item);
  }
  if (selected.length < 2) return null;

  const existingPairs = new Set<any>();
  for (const item of items) {
    if (item.type === ITEM_TYPES.ARROW && typeof item.data?.startId === 'string' && typeof item.data?.endId === 'string') {
      existingPairs.add(pairKey(item.data.startId, item.data.endId));
    }
  }

  const connections: any[] = [];
  for (let index = 1; index < selected.length; index += 1) {
    const startId = selected[index - 1].id;
    const endId = selected[index].id;
    if (!existingPairs.has(pairKey(startId, endId))) connections.push({ startId, endId });
  }
  if (items.length + connections.length > MAX_BOARD_ITEMS) return null;
  return connections;
}
