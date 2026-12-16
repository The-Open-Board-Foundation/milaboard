import { getColorSwatchHex } from '../../../shared/domain/colorSwatch';
import { getItemAccentColor, getNoteBackgroundColor, getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { getNoteText } from '../../../shared/domain/noteContent';
import { getTodoTaskText } from '../../../shared/domain/todoContent';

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
