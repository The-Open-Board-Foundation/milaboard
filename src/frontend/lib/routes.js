// URL <-> app-state mapping for boards and the settings modal.

// Old shared workspace prefix — only kept so legacy bookmarks still resolve.
// Home URLs now use the account's own home board id: /{homeBoardId}/home
export const LEGACY_WORKSPACE_PREFIX = '/1OUO5O1C3485ek';

export const settingsTabToPath = {
  account: '/account/settings',
  emails: '/account/notifications',
  appearance: '/account/interface',
  preferences: '/account/preferences',
  localization: '/account/localization',
  toolbar: '/account/toolbar',
  privacy: '/account/privacy'
};

const settingsPathToTab = {
  ...Object.fromEntries(Object.entries(settingsTabToPath).map(([tab, path]) => [path, tab])),
  '/account/appearance': 'appearance'
};

export const getSettingsTabFromPath = () => settingsPathToTab[window.location.pathname] || null;

const slugifyBoardTitle = (title) => {
  const slug = String(title || 'board')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'board';
};

export const getBoardPathForId = (boardId, title, homeBoardId) => (
  boardId === 'home'
    ? (homeBoardId ? `/${encodeURIComponent(homeBoardId)}/home` : `${LEGACY_WORKSPACE_PREFIX}/home`)
    : `/${encodeURIComponent(boardId)}/${slugifyBoardTitle(title)}`
);

const LEGACY_WORKSPACE_BOARD_PATTERN = new RegExp(`^${LEGACY_WORKSPACE_PREFIX}/boards/([^/]+)`);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

export const getBoardIdFromPath = () => {
  const workspaceBoardMatch = window.location.pathname.match(LEGACY_WORKSPACE_BOARD_PATTERN);
  if (workspaceBoardMatch) return safeDecode(workspaceBoardMatch[1]) || 'home';
  if (window.location.pathname === `${LEGACY_WORKSPACE_PREFIX}/home`) return 'home';

  const legacyBoardMatch = window.location.pathname.match(/^\/boards\/([^/]+)/);
  if (legacyBoardMatch) return safeDecode(legacyBoardMatch[1]) || 'home';

  // /{boardId}/{slug}: for /{homeBoardId}/home the server resolves the id
  // back to the account's root board.
  const boardSlugMatch = window.location.pathname.match(/^\/([^/]+)\/([^/]+)/);
  if (boardSlugMatch && boardSlugMatch[1] !== 'account') return safeDecode(boardSlugMatch[1]) || 'home';

  return 'home';
};
