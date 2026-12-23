import { FILE_PREVIEW_PREFIX } from '../../shared/config/routes';
import { getEditorLinkInvitation } from './editorLinkInvitation';

// URL <-> app-state mapping for boards and the settings modal.

export const settingsTabToPath = {
  account: '/account/settings',
  integrations: '/account/integrations',
  about: '/account/about',
  emails: '/account/notifications',
  appearance: '/account/interface',
  preferences: '/account/preferences',
  localization: '/account/localization',
  toolbar: '/account/toolbar',
  privacy: '/account/privacy',
  delete: '/account/settings/delete'
};

const settingsPathToTab = Object.fromEntries(Object.entries(settingsTabToPath).map(([tab, path]) => [path, tab]));

export const getSettingsTabFromPath = () => {
  if (window.location.pathname === settingsTabToPath.account
    && new URLSearchParams(window.location.search).get('tab') === 'integrations') return 'integrations';
  return settingsPathToTab[window.location.pathname] || null;
};

const FILE_ITEM_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;

export const isFilePreviewPath = () => window.location.pathname === FILE_PREVIEW_PREFIX
  || window.location.pathname.startsWith(`${FILE_PREVIEW_PREFIX}/`);

export const isQuickNotesPath = () => window.location.pathname === '/quick-notes';

export const getFileItemIdFromPath = () => {
  const prefix = `${FILE_PREVIEW_PREFIX}/`;
  const pathname = window.location.pathname;
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length).replace(/\/$/, '');
  if (!rest || rest.includes('/')) return null;
  const itemId = safeDecode(rest);
  return itemId && FILE_ITEM_ID_PATTERN.test(itemId) ? itemId : null;
};

export const getFilePreviewPath = (itemId: any) => {
  if (typeof itemId !== 'string' || !FILE_ITEM_ID_PATTERN.test(itemId)) return null;
  return `${FILE_PREVIEW_PREFIX}/${encodeURIComponent(itemId)}`;
};

const slugifyBoardTitle = (title: any) => {
  const slug = String(title || 'board')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'board';
};

export const getBoardPathForId = (boardId: any, title: any, homeBoardId: any) => (
  boardId === 'home'
    ? (homeBoardId ? `/${encodeURIComponent(homeBoardId)}/home` : '/')
    : `/${encodeURIComponent(boardId)}/${slugifyBoardTitle(title)}`
);

export const getSharedBoardPath = (boardId: any) => `/shared/${encodeURIComponent(boardId)}`;

// The `p` query parameter marks a root-path URL as an invitation link.
export const getInvitationFromPath = () => {
  const editorLinkInvitation = getEditorLinkInvitation();
  if (editorLinkInvitation) return editorLinkInvitation;
  const token = new URLSearchParams(window.location.search).get('p');
  if (!token) return null;
  const match = window.location.pathname.match(/^\/([^/]+)$/);
  if (!match || match[1] === 'account' || match[1] === 'shared') return null;
  const boardId = safeDecode(match[1]);
  return boardId ? { boardId, token } : null;
};

export const getSharedBoardIdFromPath = () => {
  const match = window.location.pathname.match(/^\/shared\/([^/]+)/);
  return match ? safeDecode(match[1]) : null;
};

const safeDecode = (value: any) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

export const getBoardIdFromPath = () => {
  // Reserve all /e routes for file preview links, including malformed paths.
  if (isFilePreviewPath()) return 'home';
  const sharedId = getSharedBoardIdFromPath();
  if (sharedId) return sharedId;
  const invitation = getInvitationFromPath();
  if (invitation) return invitation.boardId;
  // /{boardId}/{slug}: for /{homeBoardId}/home the server resolves the id
  // back to the account's root board.
  const boardSlugMatch = window.location.pathname.match(/^\/([^/]+)\/([^/]+)/);
  if (boardSlugMatch && boardSlugMatch[1] !== 'account') return safeDecode(boardSlugMatch[1]) || 'home';

  return 'home';
};

export const hasAuthDestinationInPath = () => {
  const query = new URLSearchParams(window.location.search);
  const accountPath = window.location.pathname.startsWith('/account/');
  return isFilePreviewPath()
    || isQuickNotesPath()
    || query.has('p')
    || query.has('invite')
    || Boolean(getSettingsTabFromPath())
    || (!accountPath && getBoardIdFromPath() !== 'home');
};
