const isBoardReference = (item: any) => item && isBoardReferenceType(item.type);
import { isBoardReferenceType } from '../../tools/cardCapabilities';

export function getBoardReferenceDropTarget(items: any, target: any, clientY: number) {
  if (!(target instanceof Element)) return null;

  const nestedNode = target.closest('[data-column-card-id]');
  const row = nestedNode || target.closest('[data-unsorted-item-id]');
  if (row) {
    const { top, height } = row.getBoundingClientRect();
    const inset = height * 18 / 92;
    if (clientY < top + inset || clientY >= top + height - inset) return null;
  }
  if (nestedNode) {
    const containerNode = nestedNode.closest('[data-board-item-id], [data-unsorted-item-id]');
    const containerId = containerNode?.getAttribute('data-board-item-id')
      || containerNode?.getAttribute('data-unsorted-item-id');
    const column = (items || []).find((item: any) => item?.id === containerId && item.type === 'column');
    const cardId = nestedNode.getAttribute('data-column-card-id');
    const card = column?.data?.cards?.find((item: any) => item?.id === cardId);
    if (isBoardReference(card)) return { item: card, itemId: card.id, containerId: column.id };
  }

  const itemNode = target.closest('[data-board-item-id], [data-unsorted-item-id]');
  const itemId = itemNode?.getAttribute('data-board-item-id') || itemNode?.getAttribute('data-unsorted-item-id');
  const item = (items || []).find((candidate: any) => candidate?.id === itemId);
  return isBoardReference(item) ? { item, itemId: item.id, containerId: null } : null;
}
