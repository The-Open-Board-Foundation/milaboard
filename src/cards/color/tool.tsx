import { Palette } from 'lucide-react';
import { createColorSwatchCaption, createColorSwatchData, getColorSwatchHex, isValidColorSwatchData, normalizeColorSwatchColor, parseColorSwatchValue } from '../../shared/domain/colorSwatch';
import { getColorResizeData } from './colorResize';
import { BoardTool } from '../../frontend/tools/BoardTool';
import ColorSwatchCard from '../../frontend/features/colors/ColorSwatchCard';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardDefinition, CardSidebarDefinition, ToolItem } from '../../frontend/tools/cardConfiguration';

export const colorToolbar = { id: 'color', label: 'Color', icon: Palette, iconClass: 'text-tool-pink', tileClass: 'bg-n-700', available: true, paletteDefaults: createColorSwatchData, acceptsDragData: isValidColorSwatchData } as const;
export const colorSidebar: CardSidebarDefinition = {
  colorControl: 'swatch',
  captionVisible: data => data?.showCaption !== false,
  appearance: {
    caption: {
      read: data => data.showCaption !== false,
      write: (data, showCaption) => (data.showCaption !== false) === showCaption ? data : { ...data, showCaption }
    },
    display: {
      read: data => data.showColorValue === false ? 'Off' : ['HEX', 'RGB', 'HSL'].includes(data.color?.space) ? data.color.space : 'HEX',
      write: (data, display) => {
        const color = display === 'Off' ? data.color : normalizeColorSwatchColor(data.color, display);
        const showColorValue = display !== 'Off';
        return !color || (JSON.stringify(color) === JSON.stringify(data.color) && data.showColorValue === showColorValue)
          ? data : { ...data, color, showColorValue };
      }
    },
    swatch: {
      read: data => getColorSwatchHex(data.color),
      write: (data, hex) => {
        const parsed = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? parseColorSwatchValue(hex, 'HEX') : null;
        const color = parsed && normalizeColorSwatchColor(parsed, data.color?.space || 'HEX');
        if (!color) return data;
        const caption = !data.captionModified ? createColorSwatchCaption(color) : data.caption;
        return JSON.stringify(color) === JSON.stringify(data.color) && JSON.stringify(caption) === JSON.stringify(data.caption)
          ? data : { ...data, color, ...(!data.captionModified ? { caption } : {}) };
      }
    }
  },
  selected: slots => <>{slots.color}{slots.shared}</>,
  editing: slots => <>{slots.color}{slots.shared}{slots.formatting}</>
};

export class ColorTool extends BoardTool {
  constructor() {
    super('color', 'Color', <Palette size={ICON_SIZE.xl} />);
    this.selectOnCreate = false;
  }

  getInitialData() {
    return createColorSwatchData('#6592c5', 'HEX') ?? {};
  }

  beginResize(_item: ToolItem, _event: unknown, details: Record<string, any>) {
    return details;
  }

  computeResize(drag: Record<string, any>, item: ToolItem, point: { x: number; y: number }) {
    return item.type === 'color' ? getColorResizeData(drag, point, item.data) : null;
  }

  onDoubleClick() {}

}

export const colorCard: CardDefinition = { type: 'color', component: ColorSwatchCard, sidebar: colorSidebar, createTool: () => new ColorTool(), toolbar: [colorToolbar] };
