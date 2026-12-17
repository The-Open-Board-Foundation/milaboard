import { isColumnBackgroundColor } from '../domain/itemColor';
import { validOptionalString, validOptionalBoolean, validAccentColor } from '../domain/cardValidation';
import { COLUMN_COLLAPSED_HEIGHT, getSafeItemDimension } from '../domain/cardDimensions';
import type { ItemRecord, ValidationContext, SharedCardDefinition } from './types';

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
  type: 'column',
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

declare module './types' {
  interface CardModules { column: typeof card }
}

export default card;
