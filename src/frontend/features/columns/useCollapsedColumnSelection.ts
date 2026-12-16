import { useCallback, useLayoutEffect, useRef } from 'react';
import { deepEqual } from '../../../shared/domain/deepEqual';
import type { ToolItem } from '../../tools/toolContext';
import { getNestedCardIds, type NestedSelection } from '../boards/nestedSelection';

type Snapshot = {
  selection: NestedSelection;
  cards: ToolItem[];
  controller: AbortController;
};

export function useCollapsedColumnSelection(
  cards: ToolItem[],
  scope: string | undefined,
  isCollapsed: boolean,
  currentSelection: NestedSelection | null | undefined,
  hasTopLevelSelection: boolean,
  canRestore: boolean,
) {
  const snapshot = useRef<Snapshot | null>(null);
  const clear = useCallback(() => {
    snapshot.current?.controller.abort();
    snapshot.current = null;
  }, []);

  useLayoutEffect(() => clear, [clear, scope]);
  useLayoutEffect(() => {
    const saved = snapshot.current;
    if (!saved) return;
    if (!isCollapsed || !canRestore || currentSelection || hasTopLevelSelection
        || !deepEqual(saved.cards, cards)) {
      clear();
    } else {
      saved.cards = cards;
    }
  }, [canRestore, cards, clear, currentSelection, hasTopLevelSelection, isCollapsed]);

  const remember = (button: HTMLButtonElement, selection: NestedSelection) => {
    clear();
    const rowIds = new Set(cards.map(card => card.id));
    if (!canRestore || hasTopLevelSelection || !getNestedCardIds(selection).every(id => rowIds.has(id))) return;
    const controller = new AbortController();
    snapshot.current = {
      selection: { ...selection, ...(selection.cardIds && { cardIds: [...selection.cardIds] }) },
      cards,
      controller
    };

    const doc = button.ownerDocument;
    const options = { capture: true, signal: controller.signal };
    const onOutside = (event: Event) => {
      if (!event.composedPath().includes(button)) clear();
    };
    for (const type of ['pointerdown', 'click', 'focusin']) doc.addEventListener(type, onOutside, options);
    doc.addEventListener('keydown', event => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
          || (event.key !== 'Enter' && event.key !== ' ')) clear();
      else onOutside(event);
    }, options);
    for (const type of ['contextmenu', 'wheel', 'dragstart']) doc.addEventListener(type, clear, options);
    for (const type of ['popstate', 'hashchange', 'milaboard:navigation-committed', 'blur']) {
      doc.defaultView?.addEventListener(type, clear, { signal: controller.signal });
    }
  };

  const take = () => {
    const saved = snapshot.current;
    clear();
    return saved && canRestore && !currentSelection && !hasTopLevelSelection
      && deepEqual(saved.cards, cards) ? saved.selection : null;
  };

  return { remember, take };
}
