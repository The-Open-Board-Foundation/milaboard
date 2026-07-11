// URL <-> app-state mapping for boards and the settings modal.

export const settingsTabToPath = {
  account: '/account/settings',
  emails: '/account/notifications',
  appearance: '/account/interface',
  preferences: '/account/preferences',
  localization: '/account/localization',
  toolbar: '/account/toolbar',
  privacy: '/account/privacy',
  delete: '/account/settings/delete'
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
    ? (homeBoardId ? `/${encodeURIComponent(homeBoardId)}/home` : '/')
    : `/${encodeURIComponent(boardId)}/${slugifyBoardTitle(title)}`
);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

export const getBoardIdFromPath = () => {
  // /{boardId}/{slug}: for /{homeBoardId}/home the server resolves the id
  // back to the account's root board.
  const boardSlugMatch = window.location.pathname.match(/^\/([^/]+)\/([^/]+)/);
  if (boardSlugMatch && boardSlugMatch[1] !== 'account') return safeDecode(boardSlugMatch[1]) || 'home';

  return 'home';
};
