import { createLogger, formatError } from '../utils/logger';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, link, lstat, mkdir, open, readdir, realpath, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { config } from '../config';
import { UPLOAD_IDLE_TIMEOUT_MS, UPLOAD_TOTAL_TIMEOUT_MS } from './file-config';

const logger = createLogger('attachments');

const TEMP_PREFIX = '.upload-';
const TEMP_SUFFIX = '.tmp';
let storageRootPromise: any;

export const ownerStorageKey = (ownerId: any) => createHash('sha256').update(String(ownerId)).digest('hex');

const isWithin = (parent: any, child: any) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path));
};

export const getStorageRoot: any = async () => {
  if (!storageRootPromise) {
    storageRootPromise = (async () => {
      const configured = config.fileStoragePath || join(dirname(resolve(config.databasePath)), 'files');
      const requested = resolve(configured);
      const publicRoot = await realpath(config.publicRoot).catch(() => resolve(config.publicRoot));
      let existing = requested;
      let existingRealPath;
      while (!existingRealPath) {
        try { existingRealPath = await realpath(existing); }
        catch {
          const parent = dirname(existing);
          if (parent === existing) throw new Error('FILE_STORAGE_PATH has no existing parent directory.');
          existing = parent;
        }
      }
      const candidate = resolve(existingRealPath, relative(existing, requested));
      if (isWithin(publicRoot, candidate)) throw new Error('MILABOARD_FILE_STORAGE_PATH must be outside the public files directory.');
      await mkdir(requested, { recursive: true, mode: 0o700 });
      const actual = await realpath(requested);
      if (isWithin(publicRoot, actual)) throw new Error('MILABOARD_FILE_STORAGE_PATH must be outside the public files directory.');
      await chmod(actual, 0o700).catch(() => {});
      return actual;
    })().catch((error) => { storageRootPromise = undefined; throw error; });
  }
  return storageRootPromise;
};

const ownerDirectory = async (ownerId: any) => join(await getStorageRoot(), ownerStorageKey(ownerId));
const safeBlobName = (name: any) => /^[0-9a-f-]{36}$/.test(name);

export const createUploadTemp = async (ownerId: any, reservationId: any) => {
  const directory = await ownerDirectory(ownerId);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink() || await realpath(directory) !== directory) {
    throw new Error('Attachment storage directory is unsafe.');
  }
  await chmod(directory, 0o700).catch(() => {});
  const path = join(directory, `${TEMP_PREFIX}${reservationId}${TEMP_SUFFIX}`);
  const handle = await open(path, 'wx', 0o600);
  return { path, handle };
};

export const writeUploadStream = async ({ ownerId, request, maxBytes, expectedBytes, reservationId }: any) => {
  if (!request.body) throw Object.assign(new Error('Upload body is required.'), { status: 400 });
  const { path, handle } = await createUploadTemp(ownerId, reservationId);
  const hash = createHash('sha256');
  let reader;
  let size = 0;
  const deadline = Date.now() + UPLOAD_TOTAL_TIMEOUT_MS;
  let totalTimer;
  const totalTimeout = new Promise((resolve, reject) => {
    totalTimer = setTimeout(() => reject(Object.assign(new Error('Upload timed out.'), { status: 408 })), UPLOAD_TOTAL_TIMEOUT_MS);
  });
  try {
    reader = request.body.getReader();
    while (true) {
      let idleTimer;
      const idleTimeout = new Promise((resolve, reject) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) reject(Object.assign(new Error('Upload timed out.'), { status: 408 }));
        else idleTimer = setTimeout(() => reject(Object.assign(new Error('Upload stream stalled.'), { status: 408 })), Math.min(UPLOAD_IDLE_TIMEOUT_MS, remaining));
      });
      let result;
      try { result = await Promise.race([reader.read(), idleTimeout, totalTimeout]); }
      finally { clearTimeout(idleTimer); }
      const { done, value } = result;
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes || (expectedBytes !== null && size > expectedBytes)) {
        await reader.cancel();
        throw Object.assign(new Error('File is larger than the allowed upload size.'), { status: 413 });
      }
      hash.update(value);
      await handle.writeFile(value);
    }
    if (size === 0 || (expectedBytes !== null && size !== expectedBytes)) {
      throw Object.assign(new Error(size === 0 ? 'Empty files are not allowed.' : 'Upload size did not match Content-Length.'), { status: 400 });
    }
    await handle.sync();
    return { path, size, sha256: hash.digest('hex') };
  } catch (error: any) {
    if (reader) void reader.cancel().catch(() => {});
    await rm(path, { force: true }).catch(() => {});
    throw error;
  } finally {
    clearTimeout(totalTimer);
    await handle.close().catch(() => {});
  }
};

export const publishUpload = async (ownerId: any, tempPath: any, blobKey: any) => {
  if (!safeBlobName(blobKey)) throw new Error('Invalid attachment storage key.');
  const directory = await ownerDirectory(ownerId);
  const target = join(directory, blobKey);
  const info = await stat(tempPath);
  if (!info.isFile()) throw new Error('Upload is not a regular file.');
  // Hard-link creation is atomic and fails if the opaque key already exists.
  await link(tempPath, target);
  await rm(tempPath, { force: true });
  const directoryHandle = await open(directory, 'r');
  try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
  return target;
};

export const discardTempUpload = async (path: any) => {
  if (typeof path === 'string') await rm(path, { force: true }).catch(() => {});
};

export const readBlob = async (ownerId: any, blobKey: any) => {
  if (!safeBlobName(blobKey)) return null;
  const root = await getStorageRoot();
  const path = join(root, ownerStorageKey(ownerId), blobKey);
  try {
    const resolved = await realpath(path);
    if (!isWithin(root, resolved) || !(await stat(resolved)).isFile()) return null;
    return Bun.file(resolved);
  } catch { return null; }
};

export const removeBlob = async (ownerId: any, blobKey: any) => {
  if (!safeBlobName(blobKey)) return;
  const directory = await ownerDirectory(ownerId);
  await rm(join(directory, blobKey), { force: true });
};

export const removeOwnerDirectory = async (ownerId: any) => {
  await rm(await ownerDirectory(ownerId), { recursive: true, force: true });
};

export const cleanupStaleFileRecords = async (db: any) => {
  const stale = db.transaction(() => {
    const expiredUploads = db.query('SELECT id, owner_user_id FROM attachment_uploads WHERE expires_at <= ?').all(Date.now());
    for (const row of expiredUploads) {
      db.query('INSERT INTO attachment_cleanup_queue(cleanup_id, owner_key, blob_key, queued_at) VALUES (?, ?, ?, ?)')
        .run(randomUUID(), ownerStorageKey(row.owner_user_id), `${TEMP_PREFIX}${row.id}${TEMP_SUFFIX}`, Date.now());
    }
    db.query('DELETE FROM attachment_uploads WHERE expires_at <= ?').run(Date.now());
    const expiredAttachments = db.query(`SELECT id, owner_user_id, blob_key FROM attachments
      WHERE claimed_at IS NULL AND created_at <= datetime('now', '-7 days')
        AND NOT EXISTS (SELECT 1 FROM attachment_refs r WHERE r.attachment_id = attachments.id)
      LIMIT 500`).all();
    for (const row of expiredAttachments) {
      db.query('INSERT INTO attachment_cleanup_queue(cleanup_id, owner_key, blob_key, queued_at) VALUES (?, ?, ?, ?)')
        .run(randomUUID(), ownerStorageKey(row.owner_user_id), row.blob_key, Date.now());
      db.query(`DELETE FROM attachments WHERE id = ? AND claimed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM attachment_refs r WHERE r.attachment_id = attachments.id)`).run(row.id);
    }
    return { expiredUploads, expiredAttachments };
  }).immediate();
  const root = await getStorageRoot();
  for (const row of stale.expiredUploads) {
    await rm(join(root, ownerStorageKey(row.owner_user_id), `${TEMP_PREFIX}${row.id}${TEMP_SUFFIX}`), { force: true }).catch(() => {});
  }
  for (const row of stale.expiredAttachments) await removeBlob(row.owner_user_id, row.blob_key).catch(() => {});
};

export const processAttachmentCleanupQueue = async (db: any) => {
  const root = await getStorageRoot();
  const queueRows = db.query('SELECT cleanup_id, owner_key, blob_key FROM attachment_cleanup_queue').all();
  for (const row of queueRows) {
    if (!/^[0-9a-f]{64}$/.test(row.owner_key)) continue;
    if (row.blob_key === null) await rm(join(root, row.owner_key), { recursive: true, force: true });
    else if (/^[0-9a-f-]{36}$/.test(row.blob_key)) await rm(join(root, row.owner_key, row.blob_key), { force: true });
    else if (/^\.upload-[0-9a-f-]{36}\.tmp$/.test(row.blob_key)) await rm(join(root, row.owner_key, row.blob_key), { force: true });
    else continue;
    db.query('DELETE FROM attachment_cleanup_queue WHERE cleanup_id = ?').run(row.cleanup_id);
  }
};

export const initializeFileStorage = async (db: any) => {
  const root = await getStorageRoot();
  // The service runs one backend process per database. No upload stream can
  // survive a process restart, so remove old reservations and their temp files.
  const abandoned = db.transaction(() => {
    const uploads = db.query('SELECT id, owner_user_id FROM attachment_uploads').all();
    db.query('DELETE FROM attachment_uploads').run();
    return uploads;
  }).immediate();
  for (const row of abandoned) {
    await rm(join(root, ownerStorageKey(row.owner_user_id), `${TEMP_PREFIX}${row.id}${TEMP_SUFFIX}`), { force: true }).catch(() => {});
  }
  await cleanupStaleFileRecords(db);
  await processAttachmentCleanupQueue(db);

  // Remove orphaned files and owner directories for accounts that no longer exist.
  const knownBlobs = new Set<any>(db.query('SELECT owner_user_id, blob_key FROM attachments').all()
    .map((row: any) => `${ownerStorageKey(row.owner_user_id)}:${row.blob_key}`));
  const users = new Set<any>(db.query('SELECT id FROM users').all().map((row: any) => ownerStorageKey(row.id)));
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[0-9a-f]{64}$/.test(entry.name)) continue;
    const directory = join(root, entry.name);
    if (!users.has(entry.name)) { await rm(directory, { recursive: true, force: true }); continue; }
    for (const file of await readdir(directory)) {
      const isTempUpload = file.startsWith(TEMP_PREFIX) && file.endsWith(TEMP_SUFFIX);
      if (isTempUpload) await rm(join(directory, file), { force: true });
      else if (/^[0-9a-f-]{36}$/.test(file) && !knownBlobs.has(`${entry.name}:${file}`)) await rm(join(directory, file), { force: true });
    }
  }
};

export const startAttachmentCleanup = (db: any, intervalMs = 60 * 60 * 1000) => {
  const timer = setInterval(() => {
    void cleanupStaleFileRecords(db).then(() => processAttachmentCleanupQueue(db)).catch(error => {
      logger.warn('Attachment cleanup job failed', formatError(error, 'Could not clean stale attachment files'));
    });
  }, intervalMs);
  timer.unref?.();
  return timer;
};

