import { boardAttachmentsPath } from '../../../shared/api/routes';

const encode = (value: any) => encodeURIComponent(String(value));

export const attachmentBasePath = (namespace: any, boardId: any) =>
  boardAttachmentsPath(namespace === 'shared', boardId);

export function uploadAttachment(path: any, file: any, uploadKey: any, onProgress: any, signal: any, verifiedMimeType = '') {
  return new Promise((resolve, reject) => {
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

export async function deleteUnclaimedAttachment(path: any, attachmentId: any) {
  try {
    await fetch(`${path}/${encode(attachmentId)}`, { method: 'DELETE', credentials: 'same-origin' });
  } catch { /* cleanup is best effort */ }
}

export const attachmentDownloadUrl = (path: any, attachmentId: any) => `${path}/${encode(attachmentId)}`;
export const attachmentPreviewUrl = (path: any, attachmentId: any) => `${path}/${encode(attachmentId)}/preview`;
export const attachmentPdfPreviewUrl = (path: any, itemOrAttachmentId: any) => `${path}/${encode(itemOrAttachmentId)}/preview/pdf`;

export const isPdfAttachment = (attachment: any) => {
  const name = typeof attachment?.name === 'string' ? attachment.name : '';
  const mimeType = typeof attachment?.mimeType === 'string' ? attachment.mimeType.toLowerCase() : '';
  return name.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf';
};
