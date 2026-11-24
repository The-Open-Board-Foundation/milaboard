import { MAX_ITEM_DATA_BYTES } from './limits';

export const LIVE_DRAWING_MAX_BYTES = MAX_ITEM_DATA_BYTES;
export const LIVE_DRAWING_CHUNK_BYTES = 3072;
export const LIVE_DRAWING_CHUNK_BASE64_CHARS = 4096;
export const LIVE_DRAWING_MAX_CHUNKS = Math.ceil(LIVE_DRAWING_MAX_BYTES / LIVE_DRAWING_CHUNK_BYTES);
export const LIVE_DRAWING_PATH_FRAME_MAX_BYTES = 6000;
export const LIVE_DRAWING_TTL_MS = 5000;
export const LIVE_DRAWING_SWEEP_MS = 1000;
export const LIVE_DRAWING_MAX_ACTIVE = 128;
export const LIVE_DRAWING_MESSAGE_INTERVAL_MS = 20;

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = (value: unknown) => typeof value === 'string' && ID_PATTERN.test(value);
const boundedNumber = (value: unknown, minimum: number, maximum: number) => typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export function validateLiveDrawingPath(path: unknown) {
  if (!object(path) || Object.keys(path).some(key => ![
    'id', 'points', 'color', 'size', 'thinning', 'smoothing', 'streamline', 'hasPressure'
  ].includes(key)) || (Object.hasOwn(path, 'id') && !validId(path.id))
      || !Array.isArray(path.points) || path.points.length === 0) return 'Drawing path is invalid.';
  if (Object.hasOwn(path, 'color') && typeof path.color !== 'string') {
    return 'Drawing path color is invalid.';
  }
  if (Object.hasOwn(path, 'size') && (!boundedNumber(path.size, Number.MIN_VALUE, Number.MAX_VALUE))) return 'Drawing path size is invalid.';
  for (const field of ['thinning', 'smoothing', 'streamline']) {
    if (Object.hasOwn(path, field) && !boundedNumber(path[field], 0, 1)) return `Drawing path ${field} is invalid.`;
  }
  if (Object.hasOwn(path, 'hasPressure') && typeof path.hasPressure !== 'boolean') return 'Drawing path pressure is invalid.';
  if (!path.points.every((point: unknown) => object(point) && Object.keys(point).every(key => ['x', 'y', 'pressure'].includes(key))
      && boundedNumber(point.x, -1e7, 1e7)
      && boundedNumber(point.y, -1e7, 1e7)
      && (!Object.hasOwn(point, 'pressure') || boundedNumber(point.pressure, 0, 1)))) {
    return 'Drawing path points are invalid.';
  }
  return byteLength(path) <= LIVE_DRAWING_MAX_BYTES ? null : 'Drawing path is too large.';
}

export function validateLiveDrawingSnapshot(snapshot: unknown) {
  if (!object(snapshot) || Object.keys(snapshot).some(key => !['paths', 'editedDrawingId'].includes(key))
      || !Array.isArray(snapshot.paths)
      || !(snapshot.editedDrawingId === null || validId(snapshot.editedDrawingId))) return 'Drawing snapshot is invalid.';
  const ids = new Set<unknown>();
  for (const path of snapshot.paths) {
    const error = validateLiveDrawingPath(path);
    if (error) return error;
    if (path.id) {
      if (ids.has(path.id)) return 'Drawing snapshot contains duplicate path IDs.';
      ids.add(path.id);
    }
  }
  return byteLength(snapshot) <= LIVE_DRAWING_MAX_BYTES ? null : 'Drawing snapshot is too large.';
}

export function validateLiveDrawingSnapshotStart(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => ![
    'sessionId', 'snapshotId', 'targetItemId', 'targetContainerId', 'baseRevision', 'byteLength', 'chunkCount', 'sequence'
  ].includes(key)) || !validId(payload.sessionId) || !validId(payload.snapshotId)
      || !(payload.targetItemId === null || validId(payload.targetItemId))
      || !(payload.targetContainerId === null || validId(payload.targetContainerId))
      || (payload.targetItemId === null && payload.targetContainerId !== null)
      || typeof payload.baseRevision !== 'number' || !Number.isSafeInteger(payload.baseRevision) || payload.baseRevision < 0
      || typeof payload.byteLength !== 'number' || !Number.isSafeInteger(payload.byteLength) || payload.byteLength < 2 || payload.byteLength > LIVE_DRAWING_MAX_BYTES
      || typeof payload.chunkCount !== 'number' || !Number.isSafeInteger(payload.chunkCount) || payload.chunkCount < 1 || payload.chunkCount > LIVE_DRAWING_MAX_CHUNKS
      || payload.chunkCount !== Math.ceil(payload.byteLength / LIVE_DRAWING_CHUNK_BYTES)
      || typeof payload.sequence !== 'number' || !Number.isSafeInteger(payload.sequence) || payload.sequence < 0) return 'Drawing snapshot start is invalid.';
  return null;
}

export function validateLiveDrawingSnapshotChunk(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => !['sessionId', 'snapshotId', 'index', 'data'].includes(key))
      || !validId(payload.sessionId) || !validId(payload.snapshotId)
      || typeof payload.index !== 'number' || !Number.isSafeInteger(payload.index) || payload.index < 0
      || typeof payload.data !== 'string' || payload.data.length < 4
      || payload.data.length > LIVE_DRAWING_CHUNK_BASE64_CHARS
      || payload.data.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload.data)) {
    return 'Drawing snapshot chunk is invalid.';
  }
  return null;
}

export function validateLiveDrawingSnapshotCommit(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => !['sessionId', 'snapshotId'].includes(key))
      || !validId(payload.sessionId) || !validId(payload.snapshotId)) return 'Drawing snapshot commit is invalid.';
  return null;
}

export function validateLiveDrawingPathSet(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => !['sessionId', 'sequence', 'path'].includes(key))
      || !validId(payload.sessionId) || typeof payload.sequence !== 'number' || !Number.isSafeInteger(payload.sequence) || payload.sequence < 1) {
    return 'Drawing path update is invalid.';
  }
  return validateLiveDrawingPath(payload.path) || ((!object(payload.path) || !validId(payload.path.id)) ? 'Drawing path ID is invalid.'
    : byteLength(payload) <= LIVE_DRAWING_PATH_FRAME_MAX_BYTES
      ? null : 'Drawing path update is too large; send a snapshot instead.');
}

export function validateLiveDrawingPathRemove(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => !['sessionId', 'sequence', 'pathId'].includes(key))
      || !validId(payload.sessionId) || typeof payload.sequence !== 'number' || !Number.isSafeInteger(payload.sequence) || payload.sequence < 1
      || !validId(payload.pathId)) return 'Drawing path removal is invalid.';
  return null;
}

export function validateLiveDrawingSession(payload: unknown) {
  if (!object(payload) || Object.keys(payload).some(key => !['sessionId'].includes(key))
      || !validId(payload.sessionId)) return 'Drawing session is invalid.';
  return null;
}
