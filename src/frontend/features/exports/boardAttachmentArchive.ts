import { collectAttachmentReferences } from '../../../shared/domain/attachmentReferences';
import { attachmentDownloadUrl } from '../../../cards/file/attachmentTransport';

export const MAX_ATTACHMENT_ARCHIVE_FILES = 500;
export const MAX_ATTACHMENT_ARCHIVE_BYTES = 250 * 1024 * 1024;
const MAX_ATTACHMENT_FILE_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_NAME_BYTES = 240;

function utf8Length(value: any) {
  return new TextEncoder().encode(value).byteLength;
}

function truncateUtf8(value: any, maxBytes: any) {
  let output = '';
  let bytes = 0;
  for (const character of value) {
    const size = utf8Length(character);
    if (bytes + size > maxBytes) break;
    output += character;
    bytes += size;
  }
  return output;
}

function checkActive(signal: any, isCurrent: any) {
  if (signal?.aborted || !isCurrent()) throw new DOMException('Export cancelled.', 'AbortError');
}

function safeArchiveName(value: any) {
  const normalized = Array.from(String(value || '').normalize('NFC'), character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 || '<>:"/\\|?*'.includes(character) ? '-' : character;
  }).join('').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '')
    .replace(/^[. ]+/g, '') || 'file';
  const dot = normalized.lastIndexOf('.');
  const rawStem = dot > 0 ? normalized.slice(0, dot) : normalized;
  const extension = dot > 0 ? normalized.slice(dot) : '';
  const windowsReserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(rawStem.split('.')[0]);
  const stem = windowsReserved ? `_${rawStem}` : rawStem;
  const safeExtension = truncateUtf8(extension, Math.min(64, MAX_ARCHIVE_NAME_BYTES - 1));
  const boundedStem = truncateUtf8(stem, MAX_ARCHIVE_NAME_BYTES - utf8Length(safeExtension));
  return `${boundedStem}${safeExtension}`.replace(/[. ]+$/g, '') || 'file';
}

function uniqueArchiveName(value: any, used: any) {
  const base = safeArchiveName(value);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const extension = dot > 0 ? base.slice(dot) : '';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLocaleLowerCase('en-US'))) {
    const tail = ` (${suffix})`;
    const maxStemBytes = Math.max(1, MAX_ARCHIVE_NAME_BYTES - utf8Length(tail) - utf8Length(extension));
    candidate = `${truncateUtf8(stem, maxStemBytes)}${tail}${extension}`.replace(/[. ]+$/g, '');
    suffix += 1;
  }
  used.add(candidate.toLocaleLowerCase('en-US'));
  return candidate;
}

async function readBoundedBytes(response: any, expectedSize: any, accountBytes: any, signal: any, isCurrent: any) {
  if (!response.body?.getReader) throw new Error('The file download cannot be safely bounded.');
  const reader = response.body.getReader();
  const chunks: any[] = [];
  let fileBytes = 0;
  try {
    while (true) {
      checkActive(signal, isCurrent);
      const { done, value } = await reader.read();
      if (done) break;
      fileBytes += value.byteLength;
      accountBytes(value.byteLength);
      if (fileBytes > MAX_ATTACHMENT_FILE_BYTES || (Number.isSafeInteger(expectedSize) && fileBytes > expectedSize)) {
        await reader.cancel().catch(() => {});
        throw new Error('A downloaded file is larger than its allowed size.');
      }
      chunks.push(value);
    }
  } catch (error: any) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (Number.isSafeInteger(expectedSize) && fileBytes !== expectedSize) {
    throw new Error('A file download was incomplete. Try again.');
  }
  const bytes = new Uint8Array(fileBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Build a flat, byte-preserving archive from files referenced by one board snapshot. */
export async function createBoardAttachmentArchive({ items, attachments, attachmentPath, signal, isCurrent }: any) {
  const references = collectAttachmentReferences(items);
  const unique = new Map<any, any>();
  for (const reference of references) {
    if (!unique.has(reference.attachmentId)) unique.set(reference.attachmentId, reference);
  }
  if (!unique.size) throw new Error('No files found on this board.');
  if (unique.size > MAX_ATTACHMENT_ARCHIVE_FILES) {
    throw new Error(`This board has more than ${MAX_ATTACHMENT_ARCHIVE_FILES} files. Download fewer files at a time.`);
  }

  const entries = [...unique.values()].map(reference => {
    const attachment = attachments?.[reference.attachmentId];
    if (!attachment || attachment.id !== reference.attachmentId || typeof attachment.name !== 'string'
        || !Number.isSafeInteger(attachment.size) || attachment.size < 0) {
      throw new Error('A file referenced by this board is unavailable. Refresh the board and try again.');
    }
    if (attachment.size > MAX_ATTACHMENT_FILE_BYTES) {
      throw new Error('A file is larger than the allowed archive size.');
    }
    return { attachment, reference, filename: '' };
  });
  const usedNames = new Set<any>();
  for (const entry of entries) entry.filename = uniqueArchiveName(entry.attachment.name, usedNames);
  const declaredTotal = entries.reduce((total, { attachment }: any) => total + attachment.size, 0);
  if (!Number.isSafeInteger(declaredTotal) || declaredTotal > MAX_ATTACHMENT_ARCHIVE_BYTES) {
    throw new Error('The files on this board exceed the 250 MiB archive limit.');
  }

  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default;
  const archive = new JSZip();
  const downloadController = new AbortController();
  const abortDownloads = () => downloadController.abort();
  if (signal?.aborted) downloadController.abort();
  else signal?.addEventListener('abort', abortDownloads, { once: true });
  let cursor = 0;
  let totalBytes = 0;
  const active = () => {
    checkActive(signal, isCurrent);
    checkActive(downloadController.signal, isCurrent);
  };
  const accountBytes = (byteLength: any) => {
    totalBytes += byteLength;
    if (totalBytes > MAX_ATTACHMENT_ARCHIVE_BYTES) {
      throw new Error('The downloaded files exceed the 250 MiB archive limit.');
    }
  };

  const downloadOne = async () => {
    while (cursor < entries.length) {
      active();
      const index = cursor++;
      const { attachment } = entries[index];
      const response = await fetch(attachmentDownloadUrl(attachmentPath, attachment.id), {
        credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer', signal: downloadController.signal
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`A file could not be downloaded (${response.status}).`);
      }
      const rawLength = response.headers.get('content-length');
      const responseLength = rawLength === null ? null : Number(rawLength);
      if (responseLength !== null && Number.isFinite(responseLength) && responseLength !== attachment.size) {
        await response.body?.cancel().catch(() => {});
        throw new Error('A file changed while the archive was being prepared. Refresh the board and try again.');
      }
      const bytes = await readBoundedBytes(response, attachment.size, accountBytes, downloadController.signal, isCurrent);
      active();
      archive.file(entries[index].filename, bytes, { binary: true, createFolders: false });
    }
  };

  try {
    const workers = Array.from({ length: Math.min(4, entries.length) }, downloadOne);
    try {
      await Promise.all(workers);
    } catch (error: any) {
      downloadController.abort();
      await Promise.allSettled(workers);
      throw error;
    }
    active();
    const blob = await archive.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' }, () => {
      active();
    });
    active();
    return { blob, fileCount: entries.length, totalBytes };
  } finally {
    signal?.removeEventListener('abort', abortDownloads);
  }
}
