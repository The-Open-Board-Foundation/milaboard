import type { KeyboardEvent } from 'react';
import {
  focusFirstMenuControl,
  handleContextMenuKeyDown as designHandleContextMenuKeyDown,
  type ContextMenuKeyOptions
} from '@the-open-board-foundation/milaboard-design/react';

export { focusFirstMenuControl };

const MENU = '[role="menu"]';
const MENU_ITEMS = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';
const typeahead = new WeakMap<HTMLElement, { prefix: string; time: number }>();

export function focusContextMenu(menu: HTMLElement | null, pointerOpened: boolean) {
  if (menu) typeahead.delete(menu);
  if (pointerOpened) menu?.focus({ preventScroll: true });
  else focusFirstMenuControl(menu);
}

export function isContextMenuInput(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('input, select, textarea')
    || (target instanceof HTMLElement && target.isContentEditable));
}

function findMenuMatch(menu: HTMLElement, key: string, time: number) {
  const previous = typeahead.get(menu);
  // Repeated letters cycle through actions that start with that letter.
  const prefix = previous && previous.prefix !== key && time - previous.time < 700
    ? previous.prefix + key : key;
  const items = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEMS)).filter(item =>
    item.closest(MENU) === menu && !isContextMenuInput(item)
    && !item.matches(':disabled, [aria-disabled="true"]')
    && !item.closest('[hidden], [inert], [aria-hidden="true"]')
    && item.getClientRects().length > 0 && getComputedStyle(item).visibility === 'visible'
  );
  const current = items.findIndex(item => item === menu.ownerDocument.activeElement);
  const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
  const matches = (item: HTMLElement, value: string) =>
    (item.getAttribute('aria-label') || item.textContent || '').trim().toLowerCase().startsWith(value);
  let match = prefix !== key && items[current] && matches(items[current], prefix)
    ? items[current] : ordered.find(item => matches(item, prefix));
  if (!match && prefix !== key) match = ordered.find(item => matches(item, key));
  typeahead.set(menu, { prefix: match && matches(match, prefix) ? prefix : key, time });
  match?.focus();
}

export function handleContextMenuKeyDown(
  event: KeyboardEvent<HTMLElement>,
  menu: HTMLElement | null,
  { onClose, onEscape, onTab }: ContextMenuKeyOptions = {}
) {
  const target = event.target;
  if (menu && target instanceof Element && (!menu.contains(target) || target.closest(MENU) !== menu.closest(MENU))) return;
  event.stopPropagation();
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;

  if (menu) {
    const { key } = event;
    if (menu.matches(MENU) && !isContextMenuInput(target)
      && !event.ctrlKey && !event.metaKey && !event.altKey && key !== ' ' && Array.from(key).length === 1) {
      event.preventDefault();
      findMenuMatch(menu, key.toLowerCase(), event.timeStamp);
      return;
    }
    typeahead.delete(menu);
  }

  const handleTab = onTab ?? (() => {
    onClose?.();
    requestAnimationFrame(() => {
      const boardSurface = document.querySelector('[data-board-surface]');
      if (boardSurface instanceof HTMLElement) boardSurface.focus({ preventScroll: true });
    });
  });

  designHandleContextMenuKeyDown(event, menu, {
    onClose,
    onEscape,
    onTab: handleTab
  });
}
