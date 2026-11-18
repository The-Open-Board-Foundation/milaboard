import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../../../shared/domain/settings';

const OPTION_KEYS = new Set<any>(['focusSelected', 'hideComments', 'preventEditing']);
// A module-level owner token prevents an unmounted workspace's pending
// fullscreen promise from exiting a newer workspace's fullscreen request.
let fullscreenRequestOwner: any = null;

/** Presentation mode is local to one authenticated workspace visit. */
export function useBoardPresentation({ settings, saveSettings, actorIdentity, finishActiveEditor, onBlocked, onCleared, onStopRequested }: any) {
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  const actorRef = useRef(actorIdentity);
  const mountedRef = useRef(true);
  const intentRef = useRef(0);
  const attemptRef = useRef(null);
  const stopPromiseRef = useRef<any>(null);
  const finishRef = useRef(finishActiveEditor);

  useEffect(() => { finishRef.current = finishActiveEditor; }, [finishActiveEditor]);

  const updateActive = useCallback((next: any) => {
    activeRef.current = next;
    if (mountedRef.current) setActive(next);
  }, []);

  const finishEditor = useCallback(async () => {
    try {
      return (await finishRef.current?.()) !== false;
    } catch {
      return false;
    }
  }, []);

  const exitOwnedFullscreen: any = useCallback(() => {
    const attempt: any = attemptRef.current;
    if (!attempt) return;
    attempt.cancelled = true;
    if (fullscreenRequestOwner !== attempt) return;
    if (attempt.entered && document.fullscreenElement === attempt.target) {
      attemptRef.current = null;
      fullscreenRequestOwner = null;
      try {
        if (typeof document.exitFullscreen === 'function') void document.exitFullscreen().catch(() => {});
      } catch { /* presentation can continue in the page */ }
    } else if (attempt.settled) {
      attemptRef.current = null;
      fullscreenRequestOwner = null;
    }
  }, []);

  const forceStop = useCallback(() => {
    intentRef.current += 1;
    stopPromiseRef.current = null;
    updateActive(false);
    exitOwnedFullscreen();
  }, [exitOwnedFullscreen, updateActive]);

  const stop = useCallback(() => {
    onStopRequested?.();
    if (stopPromiseRef.current) return stopPromiseRef.current;
    const intent = ++intentRef.current;
    const expectedActor = actorRef.current;
    const pending = (async () => {
      if (!(await finishEditor())) {
        if (mountedRef.current && actorRef.current === expectedActor && intentRef.current === intent) {
          onBlocked?.('Finish or save the current edit before leaving presentation. Your draft is still open.');
          // Exit browser fullscreen, but keep the in-page presentation layer
          // mounted so an invalid draft remains visible and can be corrected.
          exitOwnedFullscreen();
        }
        return false;
      }
      if (!mountedRef.current || actorRef.current !== expectedActor || intentRef.current !== intent) return false;
      updateActive(false);
      exitOwnedFullscreen();
      onCleared?.();
      return true;
    })();
    stopPromiseRef.current = pending;
    void pending.finally(() => {
      if (stopPromiseRef.current === pending) stopPromiseRef.current = null;
    });
    return pending;
  }, [exitOwnedFullscreen, finishEditor, onBlocked, onCleared, onStopRequested, updateActive]);

  const start: any = useCallback((event: any) => {
    // Request fullscreen synchronously in the click event. If it is not
    // available or the browser rejects it, presentation still works in-page.
    event?.preventDefault?.();
    if (activeRef.current) return false;
    const intent = ++intentRef.current;
    const target = document.documentElement;
    let attempt: any = attemptRef.current;

    if (attempt?.target === target && !attempt.settled
        && (!attempt.observed || document.fullscreenElement === target)) {
      // A quick Stop/Present sequence can reuse the still-pending request.
      attempt.cancelled = false;
      attempt.intent = intent;
    } else if (attempt?.target === target && attempt.entered
        && document.fullscreenElement === target) {
      attempt.cancelled = false;
      attempt.intent = intent;
    } else if (!document.fullscreenElement && typeof target?.requestFullscreen === 'function') {
      attempt = { target, cancelled: false, entered: false, observed: false, settled: false, intent };
      attemptRef.current = attempt;
      fullscreenRequestOwner = attempt;
      try {
        Promise.resolve(target.requestFullscreen()).then(() => {
          attempt.settled = true;
          if (attemptRef.current !== attempt) return;
          if (fullscreenRequestOwner !== attempt) return;
          if (document.fullscreenElement === target && !attempt.cancelled) {
            attempt.entered = true;
          } else if (document.fullscreenElement === target && attempt.cancelled) {
            attemptRef.current = null;
            fullscreenRequestOwner = null;
            try {
              if (typeof document.exitFullscreen === 'function') void document.exitFullscreen().catch(() => {});
            } catch { /* only this hook's pending request target is exited */ }
          } else {
            attemptRef.current = null;
            fullscreenRequestOwner = null;
          }
        }).catch(() => {
          attempt.settled = true;
          if (attemptRef.current === attempt) attemptRef.current = null;
          if (fullscreenRequestOwner === attempt) fullscreenRequestOwner = null;
        });
      } catch {
        attempt.settled = true;
        attemptRef.current = null;
        if (fullscreenRequestOwner === attempt) fullscreenRequestOwner = null;
      }
    }

    void (async () => {
      // Finishing the active editor before showing a presentation layer keeps
      // its draft visible and durable. It also makes later lock options safe.
      if (!(await finishEditor())) {
        if (mountedRef.current && intent === intentRef.current) {
          onBlocked?.('Finish or save the current edit before starting presentation. Your draft is still open.');
          exitOwnedFullscreen();
        }
        return;
      }
      if (!mountedRef.current || intent !== intentRef.current) return;
      updateActive(true);
      onCleared?.();
    })();
    return true;
  }, [exitOwnedFullscreen, finishEditor, onBlocked, onCleared, updateActive]);

  const updateOption = useCallback(async (key: any, value: any) => {
    if (!OPTION_KEYS.has(key) || typeof value !== 'boolean') return false;
    const expectedActor = actorRef.current;
    const expectedIntent = intentRef.current;
    const requiresFinish = (value && (key === 'preventEditing' || key === 'hideComments'))
      || (key === 'focusSelected' && !value);
    if (activeRef.current && requiresFinish) {
      if (!(await finishEditor()) || !mountedRef.current || actorRef.current !== expectedActor
          || intentRef.current !== expectedIntent) return false;
    }
    if (!mountedRef.current || actorRef.current !== expectedActor) return false;
    saveSettings?.((current: any) => ({
      ...current,
      presentation: { ...current.presentation, [key]: value }
    }));
    return true;
  }, [finishEditor, saveSettings]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      intentRef.current += 1;
      activeRef.current = false;
      exitOwnedFullscreen();
      // Keep a pending attempt registered. Its promise handler exits only this
      // target if it enters fullscreen after the workspace has unmounted.
    };
  }, [exitOwnedFullscreen]);

  useEffect(() => {
    if (actorRef.current === actorIdentity) return;
    actorRef.current = actorIdentity;
    forceStop();
  }, [actorIdentity, forceStop]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const attempt: any = attemptRef.current;
      if (!attempt) return;
      if (document.fullscreenElement === attempt.target) {
        attempt.observed = true;
        return;
      }
      if (attempt.entered || attempt.observed) stop();
    };
    const onKeyDown = (event: any) => {
      if (!activeRef.current || event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      if (!event.target?.closest?.('#board-view-menu')) event.stopPropagation();
      stop();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [stop]);

  return {
    active,
    settings: settings || DEFAULT_SETTINGS.presentation,
    start,
    stop,
    updateOption
  };
}
