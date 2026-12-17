import { SECTION_CANVAS, itemSection } from '../../../shared/domain/itemSections';
import { BOARD_ITEM_TYPE_SET, isArrowItem } from '../../../shared/domain/itemTypes';
import type { ToolItem } from '../../tools/toolContext';

export type SelectionAlignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'horizontal' | 'vertical';

export function canAlignCanvasItem(item: ToolItem): item is ToolItem & { x: number; y: number } {
  return BOARD_ITEM_TYPE_SET.has(item.type) && !isArrowItem(item) && !item.data.locked
    && itemSection(item) === SECTION_CANVAS && Number.isFinite(item.x) && Number.isFinite(item.y);
}

export function indexSelectionItems(items: readonly ToolItem[]) {
  const byId = new Map<string, ToolItem>();
  for (const item of items) byId.set(item.id, item);
  return byId;
}

export function getSelection(byId: ReadonlyMap<string, ToolItem>, ids: readonly string[]): ToolItem[] {
  const selection = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) return [];
    selection.push(item);
  }
  return selection;
}
