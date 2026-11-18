import {
  areItemColorsEqual,
  isItemAccentColor,
  isNoteBackgroundColor
} from './itemColor';

const isRecord = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeAccent = (value: any) => value == null ? null : isItemAccentColor(value) ? value : undefined;

export function isValidItemPasteStyle(style: any) {
  if (!isRecord(style)) return false;
  const keys = Object.keys(style);
  if (style.type === 'note') {
    return keys.every((key): boolean => key === 'type' || key === 'backgroundColor' || key === 'color')
      && Object.hasOwn(style, 'backgroundColor') && isNoteBackgroundColor(style.backgroundColor)
      && Object.hasOwn(style, 'color') && (style.color === null || isItemAccentColor(style.color));
  }
  if (style.type === 'todo') {
    return keys.every((key): boolean => key === 'type' || key === 'color')
      && Object.hasOwn(style, 'color') && (style.color === null || isItemAccentColor(style.color));
  }
  return false;
}

/** Return the supported style fields for the first copied item. */
export function getItemPasteStyle(item: any) {
  const data = item?.data;
  if (!isRecord(data)) return null;

  if (item.type === 'note') {
    const backgroundColor = data.backgroundColor == null ? null : data.backgroundColor;
    const color = safeAccent(data.color);
    if (!isNoteBackgroundColor(backgroundColor) || color === undefined) return null;
    return { type: 'note', backgroundColor, color };
  }

  if (item.type === 'todo') {
    const color = safeAccent(data.color);
    return color === undefined ? null : { type: 'todo', color };
  }

  return null;
}

/** Return the type-specific style patch, or null when the pair is unsupported. */
export function getPasteStylePatch(sourceStyle: any, target: any) {
  if (!isValidItemPasteStyle(sourceStyle) || !isRecord(target?.data)) return null;

  if (sourceStyle.type === 'note' && target.type === 'note') {
    return { backgroundColor: sourceStyle.backgroundColor, color: sourceStyle.color };
  }
  if (sourceStyle.type === 'note' && target.type === 'todo') {
    const color = isItemAccentColor(sourceStyle.backgroundColor)
      ? sourceStyle.backgroundColor
      : sourceStyle.color;
    return { color };
  }
  if (sourceStyle.type === 'todo' && target.type === 'todo') {
    return { color: sourceStyle.color };
  }
  if (sourceStyle.type === 'todo' && target.type === 'note' && sourceStyle.color) {
    return { backgroundColor: sourceStyle.color };
  }

  return null;
}

export function hasPasteStyleChange(target: any, sourceStyle: any) {
  const patch = getPasteStylePatch(sourceStyle, target);
  return Boolean(patch && Object.entries(patch).some(([field, value]) => (
    !areItemColorsEqual(target.data[field] ?? null, value ?? null)
  )));
}

/** Apply a supported style patch without replacing item identity or content. */
export function applyPasteStyle(target: any, sourceStyle: any, now = Date.now()) {
  const patch = getPasteStylePatch(sourceStyle, target);
  if (!patch || !hasPasteStyleChange(target, sourceStyle)) return target;

  return {
    ...target,
    data: { ...target.data, ...patch, modifiedAt: now }
  };
}
