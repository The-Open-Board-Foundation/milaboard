import { useCallback, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { isCanvasNavigationTargetExcluded } from '../../frontend/features/canvas/navigationGuards';
import { getSelectionTargets, type NestedSelection, type SelectionTarget } from '../../frontend/features/boards/nestedSelection';
import { reorderBoardRows } from './reorderBoardRows';
import type { ToolItem } from '../../frontend/tools/toolContext';

type Options = {
  items: ToolItem[];
  stateRef: RefObject<any>;
  boardRef: RefObject<HTMLElement | null>;
  editingItemId: string | null;
  enabled: boolean;
  setSelectedItemIds: (ids: string[]) => void;
  updateItems: (updater: (items: ToolItem[]) => ToolItem[]) => boolean;
  isCollapsed: (item: ToolItem) => boolean;
  panBy: (x: number, y: number) => void;
  coordinator: {
    status: string;
    hasPending: boolean;
    hasActiveInteraction: boolean;
    pendingEditMutationId: string | null;
    historyActionVersion: number;
    lastHistoryAction: { version: number; sourceMutationId: string; mutationId: string } | null;
    flush: () => Promise<unknown>;
  };
};

function revealRows(root: HTMLElement, rows: HTMLElement[], preferred: HTMLElement | null, scroll: (delta: number) => void) {
  if (!rows.length) return;
  const top = root.getBoundingClientRect().top + root.clientTop;
  const bottom = top + root.clientHeight;
  const bounds = rows.map(row => row.getBoundingClientRect());
  const first = Math.min(...bounds.map(rect => rect.top));
  const last = Math.max(...bounds.map(rect => rect.bottom));
  const anchor = (preferred && rows.includes(preferred) ? preferred : rows[0]).getBoundingClientRect();
  const fits = last - first <= root.clientHeight;
  const start = fits ? first : anchor.top;
  const end = fits ? last : anchor.bottom;
  const delta = end - start > root.clientHeight || start < top ? start - top : end > bottom ? end - bottom : 0;
  if (delta) scroll(delta);
}

export function useKeyboardRowReorder({ items, stateRef, boardRef, editingItemId, enabled, setSelectedItemIds,
  updateItems, isCollapsed, panBy, coordinator }: Options) {
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const reveal = useRef<{ targets: SelectionTarget[]; primaryId?: string } | null>(null);
  const enabledRef = useRef(enabled);
  const previous = useRef<{ items: ToolItem[]; boardIdentity: unknown; historyVersion: number } | null>(null);
  const reorderHistory = useRef(new Map<string, SelectionTarget[]>());
  const pendingHistory = useRef<{
    controller: AbortController;
    boardIdentity: unknown;
    version: number;
    selection: NestedSelection | null;
    selectedIds: string[];
  } | null>(null);
  const clearPendingHistory = useCallback(() => {
    pendingHistory.current?.controller.abort();
    pendingHistory.current = null;
  }, []);
  const historyVersion = coordinator.historyActionVersion;
  const historyAction = coordinator.lastHistoryAction;
  useLayoutEffect(() => { enabledRef.current = enabled; }, [enabled]);
  useLayoutEffect(() => clearPendingHistory, [clearPendingHistory]);

  useLayoutEffect(() => {
    const state = stateRef.current;
    const before = previous.current;
    previous.current = { items, boardIdentity: state?.boardIdentity, historyVersion };
    let request = reveal.current;
    reveal.current = null;
    if (!state || !before || before.boardIdentity !== state.boardIdentity) {
      clearPendingHistory();
      return;
    }

    if (historyAction && before.historyVersion !== historyVersion) {
      const tracked = reorderHistory.current.get(historyAction.sourceMutationId);
      if (tracked) {
        reorderHistory.current.delete(historyAction.sourceMutationId);
        reorderHistory.current.set(historyAction.mutationId, tracked);
      }
      const history = pendingHistory.current;
      clearPendingHistory();
      if (tracked && history && history.version < historyVersion && history.boardIdentity === state.boardIdentity
          && state.nestedSelection === history.selection && state.selectedItemIds.length === 0) {
        const selected = history.selection ? getSelectionTargets(history.selection)
          : history.selectedIds.map(cardId => ({ columnId: null, cardId }));
        const targets = tracked.filter(target => selected.some(entry => entry.cardId === target.cardId && entry.columnId === target.columnId));
        if (targets.length) {
          if (!history.selection) setSelectedItemIds(history.selectedIds);
          request = { targets, primaryId: history.selection?.cardId ?? history.selectedIds[0] };
        }
      }
    } else if (editingItemId && items !== before.items) {
      const target = getSelectionTargets(state.nestedSelection).find(entry => entry.columnId && entry.cardId === editingItemId);
      const cards = target && before.items.find(item => item.id === target.columnId)?.data.cards as ToolItem[] | undefined;
      if (target && cards && !cards.some(card => card.id === editingItemId)) {
        request = { targets: [target], primaryId: target.cardId };
      }
    }
    if (!request) return;
    const board = boardRef.current;
    const unsorted = document.querySelector<HTMLElement>('#unsorted-dropzone [data-unsorted-list]');
    const canvasRows: HTMLElement[] = [];
    const unsortedRows: HTMLElement[] = [];
    let preferred: HTMLElement | null = null;
    for (const { columnId, cardId } of request.targets) {
      const card = CSS.escape(cardId);
      const list = columnId ? document.getElementById(`column-cards-${columnId}`) : null;
      const row = columnId ? list?.querySelector<HTMLElement>(`:scope > [data-column-card-id="${card}"]`)
        : unsorted?.querySelector<HTMLElement>(`[data-unsorted-item-id="${card}"]`);
      if (!row) continue;
      if (unsorted?.contains(row)) unsortedRows.push(row);
      else if (board?.contains(row)) canvasRows.push(row);
      if (cardId === request.primaryId || row.contains(document.activeElement)) preferred = row;
    }
    if (unsorted) revealRows(unsorted, unsortedRows, preferred, delta => { unsorted.scrollTop += delta; });
    if (board) revealRows(board, canvasRows, preferred, delta => panBy(0, delta));
  }, [boardRef, clearPendingHistory, editingItemId, historyAction, historyVersion, items, panBy, setSelectedItemIds, stateRef]);

  const runHistory = useCallback((start: () => boolean | undefined) => {
    const source = stateRef.current;
    const started = start();
    if (!started) return false;
    clearPendingHistory();
    if (source && (source.nestedSelection || source.selectedItemIds.length > 0) && reorderHistory.current.size) {
      const controller = new AbortController();
      pendingHistory.current = {
        controller, boardIdentity: source.boardIdentity, version: coordinator.historyActionVersion,
        selection: source.nestedSelection, selectedIds: source.selectedItemIds
      };
      const options = { capture: true, signal: controller.signal };
      document.addEventListener('pointerdown', clearPendingHistory, options);
      document.addEventListener('keydown', clearPendingHistory, options);
      document.addEventListener('wheel', clearPendingHistory, { ...options, passive: true });
    }
    return true;
  }, [clearPendingHistory, coordinator, stateRef]);

  const reorderRows = useCallback((direction: -1 | 1, toEdge: boolean, repeat: boolean) => {
    const source = stateRef.current;
    if (!source?.canWriteBoardItems || (repeat && pending.current > 0)) return;
    const selection = source.nestedSelection;
    const selectedIds = source.selectedItemIds;
    const isCurrent = () => {
      const live = stateRef.current;
      const focus = document.activeElement;
      return enabledRef.current && live?.boardIdentity === source.boardIdentity && live.canWriteBoardItems
        && live.nestedSelection === selection && live.selectedItemIds === selectedIds
        && !live.editingItemId && !live.activeCommentEditor && !live.drawingMode && !live.presentationActive
        && !coordinator.hasActiveInteraction && !isCanvasNavigationTargetExcluded(focus)
        && !focus?.closest('[role="grid"], [role="gridcell"], [data-note-toolbar], [data-toolbar-size]');
    };
    const apply = (current: ToolItem[]) => reorderBoardRows(current, selection, selectedIds, direction, toEdge, isCollapsed);
    pending.current++;
    queue.current = queue.current.then(async () => {
      if (!isCurrent() || apply(stateRef.current.allItems).moved.length === 0) return;
      if (coordinator.hasPending) await coordinator.flush();
      if (!isCurrent() || coordinator.hasPending || coordinator.status !== 'saved') return;
      let targets: SelectionTarget[] = [];
      const updated = updateItems(previous => {
        if (!isCurrent()) return previous;
        const next = apply(previous);
        targets = next.moved;
        if (targets.length) reveal.current = { targets, primaryId: selection?.cardId ?? selectedIds[0] };
        return next.items;
      });
      if (updated) {
        const saving = coordinator.flush();
        const mutationId = coordinator.pendingEditMutationId;
        if (mutationId && targets.length) {
          reorderHistory.current.set(mutationId, targets);
          if (reorderHistory.current.size > 100) {
            const oldest = reorderHistory.current.keys().next().value;
            if (oldest) reorderHistory.current.delete(oldest);
          }
        }
        await saving;
      } else reveal.current = null;
    }).catch(() => { reveal.current = null; }).finally(() => { pending.current--; });
  }, [coordinator, isCollapsed, stateRef, updateItems]);

  return { reorderRows, runHistory };
}
