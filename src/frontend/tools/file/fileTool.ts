import { createElement } from 'react';
import { cardCapabilities } from '../cardCapabilities';
import { FileText, FileUp, ImagePlus } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardDefinition, CardSidebarDefinition } from '../cardConfiguration';
import { FileCardView, FileSelectedSidebar, FileEditingSidebar } from './fileViews';

export const imageToolbar = { type: 'image', label: 'Add image', icon: ImagePlus, draggable: false, action: 'image', available: true, settingsGroup: 'actions' } as const;

export const fileToolbar = { type: 'upload', label: 'Upload', icon: FileUp, draggable: false, action: 'upload', available: true, settingsGroup: 'actions' } as const;

export const fileSidebar: CardSidebarDefinition = { colorControl: 'none',
  selected: slots => createElement(FileSelectedSidebar, slots),
  editing: slots => createElement(FileEditingSidebar, slots)
};

export class FileTool extends BoardTool {
  constructor() { super('file', 'File', createElement(FileText, { size: ICON_SIZE.xl })); }

  getInitialData() { return { ...getDefaultItemDimensions(this.type), width: 338, height: 103, attachmentId: null, title: '' }; }

  onDoubleClick() {}

}

export const fileCard: CardDefinition = { type: 'file', capabilities: cardCapabilities.file, component: FileCardView, sidebar: fileSidebar, createTool: () => new FileTool(), toolbar: fileToolbar };
