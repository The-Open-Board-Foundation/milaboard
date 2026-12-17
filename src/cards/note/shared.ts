import { noteBlocks } from '../../shared/domain/linearExport';
import { noteToPlainText, noteToMarkdown } from '../../shared/domain/noteTextExport';
import { boundedLabel } from '../../shared/domain/searchFields';
import { normalizeNoteData, getNoteText } from '../../shared/domain/noteContent';
import { validOptionalBoolean, validDimension, validateTextCardStyle } from '../../shared/domain/cardValidation';
import { NOTE_DEFAULT_DIMENSIONS, getNoteHeightConstraints, getNoteWidthFromGridUnits, getSafeItemDimension, positiveDimension } from '../../shared/domain/cardDimensions';
import type { GeometryData, ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const validateNoteData = (item: ItemRecord, data: ItemRecord): string | null => {
  const normalized = normalizeNoteData(data);
  if (!normalized) return `Note ${item.id || ''} has invalid content.`;
  if (!validDimension(data, 'minHeight')) return `Note ${item.id || ''} has invalid minHeight.`;
  if (data.widthGU !== undefined && !validDimension(data, 'widthGU')) return `Note ${item.id || ''} has invalid widthGU.`;
  if (!validOptionalBoolean(data, 'autoHeight')) return `Note ${item.id || ''} has invalid autoHeight.`;
  for (const field of ['minHeightGU', 'maxHeightGU']) {
    if (data[field] !== undefined && !validDimension(data, field)) return `Note ${item.id || ''} has invalid ${field}.`;
  }
  return validateTextCardStyle(item, data, 'Note');
};

const noteDimensions = (data: GeometryData, fallback: { width: number; height: number }, interfaceScale: number) => {
  const hasGridWidth = positiveDimension(data.widthGU);
  if (!hasGridWidth && data.autoHeight !== false) return null;
  const width = hasGridWidth
    ? getNoteWidthFromGridUnits(data.widthGU, interfaceScale)
    : getSafeItemDimension(data.width, fallback.width);
  let height = getSafeItemDimension(data.height, fallback.height);
  if (data.autoHeight === false) {
    const constraints = getNoteHeightConstraints(data);
    if (constraints.minHeight !== undefined) height = Math.max(height, constraints.minHeight);
    if (constraints.maxHeight !== undefined) height = Math.min(height, constraints.maxHeight);
  }
  return { width: Math.max(2.01, width), height };
};

const card = {
  searchLabel: data => boundedLabel(getNoteText(data)) || 'Empty note',
  searchParts: data => [data.label, data.title, getNoteText(data)],
  toLinearExport: (data, { format }) => format === 'markdown' ? noteToMarkdown(data) : noteToPlainText(data),
  toWordBlocks: data => noteBlocks(data),
  type: 'note',
  surface: 'framed',
  dragShadow: true,
  unsortedFrame: 'card',
  unsortedDarkElevation: true,
  order: 10,
  domainOrder: 100,
  capabilities: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  labelErrorName: 'Note',
  validateData: validateNoteData,
  validationPhase: 'beforeComments',
  acceptsDuplicatePrompt: true,
  geometry: {
    column: ({ rowWidth, saved }) => ({ width: rowWidth, height: Math.max(72, saved.height) }),
    defaults: NOTE_DEFAULT_DIMENSIONS,
    measure: noteDimensions
  },
  toolbar: [
    { id: 'note', section: 'cards', order: 10, iconShape: 'medium' },
    { id: 'heading', section: 'more', order: 150, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { note: typeof card }
}

export default card;
