import { attachmentDownloadUrl } from '../../../cards/file/attachmentTransport';
import type { Attachment } from '../../tools/toolContext';

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24 * 1024 * 1024;

export interface LayoutMedia {
  url: string | null;
  label: string;
}

export function getLayoutMedia(type: string, data: Record<string, unknown>, attachments: Record<string, Attachment>, attachmentPath: string): LayoutMedia | null {
  const attachmentId = type === 'board' || type === 'shortcut' ? data.coverAttachmentId : type === 'file' ? data.attachmentId : null;
  if (typeof attachmentId === 'string') {
    const attachment = Object.hasOwn(attachments, attachmentId) ? attachments[attachmentId] : null;
    if (attachment?.id === attachmentId && !IMAGE_TYPES.has(attachment.mimeType)) return null;
    return {
      url: attachment?.id === attachmentId && attachment.size <= MAX_IMAGE_BYTES
        ? attachmentDownloadUrl(attachmentPath, attachmentId) : null,
      label: attachment?.name || 'Attached image'
    };
  }
  const image = type === 'link' && data.showMedia !== false ? data.image
    : type === 'board' || type === 'shortcut' ? data.coverImage : null;
  if (typeof image !== 'string' || !image.trim()) return null;

  // Only the app's authenticated raster endpoint may supply URL-backed previews.
  try {
    const url = new URL(image, window.location.origin);
    if (type === 'link' && url.origin === window.location.origin && url.pathname.startsWith(`${attachmentPath}/`)) {
      const encodedId = url.pathname.slice(attachmentPath.length + 1);
      const id = decodeURIComponent(encodedId);
      if (encodedId && !encodedId.includes('/') && Object.hasOwn(attachments, id)) {
        return getLayoutMedia('file', { attachmentId: id }, attachments, attachmentPath);
      }
    }
    if (url.origin === window.location.origin && /^\/media\/images\/[\w-]+(?:\/[^/]+)?$/.test(url.pathname)) {
      return { url: url.pathname, label: 'Image preview' };
    }
  } catch {
    // Invalid and external URLs use the same placeholder.
  }
  return { url: null, label: 'Image preview' };
}

function jpegDimensions(bytes: DataView): [number, number] | null {
  if (bytes.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 7 < bytes.byteLength) {
    if (bytes.getUint8(offset++) !== 0xff) return null;
    const marker = bytes.getUint8(offset++);
    if (marker === 0xff) {
      offset -= 1;
      continue;
    }
    const length = bytes.getUint16(offset);
    if (length < 2 || marker === 0xda || marker === 0xd9) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return length >= 7 ? [bytes.getUint16(offset + 5), bytes.getUint16(offset + 3)] : null;
    }
    offset += length;
  }
  return null;
}

function readImageDimensions(bytes: DataView, type: string): [number, number] | null {
  if (bytes.byteLength < 30) return null;
  const tag = (offset: number) => bytes.getUint32(offset);
  if (type === 'image/png' && tag(0) === 0x89504e47 && tag(12) === 0x49484452) {
    return [bytes.getUint32(16), bytes.getUint32(20)];
  }
  if (type === 'image/gif' && tag(0) === 0x47494638) {
    return [bytes.getUint16(6, true), bytes.getUint16(8, true)];
  }
  if (type === 'image/jpeg') return jpegDimensions(bytes);
  if (type !== 'image/webp' || tag(0) !== 0x52494646 || tag(8) !== 0x57454250) return null;
  switch (tag(12)) {
    case 0x56503858: { // VP8X
      const uint24 = (offset: number) => bytes.getUint16(offset, true) + bytes.getUint8(offset + 2) * 65536;
      return [uint24(24) + 1, uint24(27) + 1];
    }
    case 0x5650384c: { // VP8L
      const packed = bytes.getUint32(21, true);
      return bytes.getUint8(20) === 0x2f ? [(packed & 0x3fff) + 1, ((packed >> 14) & 0x3fff) + 1] : null;
    }
    case 0x56503820: // VP8
      return bytes.getUint16(23) === 0x9d01 && bytes.getUint8(25) === 0x2a
        ? [bytes.getUint16(26, true) & 0x3fff, bytes.getUint16(28, true) & 0x3fff] : null;
    default: return null;
  }
}

export async function fetchLayoutImage(url: string, signal: AbortSignal) {
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'error', signal });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
  const advertised = Number(response.headers.get('content-length'));
  if (!response.ok || !response.body || !IMAGE_TYPES.has(type) || advertised > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const image = new Blob(chunks, { type });
  const header = new DataView(await image.slice(0, 256 * 1024).arrayBuffer());
  const dimensions = readImageDimensions(header, type);
  if (!dimensions || !dimensions[0] || !dimensions[1] || dimensions[0] * dimensions[1] > MAX_IMAGE_PIXELS) return null;
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(image);
  if (signal.aborted || bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
    bitmap.close();
    signal.throwIfAborted();
    return null;
  }
  return bitmap;
}
