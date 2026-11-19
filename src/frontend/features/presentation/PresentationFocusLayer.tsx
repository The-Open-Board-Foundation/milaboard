import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useInterfaceScale } from '../../hooks/useInterfaceSize';
import { getPresentationFocusScaleLimit } from './presentationVisibility';

const readWorkspaceViewport = () => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const top: any = document.querySelector('[data-presentation-topbar]')?.getBoundingClientRect().bottom;
  return { width, height, top: Number.isFinite(top) ? Math.min(height, Math.max(0, top)) : 0 };
};

/** A local enlarged view of the focused canonical item. */
export default function PresentationFocusLayer({ item, dimensions, renderItem, restoreFocusTarget, onClose, onFinishEditing }: any) {
  const dialogRef = useRef<any>(null);
  const focusItemRef = useRef<any>(null);
  const contentRef = useRef<any>(null);
  const restoreFocusOnCloseRef = useRef(true);
  const focusExitPendingRef = useRef(false);
  const backdropEditRef = useRef<any>(null);
  const recentEditorRef = useRef<any>(null);
  const recentEditorBlurAtRef = useRef(0);
  const backdropFinishPromiseRef = useRef<any>(null);
  const closeAfterBackdropFinishRef = useRef(false);
  const userIntentRef = useRef(0);
  const lifecycleRef = useRef<any>(null);
  const restoreFocusTargetRef = useRef(restoreFocusTarget);
  const interfaceScale = useInterfaceScale();
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined'
    ? { width: 1024, height: 768, top: 0 } : readWorkspaceViewport()));
  const [contentMeasurement, setContentMeasurement] = useState<any>(null);
  const measurementKey = `${item?.id || ''}:${item?.type || ''}:${interfaceScale}:${dimensions?.width || 0}:${dimensions?.height || 0}`;
  const contentDimensions = contentMeasurement?.key === measurementKey ? contentMeasurement.value : dimensions;
  const baseWidth = dimensions?.width;
  const baseHeight = dimensions?.height;
  useLayoutEffect(() => {
    restoreFocusTargetRef.current = restoreFocusTarget;
  }, [restoreFocusTarget]);
  useEffect(() => {
    const topbar: any = document.querySelector('[data-presentation-topbar]');
    const update = () => setViewport(readWorkspaceViewport());
    window.addEventListener('resize', update);
    document.addEventListener('fullscreenchange', update);
    const observer = typeof ResizeObserver === 'undefined' || !topbar ? null : new ResizeObserver(update);
    observer?.observe(topbar);
    update();
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('fullscreenchange', update);
      observer?.disconnect();
    };
  }, []);

  const restoreDialogAfterCloseFailure = (intent: any) => {
    if (!dialogRef.current?.isConnected) return;
    focusExitPendingRef.current = false;
    restoreFocusOnCloseRef.current = true;
    if (userIntentRef.current === intent) dialogRef.current.focus({ preventScroll: true });
  };

  useEffect(() => {
    const recordUserIntent = (event: any) => {
      userIntentRef.current += 1;
      backdropEditRef.current = null;
      if (event.type !== 'pointerdown') {
        if (!(event.target instanceof HTMLElement && event.target.closest('[contenteditable="true"]'))) {
          recentEditorRef.current = null;
          recentEditorBlurAtRef.current = 0;
        }
        return;
      }
      const target = event.target;
      const isBackdropTarget = target === dialogRef.current
        || (target instanceof HTMLElement && dialogRef.current?.contains(target)
          && !contentRef.current?.contains(target) && !target.closest('button, [data-note-toolbar]'));
      if (!isBackdropTarget) {
        recentEditorRef.current = null;
        recentEditorBlurAtRef.current = 0;
        return;
      }
      const active = document.activeElement;
      const activeEditor = active instanceof HTMLElement && dialogRef.current?.contains(active)
        ? active.closest('[contenteditable="true"]')
        : null;
      const recentEditorIsFresh = recentEditorBlurAtRef.current > 0
        && Date.now() - recentEditorBlurAtRef.current <= 1000;
      const editor = activeEditor instanceof HTMLElement ? activeEditor
        : recentEditorRef.current instanceof HTMLElement && recentEditorIsFresh
          ? recentEditorRef.current : null;
      if (editor) {
        backdropEditRef.current = { editor, intent: userIntentRef.current };
      }
    };
    const rememberFocusedEditor = (event: any) => {
      const target = event.target;
      const editor = target instanceof HTMLElement ? target.closest('[contenteditable="true"]') : null;
      if (editor instanceof HTMLElement && dialogRef.current?.contains(editor)) {
        recentEditorRef.current = editor;
        recentEditorBlurAtRef.current = 0;
      } else if (recentEditorRef.current) {
        // Browsers may blur and unmount the editor before pointerdown reaches
        // the backdrop. Keep its identity briefly so that click still commits
        // the editor instead of closing focus immediately.
        recentEditorBlurAtRef.current = Date.now();
      }
    };
    const rememberBlurredEditor = (event: any) => {
      const target = event.target;
      const editor = target instanceof HTMLElement ? target.closest('[contenteditable="true"]') : null;
      if (!(editor instanceof HTMLElement) || !dialogRef.current?.contains(editor)) return;
      recentEditorRef.current = editor;
      recentEditorBlurAtRef.current = Date.now();
    };
    document.addEventListener('pointerdown', recordUserIntent, true);
    document.addEventListener('keydown', recordUserIntent, true);
    document.addEventListener('focusin', rememberFocusedEditor, true);
    document.addEventListener('focusout', rememberBlurredEditor, true);
    return () => {
      document.removeEventListener('pointerdown', recordUserIntent, true);
      document.removeEventListener('keydown', recordUserIntent, true);
      document.removeEventListener('focusin', rememberFocusedEditor, true);
      document.removeEventListener('focusout', rememberBlurredEditor, true);
    };
  }, []);

  const finishBackdropEdit = (pending: any) => {
    const restoreEditorIfSafe = () => {
      const active = document.activeElement;
      const focusIsUndisturbed = active === dialogRef.current || active === document.body || active === pending.editor;
      if (userIntentRef.current !== pending.intent || !focusIsUndisturbed
          || !pending.editor?.isConnected || !dialogRef.current?.contains(pending.editor)) return;
      pending.editor.focus({ preventScroll: true });
    };
    const finish = async () => {
      focusExitPendingRef.current = true;
      let finished;
      try {
        finished = await onFinishEditing?.();
      } catch {
        finished = false;
      }
      focusExitPendingRef.current = false;
      if (finished === false) {
        closeAfterBackdropFinishRef.current = false;
        restoreEditorIfSafe();
        return;
      }
      const active = document.activeElement;
      const focusIsOutside = active instanceof Element
        && !dialogRef.current?.contains(active) && !active.closest('[data-note-toolbar]');
      if (closeAfterBackdropFinishRef.current || (userIntentRef.current !== pending.intent && focusIsOutside)) {
        closeAfterBackdropFinishRef.current = false;
        const closeIntent = userIntentRef.current;
        focusExitPendingRef.current = true;
        restoreFocusOnCloseRef.current = false;
        try {
          const closed = await onClose?.();
          if (closed === false) restoreDialogAfterCloseFailure(closeIntent);
        } catch { restoreDialogAfterCloseFailure(closeIntent); }
      }
    };
    const promise = finish();
    backdropFinishPromiseRef.current = promise;
    void promise.then(() => {
      if (backdropFinishPromiseRef.current === promise) backdropFinishPromiseRef.current = null;
    }, () => {
      if (backdropFinishPromiseRef.current === promise) backdropFinishPromiseRef.current = null;
      closeAfterBackdropFinishRef.current = false;
    });
  };

  const requestClose = () => {
    if (backdropFinishPromiseRef.current) {
      closeAfterBackdropFinishRef.current = true;
      return;
    }
    if (focusExitPendingRef.current) return;
    const intent = userIntentRef.current;
    focusExitPendingRef.current = true;
    void Promise.resolve(onClose?.()).then(closed => {
      if (closed === false) restoreDialogAfterCloseFailure(intent);
    }).catch(() => restoreDialogAfterCloseFailure(intent));
  };

  useEffect(() => {
    const lifecycle: Record<string, any> = {};
    lifecycleRef.current = lifecycle;
    restoreFocusOnCloseRef.current = true;
    focusItemRef.current?.focus({ preventScroll: true });
    return () => {
      if (!restoreFocusOnCloseRef.current) return;
      requestAnimationFrame(() => {
        // React StrictMode runs effect cleanup and setup once during mount.
        // Ignore that simulated cleanup and any cleanup superseded by a new
        // focus target. Only restore focus after the active layer unmounts.
        if (lifecycleRef.current !== lifecycle) return;
        const targetInfo = restoreFocusTargetRef.current;
        const candidates = document.querySelectorAll('[data-column-card-id], [data-board-item-id], [data-unsorted-item-id]');
        const target = [...candidates].find(element => {
          if (targetInfo?.containerId) {
            return element.getAttribute('data-column-card-id') === targetInfo.itemId;
          }
          return element.getAttribute('data-board-item-id') === targetInfo?.itemId
            || element.getAttribute('data-unsorted-item-id') === targetInfo?.itemId;
        });
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      });
    };
  }, []);

  useLayoutEffect(() => {
    if (!Number.isFinite(baseWidth) || !Number.isFinite(baseHeight)) return undefined;
    const content: any = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const next = {
        width: Math.max(baseWidth, content.offsetWidth),
        height: Math.max(baseHeight, content.scrollHeight, content.offsetHeight)
      };
      setContentMeasurement((current: any) => current?.key === measurementKey
        && current.value.width === next.width && current.value.height === next.height
        ? current
        : { key: measurementKey, value: next });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [baseHeight, baseWidth, item?.id, measurementKey]);

  if (typeof document === 'undefined') return null;
  if (!item || !dimensions || typeof renderItem !== 'function' || !contentDimensions) return null;
  const maxDisplayScale = getPresentationFocusScaleLimit(item.type) ?? 2;
  const scaleLimits = (scale: any) => Math.max(1.5, Math.min(maxDisplayScale, scale));
  const workspaceWidth = Math.max(1, viewport.width / interfaceScale);
  const workspaceHeight = Math.max(1, (viewport.height - viewport.top) / interfaceScale);
  const logicalWidth = contentDimensions.width / interfaceScale;
  const logicalHeight = contentDimensions.height / interfaceScale;
  const initialScale = scaleLimits(Math.min(
    workspaceWidth / logicalWidth,
    workspaceHeight / logicalHeight
  ));
  const logicalPadding = 50 / initialScale;
  const displayScale = scaleLimits(Math.min(
    workspaceWidth / (logicalWidth + logicalPadding * 2),
    workspaceHeight / (logicalHeight + logicalPadding * 2)
  ));
  const scaledWidth = contentDimensions.width * displayScale;
  const scaledHeight = contentDimensions.height * displayScale;
  const workspacePixelWidth = viewport.width;
  const workspacePixelHeight = Math.max(1, viewport.height - viewport.top);
  const left = Math.max((workspacePixelWidth - scaledWidth) / 2, 50);
  const top = Math.max((workspacePixelHeight - scaledHeight) / 2, 50);
  const scrollWidth = Math.max(workspacePixelWidth, left + scaledWidth + 50);
  const scrollHeight = Math.max(workspacePixelHeight, top + scaledHeight + 50);
  const handleBackdropClick = () => {
    const pendingEdit = backdropEditRef.current;
    backdropEditRef.current = null;
    recentEditorRef.current = null;
    recentEditorBlurAtRef.current = 0;
    if (pendingEdit) finishBackdropEdit(pendingEdit);
    else requestClose();
  };

  return createPortal((
    <div
      className="fixed inset-0 z-focus overflow-hidden bg-black/[0.56]"
      data-presentation-focus-layer
      ref={dialogRef}
      role="dialog"
      aria-modal="false"
      aria-label="Focused board item"
      tabIndex={-1}
      onPointerDown={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        handleBackdropClick();
      }}
    >
      <div
        data-presentation-workspace
        data-presentation-focus-backdrop
        className="absolute inset-x-0 bottom-0 overflow-auto"
        style={{ top: viewport.top }}
        onClick={event => {
          if (event.target !== event.currentTarget
              && !(event.target instanceof HTMLElement && event.target.hasAttribute('data-presentation-focus-backdrop'))) return;
          event.stopPropagation();
          handleBackdropClick();
        }}
      >
        <div
          data-presentation-focus-backdrop
          className="relative"
          style={{ width: scrollWidth, height: scrollHeight }}
        >
          <div
            ref={focusItemRef}
            tabIndex={-1}
            className="absolute"
            style={{ left, top, width: scaledWidth, height: scaledHeight }}
            onClick={event => event.stopPropagation()}
          >
            <div ref={contentRef} className="mila-world-content" style={{ width: contentDimensions.width, minHeight: contentDimensions.height, transform: `scale(${displayScale})`, transformOrigin: 'top left' }}>
              {renderItem(item)}
            </div>
          </div>
        </div>
      </div>
    </div>
  ), document.body);
}
