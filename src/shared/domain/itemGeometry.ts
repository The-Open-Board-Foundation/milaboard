import { cardsByType, sharedCards } from '../cards';
import type { GeometryData, GeometryAttachments } from '../cards/types';
import { getSafeItemDimension } from './cardDimensions';

export type { GeometryAttachments } from '../cards/types';
export * from './cardDimensions';
export const isOrdinaryFile = cardsByType.get('file')!.geometry.isOrdinaryFile!;

export const DEFAULT_ITEM_DIMENSIONS: Record<string, { width: number; height: number; widthGU?: number; minHeight?: number }> =
  Object.freeze(Object.fromEntries(sharedCards.map(card => [card.type, card.geometry.defaults])));

export const getDefaultItemDimensions = (type: string) => ({
  ...(DEFAULT_ITEM_DIMENSIONS[type] || DEFAULT_ITEM_DIMENSIONS.note)
});

const getItemGeometryData = (item: string | { type?: string; data?: GeometryData } | GeometryData) => ({
  type: typeof item === 'string' ? item : item?.type,
  data: typeof item === 'object' && item !== null ? (('data' in item && item.data) || item) as GeometryData : {}
});

export const getItemDimensions = (item: string | { type?: string; data?: GeometryData } | GeometryData, fallbackSize = 120, interfaceScale = 1, attachments?: GeometryAttachments) => {
  const { type, data } = getItemGeometryData(item);
  const safeFallbackSize = getSafeItemDimension(fallbackSize, 120);
  const fallback = DEFAULT_ITEM_DIMENSIONS[type || ''] || { width: safeFallbackSize, height: safeFallbackSize };
  const measure = cardsByType.get(type || '')?.geometry.measure;
  const unsorted = typeof item === 'object' && item !== null && 'section' in item && item.section === 'unsorted';
  return measure?.(data, fallback, interfaceScale, attachments, unsorted) ?? {
    width: getSafeItemDimension(data.width, fallback.width),
    height: getSafeItemDimension(data.height, fallback.height)
  };
};
