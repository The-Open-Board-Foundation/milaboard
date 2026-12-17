import { validateBoardReferenceData } from '../../shared/domain/boardReferenceValidation';
import type { SharedCardDefinition } from '../../shared/cards/types';

const card = {
  type: 'shortcut',
  surface: 'icon',
  order: 100,
  domainOrder: 110,
  capabilities: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true },
  validateData: (item, data, context) => validateBoardReferenceData(item, data, context.allowRedactedShortcut),
  geometry: {
    column: ({ rowWidth }) => ({ width: rowWidth, height: 92 }),
    defaults: Object.freeze({ width: 98, height: 139 })
  },
  toolbar: []
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { shortcut: typeof card }
}

export default card;
