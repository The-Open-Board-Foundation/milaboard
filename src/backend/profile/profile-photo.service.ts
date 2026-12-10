import { createHash } from 'node:crypto';
import { db } from '../database/connection';

export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_PROFILE_PHOTO_UPLOADS_PER_USER = 2;
const MAX_PROFILE_PHOTO_UPLOADS_GLOBAL = 8;
let activeProfilePhotoUploads = 0;
const uploadsByUser = new Map<any, any>();
const fail = (message: any, status = 400) => { throw Object.assign(new Error(message), { status }); };

const photoMetadata = (row: any) => ({
  revision: row?.revision || 0,
  hasPhoto: Boolean(row?.content),
  contentType: row?.content ? row.content_type : null,
  size: row?.content ? row.content.byteLength : 0
});

const hashBytes = (bytes: any) => createHash('sha256').update(bytes).digest('hex');

const detectProfilePhotoType = (bytes: any) => {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && (Buffer.from(bytes.subarray(0, 6)).toString('ascii') === 'GIF87a'
      || Buffer.from(bytes.subarray(0, 6)).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (bytes.length >= 12 && Buffer.from(bytes.subarray(0, 4)).toString('ascii') === 'RIFF'
      && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
};

export const readProfilePhotoBody = async (request: any, userId: any) => {
  const rawLength = validatePhotoRequest(request);

  const userUploads = uploadsByUser.get(userId) || 0;
  if (userUploads >= MAX_PROFILE_PHOTO_UPLOADS_PER_USER || activeProfilePhotoUploads >= MAX_PROFILE_PHOTO_UPLOADS_GLOBAL) {
    fail('Too many profile photo uploads are active. Try again later.', 429);
  }
  uploadsByUser.set(userId, userUploads + 1);
  activeProfilePhotoUploads += 1;
  try {
    const reader = request.body.getReader();
    const boundedBuffer = Buffer.allocUnsafe(MAX_PROFILE_PHOTO_BYTES);
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PROFILE_PHOTO_BYTES) {
          await reader.cancel();
          fail('Profile photo is larger than 2 MiB.', 413);
        }
        Buffer.from(value.buffer, value.byteOffset, value.byteLength).copy(boundedBuffer, size - value.byteLength);
      }
    } finally {
      reader.releaseLock();
    }
    if (size === 0) fail('Profile photo bytes are required.');
    if (rawLength !== null && size !== Number(rawLength)) fail('Upload size did not match Content-Length.');
    const bytes = Buffer.from(boundedBuffer.subarray(0, size));
    const contentType = detectProfilePhotoType(bytes);
    if (!contentType) fail('Use a PNG, JPEG, GIF, or WebP image.', 415);
    return { bytes, contentType };
  } finally {
    activeProfilePhotoUploads -= 1;
    const remaining = (uploadsByUser.get(userId) || 1) - 1;
    if (remaining === 0) uploadsByUser.delete(userId);
    else uploadsByUser.set(userId, remaining);
  }
};

export const getProfilePhotoMetadata = (userId: any) => {
  const row = db.query(`SELECT revision, content_type, sha256, length(content) AS size,
    (content IS NOT NULL) AS has_photo FROM user_profile_photos WHERE user_id = ?`).get(userId);
  if (!row) return photoMetadata(null);
  return { revision: row.revision, hasPhoto: Boolean(row.has_photo), contentType: row.content_type,
    size: row.has_photo ? row.size : 0 };
};

export const getProfilePhoto = (userId: any) => {
  const row = db.query('SELECT content, content_type FROM user_profile_photos WHERE user_id = ?').get(userId);
  if (!row?.content) fail('Profile photo was not found.', 404);
  return { bytes: row.content, contentType: row.content_type };
};

export const putProfilePhoto = (userId: any, expectedRevision: any, { bytes, contentType }: any, reauthorize: any) => {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail('Profile photo revision is invalid.');
  if (!bytes?.byteLength || bytes.byteLength > MAX_PROFILE_PHOTO_BYTES || detectProfilePhotoType(bytes) !== contentType) fail('Profile photo is invalid.');
  const digest = hashBytes(bytes);
  return db.transaction(() => {
    if (reauthorize && !reauthorize()) fail('Unauthorized', 401);
    const row = db.query(`SELECT revision, content_type, sha256, (content IS NOT NULL) AS has_photo
      FROM user_profile_photos WHERE user_id = ?`).get(userId);
    if (!row) {
      if (expectedRevision !== 0) fail('Profile photo changed. Reload it and try again.', 409);
      db.query(`INSERT INTO user_profile_photos(user_id, revision, content, content_type, sha256, updated_at)
        VALUES (?, 1, ?, ?, ?, CURRENT_TIMESTAMP)`).run(userId, bytes, contentType, digest);
      return photoMetadata({ revision: 1, content: bytes, content_type: contentType });
    }
    if (row.revision === expectedRevision) {
      if (row.has_photo && row.sha256 === digest) return { revision: row.revision, hasPhoto: true, contentType: row.content_type, size: bytes.byteLength };
      const revision = row.revision + 1;
      db.query(`UPDATE user_profile_photos SET revision = ?, content = ?, content_type = ?, sha256 = ?, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND revision = ?`).run(revision, bytes, contentType, digest, userId, row.revision);
      return photoMetadata({ revision, content: bytes, content_type: contentType });
    }
    if (row.revision === expectedRevision + 1 && row.has_photo && row.sha256 === digest) {
      return { revision: row.revision, hasPhoto: true, contentType: row.content_type, size: bytes.byteLength };
    }
    fail('Profile photo changed. Reload it and try again.', 409);
  }).immediate();
};

export const deleteProfilePhoto = (userId: any, expectedRevision: any, reauthorize: any) => {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail('Profile photo revision is invalid.');
  return db.transaction(() => {
    if (reauthorize && !reauthorize()) fail('Unauthorized', 401);
    const row = db.query('SELECT revision, (content IS NOT NULL) AS has_photo FROM user_profile_photos WHERE user_id = ?').get(userId);
    if (!row) {
      if (expectedRevision !== 0) fail('Profile photo changed. Reload it and try again.', 409);
      db.query(`INSERT INTO user_profile_photos(user_id, revision, content, content_type, sha256, updated_at)
        VALUES (?, 1, NULL, NULL, NULL, CURRENT_TIMESTAMP)`).run(userId);
      return { ok: true, revision: 1, hasPhoto: false, contentType: null, size: 0 };
    }
    if (row.revision === expectedRevision) {
      const revision = row.revision + 1;
      db.query(`UPDATE user_profile_photos SET revision = ?, content = NULL, content_type = NULL, sha256 = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND revision = ?`).run(revision, userId, row.revision);
      return { ok: true, revision, hasPhoto: false, contentType: null as any, size: 0 };
    }
    if (row.revision === expectedRevision + 1 && !row.has_photo) {
      return { ok: true, revision: row.revision, hasPhoto: false, contentType: null, size: 0 };
    }
    fail('Profile photo changed. Reload it and try again.', 409);
  }).immediate();
};

function validatePhotoRequest(request: Request) {
  if (!request.body) fail('Profile photo bytes are required.');
  const contentEncoding = request.headers.get('content-encoding');
  if (contentEncoding && contentEncoding.toLowerCase() !== 'identity') fail('Compressed profile photos are not supported.', 415);
  const rawLength = request.headers.get('content-length');
  if (rawLength !== null) {
    if (!/^(?:0|[1-9]\d*)$/.test(rawLength)) fail('Invalid Content-Length.');
    const declared = Number(rawLength);
    if (!Number.isSafeInteger(declared)) fail('Invalid Content-Length.');
    if (declared > MAX_PROFILE_PHOTO_BYTES) fail('Profile photo is larger than 2 MiB.', 413);
    if (declared === 0) fail('Profile photo bytes are required.');
  }
  return rawLength;
}
