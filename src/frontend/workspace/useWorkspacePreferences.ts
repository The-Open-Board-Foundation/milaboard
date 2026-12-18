import { useCallback } from 'react';
import { useTheme } from '../hooks/useTheme';
import { useServerSettings } from '../hooks/useServerSettings';
import { useHeadingAppearance } from '../hooks/useHeadingAppearance';
import { useInterfaceSize } from '../hooks/useInterfaceSize';
import { is24HourTime, nextInterfaceSize } from '../../shared/domain/settings';
import { resolveTableLocale } from '../../shared/domain/tableLocale';
import { normalizeTableCurrency } from '../../shared/domain/tableCurrency';

interface WorkspacePreferencesOptions {
  authState: any;
  handleUnauthorized: () => any;
}

export function useWorkspacePreferences({
  authState, handleUnauthorized
}: WorkspacePreferencesOptions) {
  const { settings, saveSettings, saveStatus: settingsSaveStatus, saveError: settingsSaveError, retrySave: retrySettingsSave, flushSettings, hasPendingSettings } = useServerSettings(authState, handleUnauthorized);
  const userSettings = settings.user;
  const use24HourTime = is24HourTime(userSettings.localization.time);
  const tableLocale = resolveTableLocale(userSettings.localization.numbersDates);
  const currencyDefault = normalizeTableCurrency(userSettings.localization.currency);
  const canvasSettings = settings.canvas;
  const gridSize = canvasSettings.gridSize;
  const presentationSettings = settings.presentation;
  const themeMode = settings.themeMode;
  const saveUserSettings = useCallback((user: any) => saveSettings((current: any) => ({
    ...current,
    user: typeof user === 'function' ? user(current.user) : user
  })), [saveSettings]);
  const setPreferredColorDisplay = useCallback((preferredColorDisplay: any) => saveUserSettings((current: any) => ({
    ...current,
    preferredColorDisplay
  })), [saveUserSettings]);
  const saveCanvasSettings = useCallback((canvas: any) => saveSettings((current: any) => ({
    ...current,
    canvas: typeof canvas === 'function' ? canvas(current.canvas) : canvas
  })), [saveSettings]);
  const setThemeMode = useCallback((nextThemeMode: any) => saveSettings((current: any) => ({
    ...current,
    themeMode: typeof nextThemeMode === 'function' ? nextThemeMode(current.themeMode) : nextThemeMode
  })), [saveSettings]);
  const { theme } = useTheme(themeMode, { persist: true });
  useHeadingAppearance(userSettings.stylizedHeadings);
  const interfaceScale = useInterfaceSize(userSettings.interfaceSize);
  const toggleTheme = useCallback(() => setThemeMode(theme === 'dark' ? 'light' : 'dark'), [setThemeMode, theme]);
  const changeInterfaceSize = useCallback((direction: any) => saveUserSettings((current: any) => ({
    ...current,
    interfaceSize: nextInterfaceSize(current.interfaceSize, direction)
  })), [saveUserSettings]);

  return {
    presentationSettings, saveSettings, theme, interfaceScale, userSettings, toggleTheme, changeInterfaceSize,
    gridSize, canvasSettings, setPreferredColorDisplay, flushSettings, hasPendingSettings, settingsSaveStatus,
    settingsSaveError, retrySettingsSave, use24HourTime, tableLocale, saveUserSettings, saveCanvasSettings,
    themeMode, setThemeMode, currencyDefault
  };
}
