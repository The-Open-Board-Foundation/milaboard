import { useCallback, useLayoutEffect, useRef } from 'react';

type EyeDropperConstructor = new () => {
  open(options: { signal: AbortSignal }): Promise<{ sRGBHex: string }>;
};

export function useDrawingEyeDropper(scope: string | null, onColor: (color: string) => void, onError: (message: string) => void) {
  const request = useRef<AbortController | null>(null);
  const onColorRef = useRef(onColor);
  useLayoutEffect(() => { onColorRef.current = onColor; }, [onColor]);
  const cancel = useCallback(() => {
    if (!request.current) return false;
    request.current.abort();
    request.current = null;
    return true;
  }, []);
  useLayoutEffect(() => () => { cancel(); }, [cancel, scope]);

  const open = useCallback(() => {
    const EyeDropper = (window as Window & { EyeDropper?: EyeDropperConstructor }).EyeDropper;
    if (!scope || !window.isSecureContext || typeof EyeDropper !== 'function') return false;
    if (request.current) return true;
    const controller = new AbortController();
    request.current = controller;
    const pickColor = async () => {
      try {
        const { sRGBHex } = await new EyeDropper().open({ signal: controller.signal });
        if (!controller.signal.aborted && /^#[\da-f]{6}$/i.test(sRGBHex)) onColorRef.current(sRGBHex);
      } catch (error) {
        if (!controller.signal.aborted && (error as Error | undefined)?.name !== 'AbortError') {
          onError('The eyedropper could not open.');
        }
      } finally {
        if (request.current === controller) request.current = null;
      }
    };
    void pickColor();
    return true;
  }, [onError, scope]);
  return { open, cancel };
}
