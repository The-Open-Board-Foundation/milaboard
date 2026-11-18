const HISTORY_KEY = 'milaboardNavigation';

const isRecord = (value: any) => value != null && typeof value === 'object' && !Array.isArray(value);
const readMarker = (state: any) => {
  const marker = isRecord(state) ? state[HISTORY_KEY] : null;
  return marker && typeof marker.sessionId === 'string' && Number.isSafeInteger(marker.index)
    ? marker
    : null;
};
const withMarker = (state: any, marker: any) => ({
  ...(isRecord(state) ? state : {}),
  [HISTORY_KEY]: marker
});
const createSessionId = () => globalThis.crypto?.randomUUID?.()
  || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

let sessionId: any;
export function initializeWorkspaceHistoryEntry() {
  const existing = readMarker(window.history.state);
  if (existing) {
    sessionId = existing.sessionId;
    return existing;
  }
  sessionId ||= createSessionId();
  const marker: any = { sessionId, index: 0 };
  window.history.replaceState(withMarker(window.history.state, marker), '', window.location.href);
  return marker;
}

export function getWorkspaceHistoryMarker(state = window.history.state) {
  return readMarker(state);
}

export function pushWorkspaceHistoryEntry(path: any, state: Record<string, any> = {}) {
  const current = readMarker(window.history.state);
  if (current) {
    sessionId = current.sessionId;
  } else {
    sessionId = createSessionId();
    window.history.replaceState(withMarker(window.history.state, { sessionId, index: 0 }), '', window.location.href);
  }
  const marker = { sessionId, index: (current?.index ?? 0) + 1 };
  const previousState = isRecord(window.history.state) ? { ...window.history.state } : {};
  delete previousState.milaboardNavigation;
  delete previousState.milaboardFilePreview;
  window.history.pushState(withMarker({ ...previousState, ...(isRecord(state) ? state : {}) }, marker), '', path);
  return marker;
}

export function replaceWorkspaceHistoryEntry(path: any, state = window.history.state) {
  const current = readMarker(window.history.state);
  if (current) {
    sessionId = current.sessionId;
  }
  sessionId ||= createSessionId();
  const marker: any = current || { sessionId, index: 0 };
  const previousState = isRecord(window.history.state) ? window.history.state : {};
  window.history.replaceState(withMarker({ ...previousState, ...(isRecord(state) ? state : {}) }, marker), '', path);
  return marker;
}

export function startWorkspaceHistorySession(path: any, state = window.history.state) {
  sessionId = createSessionId();
  const marker = { sessionId, index: 0 };
  window.history.replaceState(withMarker(state, marker), '', path);
  return marker;
}
