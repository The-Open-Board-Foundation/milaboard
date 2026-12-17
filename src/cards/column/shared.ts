import { clean, heading, markdownHeading, joinWithinLimit } from '../../shared/domain/linearExport';
import { getColumnTitle } from '../../shared/domain/containerTitles';
import { boundedLabel } from '../../shared/domain/searchFields';
import { isColumnBackgroundColor } from '../../shared/domain/itemColor';
import { validOptionalString, validOptionalBoolean, validAccentColor } from '../../shared/domain/cardValidation';
import { COLUMN_COLLAPSED_HEIGHT, getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, ValidationContext, SharedCardDefinition } from '../../shared/cards/types';

const validateColumnData = (item: ItemRecord, data: ItemRecord, { validateChild }: ValidationContext): string | null => {
  if (data.cards !== undefined && !Array.isArray(data.cards)) return `Column ${item.id || ''} cards must be an array.`;
  for (const card of data.cards || []) {
    const cardError: string | null = validateChild(card);
    if (cardError) return cardError;
  }
  if (!validOptionalString(data, 'title')) return `Column ${item.id || ''} has invalid title.`;
  if (!validOptionalBoolean(data, 'collapsed')) return `Column ${item.id || ''} has invalid collapsed state.`;
  if (!validAccentColor(data.color)) {
    return `Column ${item.id || ''} has an invalid accent color.`;
  }
  if (data.backgroundColor !== undefined && !isColumnBackgroundColor(data.backgroundColor)) {
    return `Column ${item.id || ''} has an invalid background color.`;
  }
  return null;
};

const card = {
  searchLabel: data => boundedLabel(getColumnTitle(data.title)),
  indexText: (data, collect) => collect({ title: data.title, attachedComments: data.attachedComments }),
  toLinearExport: (data, { format, renderChild }) => {
    const title = clean(getColumnTitle(data.title));
    const children = Array.isArray(data.cards) ? data.cards.map(renderChild).filter(Boolean) : [];
    return joinWithinLimit([format === 'markdown' ? markdownHeading(title, 2) : title, ...children]);
  },
  toWordBlocks: (data, { renderChild }) => [
    heading(getColumnTitle(data.title), 2),
    ...(Array.isArray(data.cards) ? data.cards.flatMap(renderChild) : [])
  ],
  type: 'column',
  surface: 'framed',
  dragShadow: true,
  unsortedFrame: 'card',
  order: 110,
  domainOrder: 40,
  capabilities: { container: true, attachedComments: true, unsorted: true },
  validateData: validateColumnData,
  geometry: {
    defaults: Object.freeze({ width: 337.5, height: 157.25 }),
    measure: (data, fallback) => data.collapsed === true
      ? { width: getSafeItemDimension(data.width, fallback.width), height: COLUMN_COLLAPSED_HEIGHT } : null
  },
  toolbar: [
    { id: 'column', section: 'cards', order: 60 }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { column: typeof card }
}

export default card;
