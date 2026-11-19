import { normalizeTableLocale } from './tableLocale';
import { normalizeTableCurrency } from './tableCurrency';

export const DEFAULT_TOOLBAR_VISIBLE_ITEMS = Object.freeze([
  'note', 'link', 'todo', 'arrow', 'board', 'column',
  'comment', 'table', 'upload', 'draw'
]);
export const TOOLBAR_ITEM_IDS = Object.freeze([
  ...DEFAULT_TOOLBAR_VISIBLE_ITEMS,
  'image', 'sketch', 'color', 'document', 'audio', 'map', 'video', 'heading'
]);

export const INTERFACE_SIZES = Object.freeze(['small', 'medium', 'large']);
export const DEFAULT_INTERFACE_SIZE = 'large';

export const LOCALIZATION_TIME_FORMATS = Object.freeze([
  '12 hour e.g. 10:10pm',
  '24 hour e.g. 22:10'
]);
export const is24HourTime = (value: any) => value === LOCALIZATION_TIME_FORMATS[1];
export const DEFAULT_LOCALIZATION = Object.freeze({
  language: 'English',
  numbersDates: '',
  currency: 'USD',
  time: LOCALIZATION_TIME_FORMATS[0]
});

export const normalizeLocalization = (value: Record<string, any> = {}) => {
  
  const source: Record<string, unknown> = value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  return {
    ...DEFAULT_LOCALIZATION,
    ...source,
    numbersDates: normalizeTableLocale(source.numbersDates),
    currency: normalizeTableCurrency(source.currency),
    time: typeof source.time === 'string' && LOCALIZATION_TIME_FORMATS.includes(source.time)
      ? source.time
      : DEFAULT_LOCALIZATION.time
  };
};

const INTERFACE_SCALE: Record<string, any> = Object.freeze({ small: 0.8, medium: 0.9, large: 1 });

export const normalizeInterfaceSize = (value: any) => (
  INTERFACE_SIZES.includes(value) ? value : DEFAULT_INTERFACE_SIZE
);

export const getInterfaceScale = (value: any) => INTERFACE_SCALE[normalizeInterfaceSize(value)];

export const nextInterfaceSize = (value: any, direction: any) => {
  const sizes = INTERFACE_SIZES;
  const index = sizes.indexOf(normalizeInterfaceSize(value));
  const step = direction < 0 ? -1 : direction > 0 ? 1 : 0;
  return sizes[Math.max(0, Math.min(sizes.length - 1, index + step))];
};

export const DEFAULT_SETTINGS = Object.freeze({
  user: Object.freeze({
    avatarEmoji: '✨',
    avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    initials: 'MU',
    toolbarVisibleItems: DEFAULT_TOOLBAR_VISIBLE_ITEMS,
    templateSuggestions: true,
    syncDuplicateNotes: true,
    dragEffects3d: true,
    preventOverlap: true,
    titleTodoLists: true,
    deleteCompletedTasks: true,
    doubleClickNotes: true,
    inkEffect: true,
    stylizedHeadings: true,
    interfaceSize: DEFAULT_INTERFACE_SIZE,
    preferredColorDisplay: 'HEX',
    localization: DEFAULT_LOCALIZATION
  }),
  canvas: Object.freeze({
    snapToGrid: true,
    gridSize: 10,
    gridStyle: 'dots',
    boardBackgroundColor: null
  }),
  presentation: Object.freeze({
    focusSelected: true,
    hideComments: false,
    preventEditing: false
  }),
  themeMode: 'system'
});

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const normalizeSettings = (value: Record<string, any> = {}) => {
  const source = isObject(value) ? value : {};
  const sourceCanvas = isObject(source.canvas) ? source.canvas : {};
  const sourcePresentation = isObject(source.presentation) ? source.presentation : {};
  const requestedGridSize = sourceCanvas.gridSize;
  const themeMode = ['light', 'dark', 'system'].includes(source.themeMode)
    ? source.themeMode
    : DEFAULT_SETTINGS.themeMode;
  const sourceUser = isObject(source.user) ? source.user : {};
  const requestedToolbarItems = sourceUser.toolbarVisibleItems;
  const toolbarVisibleItems = Array.isArray(requestedToolbarItems)
    ? [...new Set<any>(requestedToolbarItems.filter(id => TOOLBAR_ITEM_IDS.includes(id)))]
    : [...DEFAULT_TOOLBAR_VISIBLE_ITEMS];
  return {
    ...source,
    user: {
      ...DEFAULT_SETTINGS.user,
      ...sourceUser,
      toolbarVisibleItems,
      templateSuggestions: typeof sourceUser.templateSuggestions === 'boolean'
        ? sourceUser.templateSuggestions
        : DEFAULT_SETTINGS.user.templateSuggestions,
      syncDuplicateNotes: typeof sourceUser.syncDuplicateNotes === 'boolean'
        ? sourceUser.syncDuplicateNotes
        : DEFAULT_SETTINGS.user.syncDuplicateNotes,
      dragEffects3d: typeof sourceUser.dragEffects3d === 'boolean'
        ? sourceUser.dragEffects3d
        : DEFAULT_SETTINGS.user.dragEffects3d,
      preventOverlap: typeof sourceUser.preventOverlap === 'boolean'
        ? sourceUser.preventOverlap
        : DEFAULT_SETTINGS.user.preventOverlap,
      titleTodoLists: typeof sourceUser.titleTodoLists === 'boolean'
        ? sourceUser.titleTodoLists
        : DEFAULT_SETTINGS.user.titleTodoLists,
      deleteCompletedTasks: typeof sourceUser.deleteCompletedTasks === 'boolean'
        ? sourceUser.deleteCompletedTasks
        : DEFAULT_SETTINGS.user.deleteCompletedTasks,
      doubleClickNotes: typeof sourceUser.doubleClickNotes === 'boolean'
        ? sourceUser.doubleClickNotes
        : DEFAULT_SETTINGS.user.doubleClickNotes,
      inkEffect: typeof sourceUser.inkEffect === 'boolean'
        ? sourceUser.inkEffect
        : DEFAULT_SETTINGS.user.inkEffect,
      stylizedHeadings: typeof sourceUser.stylizedHeadings === 'boolean'
        ? sourceUser.stylizedHeadings
        : DEFAULT_SETTINGS.user.stylizedHeadings,
      interfaceSize: normalizeInterfaceSize(sourceUser.interfaceSize),
      preferredColorDisplay: ['HEX', 'RGB', 'HSL', 'Off'].includes(sourceUser.preferredColorDisplay)
        ? sourceUser.preferredColorDisplay
        : DEFAULT_SETTINGS.user.preferredColorDisplay,
      localization: normalizeLocalization(sourceUser.localization)
    },
    canvas: {
      ...DEFAULT_SETTINGS.canvas,
      ...sourceCanvas,
      snapToGrid: typeof sourceCanvas.snapToGrid === 'boolean' ? sourceCanvas.snapToGrid : DEFAULT_SETTINGS.canvas.snapToGrid,
      gridStyle: ['none', 'dots', 'lines'].includes(sourceCanvas.gridStyle)
        ? sourceCanvas.gridStyle
        : DEFAULT_SETTINGS.canvas.gridStyle,
      gridSize: Number.isFinite(requestedGridSize) && requestedGridSize >= 1 && requestedGridSize <= 1_000_000
        ? requestedGridSize
        : DEFAULT_SETTINGS.canvas.gridSize
    },
    presentation: {
      focusSelected: typeof sourcePresentation.focusSelected === 'boolean'
        ? sourcePresentation.focusSelected
        : DEFAULT_SETTINGS.presentation.focusSelected,
      hideComments: typeof sourcePresentation.hideComments === 'boolean'
        ? sourcePresentation.hideComments
        : DEFAULT_SETTINGS.presentation.hideComments,
      preventEditing: typeof sourcePresentation.preventEditing === 'boolean'
        ? sourcePresentation.preventEditing
        : DEFAULT_SETTINGS.presentation.preventEditing
    },
    themeMode
  };
};
