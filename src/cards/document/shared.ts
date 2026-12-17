import { normalizeDocumentData, DOCUMENT_DETAIL_FALLBACK_HEIGHT, isDocumentDetailView } from '../../shared/domain/documentContent';
import { validDimension, validateTextCardStyle } from '../../shared/domain/cardValidation';
import { getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const validateDocumentData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (!normalizeDocumentData(data)) return `Document ${item.id || ''} has invalid content or title.`;
  if (!validDimension(data, 'minHeight')) return `Document ${item.id || ''} has invalid minHeight.`;
  return validateTextCardStyle(item, data, 'Document');
};

const card = {
  type: 'document',
  surface: 'icon',
  order: 50,
  domainOrder: 70,
  capabilities: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  labelErrorName: 'Document',
  validateData: validateDocumentData,
  validationPhase: 'beforeComments',
  acceptsDuplicatePrompt: true,
  geometry: {
    column: ({ data, rowWidth }) => isDocumentDetailView(data) ? null : { width: rowWidth, height: 92 },
    defaults: Object.freeze({ width: 98, height: 137 }),
    measure: (data, fallback, interfaceScale) => {
      if (!isDocumentDetailView(data)) return { ...fallback };
      const scale = getSafeItemDimension(interfaceScale, 1);
      return {
        width: Math.max(2.01, (34 * 10 * scale - 2) / scale),
        height: DOCUMENT_DETAIL_FALLBACK_HEIGHT
      };
    }
  },
  toolbar: [
    { id: 'document', section: 'more', order: 110, iconShape: 'document' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { document: typeof card }
}

export default card;
