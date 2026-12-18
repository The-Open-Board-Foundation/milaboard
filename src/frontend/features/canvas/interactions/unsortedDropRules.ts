import { canBeColumnCard, hasItemCapability } from '../../../../shared/domain/itemTypes';
import { SECTION_UNSORTED, itemSection } from '../../../../shared/domain/itemSections';
import { getUnsortedColumnIdAt } from '../../unsorted/dropPosition';
import type { SelectionTarget } from '../../boards/nestedSelection';

export function findUnsortedDragColumn(root: HTMLElement | null, point: { clientX: number; clientY: number },
  draggedItems: any[], draggedCount: number, itemById: ReadonlyMap<string, any>) {
  if (!root || !draggedCount || draggedItems.length !== draggedCount
      || !draggedItems.every(item => canBeColumnCard(item) && !item.data?.locked)) return null;
  const id = getUnsortedColumnIdAt(root, point.clientX, point.clientY);
  const column = id ? itemById.get(id) : null;
  return column?.type === 'column' && itemSection(column) === SECTION_UNSORTED && !column.data?.locked ? column : null;
}

export function canDropAtUnsortedRoot(items: any[], drag: { mixedTargets?: SelectionTarget[]; items: any[] }) {
  const canMove = (item: any) => item && !item.data?.locked
    && (itemSection(item) === SECTION_UNSORTED || hasItemCapability(item, 'unsorted'));
  if (drag.mixedTargets) return items.length === drag.items.length && items.every(canMove);
  return items.some(canMove) && items.every(item => item.type === 'arrow' || canMove(item));
}
