import type { SearchAttachments } from '../cards/types';
import { getNoteText } from './noteContent';
import { getColorSwatchHex } from './colorSwatch';

export const attachmentOf = (attachments: SearchAttachments | undefined, attachmentId: unknown) => {
  if (typeof attachmentId !== 'string' || !attachmentId || !attachments) return null;
  return attachments instanceof Map ? attachments.get(attachmentId) : attachments[attachmentId] || null;
};

export const getColorSwatchCaptionText = (data: Record<string, unknown>) => getNoteText({ content: data?.caption });

export const getColorSwatchValueText = (data: Record<string, unknown>) => {
  if (!data || data.showColorValue === false || !data.color || typeof data.color !== 'object') return '';
  const color = data.color as Record<string, unknown>;
  if (color.space === 'HEX' && typeof color.value === 'string') return color.value.toUpperCase();
  if (color.space === 'RGB') return `${color.r},${color.g},${color.b}`;
  if (color.space === 'HSL') return `${color.h},${color.s}%,${color.l}%`;
  return getColorSwatchHex(data.color as Parameters<typeof getColorSwatchHex>[0]) || '';
};
