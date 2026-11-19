import { TRASH_DRAG_TYPE } from '../../../shared/domain/clipboardTypes';
export { TRASH_DRAG_TYPE };

const gestures = new Map<any, any>();
const sessions = new Set<any>();

const makeToken = () => globalThis.crypto?.randomUUID?.() || null;

export function createTrashDragSession() {
  const token = makeToken();
  if (token) sessions.add(token);
  return token;
}

export function rotateTrashDragSession(token: any) {
  closeTrashDragSession(token);
  return createTrashDragSession();
}

export function closeTrashDragSession(token: any) {
  if (typeof token !== 'string') return;
  sessions.delete(token);
  for (const [gestureToken, gesture] of gestures) {
    if (gesture.sessionToken === token) gestures.delete(gestureToken);
  }
}

export function isTrashDragSessionActive(token: any) {
  return typeof token === 'string' && sessions.has(token);
}

export function createTrashDragGesture({ entryId, scopeKey, sessionToken, targetBoardKey, targetStableBoardId, targetNamespace, actorIdentity, grabOffsetX, grabOffsetY }: any) {
  const token = makeToken();
  if (!token || !isTrashDragSessionActive(sessionToken)) return null;
  gestures.set(token, {
    entryId, scopeKey, sessionToken, targetBoardKey, targetStableBoardId, targetNamespace, actorIdentity,
    grabOffsetX, grabOffsetY
  });
  return token;
}

export function takeTrashDragGesture(token: any) {
  if (typeof token !== 'string') return null;
  const gesture = gestures.get(token) || null;
  gestures.delete(token);
  return gesture;
}

export function clearTrashDragGesture(token: any) {
  if (typeof token === 'string') gestures.delete(token);
}
