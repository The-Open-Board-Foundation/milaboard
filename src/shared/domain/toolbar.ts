import type { BoardItemType } from './itemTypes';

interface PlacementOptions {
  defaultVisible?: boolean;
  keepVisible?: boolean;
  iconShape?: 'medium' | 'document';
  moreBefore?: string;
}

const actionPlacement = <Id extends string>(id: Id, keepVisible = false) =>
  ({ id, kind: 'action', section: 'actions', keepVisible } as const);

const cardPlacement = <Id extends string>(
  id: Id, type: BoardItemType, section: 'cards' | 'more', options: PlacementOptions = {}
) => ({ id, kind: 'card', type, section, ...options } as const);

export const BUNDLED_ACTION_PLACEMENTS = [
  actionPlacement('image', true), actionPlacement('upload', true), actionPlacement('draw', true), actionPlacement('github')
] as const;

export type BundledActionId = typeof BUNDLED_ACTION_PLACEMENTS[number]['id'];

// Settings use this list on both the server and client. Keep these IDs and their order stable.
export const TOOLBAR_PLACEMENTS = [
  cardPlacement('note', 'note', 'cards', { iconShape: 'medium' }),
  cardPlacement('link', 'link', 'cards', { iconShape: 'medium' }),
  cardPlacement('todo', 'todo', 'cards', { iconShape: 'medium' }),
  cardPlacement('arrow', 'arrow', 'cards', { iconShape: 'medium' }),
  cardPlacement('board', 'board', 'cards', { keepVisible: true }),
  cardPlacement('column', 'column', 'cards'),
  cardPlacement('comment', 'comment', 'cards'),
  cardPlacement('table', 'table', 'cards', { iconShape: 'medium' }),
  ...BUNDLED_ACTION_PLACEMENTS,
  cardPlacement('sketch', 'draw', 'more', { iconShape: 'medium' }),
  cardPlacement('color', 'color', 'more'),
  cardPlacement('document', 'document', 'more', { iconShape: 'document' }),
  cardPlacement('audio', 'link', 'more'),
  cardPlacement('video', 'link', 'more'),
  cardPlacement('map', 'link', 'more', { moreBefore: 'video' }),
  cardPlacement('heading', 'note', 'more', { iconShape: 'medium' })
] as const;

export type CardToolbarId = Extract<typeof TOOLBAR_PLACEMENTS[number], { kind: 'card' }>['id'];

// Retired IDs may remain in settings without a visible tile.
export const RETIRED_TOOLBAR_ITEM_IDS = [] as const;
