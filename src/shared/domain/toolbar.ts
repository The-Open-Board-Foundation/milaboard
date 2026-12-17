import { sharedCards } from '../cards';
import type { ToolbarId } from '../cards/types';

const actionPlacement = <Id extends string>(id: Id, keepVisible = false) =>
  ({ id, kind: 'action', section: 'actions', keepVisible } as const);

export const BUNDLED_ACTION_PLACEMENTS = [
  actionPlacement('image', true), actionPlacement('upload', true), actionPlacement('draw', true), actionPlacement('github')
] as const;

export type BundledActionId = typeof BUNDLED_ACTION_PLACEMENTS[number]['id'];

const placements = sharedCards.flatMap(card => card.toolbar.map(tile => ({
  ...tile, type: card.type, kind: 'card' as const
}))).sort((a, b) => a.order - b.order).map(({ order: _order, ...tile }) => tile);

export const TOOLBAR_PLACEMENTS = [
  ...placements.filter(tile => tile.section === 'cards'),
  ...BUNDLED_ACTION_PLACEMENTS,
  ...placements.filter(tile => tile.section === 'more')
] as const;

export type CardToolbarId = ToolbarId;

// Retired IDs may remain in settings without a visible tile.
export const RETIRED_TOOLBAR_ITEM_IDS = [] as const;
