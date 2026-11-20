export const RASTER_MIME_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const isRasterImageMime = (value: unknown) => {
  if (typeof value !== 'string') return false;
  return RASTER_MIME_TYPES.has(value.split(';', 1)[0].trim().toLowerCase());
};

export const sniffRasterMime = (bytes: Uint8Array) => {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && String.fromCharCode(...bytes.subarray(0, 6)).match(/^GIF8[79]a$/)) return 'image/gif';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return '';
};

/** Identify supported images when the browser did not provide a specific type. */
export async function detectRasterMime(file: Blob | null | undefined, signal?: AbortSignal | null) {
  const declared = typeof file?.type === 'string' ? file.type.split(';', 1)[0].trim().toLowerCase() : '';
  if (signal?.aborted || !file?.slice || (declared && declared !== 'application/octet-stream' && !RASTER_MIME_TYPES.has(declared))) return '';
  try {
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const detected = sniffRasterMime(bytes);
    return !signal?.aborted && detected && (!RASTER_MIME_TYPES.has(declared) || detected === declared) ? detected : '';
  } catch {
    return '';
  }
}

/** Read dimensions from a verified local image without changing its bytes. */
export async function readRasterDimensions(file: Blob, signal?: AbortSignal | null, verifiedMime = '') {
  if (signal?.aborted || typeof Image !== 'function') return null;
  try {
    const mimeType = verifiedMime || await detectRasterMime(file, signal);
    if (!mimeType || signal?.aborted) return null;
    const url = URL.createObjectURL(file);
    return await new Promise<{ width: number; height: number } | null>(resolve => {
      const image = new Image();
      let settled = false;
      const finish = (dimensions: { width: number; height: number } | null) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        image.onload = null;
        image.onerror = null;
        URL.revokeObjectURL(url);
        resolve(dimensions);
      };
      const onAbort = () => finish(null);
      image.onload = () => {
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        finish(width > 0 && height > 0 ? { width, height } : null);
      };
      image.onerror = () => finish(null);
      signal?.addEventListener('abort', onAbort, { once: true });
      image.src = url;
      if (signal?.aborted) onAbort();
    });
  } catch {
    return null;
  }
}
