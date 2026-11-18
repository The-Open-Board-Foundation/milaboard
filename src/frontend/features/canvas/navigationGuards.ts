const EDITOR_AND_OVERLAY_TARGETS = [
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[role="menuitem"]',
  '[role="menu"]',
  '[role="dialog"]'
].join(', ');

const ACTIVATION_CONTROL_TARGETS = ['button', 'a', '[role="button"]'].join(', ');

export const isCanvasNavigationEditorOrOverlayTarget = (target: any) => target instanceof Element
  && Boolean(target.closest(EDITOR_AND_OVERLAY_TARGETS));

export const isCanvasNavigationActivationControlTarget = (target: any) => target instanceof Element
  && Boolean(target.closest(ACTIVATION_CONTROL_TARGETS));

export const isCanvasNavigationTargetExcluded = (target: any) =>
  isCanvasNavigationEditorOrOverlayTarget(target)
  || isCanvasNavigationActivationControlTarget(target);
