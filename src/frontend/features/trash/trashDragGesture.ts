export const TRASH_DRAG_TYPE = 'application/x-milaboard-trash';

const gestures = new Map();
const sessions = new Set();

const makeToken = () => globalThis.crypto?.randomUUID?.() || null;

export function createTrashDragSession() {
  const token = makeToken();
  if (token) sessions.add(token);
  return token;
}

export function rotateTrashDragSession(token) {
  closeTrashDragSession(token);
  return createTrashDragSession();
}

export function closeTrashDragSession(token) {
  if (typeof token !== 'string') return;
  sessions.delete(token);
  for (const [gestureToken, gesture] of gestures) {
    if (gesture.sessionToken === token) gestures.delete(gestureToken);
  }
}

export function isTrashDragSessionActive(token) {
  return typeof token === 'string' && sessions.has(token);
}

export function createTrashDragGesture({ entryId, scopeKey, sessionToken, targetBoardKey, targetStableBoardId, targetNamespace, actorIdentity, grabOffsetX, grabOffsetY }) {
  const token = makeToken();
  if (!token || !isTrashDragSessionActive(sessionToken)) return null;
  gestures.set(token, {
    entryId, scopeKey, sessionToken, targetBoardKey, targetStableBoardId, targetNamespace, actorIdentity,
    grabOffsetX, grabOffsetY
  });
  return token;
}

export function takeTrashDragGesture(token) {
  if (typeof token !== 'string') return null;
  const gesture = gestures.get(token) || null;
  gestures.delete(token);
  return gesture;
}

export function clearTrashDragGesture(token) {
  if (typeof token === 'string') gestures.delete(token);
}
