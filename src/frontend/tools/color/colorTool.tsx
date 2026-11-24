import { Palette } from 'lucide-react';
import { createColorSwatchData } from '../../../shared/domain/colorSwatch';
import { getColorResizeData } from './colorResize';
import { BoardTool } from '../BoardTool';
import ColorSwatchCard from '../../features/colors/ColorSwatchCard';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardProps, CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';

export const colorToolbar = { type: 'color', label: 'Color', icon: Palette, iconClass: 'text-tool-pink', tileClass: 'bg-n-700', available: true, draggable: true } as const;
export const colorSidebar: CardSidebarDefinition = { colorControl: 'swatch',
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

export const colorCard: CardDefinition = { type: 'color', component: ColorSwatchCard, sidebar: colorSidebar, createTool: () => new ColorTool(), moreToolbars: [colorToolbar] };
