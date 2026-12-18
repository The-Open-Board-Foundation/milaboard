import { afterEach, beforeEach, expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { getColumnListDropSlot } from './geometry';
import { getEmptyColumnSlotHeight } from '../../../../shared/domain/columnCardGeometry';
import { captureInteractionSnapshot } from './pointerContext';
import { useCanvasPointerDown, moveMarquee, finishMarquee } from './pointerMarquee';
import { usePointerCancellation, useWindowTracking } from './pointerLifecycle';
import { commitCardDrop } from './pointerContainerDrop';
import { normalizeSelectionTargets, type SelectionTarget } from '../../boards/nestedSelection';

const noop = () => {};
const originals = new Map<string, PropertyDescriptor | undefined>();
beforeEach(() => {
  const page = parseHTML('<html><body><main></main><div id="column-cards-dest"></div></body></html>');
  for (const [key, value] of Object.entries({ IS_REACT_ACT_ENVIRONMENT: true, window: page.window, document: page.document,
    Element: page.Element, HTMLElement: page.HTMLElement, CSS: { escape: (id: string) => id } })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
});
afterEach(() => {
  for (const [key, previous] of originals) {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const nested = { columnId: 'column', cardId: 'child' };
const canvas = { columnId: null, cardId: 'canvas' };
const hit = { columnId: null, cardId: 'hit' };
for (const mode of ['add', 'empty', 'replace', 'escape']) {
  test(`marquee ${mode} respects the original mixed selection`, () => {
    const current = { canInteract: true, selectedItemIds: ['canvas'], nestedSelection: nested };
    const dragStateRef: any = { current: null };
    let selected: SelectionTarget[] = [];
    let restored: any = null;
    let ids: string[] = [];
    let down: any;
    const context: any = {
      latest: { current }, canInteract: true, dragStateRef, touchCandidateRef: { current: null },
      toWorld: () => ({ x: 0, y: 0 }), setSelectionBox: noop, setEditingItemId: noop,
      beginInteraction(type: string, details: object) {
        dragStateRef.current = { type, ...captureInteractionSnapshot(current), ...details };
      },
      setSelectedItemIds(value: string[]) { ids = value; },
      setNestedSelection(value: unknown) { restored = value; },
      setSelectionTargets(value: SelectionTarget[]) { selected = normalizeSelectionTargets(value); },
      handlePointerCancelRef: {}, boardRef: {}, liveLinkRef: {}, rafRef: {}, pendingMoveRef: {},
      clearLiveDrawingStroke: noop, finishInteraction: noop, setCursorMode: noop,
      setIsDraggingOverTrash: noop, setIsDraggingOverUnsorted: noop, setDropTargetColumnId: noop,
      clearTodoDropIndicator: noop, setDrawingMode: noop, setMarqueeHits: noop,
      queryBounds: () => mode === 'empty' ? [] : [{ id: 'hit' }, { id: 'hit' }]
    };
    function Harness() {
      down = useCanvasPointerDown(context);
      const handlePointerCancel = usePointerCancellation(context);
      useWindowTracking({ ...context, handlePointerCancel });
      return null;
    }
    const root = createRoot(document.querySelector('main')!);
    try {
      act(() => { root.render(createElement(Harness)); });
      down({ button: 0, shiftKey: mode !== 'replace', pointerType: 'mouse', preventDefault: noop,
        currentTarget: { ownerDocument: { getSelection: () => null } } });
      const activeDrag = dragStateRef.current;
      moveMarquee({ ...context, activeDrag, worldX: 50, worldY: 60 });
      if (mode === 'escape') {
        const event = Object.assign(new window.Event('keydown', { cancelable: true }), { key: 'Escape' });
        window.dispatchEvent(event);
        expect(dragStateRef.current).toBeNull();
        expect(ids).toEqual(['canvas']);
        expect(restored).toEqual(nested);
      } else {
        finishMarquee({ ...context, activeDrag });
        expect(selected).toEqual(mode === 'replace' ? [hit] : mode === 'empty' ? [nested, canvas] : [nested, canvas, hit]);
      }
    } finally { act(() => root.unmount()); }
  });
}

function drop(type: string, unsorted = false) {
  const source = { id: 'src', type, x: 5, y: 6, data: type === 'column' ? { cards: [] } : { text: 'keep' } };
  const dest = { id: 'dest', type: 'column', x: 200, y: 0, data: { cards: [] } };
  let items: any[] = [source, dest];
  let selected = ['src'];
  let cancelled = false;
  const context: any = {
    activeDrag: { type: 'drag', items: [source] }, e: { clientX: 250, clientY: 55 },
    latest: { current: { itemById: new Map(items.map(item => [item.id, item])), snapToGrid: (v: number) => v } },
    boardRef: { current: document.body }, toWorld: () => ({ x: 250, y: 55 }),
    isPointerOverElement: (id: string) => unsorted && id === 'unsorted-dropzone',
    findItemAt: (_x: number, _y: number, match: (item: unknown) => boolean) => match(dest) ? dest : null,
    commentScopeChangeBlock: () => null,
    setItems(update: (value: any[]) => any[]) { items = update(items); return true; },
    setSelectedItemIds(value: string[]) { selected = value; },
    handlePointerCancelRef: { current: () => { cancelled = true; } },
    moveItemsToUnsorted() { throw new Error('Disallowed transfer'); }
  };
  commitCardDrop(context);
  return { items, selected, cancelled };
}

test('drops into an empty column at index zero and selects the destination', () => {
  expect(getColumnListDropSlot(document.querySelector('#column-cards-dest'), 55).index).toBe(0);
  expect(drop('note')).toMatchObject({ selected: ['dest'], cancelled: false, items: [
    { id: 'dest', data: { cards: [{ id: 'src', type: 'note', data: { text: 'keep' } }] } }
  ] });
  expect(getEmptyColumnSlotHeight({ type: 'todo', data: { height: 100 } }, 300)).toBe(102);
  expect(getEmptyColumnSlotHeight({ type: 'note', data: { height: 100 } }, 300)).toBe(100);
});

test('rejects invalid children and Unsorted transfers without losing source or selection', () => {
  for (const [type, unsorted] of [['column', false], ['arrow', false], ['shortcut', true], ['draw', true], ['arrow', true]] as const) {
    const result = drop(type, unsorted);
    expect(result.cancelled).toBe(unsorted);
    expect(result.items).toHaveLength(2);
    expect(result.items.find(item => item.id === 'src')).toMatchObject({ type, x: 5, y: 6 });
    expect(result.items.find(item => item.id === 'dest').data.cards).toEqual([]);
    expect(result.selected).toEqual(['src']);
  }
});
