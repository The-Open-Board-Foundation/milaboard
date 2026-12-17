import { createElement } from 'react';
import { FileText } from 'lucide-react';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardDefinition, CardSidebarDefinition } from '../../frontend/tools/cardConfiguration';
import { FileCardView, FileSelectedSidebar, FileEditingSidebar } from './fileViews';



export const fileSidebar: CardSidebarDefinition = { colorControl: 'none',
  selected: slots => createElement(FileSelectedSidebar, slots),
  editing: slots => createElement(FileEditingSidebar, slots)
};

export class FileTool extends BoardTool {
  constructor() { super('file', 'File', createElement(FileText, { size: ICON_SIZE.xl })); }

  getInitialData() { return { ...getDefaultItemDimensions(this.type), width: 338, height: 103, attachmentId: null, title: '' }; }

  onDoubleClick() {}

}

export const fileCard: CardDefinition = { type: 'file', presentation: { selection: 'any' }, component: FileCardView, sidebar: fileSidebar, createTool: () => new FileTool() };
