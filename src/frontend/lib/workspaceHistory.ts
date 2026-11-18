const HISTORY_KEY = 'milaboardNavigation';

const isRecord = (value) => value != null && typeof value === 'object' && !Array.isArray(value);
const readMarker = (state) => {
  const marker = isRecord(state) ? state[HISTORY_KEY] : null;
  return marker && typeof marker.sessionId === 'string' && Number.isSafeInteger(marker.index)
    ? marker
    : null;
};
const withMarker = (state, marker) => ({
  ...(isRecord(state) ? state : {}),
  [HISTORY_KEY]: marker
});
const createSessionId = () => globalThis.crypto?.randomUUID?.()
  || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

let sessionId;
export function initializeWorkspaceHistoryEntry() {
  const existing = readMarker(window.history.state);
  if (existing) {
    sessionId = existing.sessionId;
    return existing;
  }
  sessionId ||= createSessionId();
  const marker = { sessionId, index: 0 };
  window.history.replaceState(withMarker(window.history.state, marker), '', window.location.href);
  return marker;
}

export function getWorkspaceHistoryMarker(state = window.history.state) {
  return readMarker(state);
}

export function pushWorkspaceHistoryEntry(path, state = {}) {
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

export function replaceWorkspaceHistoryEntry(path, state = window.history.state) {
  const current = readMarker(window.history.state);
  if (current) {
    sessionId = current.sessionId;
  }
  sessionId ||= createSessionId();
  const marker = current || { sessionId, index: 0 };
  const previousState = isRecord(window.history.state) ? window.history.state : {};
  window.history.replaceState(withMarker({ ...previousState, ...(isRecord(state) ? state : {}) }, marker), '', path);
  return marker;
}

export function startWorkspaceHistorySession(path, state = window.history.state) {
  sessionId = createSessionId();
  const marker = { sessionId, index: 0 };
  window.history.replaceState(withMarker(state, marker), '', path);
  return marker;
}
