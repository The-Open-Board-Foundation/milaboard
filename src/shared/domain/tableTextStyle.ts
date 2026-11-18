import { createNoteContent, getNoteText, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from './noteContent';

const hasOwn = (value: any, key: any) => Object.hasOwn(value, key);
const isRecord = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isTextColorName = (value: any) => typeof value === 'string' && value !== 'default'
  && hasOwn(NOTE_TEXT_COLORS, value) && (NOTE_TEXT_COLORS as any)[value] !== null;
const isHighlightName = (value: any) => typeof value === 'string' && value !== 'none'
  && hasOwn(NOTE_HIGHLIGHT_COLORS, value) && (NOTE_HIGHLIGHT_COLORS as any)[value] !== null;

/** Normalize a blank-cell typing style without dropping independent valid marks. */
export const normalizeTableCellTextStyle = (style: any) => ({
  bold: style?.bold === true,
  textColor: isTextColorName(style?.textColor) ? style.textColor : null,
  highlight: isHighlightName(style?.highlight) ? style.highlight : null
});

const collectTextMarkValues = (node: any, markType: any, values: any) => {
  if (!isRecord(node)) return;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) {
    const mark = Array.isArray(node.marks) ? node.marks.find((entry: any) => entry?.type === markType) : null;
    const rawValue = typeof mark?.attrs?.color === 'string' ? mark.attrs.color : null;
    const value = rawValue === 'default' || rawValue === 'none' ? null : rawValue;
    values.push(value);
    return;
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectTextMarkValues(child, markType, values);
  }
};

const hasReadableText = (node: any) => {
  if (!isRecord(node)) return false;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) return true;
  return Array.isArray(node.content) && node.content.some(hasReadableText);
};

const collectTextBold = (node: any, values: any) => {
  if (!isRecord(node)) return;
  if (node.type === 'text' && typeof node.text === 'string' && node.text.length > 0) {
    values.push(Array.isArray(node.marks) && node.marks.some((mark: any) => mark?.type === 'bold'));
    return;
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectTextBold(child, values);
  }
};

const aggregate = (values: any) => {
  if (values.length === 0) return null;
  return values.every((value: any) => value === values[0]) ? values[0] : 'mixed';
};

/** Return uniform bold state for text, or the stored typing style for a blank cell. */
export const getTableCellBold = (cell: any) => {
  const values: any[] = [];
  collectTextBold(cell?.content, values);
  if (values.length === 0) return cell?.emptyBold === true;
  return aggregate(values);
};

/** Return uniform text-color palette name, blank typing style, or `mixed`. */
export const getTableCellTextColor = (cell: any) => {
  const values: any[] = [];
  collectTextMarkValues(cell?.content, 'textColor', values);
  if (values.length === 0) return isTextColorName(cell?.emptyTextColor) ? cell.emptyTextColor : null;
  const value = aggregate(values);
  return value === 'mixed' || value === null || isTextColorName(value) ? value : null;
};

/** Return uniform highlight palette name, blank typing style, or `mixed`. */
export const getTableCellHighlight = (cell: any) => {
  const values: any[] = [];
  collectTextMarkValues(cell?.content, 'highlight', values);
  if (values.length === 0) return isHighlightName(cell?.emptyHighlight) ? cell.emptyHighlight : null;
  const value = aggregate(values);
  return value === 'mixed' || value === null || isHighlightName(value) ? value : null;
};

/** Read all supported text styles for a table cell. */
export const getTableCellTextStyle = (cell: any) => ({
  bold: getTableCellBold(cell),
  textColor: getTableCellTextColor(cell),
  highlight: getTableCellHighlight(cell)
});

const updateTextMark = (node: any, markType: any, color: any) => {
  if (!isRecord(node)) return node;
  if (node.type === 'text') {
    const marks = Array.isArray(node.marks) ? node.marks : [];
    const existingIndex = marks.findIndex((mark: any) => mark?.type === markType);
    const existing = existingIndex >= 0 ? marks[existingIndex] : null;
    if (color === null && existingIndex < 0) return node;
    if (color !== null && (markType === 'bold' ? Boolean(existing) : existing?.attrs?.color === color)) return node;
    const nextMarks = marks.filter((mark: any) => mark?.type !== markType);
    if (color !== null) {
      const nextMark = markType === 'bold' ? { type: markType } : { type: markType, attrs: { color } };
      if (existingIndex >= 0) nextMarks.splice(Math.min(existingIndex, nextMarks.length), 0, nextMark);
      else nextMarks.push(nextMark);
    }
    const next = { ...node };
    if (nextMarks.length) next.marks = nextMarks;
    else delete next.marks;
    return next;
  }
  if (!Array.isArray(node.content)) return node;
  let changed = false;
  const content = node.content.map((child: any) => {
    const next = updateTextMark(child, markType, color);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, content } : node;
};

const removeEmptyFields = (cell: any) => {
  const next = { ...cell };
  delete next.emptyBold;
  delete next.emptyTextColor;
  delete next.emptyHighlight;
  return next;
};

const setBlankTextStyles = (cell: any, { bold, textColor, highlight }: any) => {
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
export const setTableCellBold = (cell: any, bold: any) => {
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

const requirePaletteName = (value: any, valid: any, label: any) => {
  if (value !== null && !valid(value)) throw new TypeError(`Table cell ${label} is invalid.`);
};

const setCellColorMark = (cell: any, markType: any, value: any, valid: any, emptyField: any, removeOtherMark: any = null, removeOtherEmpty: any = null) => {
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
export const setTableCellTextColor = (cell: any, value: any) => {
  return setCellColorMark(cell, 'textColor', value, isTextColorName, 'emptyTextColor', 'highlight', 'emptyHighlight');
};

/** Apply highlight. Selecting a highlight removes text color. */
export const setTableCellHighlight = (cell: any, value: any) => setCellColorMark(
  cell, 'highlight', value, isHighlightName, 'emptyHighlight',
  value === null ? null : 'textColor', value === null ? null : 'emptyTextColor'
);

/** Replace a scalar/formula value while retaining its uniform text styles. */
export const replaceTableCellText = (cell: any, text: any) => {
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
  let nextContent = updateTextMark(content, 'bold', style.bold === true ? true : null);
  if (style.textColor !== 'mixed' && isTextColorName(style.textColor)) {
    nextContent = updateTextMark(nextContent, 'textColor', style.textColor);
  }
  if (style.highlight !== 'mixed' && isHighlightName(style.highlight)) {
    nextContent = updateTextMark(nextContent, 'highlight', style.highlight);
  }
  return withTableCellContent(current, nextContent);
};

/** Replace rich content, retaining typing style only while the new content is blank. */
export const withTableCellContent = (cell: any, content: any, options: Record<string, any> = {}) => {
  if (!isRecord(options)) throw new TypeError('Table cell content options are invalid.');
  if (hasOwn(options, 'emptyBold') && typeof options.emptyBold !== 'boolean') {
    throw new TypeError('Table cell empty bold state must be boolean.');
  }
  if (hasOwn(options, 'emptyTextColor')) requirePaletteName(options.emptyTextColor, (value: any) => value === null || isTextColorName(value), 'text color');
  if (hasOwn(options, 'emptyHighlight')) requirePaletteName(options.emptyHighlight, (value: any) => value === null || isHighlightName(value), 'highlight');
  const current = isRecord(cell) ? cell : {};
  const next = { ...current, content };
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
