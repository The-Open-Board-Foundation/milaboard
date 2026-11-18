const MENU_CONTROL_SELECTOR = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"]';

function getVisibleMenuControls(menu) {
  if (!menu) return [];
  return [...menu.querySelectorAll(MENU_CONTROL_SELECTOR)]
    .filter((control) => control.getClientRects().length > 0 && control.getAttribute('aria-disabled') !== 'true');
}

export function focusFirstMenuControl(menu) {
  const control = getVisibleMenuControls(menu)[0] || menu;
  if (control instanceof HTMLElement) control.focus({ preventScroll: true });
}

/**
 * @param {import('react').KeyboardEvent} event
 * @param {HTMLElement | null} menu
 * @param {{ onClose?: () => void, onEscape?: () => void, onTab?: () => void }} [options]
 */
export function handleContextMenuKeyDown(event, menu, { onClose, onEscape, onTab } = {}) {
  // All menu keys belong to the popup, including native input and clipboard keys.
  event.stopPropagation();
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (onEscape) onEscape();
    else onClose?.();
    return;
  }

  if (event.key === 'Tab') {
    const controls = getVisibleMenuControls(menu);
    const index = controls.indexOf(document.activeElement);
    const next = controls[index + (event.shiftKey ? -1 : 1)];
    // Popovers also contain forms. Keep their fields reachable by Tab.
    if (menu?.querySelector('input, select, textarea, [contenteditable="true"]') && next instanceof HTMLElement) {
      event.preventDefault();
      next.focus();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (onTab) {
      onTab();
    } else {
      onClose?.();
      requestAnimationFrame(() => {
        const boardSurface = document.querySelector('[data-board-surface]');
        if (boardSurface instanceof HTMLElement) boardSurface.focus({ preventScroll: true });
      });
    }
    return;
  }

  const target = event.target;
  if (target instanceof HTMLElement && (target.matches('input, select, textarea') || target.isContentEditable)) return;

  if (event.key === 'Enter' || event.key === ' ') {
    event.stopPropagation();
    return;
  }

  const controls = getVisibleMenuControls(menu);
  if (!controls.length) return;
  const index = controls.indexOf(document.activeElement);
  let nextIndex;
  if (event.key === 'ArrowDown') nextIndex = index < 0 ? 0 : (index + 1) % controls.length;
  else if (event.key === 'ArrowUp') nextIndex = index < 0 ? controls.length - 1 : (index - 1 + controls.length) % controls.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = controls.length - 1;

  if (nextIndex !== undefined) {
    event.preventDefault();
    event.stopPropagation();
    const control = controls[nextIndex];
    if (control instanceof HTMLElement) control.focus();
  }
}
