import { useEffect, useRef, useState } from 'react';
import { RASTER_MIME_TYPES, sniffRasterMime } from './rasterImageUtils';

// A new file is served only after the board save links it to the board.
// A first request can arrive before that save, so a 404 is tried again.
const NOT_READY_RETRY_DELAYS_MS = [400, 800, 1500, 3000, 5000];

const waitForRetry = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); resolve(); };
  signal.addEventListener('abort', stop, { once: true });
});

// Decoded images are kept by request, so a card that mounts again (for example
// while it is dragged) shows the image at once and does not download it again.
const IMAGE_CACHE_LIMIT = 64;
const imageCache = new Map<string, string>();

const rememberImage = (key: string, objectUrl: string) => {
  imageCache.delete(key);
  imageCache.set(key, objectUrl);
  while (imageCache.size > IMAGE_CACHE_LIMIT) {
    const oldest = imageCache.keys().next().value as string;
    URL.revokeObjectURL(imageCache.get(oldest) as string);
    imageCache.delete(oldest);
  }
};

// Cards show a smaller copy of large photos. Scaling a full size photo on
// every frame makes moving the card stutter. Animated GIFs stay as they are.
const CARD_IMAGE_MAX_EDGE = 1600;
const SCALABLE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

async function shrinkForCard(blob: Blob, mimeType: string): Promise<Blob> {
  if (!SCALABLE_MIME_TYPES.has(mimeType) || typeof createImageBitmap !== 'function') return blob;
  try {
    const bitmap = await createImageBitmap(blob);
    const longEdge = Math.max(bitmap.width, bitmap.height);
    if (longEdge <= CARD_IMAGE_MAX_EDGE) {
      bitmap.close();
      return blob;
    }
    const factor = CARD_IMAGE_MAX_EDGE / longEdge;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return blob;
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const smaller = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mimeType, 0.92));
    return smaller && smaller.size > 0 ? smaller : blob;
  } catch {
    return blob;
  }
}

interface RasterImagePreviewProps {
  url: string;
  mimeType: string;
  identity: string;
  alt: string;
  onPasswordRequired?: ((...args: unknown[]) => void) | null;
  onImageLoad?: ((element: HTMLImageElement) => void) | null;
  variant?: 'dialog' | 'card';
  fallbackHeight?: number;
  cropToFrame?: boolean;
}

/** The load state of one image. Which fields are set depends on the status. */
interface ImageState {
  identity: string;
  status: string;
  src?: string;
  error?: string;
}

export default function RasterImagePreview({ url, mimeType, identity, alt, onPasswordRequired = null, onImageLoad = null, variant = 'dialog', fallbackHeight = 0, cropToFrame = false }: RasterImagePreviewProps) {
  const [imageState, setImageState] = useState<ImageState | null>(null);
  const passwordHandlerRef = useRef(onPasswordRequired);
  useEffect(() => { passwordHandlerRef.current = onPasswordRequired; }, [onPasswordRequired]);
  const safeMimeType = typeof mimeType === 'string' ? mimeType.split(';', 1)[0].trim().toLowerCase() : '';
  const requestIdentity = `${identity || ''}\u0000${url || ''}\u0000${safeMimeType}\u0000${variant}`;

  useEffect(() => {
    if (!url || !RASTER_MIME_TYPES.has(safeMimeType)) return undefined;
    if (imageCache.has(requestIdentity)) return undefined;
    const controller = new AbortController();
    const request = async () => {
      for (let attempt = 0; ; attempt += 1) {
        const response = await fetch(url, {
          credentials: 'same-origin',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
          headers: { Accept: [...RASTER_MIME_TYPES].join(', ') }
        });
        if (response.status !== 404 || attempt >= NOT_READY_RETRY_DELAYS_MS.length) return response;
        await waitForRetry(NOT_READY_RETRY_DELAYS_MS[attempt], controller.signal);
        if (controller.signal.aborted) return response;
      }
    };
    request().then(async response => {
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string; code?: string } | null;
        throw Object.assign(new Error(data?.error || 'This image is not available.'), {
          status: response.status,
          code: data?.code
        });
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      if (controller.signal.aborted) return;
      const detectedMimeType = sniffRasterMime(bytes);
      if (!detectedMimeType || detectedMimeType !== safeMimeType) {
        throw new Error('This image file has an unsupported or invalid format.');
      }
      const typedBlob = variant === 'card'
        ? await shrinkForCard(new Blob([blob], { type: detectedMimeType }), detectedMimeType)
        : new Blob([blob], { type: detectedMimeType });
      if (controller.signal.aborted) return;
      const objectUrl = URL.createObjectURL(typedBlob);
      rememberImage(requestIdentity, objectUrl);
      setImageState({ identity: requestIdentity, status: 'loading', src: objectUrl, error: '' });
    }).catch(error => {
      if (controller.signal.aborted || error?.name === 'AbortError') return;
      if (error?.code === 'PUBLIC_LINK_PASSWORD_REQUIRED' && passwordHandlerRef.current) {
        passwordHandlerRef.current();
        return;
      }
      setImageState({ identity: requestIdentity, status: 'error', src: '', error: error?.message || 'This image could not be loaded.' });
    });

    return () => {
      controller.abort();
    };
  }, [requestIdentity, safeMimeType, url, variant]);

  const cachedSrc = imageCache.get(requestIdentity);
  const currentState = imageState?.identity === requestIdentity
    ? imageState
    : cachedSrc ? { identity: requestIdentity, status: 'loading', src: cachedSrc, error: '' } : null;
  const renderImage = () => {
    if (!currentState || (currentState.status === 'loading' && !currentState.src)) return <p role="status">Loading image…</p>;
    if (currentState.status === 'error') return <p role="alert" className="text-danger-text">{currentState.error}</p>;
    if (!currentState.src) return <p role="status">Loading image…</p>;
    return <img
      src={currentState.src}
      alt={alt || 'Image preview'}
      draggable={false}
      className={variant === 'card' ? (cropToFrame ? 'block h-full w-full object-cover' : 'block h-auto w-full') : 'block max-h-full max-w-full object-contain'}
      style={variant === 'card' ? undefined : { maxHeight: '100%' }}
      onLoad={event => {
        setImageState((state: ImageState | null) => state?.identity === requestIdentity
          ? { ...state, status: 'loaded' }
          : { identity: requestIdentity, status: 'loaded', src: currentState.src, error: '' });
        onImageLoad?.(event.currentTarget);
      }}
      onError={() => {
        const broken = imageCache.get(requestIdentity);
        if (broken) {
          URL.revokeObjectURL(broken);
          imageCache.delete(requestIdentity);
        }
        setImageState((state: ImageState | null) => state?.identity === requestIdentity
          ? { ...state, status: 'error', src: '', error: 'This image could not be decoded.' }
          : state);
      }}
    />;
  };
  return <div className={variant === 'card' ? 'flex w-full items-center justify-center' : 'flex h-full min-h-0 w-full items-center justify-center'}
    style={cropToFrame ? { height: fallbackHeight, overflow: 'hidden' } : variant === 'card' && currentState?.status !== 'loaded' ? { minHeight: fallbackHeight } : undefined}>{renderImage()}</div>;
}
