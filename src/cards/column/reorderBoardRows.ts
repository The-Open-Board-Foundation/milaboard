import { itemSection, SECTION_UNSORTED } from '../../shared/domain/itemSections';
import type { ToolItem } from '../../frontend/tools/toolContext';
import { getSelectionTargets, type NestedSelection, type SelectionTarget } from '../../frontend/features/boards/nestedSelection';

type Direction = -1 | 1;

/** Reorder selected rows within each unlocked run, preserving order within both sets. */
export function reorderRows(rows: ToolItem[], selected: ReadonlySet<string>, direction: Direction, toEdge: boolean) {
  const next = rows.slice();
  if (toEdge) {
    let start = 0;
    for (let end = 0; end <= rows.length; end++) {
      if (end < rows.length && !rows[end].data?.locked) continue;
      const picked: ToolItem[] = [];
      const other: ToolItem[] = [];
      for (let index = start; index < end; index++) {
        const row = rows[index];
        (selected.has(row.id) ? picked : other).push(row);
      }
      const ordered = direction < 0 ? picked.concat(other) : other.concat(picked);
      ordered.forEach((row, index) => { next[start + index] = row; });
      start = end + 1;
    }
  } else {
    for (let index = direction < 0 ? 1 : rows.length - 2; index >= 0 && index < rows.length; index -= direction) {
      const neighbor = index + direction;
      if (!next[index].data?.locked && !next[neighbor].data?.locked
          && selected.has(next[index].id) && !selected.has(next[neighbor].id)) {
        [next[index], next[neighbor]] = [next[neighbor], next[index]];
      }
    }
  }
  return next.some((row, index) => row !== rows[index]) ? next : rows;
}

export function reorderBoardRows(items: ToolItem[], selection: NestedSelection | null, selectedIds: string[],
  direction: Direction, toEdge: boolean, isCollapsed: (item: ToolItem) => boolean) {
  const targets = selection ? getSelectionTargets(selection) : selectedIds.map(cardId => ({ columnId: null, cardId }));
  const childrenByColumn = new Map<string, Set<string>>();
  const topIds = new Set<string>();
  const moved: SelectionTarget[] = [];
  for (const { columnId, cardId } of targets) {
    if (columnId === null) topIds.add(cardId);
    else {
      const ids = childrenByColumn.get(columnId) ?? new Set<string>();
      ids.add(cardId);
      childrenByColumn.set(columnId, ids);
    }
  }
  const apply = (rows: ToolItem[], ids: Set<string>, columnId: string | null) => {
    const selected = rows.filter(row => ids.has(row.id));
    if (!selected.length || selected.some(row => row.data?.locked)
        || (columnId !== null && selected.length !== ids.size)) return rows;
    const next = reorderRows(rows, ids, direction, toEdge);
    if (next !== rows) {
      next.forEach((row, index) => {
        if (row !== rows[index] && ids.has(row.id)) moved.push({ columnId, cardId: row.id });
      });
    }
    return next;
  };
  const unsorted = topIds.size > 0 ? items.filter(item => itemSection(item) === SECTION_UNSORTED) : [];
  const nextUnsorted = apply(unsorted, topIds, null);
  let index = 0;
  const next = items.map(original => {
    const item = itemSection(original) === SECTION_UNSORTED && nextUnsorted !== unsorted ? nextUnsorted[index++] : original;
    const ids = childrenByColumn.get(item.id);
    if (ids && item.type === 'column' && Array.isArray(item.data.cards) && !item.data.locked && !isCollapsed(item)) {
      const cards = apply(item.data.cards, ids, item.id);
      return cards === item.data.cards ? item : { ...item, data: { ...item.data, cards } };
    }
    return item;
  });
  return { items: moved.length ? next : items, moved };
}
