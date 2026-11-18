import { isRasterImageMime } from './rasterImageUtils';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';

import { orderCanvasItems } from './imageReadingOrder';

// Keep column cards together and use board position for the containing item.
export function getOrderedBoardImages(items: any, attachments: any, getDimensions = getItemDimensions) {
  const lookup = (id: any) => attachments instanceof Map ? attachments.get(id) : attachments?.[id];
  const entries = (Array.isArray(items) ? items : []).map((item, index) => ({ item, index }));
  const ordered = [
    ...orderCanvasItems(entries.filter(({ item }: any) => itemSection(item) === SECTION_CANVAS), getDimensions),
    ...entries.filter(({ item }: any) => itemSection(item) !== SECTION_CANVAS)
  ];
  const result: any[] = [];
  const add = (item: any) => {
    if (item?.type !== 'file' || !item.data?.attachmentId) return;
    if (isRasterImageMime(lookup(item.data.attachmentId)?.mimeType)) result.push(item);
  };
  for (const { item } of ordered) {
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(add);
    else add(item);
  }
  return result;
}

export function getAdjacentImage(images: any, itemId: any, direction: any) {
  const index = images.findIndex((item: any) => item.id === itemId);
  if (index < 0 || images.length < 2 || (direction !== -1 && direction !== 1)) return null;
  return images[(index + direction + images.length) % images.length];
}

export function imageNavigationKey(event: any, canNavigate: any, onNavigate: any) {
  if (!canNavigate || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0;
  if (!direction) return false;
  event.preventDefault();
  onNavigate?.(direction);
  return true;
}
