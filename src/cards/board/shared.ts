import { clean, markdownHeading } from '../../shared/domain/linearExport';
import { getBoardTitle } from '../../shared/domain/containerTitles';
import { boundedLabel } from '../../shared/domain/searchFields';
import { validateBoardReferenceData } from '../../shared/domain/boardReferenceValidation';
import type { SharedCardDefinition } from '../../shared/cards/types';

const card = {
  searchLabel: data => boundedLabel(getBoardTitle(data.label)),
  searchParts: data => [getBoardTitle(data.label), data.title, data.text],
  toLinearExport: (data, { format, renderBoard }) => {
    const child = renderBoard(data.label);
    if (child !== undefined) return child;
    const title = clean(getBoardTitle(data.label));
    return format === 'markdown' ? markdownHeading(title, 1) : title;
  },
  toWordBlocks: (data, { renderBoard }) => renderBoard(clean(data.label) ? data.label : undefined),
  type: 'board',
  surface: 'icon',
  order: 90,
  domainOrder: 20,
  capabilities: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true, unsorted: true },
  validateData: (item, data) => validateBoardReferenceData(item, data, false),
  geometry: {
    column: ({ rowWidth }) => ({ width: rowWidth, height: 92 }),
    defaults: Object.freeze({ width: 98, height: 139 })
  },
  toolbar: [
    { id: 'board', section: 'cards', order: 50, keepVisible: true }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { board: typeof card }
}

export default card;
