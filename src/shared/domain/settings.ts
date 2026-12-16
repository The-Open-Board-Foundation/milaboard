import { normalizeTableLocale } from './tableLocale';
import { normalizeTableCurrency } from './tableCurrency';

import { RETIRED_TOOLBAR_ITEM_IDS, TOOLBAR_PLACEMENTS } from './toolbar';

export const DEFAULT_TOOLBAR_VISIBLE_ITEMS = Object.freeze(
  TOOLBAR_PLACEMENTS.filter(item => ('defaultVisible' in item ? item.defaultVisible : undefined) ?? item.section !== 'more').map(item => item.id)
);
export const TOOLBAR_ITEM_IDS: readonly string[] = Object.freeze([
  ...TOOLBAR_PLACEMENTS.map(item => item.id),
  ...RETIRED_TOOLBAR_ITEM_IDS
]);

export const INTERFACE_SIZES = Object.freeze(['small', 'medium', 'large']);
export const DEFAULT_INTERFACE_SIZE = 'large';

export const LOCALIZATION_TIME_FORMATS = Object.freeze([
  '12 hour e.g. 10:10pm',
  '24 hour e.g. 22:10'
]);
export const is24HourTime = (value: unknown) => value === LOCALIZATION_TIME_FORMATS[1];
export const DEFAULT_LOCALIZATION = Object.freeze({
  language: 'English',
  numbersDates: '',
  currency: 'USD',
  time: LOCALIZATION_TIME_FORMATS[0]
});

export const normalizeLocalization = (value: unknown = {}) => {
  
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

const INTERFACE_SCALE: Record<string, number> = Object.freeze({ small: 0.8, medium: 0.9, large: 1 });

export const normalizeInterfaceSize = (value: unknown) => (
  typeof value === 'string' && INTERFACE_SIZES.includes(value) ? value : DEFAULT_INTERFACE_SIZE
);

export const getInterfaceScale = (value: unknown) => INTERFACE_SCALE[normalizeInterfaceSize(value)];

export const nextInterfaceSize = (value: unknown, direction: number) => {
  const sizes = INTERFACE_SIZES;
  const index = sizes.indexOf(normalizeInterfaceSize(value));
  const step = direction < 0 ? -1 : direction > 0 ? 1 : 0;
  return sizes[Math.max(0, Math.min(sizes.length - 1, index + step))];
};

export const DEFAULT_DESKTOP_NOTIFICATIONS = Object.freeze({
  mentionDesktop: false,
  reminderDesktop: false,
  assignmentDesktop: false,
  boardChangeDesktop: false
});

export type DesktopNotificationPreference = keyof typeof DEFAULT_DESKTOP_NOTIFICATIONS;
export type DesktopNotificationSettings = Record<DesktopNotificationPreference, boolean>;

export const DEFAULT_SETTINGS = Object.freeze({
  user: Object.freeze({
    avatarEmoji: '✨',
    avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    initials: 'MU',
    toolbarVisibleItems: DEFAULT_TOOLBAR_VISIBLE_ITEMS,
    templateSuggestions: true,
    syncDuplicateNotes: true,
    convertLongNotes: true,
    undoRedoArrows: true,
    dragEffects3d: true,
    preventOverlap: true,
    titleTodoLists: true,
    deleteCompletedTasks: true,
    doubleClickNotes: true,
    inkEffect: true,
    stylizedHeadings: true,
    interfaceSize: DEFAULT_INTERFACE_SIZE,
    preferredColorDisplay: 'HEX',
    notifications: DEFAULT_DESKTOP_NOTIFICATIONS,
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

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

const booleanSetting = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
const stringSetting = (value: unknown, options: string[], fallback: string) => (
  typeof value === 'string' && options.includes(value) ? value : fallback
);

export function normalizeDesktopNotificationSettings(value: unknown): DesktopNotificationSettings {
  const source = isObject(value) ? value : {};
  return {
    ...source,
    mentionDesktop: source.mentionDesktop === true,
    reminderDesktop: source.reminderDesktop === true,
    assignmentDesktop: source.assignmentDesktop === true,
    boardChangeDesktop: source.boardChangeDesktop === true
  };
}

export const normalizeSettings = (value: unknown = {}) => {
  const source = isObject(value) ? value : {};
  const sourceCanvas = isObject(source.canvas) ? source.canvas : {};
  const sourcePresentation = isObject(source.presentation) ? source.presentation : {};
  const requestedGridSize = sourceCanvas.gridSize;
  const themeMode = stringSetting(source.themeMode, ['light', 'dark', 'system'], DEFAULT_SETTINGS.themeMode);
  const sourceUser = isObject(source.user) ? source.user : {};
  const requestedToolbarItems = sourceUser.toolbarVisibleItems;
  const toolbarVisibleItems = Array.isArray(requestedToolbarItems)
    ? [...new Set<string>(requestedToolbarItems.filter((id): id is string => typeof id === 'string' && TOOLBAR_ITEM_IDS.includes(id)))]
    : [...DEFAULT_TOOLBAR_VISIBLE_ITEMS];
  return {
    ...source,
    user: {
      ...DEFAULT_SETTINGS.user,
      ...sourceUser as Record<string, unknown> & { gridSize?: number; name?: string; email?: string },
      toolbarVisibleItems,
      templateSuggestions: booleanSetting(sourceUser.templateSuggestions, DEFAULT_SETTINGS.user.templateSuggestions),
      syncDuplicateNotes: booleanSetting(sourceUser.syncDuplicateNotes, DEFAULT_SETTINGS.user.syncDuplicateNotes),
      convertLongNotes: booleanSetting(sourceUser.convertLongNotes, DEFAULT_SETTINGS.user.convertLongNotes),
      undoRedoArrows: booleanSetting(sourceUser.undoRedoArrows, DEFAULT_SETTINGS.user.undoRedoArrows),
      dragEffects3d: booleanSetting(sourceUser.dragEffects3d, DEFAULT_SETTINGS.user.dragEffects3d),
      preventOverlap: booleanSetting(sourceUser.preventOverlap, DEFAULT_SETTINGS.user.preventOverlap),
      titleTodoLists: booleanSetting(sourceUser.titleTodoLists, DEFAULT_SETTINGS.user.titleTodoLists),
      deleteCompletedTasks: booleanSetting(sourceUser.deleteCompletedTasks, DEFAULT_SETTINGS.user.deleteCompletedTasks),
      doubleClickNotes: booleanSetting(sourceUser.doubleClickNotes, DEFAULT_SETTINGS.user.doubleClickNotes),
      inkEffect: booleanSetting(sourceUser.inkEffect, DEFAULT_SETTINGS.user.inkEffect),
      stylizedHeadings: booleanSetting(sourceUser.stylizedHeadings, DEFAULT_SETTINGS.user.stylizedHeadings),
      interfaceSize: normalizeInterfaceSize(sourceUser.interfaceSize),
      preferredColorDisplay: stringSetting(sourceUser.preferredColorDisplay, ['HEX', 'RGB', 'HSL', 'Off'], DEFAULT_SETTINGS.user.preferredColorDisplay),
      notifications: normalizeDesktopNotificationSettings(sourceUser.notifications),
      localization: normalizeLocalization(sourceUser.localization)
    },
    canvas: {
      ...DEFAULT_SETTINGS.canvas,
      ...sourceCanvas,
      snapToGrid: booleanSetting(sourceCanvas.snapToGrid, DEFAULT_SETTINGS.canvas.snapToGrid),
      gridStyle: stringSetting(sourceCanvas.gridStyle, ['none', 'dots', 'lines'], DEFAULT_SETTINGS.canvas.gridStyle),
      gridSize: typeof requestedGridSize === 'number' && Number.isFinite(requestedGridSize) && requestedGridSize >= 1 && requestedGridSize <= 1_000_000
        ? requestedGridSize
        : DEFAULT_SETTINGS.canvas.gridSize
    },
    presentation: {
      focusSelected: booleanSetting(sourcePresentation.focusSelected, DEFAULT_SETTINGS.presentation.focusSelected),
      hideComments: booleanSetting(sourcePresentation.hideComments, DEFAULT_SETTINGS.presentation.hideComments),
      preventEditing: booleanSetting(sourcePresentation.preventEditing, DEFAULT_SETTINGS.presentation.preventEditing)
    },
    themeMode
  };
};
