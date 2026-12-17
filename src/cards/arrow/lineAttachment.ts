import { elementsAtOverviewPoint } from '../../frontend/features/canvas/overviewPointerTargets';
import { SECTION_CANVAS, itemSection } from '../../shared/domain/itemSections';
import { DOCUMENT_DISPLAY_MODES } from '../../shared/domain/documentContent';
import { ITEM_TYPES } from '../../shared/domain/itemTypes';
import { createLineAnchor, resolveLineEndpoint } from '../../shared/domain/lineEndpoints';
import { snapLineEndpoint } from './lineSnap';

// Use painted DOM order so a column card wins over its column and overlays
// cannot accidentally connect a line to a card behind them.
export function findLineAttachmentTarget(event: any, board: any, itemById: any, excludedId: any) {
  if (!board) return null;
  for (const element of elementsAtOverviewPoint(event.clientX, event.clientY)) {
    if (element.closest('[role="dialog"], [role="menu"], [data-toolbar-size]')) return null;
    if (element.matches('[data-overview-previews]')) return null;
    const owner = element.closest('[data-board-item-id]');
    if (!owner || !board.contains(owner)) continue;
    const item = itemById.get(owner.getAttribute('data-board-item-id'));
    if (!item || item.type === 'arrow' || itemSection(item) !== SECTION_CANVAS) continue;
    const cardNode = element.closest('[data-column-card-id]');
    const card = item.type === 'column' && cardNode && owner.contains(cardNode)
      ? item.data?.cards?.find((entry: any) => entry.id === cardNode.getAttribute('data-column-card-id')) : null;
    const target = card || item;
    if (target.id === excludedId) return null;
    const locked = item.data?.locked === true || target.data?.locked === true;
    return {
      item: target,
      node: card ? cardNode : owner,
      blocked: locked,
      fixedPointDisabled: locked
        || target.data?.displayMode === DOCUMENT_DISPLAY_MODES.ICON_VIEW
        || target.type === ITEM_TYPES.BOARD
        || target.type === ITEM_TYPES.SHORTCUT
    };
  }
  return null;
}

export function clearLineAttachmentHover(drag: any) {
  const hover = drag?.lineAttachmentHover;
  if (!hover) return;
  clearTimeout(hover.timer);
  hover.node?.classList.remove('mila-line-attachment-ready');
  delete drag.lineAttachmentHover;
}

export function updateLineAttachmentHover(drag: any, target: any, event: any, isCurrent: any, onReady: any) {
  if (target?.blocked || target?.fixedPointDisabled) target = null;
  let hover = drag.lineAttachmentHover;
  if (!target || hover?.itemId !== target.item.id || hover.node !== target.node) {
    clearLineAttachmentHover(drag);
    if (!target) return;
    hover = { itemId: target.item.id, node: target.node, x: event.clientX, y: event.clientY, ready: false };
    drag.lineAttachmentHover = hover;
  } else if (hover.ready || (hover.x === event.clientX && hover.y === event.clientY)) return;
  else { hover.x = event.clientX; hover.y = event.clientY; }
  clearTimeout(hover.timer);
  hover.timer = setTimeout(() => {
    if (!isCurrent() || drag.lineAttachmentHover !== hover || !hover.node.isConnected) return;
    hover.ready = true;
    hover.node.classList.add('mila-line-attachment-ready');
    onReady?.();
  }, 500);
}

export function lineAttachmentRect(node: any, board: any, transform: any) {
  const rect = node.getBoundingClientRect();
  const boardRect = board.getBoundingClientRect();
  const scale = transform.scale || 1;
  return { x: (rect.left - boardRect.left - transform.x) / scale,
    y: (rect.top - boardRect.top - transform.y) / scale,
    width: rect.width / scale, height: rect.height / scale };
}

/** Return the anchor and its resolved world position for a fixed endpoint. */
export function getFixedLineAttachment(target: any, board: any, transform: any, worldPointer: any, options: Record<string, any> = {}) {
  if (!target?.node || !board || target.blocked || target.fixedPointDisabled) return null;
  const rect = lineAttachmentRect(target.node, board, transform);
  const gridSize = options.gridSize || 10;
  const adjusted = options.shiftKey && options.fixedPoint
    ? snapLineEndpoint(options.fixedPoint, worldPointer, { shiftKey: true })
    : worldPointer;
  const point = {
    x: Math.max(rect.x, Math.min(rect.x + rect.width, adjusted.x)),
    y: Math.max(rect.y, Math.min(rect.y + rect.height, adjusted.y))
  };
  const anchor = createLineAnchor(point, rect,
    Boolean(target.node.querySelector('[data-image-replacement-target]')), gridSize);
  if (!anchor) return null;
  const position = resolveLineEndpoint({ x: rect.x, y: rect.y }, rect, anchor, null);
  return { anchor, point: position };
}
