import { createLogger, formatError } from '../utils/logger';
import { randomUUID } from 'node:crypto';
import { config } from '../config';
import { MAX_FILE_CARD_TITLE_LENGTH } from '../../shared/domain/itemValidation';
import { collectAttachmentReferences } from '../../shared/domain/attachmentReferences';
import {
  discardTempUpload, ownerStorageKey, publishUpload, readBlob, removeBlob,
  removeOwnerDirectory, writeUploadStream
} from './file-storage';

const logger = createLogger('attachments');

export const MAX_ATTACHMENT_NAME_LENGTH = MAX_FILE_CARD_TITLE_LENGTH;
export const MAX_UPLOAD_KEY_LENGTH = 128;
export const MAX_ATTACHMENT_PREVIEW_BYTES = 64 * 1024;
export const MAX_PDF_PREVIEW_BYTES = 25 * 1024 * 1024;
const UPLOAD_RESERVATION_MS = 2 * 60 * 60 * 1000;
const ACTIVE_UPLOADS_PER_ACTOR = 4;
const ACTIVE_UPLOADS_GLOBAL = 8;
const MAX_REFERENCE_BATCH = 400;

const fail = (message: any, status = 400) => { throw Object.assign(new Error(message), { status }); };
const hasControlCharacter = (value: any) => [...value].some((character) => {
  const code = character.codePointAt(0);
  return code < 32 || code === 127;
});
const cleanFilename = (value: any) => {
  if (typeof value !== 'string') fail('A file name is required.');
  const name = value.normalize('NFC');
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name) || hasControlCharacter(name)
      || name.length > MAX_ATTACHMENT_NAME_LENGTH) fail('The file name is invalid.');
  return name;
};

export const attachmentDisposition = (name: any) => {
  const safe = cleanFilename(name);
  const fallback = safe.replace(/[^A-Za-z0-9._-]/g, '_') || 'attachment';
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
};

const loggedMediaTypes = new Set([
  'application/octet-stream', 'application/pdf', 'application/json', 'application/zip',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'image/avif', 'image/gif', 'image/jpeg', 'image/png',
  'image/svg+xml', 'image/webp', 'text/csv', 'text/html', 'text/markdown', 'text/plain', 'video/mp4', 'video/webm'
]);

function attachmentLogFields(row: { origin_board_id: string | null; size_bytes: number; media_type: string }) {
  return {
    boardId: row.origin_board_id,
    bytes: row.size_bytes,
    mimeType: loggedMediaTypes.has(row.media_type) ? row.media_type : 'other'
  };
}

const cleanMediaType = (value: any) => {
  if (typeof value !== 'string' || value.length > 127 || [...value].some((character) => {
    const code: any = character.codePointAt(0);
    return code < 32 || code === 127;
  })) return 'application/octet-stream';
  const type = value.split(';', 1)[0].trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(type) ? type : 'application/octet-stream';
};

const toIso = (value: any) => {
  if (typeof value !== 'string') return null;
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const dto = (row: any) => ({
  id: row.id,
  name: row.original_name,
  size: row.size_bytes,
  mimeType: row.media_type,
  createdAt: toIso(row.created_at)
});

const requireWritableAccess = (access: any, actorId: any) => {
  if (!access || access.trashed || access.readOnly || !['owner', 'editor'].includes(access.role)) fail('You cannot upload files to this board.', 403);
  if (access.actorId && access.actorId !== actorId) fail('Unauthorized', 401);
  if (typeof access.ownerId !== 'string' || !access.ownerId) fail('Board was not found.', 404);
  return access;
};

const requireReadableAccess = (access: any) => {
  if (!access || !['owner', 'editor', 'viewer'].includes(access.role)) fail('Board was not found.', 404);
  if (typeof access.ownerId !== 'string' || !access.ownerId) fail('Board was not found.', 404);
  return access;
};

const contentLength = (request: any) => {
  const raw = request.headers.get('content-length');
  if (raw === null) return null;
  if (!/^(?:0|[1-9]\d*)$/.test(raw)) fail('Invalid Content-Length.');
  const bytes = Number(raw);
  if (!Number.isSafeInteger(bytes)) fail('Invalid Content-Length.');
  if (bytes > config.maxFileBytes) fail('File is larger than the allowed upload size.', 413);
  return bytes;
};

const startReservation = (db: any, { actorId, boardId, uploadKey, reserveBytes, reauthorize }: any) => db.transaction(() => {
  const access = requireWritableAccess(reauthorize(actorId, boardId), actorId);
  const board = db.query('SELECT owner_user_id FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board || board.owner_user_id !== access.ownerId) fail('Board was not found.', 404);

  if (db.query('SELECT 1 FROM attachment_uploads WHERE actor_user_id = ? AND upload_key = ?').get(actorId, uploadKey)) {
    fail('This upload is already in progress.', 409);
  }
  const now = Date.now();
  const actorCount = db.query('SELECT COUNT(*) AS count FROM attachment_uploads WHERE actor_user_id = ? AND expires_at > ?').get(actorId, now).count;
  const globalCount = db.query('SELECT COUNT(*) AS count FROM attachment_uploads WHERE expires_at > ?').get(now).count;
  if (actorCount >= ACTIVE_UPLOADS_PER_ACTOR || globalCount >= ACTIVE_UPLOADS_GLOBAL) fail('Too many uploads are active. Try again later.', 429);
  const existing = db.query('SELECT * FROM attachments WHERE created_by = ? AND upload_key = ?').get(actorId, uploadKey);
  if (existing) {
    if (existing.owner_user_id !== board.owner_user_id || existing.origin_board_id !== boardId) fail('Upload key is already in use.', 409);
    const reservationId = randomUUID();
    db.query(`INSERT INTO attachment_uploads
      (id, owner_user_id, actor_user_id, board_id, upload_key, reserved_bytes, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?)`).run(reservationId, board.owner_user_id, actorId, boardId,
        uploadKey, now, now + UPLOAD_RESERVATION_MS);
    return { existing, reservationId, ownerId: board.owner_user_id };
  }
  const stored = db.query('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM attachments WHERE owner_user_id = ?').get(board.owner_user_id).bytes;
  const pending = db.query('SELECT COALESCE(SUM(reserved_bytes), 0) AS bytes FROM attachment_uploads WHERE owner_user_id = ? AND expires_at > ?').get(board.owner_user_id, now).bytes;
  if (stored + pending + reserveBytes > config.fileQuotaBytes) {
    logger.warn('Attachment quota exceeded', { boardId, bytes: reserveBytes });
    fail('This account has reached its file storage quota.', 413);
  }
  const reservationId = randomUUID();
  db.query(`INSERT INTO attachment_uploads
    (id, owner_user_id, actor_user_id, board_id, upload_key, reserved_bytes, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(reservationId, board.owner_user_id, actorId, boardId,
      uploadKey, reserveBytes, now, now + UPLOAD_RESERVATION_MS);
  return { existing: null, reservationId, ownerId: board.owner_user_id };
}).immediate();

export const uploadAttachment = async ({ db, actorId, boardId, uploadKey, filename, request, reauthorize }: any) => {
  validateUploadRequest(actorId, boardId, uploadKey, request, reauthorize);
  const name = cleanFilename(filename);
  const mediaType = uploadMediaType(request);
  const declaredBytes = contentLength(request);
  if (declaredBytes === 0) fail('Empty files are not allowed.');
  const reserveBytes = declaredBytes ?? config.maxFileBytes;
  const reservation = startReservation(db, { actorId, boardId, uploadKey, reserveBytes, reauthorize });
  const tempReservationId = reservation.reservationId || randomUUID();
  let upload: any;
  let blobKey: any;
  try {
    upload = await writeUploadStream({ ownerId: reservation.ownerId, request, maxBytes: config.maxFileBytes,
      expectedBytes: declaredBytes, reservationId: tempReservationId });
    blobKey = randomUUID();
    await publishUpload(reservation.ownerId, upload.path, blobKey);
    if (reservation.existing) {
      const old = reservation.existing;
      if (old.size_bytes !== upload.size || old.sha256 !== upload.sha256 || old.original_name !== name || old.media_type !== mediaType) {
        fail('Upload key is already used for a different file.', 409);
      }
      await removeBlob(reservation.ownerId, blobKey);
      const confirmed: any = db.transaction(() => {
        requireWritableAccess(reauthorize(actorId, boardId), actorId);
        const current = db.query('SELECT * FROM attachments WHERE id = ? AND created_by = ? AND upload_key = ?')
          .get(old.id, actorId, uploadKey);
        if (!current || current.owner_user_id !== reservation.ownerId || current.origin_board_id !== boardId
            || current.size_bytes !== upload.size || current.sha256 !== upload.sha256
            || current.original_name !== name || current.media_type !== mediaType) {
          fail('Upload key is already used for a different file.', 409);
        }
        db.query('DELETE FROM attachment_uploads WHERE id = ?').run(reservation.reservationId);
        return current;
      }).immediate();
      return { attachment: dto(confirmed), created: false };
    }

    const saved: any = db.transaction(() => {
      const access = requireWritableAccess(reauthorize(actorId, boardId), actorId);
      const board = db.query('SELECT owner_user_id FROM boards_v2 WHERE id = ?').get(boardId);
      if (!board || board.owner_user_id !== reservation.ownerId || access.ownerId !== reservation.ownerId) fail('Board was not found.', 404);
      const active = db.query('SELECT * FROM attachment_uploads WHERE id = ? AND actor_user_id = ?').get(reservation.reservationId, actorId);
      if (!active || active.expires_at <= Date.now() || active.owner_user_id !== reservation.ownerId
          || active.board_id !== boardId || active.upload_key !== uploadKey) fail('Upload reservation expired. Please retry.', 409);
      const stored = db.query('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM attachments WHERE owner_user_id = ?').get(reservation.ownerId).bytes;
      const pending = db.query('SELECT COALESCE(SUM(reserved_bytes), 0) AS bytes FROM attachment_uploads WHERE owner_user_id = ? AND expires_at > ? AND id != ?')
        .get(reservation.ownerId, Date.now(), reservation.reservationId).bytes;
      if (stored + pending + upload.size > config.fileQuotaBytes) {
        logger.warn('Attachment quota exceeded', { boardId, bytes: upload.size });
        fail('This account has reached its file storage quota.', 413);
      }
      const id = `att_${randomUUID()}`;
      const inserted: any = db.query(`INSERT INTO attachments
        (id, owner_user_id, origin_board_id, created_by, upload_key, blob_key, original_name, size_bytes, media_type, sha256)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id, owner_user_id, origin_board_id, created_by, upload_key, blob_key, original_name, size_bytes, media_type, sha256, created_at, claimed_at`)
        .get(id, reservation.ownerId, boardId, actorId, uploadKey, blobKey, name, upload.size, mediaType, upload.sha256);
      db.query('DELETE FROM attachment_uploads WHERE id = ?').run(reservation.reservationId);
      return inserted;
    }).immediate();
    logger.info('Attachment uploaded', attachmentLogFields(saved));
    return { attachment: dto(saved), created: true };
  } catch (error: any) {
    if (reservation.reservationId) db.query('DELETE FROM attachment_uploads WHERE id = ?').run(reservation.reservationId);
    if (blobKey) await removeBlob(reservation.ownerId, blobKey).catch(error => {
      logger.warn('Failed upload cleanup failed', formatError(error, 'Could not remove uploaded file'));
    });
    if (upload?.path) await discardTempUpload(upload.path);
    throw error;
  }
};

export const getAttachmentForDownload = async ({ db, actorId, boardId, attachmentId, reauthorize }: any) => {
  const access = requireReadableAccess(reauthorize(actorId, boardId));
  const row = db.query(`SELECT a.* FROM attachments a JOIN attachment_refs r ON r.attachment_id = a.id
    WHERE r.board_id = ? AND a.id = ? AND a.owner_user_id = ?`).get(boardId, attachmentId, access.ownerId);
  if (!row) fail('File was not found.', 404);
  const file = await readBlob(row.owner_user_id, row.blob_key);
  if (!file) fail('File was not found.', 404);
  const currentAccess = requireReadableAccess(reauthorize(actorId, boardId));
  const stillReferenced = db.query(`SELECT 1 FROM attachment_refs
    WHERE board_id = ? AND attachment_id = ?`).get(boardId, attachmentId);
  if (currentAccess.ownerId !== row.owner_user_id || !stillReferenced) fail('File was not found.', 404);
  return { attachment: dto(row), file };
};

export const assertOwnedAttachmentReferences = (db: any, ownerId: any, boardId: any, refs: any, items: any) => {
  if (!Array.isArray(refs) || refs.length > 10000) fail('Invalid file references.');
  const expected = new Map<any, any>(collectAttachmentReferences(items).map(ref =>
    [`${ref.itemId}\0${ref.containerId || ''}`, ref.attachmentId]));
  const seen = new Set<any>();
  const attachmentIds = new Set<any>();
  for (const ref of refs) {
    if (!ref || typeof ref.attachmentId !== 'string' || typeof ref.itemId !== 'string'
        || (ref.containerId !== null && ref.containerId !== undefined && typeof ref.containerId !== 'string')) fail('Invalid file reference.');
    const containerId = ref.containerId || '';
    const key = `${ref.itemId}\0${containerId}`;
    const identity = `${key}\0${ref.attachmentId}`;
    if (seen.has(identity) || expected.get(key) !== ref.attachmentId) fail('File references do not match the saved board items.');
    seen.add(identity);
    attachmentIds.add(ref.attachmentId);
  }
  if (expected.size !== refs.length) fail('File references do not match the saved board items.');
  const board = db.query('SELECT owner_user_id FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board || board.owner_user_id !== ownerId) fail('Board was not found.', 404);
  const found = new Set<any>();
  const ids = [...attachmentIds];
  for (let start = 0; start < ids.length; start += MAX_REFERENCE_BATCH) {
    const batch = ids.slice(start, start + MAX_REFERENCE_BATCH);
    const placeholders = batch.map(() => '?').join(',');
    const rows = db.query(`SELECT id FROM attachments WHERE owner_user_id = ? AND id IN (${placeholders})`).all(ownerId, ...batch);
    rows.forEach((row: any) => found.add(row.id));
  }
  if (found.size !== attachmentIds.size) fail('A file is not available to this board.', 404);
  return true;
};

export const syncAttachmentReferences = (db: any, boardId: any, ownerId: any, refs: any, items: any) => {
  assertOwnedAttachmentReferences(db, ownerId, boardId, refs, items);
  db.query('DELETE FROM attachment_refs WHERE board_id = ?').run(boardId);
  for (const ref of refs) {
    db.query(`INSERT INTO attachment_refs(board_id, item_id, container_id, attachment_id)
      VALUES (?, ?, ?, ?)`).run(boardId, ref.itemId, ref.containerId || null, ref.attachmentId);
  }
  if (refs.length) {
    const ids = [...new Set<any>(refs.map((ref: any) => ref.attachmentId))];
    for (let start = 0; start < ids.length; start += MAX_REFERENCE_BATCH) {
      const batch = ids.slice(start, start + MAX_REFERENCE_BATCH);
      const placeholders = batch.map(() => '?').join(',');
      db.query(`UPDATE attachments SET claimed_at = COALESCE(claimed_at, CURRENT_TIMESTAMP)
        WHERE id IN (${placeholders})`).run(...batch);
    }
  }
};

export const getBoardAttachmentMetadata = (db: any, boardId: any, itemIds: any = null) => {
  let rows;
  if (Array.isArray(itemIds) && itemIds.length) {
    const result: any[] = [];
    for (let start = 0; start < itemIds.length; start += MAX_REFERENCE_BATCH) {
      const batch = itemIds.slice(start, start + MAX_REFERENCE_BATCH);
      const placeholders = batch.map(() => '?').join(',');
      result.push(...db.query(`SELECT DISTINCT a.* FROM attachments a JOIN attachment_refs r ON r.attachment_id = a.id
        WHERE r.board_id = ? AND r.item_id IN (${placeholders})`).all(boardId, ...batch));
    }
    rows = result;
  } else if (Array.isArray(itemIds) && itemIds.length === 0) rows = [];
  else rows = db.query(`SELECT DISTINCT a.* FROM attachments a JOIN attachment_refs r ON r.attachment_id = a.id
    WHERE r.board_id = ?`).all(boardId);
  return Object.fromEntries(rows.map((row: any) => [row.id, dto(row)]));
};

// Trash removes live attachment_refs with the board items. The validated active
// tombstone payload is the reference source for this preview-only metadata read.
// Return only claimed attachments owned by the source board owner and named by
// file cards in that exact saved payload.
export const getTrashAttachmentMetadata = (db: any, ownerId: any, boardId: any, item: any) => {
  const ids = [...new Set<any>(collectAttachmentReferences([item]).map(ref => ref.attachmentId))];
  if (!ids.length) return {};
  const board = db.query('SELECT owner_user_id FROM boards_v2 WHERE id = ?').get(boardId);
  if (!board || board.owner_user_id !== ownerId) return {};
  const rows: any[] = [];
  for (let start = 0; start < ids.length; start += MAX_REFERENCE_BATCH) {
    const batch = ids.slice(start, start + MAX_REFERENCE_BATCH);
    const placeholders = batch.map(() => '?').join(',');
    rows.push(...db.query(`SELECT id, original_name, size_bytes, media_type, created_at
      FROM attachments WHERE owner_user_id = ? AND claimed_at IS NOT NULL AND id IN (${placeholders})`)
      .all(ownerId, ...batch));
  }
  return Object.fromEntries(rows.map(row => [row.id, dto(row)]));
};

export const deleteUnclaimedAttachment = async ({ db, actorId, attachmentId, reauthorize }: any) => {
  const removed = db.transaction(() => {
    const access = requireWritableAccess(reauthorize(actorId), actorId);
    const row = db.query('SELECT * FROM attachments WHERE id = ?').get(attachmentId);
    if (!row || row.created_by !== actorId || row.claimed_at || access.ownerId !== row.owner_user_id
        || (row.origin_board_id && access.boardId && access.boardId !== row.origin_board_id)) fail('File was not found.', 404);
    if (db.query('SELECT 1 FROM attachment_refs WHERE attachment_id = ?').get(attachmentId)) fail('File is in use.', 409);
    db.query('DELETE FROM attachments WHERE id = ?').run(attachmentId);
    return row;
  }).immediate();
  logger.info('Attachment deleted', attachmentLogFields(removed));
  try {
    await removeBlob(removed.owner_user_id, removed.blob_key);
  } catch (error) {
    logger.warn('Attachment cleanup failed', formatError(error, 'Could not remove deleted file'));
    throw error;
  }
  return { ok: true };
};

export const getAttachmentPreview = async ({ db, actorId, boardId, attachmentId, reauthorize }: any) => {
  const { attachment, file }: any = await getAttachmentForDownload({ db, actorId, boardId, attachmentId, reauthorize });
  const extension = attachment.name.split('.').at(-1)?.toLowerCase();
  const safeTypes = new Set<any>(['txt:text/plain', 'md:text/markdown', 'csv:text/csv', 'json:application/json']);
  if (!safeTypes.has(`${extension}:${attachment.mimeType}`)) return { text: '', truncated: false, supported: false };
  const bytes = new Uint8Array(await file.slice(0, MAX_ATTACHMENT_PREVIEW_BYTES).arrayBuffer());
  try {
    const truncated = attachment.size > bytes.byteLength;
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: truncated }), truncated, supported: true };
  } catch { return { text: '', truncated: false, supported: false }; }
};

export const getAttachmentPdfPreview = async ({ db, actorId, boardId, attachmentId, reauthorize }: any) => {
  const { attachment, file }: any = await getAttachmentForDownload({ db, actorId, boardId, attachmentId, reauthorize });
  if (attachment.size > MAX_PDF_PREVIEW_BYTES) fail('This PDF is too large to preview.', 413);
  if (!attachment.name.toLowerCase().endsWith('.pdf') || attachment.mimeType !== 'application/pdf') {
    fail('File was not found.', 404);
  }
  const signature = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (signature.length !== 5 || signature[0] !== 0x25 || signature[1] !== 0x50
      || signature[2] !== 0x44 || signature[3] !== 0x46 || signature[4] !== 0x2d) {
    fail('File was not found.', 404);
  }
  const currentAccess = requireReadableAccess(reauthorize(actorId, boardId));
  const currentOwner = db.query('SELECT owner_user_id FROM attachments WHERE id = ?').get(attachmentId)?.owner_user_id;
  const stillReferenced = db.query(`SELECT 1 FROM attachment_refs
    WHERE board_id = ? AND attachment_id = ?`).get(boardId, attachmentId);
  if (!currentOwner || currentAccess.ownerId !== currentOwner || !stillReferenced) fail('File was not found.', 404);
  return { attachment, file };
};

export const queueOwnerAttachmentCleanup = (db: any, ownerId: any) => {
  const now = Date.now();
  db.query('INSERT INTO attachment_cleanup_queue(cleanup_id, owner_key, blob_key, queued_at) VALUES (?, ?, NULL, ?)')
    .run(randomUUID(), ownerStorageKey(ownerId), now);
};

export const removeOwnerAttachmentFiles = removeOwnerDirectory;

export const getAttachmentQuota = (db: any, ownerId: any) => {
  const stored = db.query('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM attachments WHERE owner_user_id = ?').get(ownerId).bytes;
  return { usedBytes: stored, limitBytes: config.fileQuotaBytes, maxFileBytes: config.maxFileBytes };
};

function validateUploadRequest(actorId: unknown, boardId: unknown, uploadKey: unknown, request: Request, reauthorize: unknown) {
  if (typeof actorId !== 'string' || !actorId || typeof boardId !== 'string' || !boardId) fail('Board was not found.', 404);
  if (typeof uploadKey !== 'string' || !uploadKey || uploadKey.length > MAX_UPLOAD_KEY_LENGTH || hasControlCharacter(uploadKey)) fail('A valid upload key is required.');
  if (typeof reauthorize !== 'function') fail('Upload authorization is required.', 500);
  if (request.headers.get('content-encoding') && request.headers.get('content-encoding')!.toLowerCase() !== 'identity') fail('Compressed uploads are not supported.', 415);
}

function uploadMediaType(request: Request) {
  return cleanMediaType(request.headers.get('x-file-media-type') || request.headers.get('content-type') || '');
}
