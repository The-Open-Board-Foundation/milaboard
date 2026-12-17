import { isRasterImageMime } from './rasterImageUtils';
import { itemSection, SECTION_CANVAS } from '../../shared/domain/itemSections';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import type { Attachment, ToolItem } from '../../frontend/tools/cardConfiguration';

import { orderCanvasItems } from './imageReadingOrder';

// Keep column cards together and use board position for the containing item.
export function getOrderedBoardImages(items: ToolItem[], attachments: Map<string, Attachment> | Record<string, Attachment> | null | undefined, getDimensions = getItemDimensions) {
  const lookup = (id: string) => attachments instanceof Map ? attachments.get(id) : attachments?.[id];
  const entries = (Array.isArray(items) ? items : []).map((item, index) => ({ item, index }));
  const ordered = [
    ...orderCanvasItems(entries.filter(({ item }) => itemSection(item) === SECTION_CANVAS), getDimensions),
    ...entries.filter(({ item }) => itemSection(item) !== SECTION_CANVAS)
  ];
  const result: ToolItem[] = [];
  const add = (item: ToolItem) => {
    if (item?.type !== 'file' || !item.data?.attachmentId) return;
    if (isRasterImageMime(lookup(item.data.attachmentId)?.mimeType)) result.push(item);
  };
  for (const { item } of ordered) {
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(add);
    else add(item);
  }
  return result;
}

export function getAdjacentImage<T extends { id: string }>(images: T[], itemId: string, direction: number): T | null {
  const index = images.findIndex(item => item.id === itemId);
  if (index < 0 || images.length < 2 || (direction !== -1 && direction !== 1)) return null;
  return images[(index + direction + images.length) % images.length];
}

export function imageNavigationKey(event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'key' | 'preventDefault'>, canNavigate: boolean, onNavigate?: (direction: number) => void) {
  if (!canNavigate || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0;
  if (!direction) return false;
  event.preventDefault();
  onNavigate?.(direction);
  return true;
}
