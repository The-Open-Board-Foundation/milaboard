import { TOOLBAR_LINE_PREVIEW_SIZE } from '../../frontend/tools/toolbarDragHotspot';
import { createElement } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardDefinition, CardSidebarDefinition } from '../../frontend/tools/cardConfiguration';
import { ArrowCard } from './arrowViews';

export const arrowToolbar = { previewSize: TOOLBAR_LINE_PREVIEW_SIZE, id: 'arrow', label: 'Line', icon: ArrowUpRight, bareIcon: true } as const;

export const arrowSidebar: CardSidebarDefinition = { selected: slots => slots.extra, editing: slots => slots.extra };

// Concrete Implementation: Connection Arrow
export class ArrowTool extends BoardTool {
  constructor() {
    super('arrow', 'Arrow', createElement(ArrowUpRight, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return { startId: null as string | null, startPoint: null as { x: number; y: number } | null, endId: null as string | null, endPoint: null as { x: number; y: number } | null, cpOffset: { x: 0, y: 0 } };
  }

}

export const arrowCard: CardDefinition = { type: 'arrow', component: ArrowCard, sidebar: arrowSidebar, createTool: () => new ArrowTool(), toolbar: [arrowToolbar], hidden: true };
