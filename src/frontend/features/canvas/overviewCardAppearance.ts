import { getColorSwatchHex } from '../../../shared/domain/colorSwatch';
import { getItemAccentColor, getNoteBackgroundColor, getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { getNoteText } from '../../../shared/domain/noteContent';
import { getTodoTaskText } from '../../../shared/domain/todoContent';
import type { OverviewPreview } from './CanvasOverviewPreviews';

export function getOverviewAppearance(item: any) {
  const data = item.data || {};
  const swatch = item.type === 'color' ? getColorSwatchHex(data.color) : null;
  const background = swatch || getNoteBackgroundColor(data.backgroundColor);
  const accent = getItemAccentColor(data.color);
  const text = item.type === 'note' ? getNoteText(data)
    : item.type === 'todo' ? [data.showTitle !== false && data.title, ...(Array.isArray(data.tasks) ? data.tasks.slice(0, 3).map(getTodoTaskText) : [])]
      .filter(Boolean).join('\n') : swatch;
  const preview = text?.trim().slice(0, 160);
  return {
    preview,
    label: preview || (item.type === 'todo' ? 'To-do list' : item.type === 'color' ? 'Color swatch' : 'Note'),
    background,
    foreground: getNoteForegroundColor(background),
    accent
  };
}

// At 20% zoom, standard 14 px card text is 2.8 px at default interface size.
export const OVERVIEW_MAX_ZOOM = 0.2;
// Compact previews replace text when the 14 px preview font is at most 1 px.
export const COMPACT_OVERVIEW_MAX_ZOOM = 1 / 14;
const OVERVIEW_TYPES = new Set(['note', 'todo', 'color']);

export function canRenderOverviewCard(item: any) {
  const data = item.data;
  return OVERVIEW_TYPES.has(item.type) && !data?.attachedComments?.length
    && !Object.keys(data?.reactions ?? {}).length && !data?.labels?.length
    && !(item.type === 'todo' && Array.isArray(data?.tasks)
      && data.tasks.some((task: any) => task?.assigneeIds?.length || task?.due));
}

export function createRasterPreviewReader(resolveDimensions: (item: any, fallbackSize?: number) => { width: number; height: number }) {
  const cache = new WeakMap<object, OverviewPreview>();
  return (item: any) => {
    let preview = cache.get(item);
    if (!preview) {
      const { width, height } = resolveDimensions(item);
      preview = { ...getOverviewAppearance(item), item, x: item.x, y: item.y, width, height };
      cache.set(item, preview);
    }
    return preview;
  };
}
