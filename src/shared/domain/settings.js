export const DEFAULT_SETTINGS = Object.freeze({
  user: Object.freeze({
    avatarEmoji: '✨',
    avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    initials: 'MU'
  }),
  canvas: Object.freeze({
    snapToGrid: true,
    gridSize: 24,
    gridStyle: 'dots',
    boardBackgroundColor: null
  }),
  themeMode: 'system'
});

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const normalizeSettings = (value = {}) => {
  const source = isObject(value) ? value : {};
  const themeMode = ['light', 'dark', 'system'].includes(source.themeMode)
    ? source.themeMode
    : DEFAULT_SETTINGS.themeMode;
  return {
    ...source,
    user: { ...DEFAULT_SETTINGS.user, ...(isObject(source.user) ? source.user : {}) },
    canvas: { ...DEFAULT_SETTINGS.canvas, ...(isObject(source.canvas) ? source.canvas : {}) },
    themeMode
  };
};
