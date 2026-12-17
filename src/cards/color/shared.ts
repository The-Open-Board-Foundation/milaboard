import { paragraph, wordCaption, explicitCaption } from '../../shared/domain/linearExport';
import { getColorSwatchCaptionText, getColorSwatchValueText } from '../../shared/domain/itemTextFields';
import { boundedLabel } from '../../shared/domain/searchFields';
import { isValidColorSwatchData, COLOR_SWATCH_DEFAULT_WIDTH_GU, COLOR_SWATCH_MIN_HEIGHT_GU, COLOR_SWATCH_MIN_WIDTH_GU, getColorSwatchName, getColorSwatchHex } from '../../shared/domain/colorSwatch';
import { COLUMN_CARD_FRAME, COLUMN_SWATCH_CAPTION_HEIGHT, COLUMN_SWATCH_PADDING, getColumnSwatchGeometry, getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { SharedCardDefinition } from '../../shared/cards/types';

const card = {
  searchLabel: (_data, display) => boundedLabel(display()) || 'Untitled item',
  searchParts: data => [data.label, data.title, data.text, getColorSwatchCaptionText(data),
    getColorSwatchName(data.color as Parameters<typeof getColorSwatchName>[0]),
    getColorSwatchHex(data.color as Parameters<typeof getColorSwatchHex>[0]),
    getColorSwatchValueText(data)],
  toLinearExport: (data, { format }) => [explicitCaption(data, format), getColorSwatchValueText(data)].filter(Boolean).join('\n\n'),
  toWordBlocks: data => {
    const value = getColorSwatchValueText(data);
    return [...wordCaption(data), ...(value ? [paragraph(value)] : [])];
  },
  type: 'color',
  surface: 'swatch',
  unsortedFrame: 'card',
  order: 70,
  domainOrder: 30,
  capabilities: { attachedComments: true, reactions: true, unsorted: true },
  labelErrorName: 'Color swatch',
  validateData: (item, data) => isValidColorSwatchData(data) ? null : `Color swatch ${item.id || ''} has invalid color data.`,
  geometry: {
    column: ({ data, rowWidth, interfaceScale }) => {
      const swatch = getColumnSwatchGeometry(data.media, rowWidth, interfaceScale);
      const captionHeight = data.showCaption === false ? 0 : COLUMN_SWATCH_CAPTION_HEIGHT;
      return { width: rowWidth, height: swatch.mediaHeight + captionHeight + 2 * (COLUMN_SWATCH_PADDING + COLUMN_CARD_FRAME), swatch };
    },
    defaults: Object.freeze({ width: 168, height: 118 }),
    measure: (data, _fallback, interfaceScale) => {
      const scale = getSafeItemDimension(interfaceScale, 1);
      const gridSize = 10 * scale;
      const widthGU = Math.max(COLOR_SWATCH_MIN_WIDTH_GU, getSafeItemDimension(data.width, COLOR_SWATCH_DEFAULT_WIDTH_GU));
      const mediaWidth = getSafeItemDimension(data.media?.width, 170);
      const mediaHeight = getSafeItemDimension(data.media?.height, 120);
      const screenWidth = Math.max(2.01, widthGU * gridSize - 2);
      const roundedMediaHeight = Math.round(screenWidth * mediaHeight / mediaWidth);
      const mediaHeightOnScreen = Math.round(roundedMediaHeight / gridSize) * gridSize - 2;
      const screenHeight = Math.max(COLOR_SWATCH_MIN_HEIGHT_GU * gridSize - 2, mediaHeightOnScreen);
      return { width: screenWidth / scale, height: screenHeight / scale };
    }
  },
  toolbar: [
    { id: 'color', section: 'more', order: 100 }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { color: typeof card }
}

export default card;
