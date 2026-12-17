import { useEffect, useMemo, useRef, useState } from 'react';
import { FlipHorizontal2, RotateCcw, RotateCw } from 'lucide-react';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { Button, Spinner } from '@the-open-board-foundation/milaboard-design/react';

interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FULL_CROP: CropBox = { x: 0, y: 0, w: 1, h: 1 };
const MIN_CROP = 0.08;

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

export default function ImageCropRotateEditor({
  url,
  mimeType,
  fileName,
  onSave,
  onCancel
}: {
  url: string;
  mimeType: string;
  fileName: string;
  onSave: (file: File) => void;
  onCancel: () => void;
}) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [crop, setCrop] = useState<CropBox>(FULL_CROP);
  const [saving, setSaving] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ mode: DragMode; startX: number; startY: number; startCrop: CropBox; rect: DOMRect } | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    const controller = new AbortController();
    fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load image for editing.');
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => { if (active) setImage(img); };
        img.onerror = () => { if (active) setLoadError('Could not decode image.'); };
        img.src = objectUrl;
      })
      .catch(error => {
        if (active && error?.name !== 'AbortError') setLoadError(error?.message || 'Could not load image.');
      });
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  const rotatedDims = useMemo(() => (
    image
      ? (rotation % 180 === 0
        ? { w: image.naturalWidth, h: image.naturalHeight }
        : { w: image.naturalHeight, h: image.naturalWidth })
      : null
  ), [image, rotation]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !image || !rotatedDims) return;
    const maxPreview = 1200;
    const scale = Math.min(1, maxPreview / Math.max(rotatedDims.w, rotatedDims.h));
    canvas.width = Math.max(1, Math.round(rotatedDims.w * scale));
    canvas.height = Math.max(1, Math.round(rotatedDims.h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    if (flipH) ctx.scale(-1, 1);
    const drawW = image.naturalWidth * scale;
    const drawH = image.naturalHeight * scale;
    ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }, [flipH, image, rotatedDims, rotation]);

  const handlePointerDown = (mode: DragMode, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { mode, startX: event.clientX, startY: event.clientY, startCrop: crop, rect };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startX) / drag.rect.width;
    const dy = (event.clientY - drag.startY) / drag.rect.height;
    const s = drag.startCrop;
    if (drag.mode === 'move') {
      setCrop({
        x: Math.max(0, Math.min(1 - s.w, s.x + dx)),
        y: Math.max(0, Math.min(1 - s.h, s.y + dy)),
        w: s.w,
        h: s.h
      });
      return;
    }
    let left = s.x;
    let top = s.y;
    let right = s.x + s.w;
    let bottom = s.y + s.h;
    if (drag.mode === 'nw' || drag.mode === 'sw') left = Math.max(0, Math.min(right - MIN_CROP, s.x + dx));
    if (drag.mode === 'ne' || drag.mode === 'se') right = Math.min(1, Math.max(left + MIN_CROP, s.x + s.w + dx));
    if (drag.mode === 'nw' || drag.mode === 'ne') top = Math.max(0, Math.min(bottom - MIN_CROP, s.y + dy));
    if (drag.mode === 'sw' || drag.mode === 'se') bottom = Math.min(1, Math.max(top + MIN_CROP, s.y + s.h + dy));
    setCrop({ x: left, y: top, w: right - left, h: bottom - top });
  };

  const endDrag = (event: React.PointerEvent) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    }
  };

  const handleSave = async () => {
    if (!image || !rotatedDims || saving) return;
    setSaving(true);
    try {
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = rotatedDims.w;
      fullCanvas.height = rotatedDims.h;
      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) throw new Error('Could not prepare image editor.');
      fullCtx.translate(fullCanvas.width / 2, fullCanvas.height / 2);
      fullCtx.rotate((rotation * Math.PI) / 180);
      if (flipH) fullCtx.scale(-1, 1);
      fullCtx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);

      const sx = Math.round(crop.x * fullCanvas.width);
      const sy = Math.round(crop.y * fullCanvas.height);
      const sw = Math.max(1, Math.round(crop.w * fullCanvas.width));
      const sh = Math.max(1, Math.round(crop.h * fullCanvas.height));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = sw;
      outCanvas.height = sh;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) throw new Error('Could not prepare cropped image.');
      outCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

      const outputMime = ['image/png', 'image/jpeg', 'image/webp'].includes(mimeType) ? mimeType : 'image/png';
      const blob = await new Promise<Blob | null>(resolve => outCanvas.toBlob(resolve, outputMime, 0.92));
      if (!blob || blob.size === 0) throw new Error('Could not save edited image.');
      const ext = outputMime === 'image/png' ? 'png' : outputMime === 'image/webp' ? 'webp' : 'jpg';
      const baseName = (fileName || 'image').replace(/\.[^.]+$/, '');
      onSave(new File([blob], `${baseName}.${ext}`, { type: outputMime }));
    } catch (error: any) {
      setLoadError(error?.message || 'Could not save edited image.');
      setSaving(false);
    }
  };

  const isDirty = rotation !== 0 || flipH || crop.x > 0.001 || crop.y > 0.001 || crop.w < 0.999 || crop.h < 0.999;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4" onPointerDown={event => event.stopPropagation()}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {loadError ? (
          <p role="alert" className="text-sm text-danger-text">{loadError}</p>
        ) : !image ? (
          <p role="status" className="text-sm text-white/70"><Spinner size="sm" label="Loading editor" /></p>
        ) : (
          <div
            ref={stageRef}
            className="relative inline-block select-none leading-none"
            style={{ maxWidth: '100%', maxHeight: '100%' }}
          >
            <canvas
              ref={previewCanvasRef}
              className="block max-h-[calc(100dvh-140px)] max-w-[calc(100vw-96px)] object-contain"
            />
            <div
              className="absolute inset-0 cursor-move"
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
                boxShadow: '0 0 0 9999px color-mix(in srgb, var(--mila-black) 60%, transparent)'
              }}
              onPointerDown={event => handlePointerDown('move', event)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <div className="pointer-events-none absolute inset-0 border border-white/90" />
              <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/25" />
              <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/25" />
              <div className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/25" />
              <div className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/25" />
              {(['nw', 'ne', 'sw', 'se'] as const).map(corner => (
                <Button
                  key={corner}
                  type="button"
                  aria-label={`Resize crop ${corner}`}
                  onPointerDown={event => handlePointerDown(corner, event)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute h-3.5 w-3.5 rounded-full border border-black/40 bg-white shadow ${
                    corner === 'nw' ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                      : corner === 'ne' ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                        : corner === 'sw' ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                          : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                  }`}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <Button
          type="button"
          onClick={() => { setRotation(r => (r + 270) % 360); setCrop(FULL_CROP); }}
          className="flex cursor-pointer items-center gap-1.5 rounded-ui-sm px-2.5 py-1.5 text-ui-sm text-white/80 transition-colors duration-fast hover:bg-white/10 hover:text-white"
        >
          <RotateCcw size={ICON_SIZE.sm} />
          <span>Rotate left</span>
        </Button>
        <Button
          type="button"
          onClick={() => { setRotation(r => (r + 90) % 360); setCrop(FULL_CROP); }}
          className="flex cursor-pointer items-center gap-1.5 rounded-ui-sm px-2.5 py-1.5 text-ui-sm text-white/80 transition-colors duration-fast hover:bg-white/10 hover:text-white"
        >
          <RotateCw size={ICON_SIZE.sm} />
          <span>Rotate right</span>
        </Button>
        <Button
          type="button"
          onClick={() => setFlipH(v => !v)}
          className="flex cursor-pointer items-center gap-1.5 rounded-ui-sm px-2.5 py-1.5 text-ui-sm text-white/80 transition-colors duration-fast hover:bg-white/10 hover:text-white"
        >
          <FlipHorizontal2 size={ICON_SIZE.sm} />
          <span>Flip</span>
        </Button>
        {isDirty && (
          <Button
            type="button"
            onClick={() => { setRotation(0); setFlipH(false); setCrop(FULL_CROP); }}
            className="cursor-pointer rounded-ui-sm px-2.5 py-1.5 text-ui-sm text-white/70 transition-colors duration-fast hover:text-white"
          >
            Reset
          </Button>
        )}
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-white/20" />
        <Button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="cursor-pointer rounded-ui-sm px-3 py-1.5 text-ui-sm text-white/80 transition-colors duration-fast hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          Cancel
        </Button>
        <Button
          type="button"
          disabled={saving || !image || !isDirty}
          onClick={handleSave}
          className="cursor-pointer rounded-ui-sm bg-accent px-4 py-1.5 text-ui-sm font-semibold text-white transition-colors duration-fast hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
