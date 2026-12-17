import { clean, heading, markdownHeading } from '../../shared/domain/linearExport';
import { getBoardTitle } from '../../shared/domain/containerTitles';
import { boundedLabel } from '../../shared/domain/searchFields';
import { validateBoardReferenceData } from '../../shared/domain/boardReferenceValidation';
import type { SharedCardDefinition } from '../../shared/cards/types';

const card = {
  searchLabel: data => boundedLabel(getBoardTitle(data.label)),
  searchParts: data => [getBoardTitle(data.label), data.title, data.text],
  toLinearExport: (data, { format }) => {
    const title = clean(getBoardTitle(data.label));
    return format === 'markdown' ? markdownHeading(title, 1) : title;
  },
  toWordBlocks: data => [heading(getBoardTitle(data.label), 1)],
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
