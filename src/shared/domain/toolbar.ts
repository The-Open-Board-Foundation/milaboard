import type { BoardItemType } from './itemTypes';

interface ToolbarPlacement {
  id: string;
  section: 'cards' | 'more' | 'actions';
  priority?: number;
  iconShape?: 'medium' | 'document';
  dragHint?: boolean;
  variantPreview?: boolean;
  drop?: { type: BoardItemType; dataOverrides: () => Record<string, unknown> };
}

const mediaDrop = (linkType: 'audio' | 'video') => ({
  type: 'link' as const,
  dataOverrides: () => ({ linkType, url: null, width: 338, widthGU: 34, height: 68, minHeight: 58 })
});

export const TOOLBAR_PLACEMENTS: readonly ToolbarPlacement[] = [
  { id: 'note', section: 'cards', iconShape: 'medium' },
  { id: 'link', section: 'cards', iconShape: 'medium' },
  { id: 'todo', section: 'cards', iconShape: 'medium' },
  { id: 'arrow', section: 'cards', iconShape: 'medium' },
  { id: 'board', section: 'cards', priority: 10 },
  { id: 'column', section: 'cards' },
  { id: 'comment', section: 'cards' },
  { id: 'table', section: 'cards', iconShape: 'medium' },
  { id: 'image', section: 'actions' },
  { id: 'upload', section: 'actions' },
  { id: 'draw', section: 'actions', iconShape: 'medium' },
  { id: 'github', section: 'actions' },
  { id: 'sketch', section: 'more', iconShape: 'medium' },
  { id: 'color', section: 'more', dragHint: true },
  { id: 'document', section: 'more', iconShape: 'document' },
  { id: 'audio', section: 'more', dragHint: true, drop: mediaDrop('audio') },
  { id: 'video', section: 'more', dragHint: true, drop: mediaDrop('video') },
  {
    id: 'heading', section: 'more', iconShape: 'medium', dragHint: true, variantPreview: true,
    drop: {
      type: 'note',
      dataOverrides: () => ({
        content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' } }] },
        backgroundColor: 'transparent'
      })
    }
  }
];

// Keep retired IDs valid in saved settings.
export const RETIRED_TOOLBAR_ITEM_IDS = ['map'] as const;
