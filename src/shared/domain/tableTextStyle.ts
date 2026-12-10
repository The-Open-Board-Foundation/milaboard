import { createNoteContent, getNoteText, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from './noteContent';

const hasOwn = (value: unknown, key: PropertyKey) => Object.hasOwn(value as object, key);
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isTextColorName = (value: unknown): value is string => typeof value === 'string' && value !== 'default'
  && hasOwn(NOTE_TEXT_COLORS, value) && (NOTE_TEXT_COLORS as Record<string, string | null>)[value] !== null;
const isHighlightName = (value: unknown): value is string => typeof value === 'string' && value !== 'none'
  && hasOwn(NOTE_HIGHLIGHT_COLORS, value) && (NOTE_HIGHLIGHT_COLORS as Record<string, string | null>)[value] !== null;

/** Normalize a blank-cell typing style without dropping independent valid marks. */
export const normalizeTableCellTextStyle = (input: unknown) => {
  const style = isRecord(input) ? input : {};
  return ({
  bold: style?.bold === true,
  textColor: isTextColorName(style?.textColor) ? style?.textColor : null,
  highlight: isHighlightName(style?.highlight) ? style?.highlight : null
  });
};

const collectTextMarkValues = (node: unknown, markType: string, values: (string | null)[]) => {
  if (!isRecord(node)) return;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) {
    const mark = Array.isArray(node.marks) ? node.marks.find((entry: unknown) => isRecord(entry) && entry.type === markType) : null;
    const attrs = isRecord(mark) && isRecord(mark.attrs) ? mark.attrs : null;
    const rawValue = typeof attrs?.color === 'string' ? attrs.color : null;
    const value = rawValue === 'default' || rawValue === 'none' ? null : rawValue;
    values.push(value);
    return;
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectTextMarkValues(child, markType, values);
  }
};

const hasReadableText = (node: unknown) => {
  if (!isRecord(node)) return false;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) return true;
  return Array.isArray(node.content) && node.content.some(hasReadableText);
};

const collectTextBold = (node: unknown, values: boolean[]) => {
  if (!isRecord(node)) return;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) {
    values.push(Array.isArray(node.marks) && node.marks.some((mark: unknown) => isRecord(mark) && mark.type === 'bold'));
    return;
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectTextBold(child, values);
  }
};

const aggregate = <T,>(values: T[]) => {
  if (values.length === 0) return null;
  return values.every((value: unknown) => value === values[0]) ? values[0] : 'mixed';
};

/** Return uniform bold state for text, or the stored typing style for a blank cell. */
export const getTableCellBold = (input: unknown) => {
  const cell = isRecord(input) ? input : {};
  const values: boolean[] = [];
  collectTextBold(cell?.content, values);
  if (values.length === 0) return cell?.emptyBold === true;
  return aggregate(values);
};

/** Return uniform text-color palette name, blank typing style, or `mixed`. */
export const getTableCellTextColor = (input: unknown) => {
  const cell = isRecord(input) ? input : {};
  const values: (string | null)[] = [];
  collectTextMarkValues(cell?.content, 'textColor', values);
  if (values.length === 0) return isTextColorName(cell?.emptyTextColor) ? cell?.emptyTextColor : null;
  const value = aggregate(values);
  return value === 'mixed' || value === null || isTextColorName(value) ? value : null;
};

/** Return uniform highlight palette name, blank typing style, or `mixed`. */
export const getTableCellHighlight = (input: unknown) => {
  const cell = isRecord(input) ? input : {};
  const values: (string | null)[] = [];
  collectTextMarkValues(cell?.content, 'highlight', values);
  if (values.length === 0) return isHighlightName(cell?.emptyHighlight) ? cell?.emptyHighlight : null;
  const value = aggregate(values);
  return value === 'mixed' || value === null || isHighlightName(value) ? value : null;
};

/** Read all supported text styles for a table cell. */
export const getTableCellTextStyle = (cell: unknown) => ({
  bold: getTableCellBold(cell),
  textColor: getTableCellTextColor(cell),
  highlight: getTableCellHighlight(cell)
});

const replaceTextMark = (node: Record<string, unknown>, markType: string, color: unknown) => {
  const marks = Array.isArray(node.marks) ? node.marks : [];
  const existingIndex = marks.findIndex((mark: unknown) => isRecord(mark) && mark.type === markType);
  const existing = existingIndex >= 0 ? marks[existingIndex] : null;
  if (color === null && existingIndex < 0) return node;
  if (color !== null && (markType === 'bold' ? Boolean(existing) : (isRecord(existing) && isRecord(existing.attrs) && existing.attrs.color === color))) return node;
  const nextMarks = marks.filter((mark: unknown) => !isRecord(mark) || mark.type !== markType);
  if (color !== null) {
    const nextMark = markType === 'bold' ? { type: markType } : { type: markType, attrs: { color } };
    if (existingIndex >= 0) nextMarks.splice(Math.min(existingIndex, nextMarks.length), 0, nextMark);
    else nextMarks.push(nextMark);
  }
  const next = { ...node };
  if (nextMarks.length) next.marks = nextMarks;
  else delete next.marks;
  return next;
};

const updateTextMark = (node: unknown, markType: string, color: unknown): unknown => {
  if (!isRecord(node)) return node;
  if (node.type === 'text') return replaceTextMark(node, markType, color);
  if (!Array.isArray(node.content)) return node;
  let changed = false;
  const content = node.content.map((child: unknown) => {
    const next = updateTextMark(child, markType, color);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, content } : node;
};

const removeEmptyFields = (cell: Record<string, unknown> | null | undefined) => {
  const next = { ...cell };
  delete next.emptyBold;
  delete next.emptyTextColor;
  delete next.emptyHighlight;
  return next;
};

const setBlankTextStyles = (cell: Record<string, unknown> | null | undefined, { bold, textColor, highlight }: { bold: unknown; textColor: unknown; highlight: unknown }) => {
  const next = { ...cell };
  if (bold === true) next.emptyBold = true;
  else delete next.emptyBold;
  if (isTextColorName(textColor)) next.emptyTextColor = textColor;
  else delete next.emptyTextColor;
  if (isHighlightName(highlight)) next.emptyHighlight = highlight;
  else delete next.emptyHighlight;
  return next;
};

/** Set bold on every rich-text node, or set the typing style for a blank cell. */
export const setTableCellBold = (cell: unknown, bold: unknown) => {
  if (typeof bold !== 'boolean') throw new TypeError('Table cell bold state must be boolean.');
  const current = isRecord(cell) ? cell : {};
  if (!hasReadableText(current.content)) {
    if (current.emptyBold === (bold ? true : undefined)) return current;
    const next = { ...current };
    if (bold) next.emptyBold = true;
    else delete next.emptyBold;
    return next;
  }
  const content = updateTextMark(current.content, 'bold', bold ? true : null);
  const next = content === current.content ? current : { ...current, content };
  return hasOwn(next, 'emptyBold') || hasOwn(next, 'emptyTextColor') || hasOwn(next, 'emptyHighlight')
    ? removeEmptyFields(next) : next;
};

const requirePaletteName = (value: unknown, valid: (value: unknown) => boolean, label: string) => {
  if (value !== null && !valid(value)) throw new TypeError(`Table cell ${label} is invalid.`);
};

const setCellColorMark = (cell: unknown, markType: string, value: unknown, valid: (value: unknown) => boolean, emptyField: string, removeOtherMark: string | null = null, removeOtherEmpty: string | null = null) => {
  requirePaletteName(value, valid, markType === 'textColor' ? 'text color' : 'highlight');
  const current = isRecord(cell) ? cell : {};
  if (!hasReadableText(current.content)) {
    const next = { ...current };
    if (value === null) delete next[emptyField];
    else next[emptyField] = value;
    if (removeOtherEmpty) delete next[removeOtherEmpty];
    const unchanged = Object.keys(next).length === Object.keys(current).length
      && Object.keys(current).every(key => hasOwn(next, key) && next[key] === current[key]);
    return unchanged ? current : next;
  }
  let content = updateTextMark(current.content, markType, value);
  if (removeOtherMark) content = updateTextMark(content, removeOtherMark, null);
  const next = content === current.content ? current : { ...current, content };
  return hasOwn(next, 'emptyBold') || hasOwn(next, 'emptyTextColor') || hasOwn(next, 'emptyHighlight')
    ? removeEmptyFields(next) : next;
};

/** Apply text color. Selecting a color removes highlight; null clears both. */
export const setTableCellTextColor = (cell: unknown, value: unknown) => {
  return setCellColorMark(cell, 'textColor', value, isTextColorName, 'emptyTextColor', 'highlight', 'emptyHighlight');
};

/** Apply highlight. Selecting a highlight removes text color. */
export const setTableCellHighlight = (cell: unknown, value: unknown) => setCellColorMark(
  cell, 'highlight', value, isHighlightName, 'emptyHighlight',
  value === null ? null : 'textColor', value === null ? null : 'emptyTextColor'
);

/** Replace a scalar/formula value while retaining its uniform text styles. */
export const replaceTableCellText = (cell: unknown, text: unknown) => {
  if (typeof text !== 'string') throw new TypeError('Table cell text must be a string.');
  const current = isRecord(cell) ? cell : {};
  const style = getTableCellTextStyle(current);
  const content = createNoteContent(text);
  if (text.length === 0) {
    return withTableCellContent(current, content, {
      emptyBold: style.bold === true,
      emptyTextColor: style.textColor === 'mixed' ? null : style.textColor,
      emptyHighlight: style.highlight === 'mixed' ? null : style.highlight
    });
  }
  let nextContent: unknown = updateTextMark(content, 'bold', style.bold === true ? true : null);
  if (style.textColor !== 'mixed' && isTextColorName(style.textColor)) {
    nextContent = updateTextMark(nextContent, 'textColor', style.textColor);
  }
  if (style.highlight !== 'mixed' && isHighlightName(style.highlight)) {
    nextContent = updateTextMark(nextContent, 'highlight', style.highlight);
  }
  return withTableCellContent(current, nextContent);
};

/** Replace rich content, retaining typing style only while the new content is blank. */
export const withTableCellContent = (cell: unknown, content: unknown, options: Record<string, unknown> = {}) => {
  if (!isRecord(options)) throw new TypeError('Table cell content options are invalid.');
  if (hasOwn(options, 'emptyBold') && typeof options.emptyBold !== 'boolean') {
    throw new TypeError('Table cell empty bold state must be boolean.');
  }
  if (hasOwn(options, 'emptyTextColor')) requirePaletteName(options.emptyTextColor, (value: unknown) => value === null || isTextColorName(value), 'text color');
  if (hasOwn(options, 'emptyHighlight')) requirePaletteName(options.emptyHighlight, (value: unknown) => value === null || isHighlightName(value), 'highlight');
  const current = isRecord(cell) ? cell : {};
  const next: Record<string, unknown> = { ...current, content };
  if (hasOwn(next, 'autoValueType')
      && getNoteText({ content: current.content }) !== getNoteText({ content })) delete next.autoValueType;
  if (hasReadableText(content)) return removeEmptyFields(next);

  const oldStyle = getTableCellTextStyle(current);
  const requested = {
    bold: hasOwn(options, 'emptyBold') ? options.emptyBold : oldStyle.bold === true,
    textColor: hasOwn(options, 'emptyTextColor') ? options.emptyTextColor : oldStyle.textColor === 'mixed' ? null : oldStyle.textColor,
    highlight: hasOwn(options, 'emptyHighlight') ? options.emptyHighlight : oldStyle.highlight === 'mixed' ? null : oldStyle.highlight
  };
  return setBlankTextStyles(next, requested);
};
