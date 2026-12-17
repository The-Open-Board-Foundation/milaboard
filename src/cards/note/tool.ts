import { createElement } from 'react';
import { Heading1, Type } from 'lucide-react';
import { getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU, NOTE_MIN_WIDTH_GU } from '../../shared/domain/itemGeometry';
import { createNoteContent } from '../../shared/domain/noteContent';
import { measureNoteResizeContent } from './noteResize';
import { BoardTool } from '../../frontend/tools/BoardTool';
import NoteCard from '../../frontend/features/notes/NoteCard';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { NoteToolbarIcon } from '../../frontend/tools/toolbarIcons';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { NoteSelectedSidebar, NoteEditingSidebar } from './noteViews';

export const noteToolbar = { id: 'note', label: 'Note', icon: NoteToolbarIcon } as const;

export const noteMenu: CardMenuDefinition = { sidebar: 'any', sidebarGitHub: true, syncedCopy: true, conversionLabel: 'Convert to Document' };

export const headingToolbar = { id: 'heading', label: 'Heading', icon: Heading1, iconClass: 'text-white', tileClass: 'bg-transparent border border-dashed border-n-500',
  createData: () => ({
    content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' } }] },
    backgroundColor: 'transparent'
  }) } as const;

export const noteSidebar: CardSidebarDefinition = { supportsBackground: true,
  selected: slots => createElement(NoteSelectedSidebar, slots),
  editing: slots => createElement(NoteEditingSidebar, slots)
};

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', createElement(Type, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return {
      content: createNoteContent(),
      ...getDefaultItemDimensions(this.type),
      width: 338,
      widthGU: NOTE_DEFAULT_WIDTH_GU,
      autoHeight: true
    };
  }

  beginResize(item: ToolItem, event: any, details: Record<string, any>) {
    const metrics = measureNoteResizeContent(event?.currentTarget, details.transformScale, details.interfaceScale, item.data?.backgroundColor === 'transparent');
    return { ...details, noteHeightModel: typeof item.data?.autoHeight === 'boolean', minimumHeightGU: metrics?.minimumHeightGU ?? details.minimumHeightGU };
  }

  computeResize(drag: Record<string, any>, item: ToolItem, point: { x: number; y: number }) {
    if (item.type !== 'note') return null;
    const patch: Record<string, any> = {};
    if (drag.noteHeightModel) {
      const distance = point.y - drag.resizeOriginY;
      const heightGU = Math.max(drag.minimumHeightGU || 2, drag.startHeightGU * distance / (drag.resizeStartDistanceY || 1));
      patch.height = heightGU * 10;
      patch.autoHeight = false;
      patch.minHeightGU = heightGU;
      patch.maxHeightGU = heightGU;
    }
    if (Number.isFinite(drag.startWidthGU)) {
      const widthGU = Math.max(NOTE_MIN_WIDTH_GU, drag.startWidthGU * (point.x - drag.resizeOriginX) / (drag.resizeStartDistance || 1));
      patch.widthGU = Math.round(widthGU * 100) / 100;
      patch.width = patch.widthGU * 10 - 2;
    }
    return Object.keys(patch).length ? patch : null;
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.setEditing?.(true);
  }

}

export const noteCard: CardDefinition = { type: 'note', presentation: { selection: 'any' }, component: NoteCard, sidebar: noteSidebar, createTool: () => new NoteTool(), menu: noteMenu, editOnCreate: true, toolbar: [noteToolbar, headingToolbar] };
