import { COLUMN_CARD_FRAME } from '../../shared/domain/cardDimensions';
import { validateTableContent, getTableDimensions } from '../../shared/domain/tableContent';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const validateTableData = (item: ItemRecord, data: ItemRecord): string | null => {
  const tableError = validateTableContent(data);
  if (tableError) return `Table ${item.id || ''} has invalid content: ${tableError}`;
  return null;
};

const card = {
  type: 'table',
  surface: 'framed',
  dragShadow: true,
  unsortedFrame: 'card',
  order: 80,
  domainOrder: 120,
  capabilities: { attachedComments: true, reactions: true, unsorted: true },
  validateData: validateTableData,
  geometry: {
    column: ({ rowWidth, saved }) => ({ width: rowWidth, height: saved.height + 2 * COLUMN_CARD_FRAME }),
    defaults: Object.freeze(getTableDimensions(undefined)),
    measure: data => getTableDimensions(data)
  },
  toolbar: [
    { id: 'table', section: 'cards', order: 80, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { table: typeof card }
}

export default card;
