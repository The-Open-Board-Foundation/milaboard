import { defaultToolbarVisibleItems, toolbarSettingsItems, isToolbarItemVisible } from '../../tools/registry';
import { ICON_SIZE, uiPx } from '../../lib/uiScale';
import { Button, Divider } from '@the-open-board-foundation/milaboard-design/react';

const ToolbarTile = ({ item, selected, onToggle }: any) => {
  const Icon = item.icon;
  return (
    <Button
      variant="secondary"
      size="default"
      type="button"
      disabled={!item.available}
      onClick={onToggle}
      className={`flex h-auto min-h-18 min-w-0 flex-col items-center justify-center gap-1.5 whitespace-normal rounded-ui-lg border px-1.5 py-2 text-center transition-colors ${selected
          ? 'border-[calc(2px*var(--mila-ui-scale))] border-outline-strong bg-surface text-heading'
          : 'border-transparent bg-raised text-icon hover:border-edge-hover'
        }`}
      aria-pressed={selected}
      aria-label={`${item.label}${item.available ? '' : ' (Not available)'}`}
      title={item.available ? undefined : 'Not available'}
    >
      <span
        className={`flex h-7.75 w-7.75 shrink-0 items-center justify-center rounded-ui-xs ${item.iconBg || 'bg-chip'} ${item.iconColor || 'text-icon'}`}
      >
        {item.customIcon || <Icon size={ICON_SIZE.xl} strokeWidth={1.8} />}
      </span>
      <span className="max-w-full text-ui-xs leading-tight text-heading [overflow-wrap:anywhere]">{item.label}{!item.available && <span className="block text-ui-2xs">Not available</span>}</span>
    </Button>
  );
};

const TOOLBAR_TILE_STYLE: Record<string, any> = {
  board: { iconBg: 'bg-tool-blue', iconColor: 'text-white' },
  comment: { iconBg: 'bg-tool-blue-deep', iconColor: 'text-tool-blue-soft' },
  audio: { iconBg: 'bg-tool-green', iconColor: 'text-white' },
  video: { iconBg: 'bg-tool-sky', iconColor: 'text-white' },
  upload: { iconBg: 'bg-divider' }
};
const TOOLBAR_MAIN_ITEMS = toolbarSettingsItems.filter((item) => item.settingsGroup !== 'actions').map((item) => ({ ...item, ...TOOLBAR_TILE_STYLE[item.id] }));
const TOOLBAR_ACTION_ITEMS = toolbarSettingsItems.filter((item) => item.settingsGroup === 'actions').map((item) => ({ ...item, ...TOOLBAR_TILE_STYLE[item.id] }));

const toolbarGridStyle = {
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${uiPx(80)}), 1fr))`,
  gap: uiPx(16)
};

export default function ToolbarTab({ visibleToolbarItems, toggleToolbarItem, updateToolbarItems }: any) {
  return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(31), fontSize: uiPx(22) }}>
          Toolbar options
        </h2>
        <div className="text-ui-lg font-bold text-label" style={{ marginBottom: uiPx(29) }}>
          Show these items in the main toolbar (if there's enough room)
        </div>

        <div className="grid" style={toolbarGridStyle}>
          {TOOLBAR_MAIN_ITEMS.map((item) => (
            <ToolbarTile
              key={item.id}
              item={item}
              selected={isToolbarItemVisible(visibleToolbarItems, item.id)}
              onToggle={() => toggleToolbarItem(item.id)}
            />
          ))}
        </div>

        <Divider style={{ margin: `${uiPx(31)} 0 ${uiPx(32)}` }} />

        <div className="grid" style={toolbarGridStyle}>
          {TOOLBAR_ACTION_ITEMS.map((item) => (
            <ToolbarTile
              key={item.id}
              item={item}
              selected={isToolbarItemVisible(visibleToolbarItems, item.id)}
              onToggle={() => toggleToolbarItem(item.id)}
            />
          ))}
        </div>

        <Button type="button" variant="link" size="default"
          onClick={() => updateToolbarItems(defaultToolbarVisibleItems)}
          className="mt-7 text-ui-md font-bold text-accent hover:text-accent-hover"
        >
          Reset to default toolbar
        </Button>
      </div>
    );
}
