const STORAGE_KEY = 'milaboard-editor-link-invitation';
const MAX_AGE_MS = 60 * 60 * 1000;

const SHARE_TOKEN_PATTERN = /^(?:ed1_[A-Za-z0-9_-]{43}|[0-9A-Za-z_-]{11,64})$/;

const parseEditorLinkLocation = (pathname: any, token: any) => {
  if (typeof token !== 'string' || !SHARE_TOKEN_PATTERN.test(token)) return null;
  const match = pathname.match(/^\/([^/]+)$/);
  if (!match || ['account', 'shared', 'login', 'register'].includes(match[1])) return null;
  let boardId;
  try {
    boardId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!/^[0-9A-Za-z_-]{1,128}$/.test(boardId)) return null;
  return { boardId, token, pathname };
};

const readEditorLinkInvitation = () => {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('p');
  const fromLocation = parseEditorLinkLocation(window.location.pathname, token);
  if (fromLocation) {
    try {
      const stored = { ...fromLocation, capturedAt: Date.now() };
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      return stored;
    } catch { return { ...fromLocation, capturedAt: Date.now() }; }
  }
  if (token) {
    try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { return null; }
    return null;
  }
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || 'null');
    const invitation = parseEditorLinkLocation(stored?.pathname, stored?.token);
    if (invitation && invitation.pathname === window.location.pathname
        && Number.isFinite(stored.capturedAt) && Date.now() - stored.capturedAt >= 0
        && Date.now() - stored.capturedAt <= MAX_AGE_MS) return { ...invitation, capturedAt: stored.capturedAt };
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { return null; }
  return null;
};

let editorLinkInvitation = readEditorLinkInvitation();

if (editorLinkInvitation && typeof window !== 'undefined') {
  const url = new URL(window.location.href);
  url.searchParams.delete('p');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

export const getEditorLinkInvitation = () => {
  const age = Date.now() - (editorLinkInvitation?.capturedAt || 0);
  if (editorLinkInvitation?.pathname === window.location.pathname && age >= 0 && age <= MAX_AGE_MS) return editorLinkInvitation;
  clearEditorLinkInvitation();
  return null;
};

export const clearEditorLinkInvitation = () => {
  editorLinkInvitation = null;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch { return; }
};
