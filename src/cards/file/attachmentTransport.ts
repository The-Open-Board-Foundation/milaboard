import type { Attachment } from '../../frontend/tools/cardConfiguration';
import { boardAttachmentsPath } from '../../shared/api/routes';

const encode = (value: unknown) => encodeURIComponent(String(value));

export const attachmentBasePath = (namespace: string | null | undefined, boardId: string) =>
  boardAttachmentsPath(namespace === 'shared', boardId);

export function uploadAttachment(path: string, file: File, uploadKey: string, onProgress: ((percent: number) => void) | undefined, signal: AbortSignal | undefined, verifiedMimeType = '') {
  return new Promise<Attachment>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    if (signal?.aborted) return reject(new DOMException('Upload cancelled.', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    xhr.open('POST', path);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Upload-Id', uploadKey);
    xhr.setRequestHeader('X-File-Name', encode(file.name));
    const mediaType = verifiedMimeType || file.type || 'application/octet-stream';
    xhr.setRequestHeader('Content-Type', mediaType);
    xhr.setRequestHeader('X-File-Media-Type', mediaType);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and retry.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'));
    xhr.onload = () => {
      let body = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* handled below */ }
      if (xhr.status < 200 || xhr.status >= 300 || !body?.attachment) {
        reject(new Error(body?.error || `Upload failed (${xhr.status || 'unknown error'}).`));
        return;
      }
      resolve(body.attachment);
    };
    xhr.onloadend = () => signal?.removeEventListener('abort', abort);
    xhr.send(file);
  });
}

export async function deleteUnclaimedAttachment(path: string, attachmentId: string) {
  try {
    await fetch(`${path}/${encode(attachmentId)}`, { method: 'DELETE', credentials: 'same-origin' });
  } catch { /* cleanup is best effort */ }
}

export const attachmentDownloadUrl = (path: string, attachmentId: string) => `${path}/${encode(attachmentId)}`;
export const attachmentPreviewUrl = (path: string, attachmentId: string) => `${path}/${encode(attachmentId)}/preview`;
export const attachmentPdfPreviewUrl = (path: string, itemOrAttachmentId: string) => `${path}/${encode(itemOrAttachmentId)}/preview/pdf`;

export const isPdfAttachment = (attachment: { name?: unknown; mimeType?: unknown } | null | undefined) => {
  const name = typeof attachment?.name === 'string' ? attachment.name : '';
  const mimeType = typeof attachment?.mimeType === 'string' ? attachment.mimeType.toLowerCase() : '';
  return name.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf';
};
