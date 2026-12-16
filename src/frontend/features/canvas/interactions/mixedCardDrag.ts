import { itemSection, SECTION_CANVAS } from '../../../../shared/domain/itemSections';
import { canBeColumnCard } from '../../../../shared/domain/itemTypes';
import { getColumnRowGeometry, getColumnRowOffset } from '../../../../shared/domain/columnCardGeometry';
import { COLUMN_CARD_INSET, getColumnCardContentWidth, getItemDimensions } from '../../../../shared/domain/itemGeometry';
import type { ToolItem } from '../../../tools/toolContext';
import type { SelectionTarget } from '../../boards/nestedSelection';

export function resolveMixedCardDrag(items: ToolItem[], targets: SelectionTarget[]) {
  const targetsById = new Map(targets.map(target => [target.cardId, target]));
  const entries = items.flatMap((host, hostIndex) => {
    const topTarget = targetsById.get(host.id);
    if (topTarget?.columnId === null) return [{ host, card: host, target: topTarget, hostIndex, rowIndex: -1 }];
    if (host.type !== 'column') return [];
    return (host.data.cards as ToolItem[] || []).flatMap((card, rowIndex) => {
      const target = targetsById.get(card.id);
      return target?.columnId === host.id ? [{ host, card, target, hostIndex, rowIndex }] : [];
    });
  });
  return entries.length === targets.length && entries.every(({ host, card, target }) =>
    !host.data?.locked && !card.data?.locked && (!target.columnId || canBeColumnCard(card))) ? entries : null;
}

export type MixedDragEntry = NonNullable<ReturnType<typeof resolveMixedCardDrag>>[number];

export function getMixedDragGeometry(entries: MixedDragEntry[], board: HTMLElement | null,
  transform: { scale: number; x: number; y: number }, interfaceScale: number) {
  const doc = board?.ownerDocument;
  const boardRect = board?.getBoundingClientRect();
  const hosts = new Map<string, { left: number; top: number }>();
  const rowOffsets = new Map<string, number[]>();
  const rows = new Map<string, HTMLElement>();
  const entriesByPoint = entries.map(entry => {
    const { host, card, target, rowIndex } = entry;
    let hostPoint = hosts.get(host.id);
    if (!hostPoint) {
      const selector = itemSection(host) === SECTION_CANVAS ? 'data-board-item-id' : 'data-unsorted-item-id';
      const rect = doc?.querySelector(`[${selector}="${CSS.escape(host.id)}"]`)?.getBoundingClientRect();
      hostPoint = rect ?? {
        left: (boardRect?.left ?? 0) + transform.x + (host.x ?? 0) * transform.scale,
        top: (boardRect?.top ?? 0) + transform.y + (host.y ?? 0) * transform.scale
      };
      hosts.set(host.id, hostPoint);
    }
    const row = target.columnId ? doc?.getElementById(`column-cards-${target.columnId}`)
      ?.querySelector<HTMLElement>(`:scope > [data-column-card-id="${CSS.escape(card.id)}"]`) : null;
    if (row) rows.set(card.id, row);
    const rowRect = row?.getBoundingClientRect();
    const scale = itemSection(host) === SECTION_CANVAS ? transform.scale : interfaceScale;
    let rowOffset = 0;
    if (!rowRect && target.columnId) {
      let offsets = rowOffsets.get(host.id);
      if (!offsets) {
        const rowWidth = getColumnCardContentWidth(getItemDimensions(host).width);
        let height = 0;
        offsets = (host.data.cards as ToolItem[]).map((child, index) => {
          const offset = getColumnRowOffset(height, index);
          height += getColumnRowGeometry(child, rowWidth, interfaceScale).height;
          return offset;
        });
        rowOffsets.set(host.id, offsets);
      }
      rowOffset = offsets[rowIndex] ?? 0;
    }
    const point = rowRect ?? {
      left: hostPoint.left + (target.columnId ? COLUMN_CARD_INSET * scale : 0),
      top: hostPoint.top + rowOffset * scale
    };
    return { ...entry, point };
  });
  entriesByPoint.sort((a, b) => a.point.top - b.point.top
    || a.point.left - b.point.left || a.hostIndex - b.hostIndex || a.rowIndex - b.rowIndex);
  return { entriesByPoint, rows };
}
