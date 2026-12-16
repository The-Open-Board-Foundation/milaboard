import { uiPx } from '../../lib/uiScale';
import { Toggle, ShortcutHint, InterfacePreview, ThemePreview } from './SettingsPanelParts';
import { Divider } from '@the-open-board-foundation/milaboard-design/react';

export default function AppearanceTab({ themeMode, appearance, updateUserSetting, onChangeThemeMode }: any) {
      const interfaceOptions = [
        { id: 'small', label: 'Small', scale: 0.8 },
        { id: 'medium', label: 'Medium', scale: 0.9 },
        { id: 'large', label: 'Large (Recommended)', scale: 1 }
      ];
      const systemTheme = themeMode === 'system';
      const selectedThemeMode = systemTheme
        ? (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light')
        : themeMode;

      return (
        <div style={{ maxWidth: uiPx(532) }}>
          <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>Appearance</h2>

          <section>
            <div className="mb-5.25 flex items-center justify-between">
              <div className="text-ui-lg font-bold text-label">Interface</div>
              <ShortcutHint keys={['Ctrl', 'Shift', '<', 'or', '>']} />
            </div>
            <div className="grid gap-6.5" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${uiPx(160)}), 1fr))` }}>
              {interfaceOptions.map((option) => (
                <div key={option.id}>
                  <InterfacePreview
                    {...option}
                    selected={appearance.interfaceSize === option.id}
                    label={`${option.label} interface size`}
                    onClick={() => updateUserSetting('interfaceSize', option.id)}
                  />
                  <div className="mt-2 text-ui-md text-muted">{option.label}</div>
                </div>
              ))}
            </div>

            <div className="mila-settings-appearance-toggle mt-7.25 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-lg font-bold text-label">Display headings in the stylized font</div>
                <div className="mt-2 text-ui-md text-body">Disabling this will make the app work better in some languages</div>
              </div>
              <Toggle
                checked={appearance.stylizedHeadings}
                onChange={(value: any) => updateUserSetting('stylizedHeadings', value)}
                variant="green"
                ariaLabel="Display headings in the stylized font"
              />
            </div>
          </section>

          <Divider style={{ margin: `${uiPx(34)} 0 ${uiPx(31)}` }} />

          <section>
            <div className="mb-5.25 flex items-center justify-between">
              <div className="text-ui-lg font-bold text-label">Color scheme</div>
              <ShortcutHint keys={['Ctrl', 'Shift', 'D']} />
            </div>
            <div className="flex flex-wrap gap-6.5">
              {[
                { mode: 'light', label: 'Light mode' },
                { mode: 'dark', label: 'Dark mode' }
              ].map((option) => (
                <div key={option.mode}>
                  <ThemePreview
                    mode={option.mode}
                    label={option.label}
                    selected={!systemTheme && selectedThemeMode === option.mode}
                    onSelect={(mode: any) => onChangeThemeMode?.(mode)}
                  />
                  <div className="mt-2 text-ui-md text-muted">{option.label}</div>
                </div>
              ))}
            </div>

            <div className="mila-settings-appearance-toggle mt-7.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-lg font-bold text-label">Match system theme</div>
                <div className="mt-2 text-ui-md text-body">This will choose the theme that matches your operating system</div>
              </div>
              <Toggle
                checked={systemTheme}
                ariaLabel="Match system theme"
                onChange={(value: any) => onChangeThemeMode?.(value ? 'system' : selectedThemeMode)}
                variant="green"
              />
            </div>
          </section>
        </div>
      );
    }
