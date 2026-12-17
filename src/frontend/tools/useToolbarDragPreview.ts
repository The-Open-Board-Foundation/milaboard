import { useCallback, useLayoutEffect, useRef } from 'react';
import { getColorSwatchDisplayValue, getColorSwatchHex, getColorSwatchName } from '../../shared/domain/colorSwatch';
import { DEFAULT_COLOR_SWATCH_HEX } from '../lib/colors';
import { isSupportedUnsortedToolbarDrop } from './registry';
import type { ItemData } from './cardConfiguration';

type PreviewStart = {
  event: DragEvent;
  type: string;
  fallbackType: string;
  scale: number;
  hotspot: { x: number; y: number };
  creationData: ItemData | null;
};

function updateColorPreview(preview: HTMLElement, data: ItemData) {
  const media = preview.querySelector<HTMLElement>('.color-swatch-card__media');
  const value = preview.querySelector<HTMLElement>('.color-swatch-card__value');
  const caption = preview.querySelector('.color-swatch-card__caption-content');
  if (media) media.style.backgroundColor = getColorSwatchHex(data.color) || DEFAULT_COLOR_SWATCH_HEX;
  if (value) {
    value.textContent = getColorSwatchDisplayValue(data.color);
    value.hidden = data.showColorValue === false;
  }
  if (caption) caption.textContent = getColorSwatchName(data.color);
}

export function useToolbarDragPreview() {
  const previewHostRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);
  useLayoutEffect(() => stop, [stop]);

  const start = ({ event, type, fallbackType, scale, hotspot, creationData }: PreviewStart) => {
    stop();
    const host = previewHostRef.current;
    const transfer = event.dataTransfer;
    if (!host || !transfer || typeof transfer.setDragImage !== 'function') return;
    const find = (id: string) => host.querySelector<HTMLElement>(`[data-toolbar-preview="${CSS.escape(id)}"]`);
    const preview = find(type) ?? find(fallbackType);
    if (!preview) return;
    if (type === 'color' && creationData) updateColorPreview(preview, creationData);

    const listeners = new AbortController();
    const capture = { capture: true, signal: listeners.signal };
    cleanupRef.current = () => {
      listeners.abort();
      delete preview.dataset.live;
      delete preview.dataset.overTrash;
      delete preview.dataset.overUnsorted;
      delete preview.dataset.dragLift;
      preview.style.removeProperty('transform');
      preview.style.removeProperty('zoom');
    };
    document.addEventListener('drop', stop, capture);
    document.addEventListener('dragend', stop, capture);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, capture);
    window.addEventListener('blur', stop, capture);
    window.addEventListener('pagehide', stop, capture);
    window.addEventListener('keydown', event => { if (event.key === 'Escape') stop(); }, capture);

    const blank = host.querySelector('canvas');
    if (!blank || !preview.offsetWidth || !preview.offsetHeight || !Number.isFinite(scale) || scale <= 0) {
      try {
        preview.style.zoom = String(scale);
        transfer.setDragImage(preview, hotspot.x, hotspot.y);
      } catch {
        stop();
      }
      return;
    }

    const place = (x: number, y: number) => {
      preview.style.transform = `translate3d(${x - hotspot.x}px, ${y - hotspot.y}px, 0) scale(${scale})`;
      preview.toggleAttribute('data-live', true);
    };
    try {
      transfer.setDragImage(blank, 0, 0);
    } catch {
      stop();
      return;
    }
    preview.style.setProperty('--pickup', `${hotspot.x / scale}px ${hotspot.y / scale}px`);
    const canUnsort = isSupportedUnsortedToolbarDrop(type);
    place(event.clientX, event.clientY);
    document.addEventListener('dragover', over => {
      place(over.clientX, over.clientY);
      const target = over.target instanceof Element ? over.target : null;
      preview.toggleAttribute('data-over-trash', Boolean(target?.closest('#sidebar-trash')));
      preview.toggleAttribute('data-over-unsorted', canUnsort && Boolean(target?.closest('#unsorted-dropzone')));
      if (over.clientX !== event.clientX || over.clientY !== event.clientY) preview.toggleAttribute('data-drag-lift', true);
    }, capture);
    document.addEventListener('dragleave', leave => {
      if (leave.relatedTarget) return;
      if (leave.target === document || leave.target === document.documentElement || leave.target === document.body
          || leave.clientX <= 0 || leave.clientY <= 0 || leave.clientX >= window.innerWidth || leave.clientY >= window.innerHeight) {
        delete preview.dataset.live;
      }
    }, capture);
  };

  return { previewHostRef, start, stop };
}
