import { createId } from '../id';
import { COLOR_SWATCH_MIN_WIDTH_GU, createColorSwatchData } from './colorSwatch';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, isValidBoardCoverImageUrl } from './containerContent';
import { ITEM_ACCENT_PRESETS } from './itemColor';
import { normalizeItemContent } from './itemContent';
import { canBeColumnCard } from './itemTypes';
import { keepSectionRenderableArrows } from './boardItems';
import { validateImportedItems } from './itemValidation';
import { LINE_WEIGHTS, MAX_LINE_LABEL_LENGTH } from './lineStyle';
import { MAX_ITEM_DATA_BYTES } from './limits';
import { isSafeNoteLink, NOTE_TEXT_COLORS, validateNoteContent } from './noteContent';

interface NoteMark { type: string; attrs?: Record<string, string> }
interface NoteNode { type: string; text?: string; attrs?: Record<string, unknown>; marks?: NoteMark[]; content?: NoteNode[] }
type ArchiveItem = Record<string, unknown>;

export interface ConvertedCommentPost {
  itemId: string;
  cardId?: string;
  messageId: string;
  content: { type: 'doc'; content: NoteNode[] };
}

export interface ConvertedChildBoard {
  boardId: string;
  title: string;
  items: ArchiveItem[];
  commentPosts: ConvertedCommentPost[];
  isTemplate?: boolean;
}

export interface ConvertedArchiveResult {
  title: string;
  items: ArchiveItem[];
  commentPosts: ConvertedCommentPost[];
  childBoards: ConvertedChildBoard[];
  boardCount: number;
  itemCount: number;
}

export interface ArchiveConvertOptions {
  authorId?: string;
  authorName?: string;
  rootBoardId?: string;
  attachmentIdByAssetId?: Record<string, string>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const isMilaboardArchive = (value: unknown): value is Record<string, unknown> & { board: Record<string, unknown> } =>
  isObject(value)
  && value.format === 'milaboard-archive'
  && value.schemaVersion === 1
  && isObject(value.board)
  && Array.isArray(value.board.items);

const ELEMENT_COLOR_VAR_HEX: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const preset of ITEM_ACCENT_PRESETS) {
    const key = preset.name.toLowerCase().replace(/\s+/g, '-');
    map[key] = preset.value.toLowerCase();
  }
  if (map.gray) map.grey = map.gray;
  return map;
})();

const NAMED_CSS_COLOR_HEX: Record<string, string> = {
  ...ELEMENT_COLOR_VAR_HEX,
  red: NOTE_TEXT_COLORS.red,
  orange: NOTE_TEXT_COLORS.orange,
  green: NOTE_TEXT_COLORS.green,
  blue: NOTE_TEXT_COLORS.blue,
  grey: NOTE_TEXT_COLORS.grey,
  gray: NOTE_TEXT_COLORS.grey,
};

const rgbToHex = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const named = NAMED_CSS_COLOR_HEX[trimmed.toLowerCase()];
  if (named) return named;
  const varMatch = trimmed.match(/^var\(\s*--([a-z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/i);
  if (varMatch) {
    const varName = varMatch[1].toLowerCase();
    const elementPrefix = 'color-element-';
    if (varName.startsWith(elementPrefix)) {
      const presetHex = ELEMENT_COLOR_VAR_HEX[varName.slice(elementPrefix.length)];
      if (presetHex) return presetHex;
    }
    if (varMatch[2]) return rgbToHex(varMatch[2]);
    return undefined;
  }
  const match = trimmed.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (!match) return undefined;
  const hex = [match[1], match[2], match[3]]
    .map(part => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
};

const stripControlChars = (value: string): string => {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f))) {
      out += value[i];
    }
  }
  return out;
};

const sanitizeSingleLine = (value: unknown, maxLength: number): string => {
  if (typeof value !== 'string') return '';
  return stripControlChars(value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLength);
};

const textToNoteDoc = (rawText: unknown): { type: 'doc'; content: NoteNode[] } => {
  const cleaned = typeof rawText === 'string' ? stripControlChars(rawText).replace(/\r\n?/g, '\n') : '';
  if (!cleaned) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }
  const lines = cleaned.split('\n');
  const content = lines.map(line => (
    line.length > 0
      ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
      : { type: 'paragraph' }
  ));
  return { type: 'doc', content };
};

const mapCssColorToNoteTextColor = (cssColor: string | null | undefined): string | null => {
  if (typeof cssColor !== 'string') return null;
  const normalizedName = cssColor.trim().toLowerCase();
  const directKey = normalizedName === 'gray' ? 'grey' : normalizedName;
  if (directKey && directKey !== 'default' && Object.hasOwn(NOTE_TEXT_COLORS, directKey)) {
    return directKey;
  }
  const hex = rgbToHex(cssColor);
  if (!hex) return null;
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  // Ignore near-white or near-black default theme text colors.
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const spread = max - min;
  if (spread < 24 && (max > 210 || max < 65)) return null;

  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const [key, candidateHex] of Object.entries(NOTE_TEXT_COLORS)) {
    if (!candidateHex) continue;
    const cr = Number.parseInt(candidateHex.slice(1, 3), 16);
    const cg = Number.parseInt(candidateHex.slice(3, 5), 16);
    const cb = Number.parseInt(candidateHex.slice(5, 7), 16);
    const dist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = key;
    }
  }
  return bestKey;
};

const inlineMarkTypes = new Map([
  ['STRONG', 'bold'], ['B', 'bold'], ['EM', 'italic'], ['I', 'italic'],
  ['U', 'underline'], ['S', 'strike'], ['STRIKE', 'strike'], ['DEL', 'strike'], ['CODE', 'code'],
]);

const htmlToNoteDoc = (rawHtml: unknown, rawText: unknown): { type: 'doc'; content: NoteNode[] } => {
  if (typeof rawHtml !== 'string' || !rawHtml.trim() || typeof DOMParser === 'undefined') {
    return textToNoteDoc(rawText);
  }
  try {
    const parsed = new DOMParser().parseFromString(rawHtml, 'text/html');
    const collectInline = (node: Node, marks: NoteMark[]): NoteNode[] => {
      if (node.nodeType === 3) {
        const text = stripControlChars(node.textContent || '');
        if (!text) return [];
        return [marks.length > 0 ? { type: 'text', text, marks: [...marks] } : { type: 'text', text }];
      }
      if (node.nodeType !== 1) return [];
      const el = node as Element;
      const tag = el.tagName.toUpperCase();
      if (tag === 'BR') {
        return el.classList.contains('ProseMirror-trailingBreak') ? [] : [{ type: 'hardBreak' }];
      }
      const nextMarks = [...marks];
      const pushMark = (mark: NoteMark) => {
        if (!nextMarks.some(existing => existing.type === mark.type)) nextMarks.push(mark);
      };
      const markType = inlineMarkTypes.get(tag);
      if (markType) pushMark({ type: markType });
      else if (tag === 'A') {
        const href = el.getAttribute('href')?.trim() || '';
        if (isSafeNoteLink(href)) pushMark({ type: 'link', attrs: { href } });
      }
      const inlineColor = (el as HTMLElement).style?.color || el.getAttribute('data-color');
      const mappedTextColor = mapCssColorToNoteTextColor(inlineColor);
      if (mappedTextColor) pushMark({ type: 'textColor', attrs: { color: mappedTextColor } });
      const out: NoteNode[] = [];
      for (const child of Array.from(el.childNodes)) {
        out.push(...collectInline(child, nextMarks));
      }
      return out;
    };

    const makeParagraph = (inlineNodes: NoteNode[]) => (
      inlineNodes.length > 0 ? { type: 'paragraph', content: inlineNodes } : { type: 'paragraph' }
    );

    const convertList = (el: Element, tag: string): NoteNode | null => {
      const listItems: NoteNode[] = [];
      for (const li of Array.from(el.children)) {
        if (li.tagName.toUpperCase() !== 'LI') continue;
        const liBlocks = convertBlocks(li);
        listItems.push({ type: 'listItem', content: liBlocks.length > 0 ? liBlocks : [{ type: 'paragraph' }] });
      }
      if (!listItems.length) return null;
      return tag === 'OL'
        ? { type: 'orderedList', attrs: { start: 1 }, content: listItems }
        : { type: 'bulletList', content: listItems };
    };

    const appendParagraphBlocks = (el: Element, blocks: NoteNode[]) => {
      const hasBlockChild = Array.from(el.children).some(c =>
        ['P', 'DIV', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'HR'].includes(c.tagName.toUpperCase())
      );
      if (hasBlockChild) {
        blocks.push(...convertBlocks(el));
      } else {
        blocks.push(makeParagraph(collectInline(el, [])));
      }
    };

    const convertBlocks = (parent: Element): NoteNode[] => {
      const blocks: NoteNode[] = [];
      let pendingInline: NoteNode[] = [];
      const flushInline = () => {
        if (pendingInline.length > 0) {
          blocks.push(makeParagraph(pendingInline));
          pendingInline = [];
        }
      };

      for (const child of Array.from(parent.childNodes)) {
        if (child.nodeType === 3) {
          const text = stripControlChars(child.textContent || '');
          if (text.trim()) pendingInline.push({ type: 'text', text });
          continue;
        }
        if (child.nodeType !== 1) continue;
        const el = child as Element;
        const tag = el.tagName.toUpperCase();

        if (tag === 'P' || tag === 'DIV') {
          flushInline();
          appendParagraphBlocks(el, blocks);
        } else if (/^H[1-6]$/.test(tag)) {
          flushInline();
          const level = Math.min(2, Number(tag.slice(1)));
          const inline = collectInline(el, []);
          blocks.push(inline.length > 0 ? { type: 'heading', attrs: { level }, content: inline } : { type: 'heading', attrs: { level } });
        } else if (['UL', 'OL'].includes(tag)) {
          flushInline();
          const list = convertList(el, tag);
          if (list) blocks.push(list);
        } else if (tag === 'BLOCKQUOTE') {
          flushInline();
          const quoteBlocks = convertBlocks(el);
          blocks.push({ type: 'blockquote', content: quoteBlocks.length > 0 ? quoteBlocks : [{ type: 'paragraph' }] });
        } else if (tag === 'HR') {
          flushInline();
          blocks.push({ type: 'horizontalRule' });
        } else {
          pendingInline.push(...collectInline(el, []));
        }
      }
      flushInline();
      return blocks;
    };

    const content = convertBlocks(parsed.body);
    const doc = { type: 'doc' as const, content: content.length > 0 ? content : [{ type: 'paragraph' }] };
    if (!validateNoteContent(doc)) {
      return doc;
    }
  } catch {
    // Fall back to plain text conversion when HTML cannot be parsed.
  }
  return textToNoteDoc(rawText);
};

const pickLineWeight = (raw: unknown): number => {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : 2;
  let best: number = LINE_WEIGHTS[0];
  let bestDist = Math.abs(num - best);
  for (const candidate of LINE_WEIGHTS) {
    const dist = Math.abs(num - candidate);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
};

const validDimension = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;

const finiteNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

type ArchiveDimensions = { width?: number; height?: number };

const convertTextCard = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions, type: 'note' | 'document'): ArchiveItem => {
  const title = type === 'document' ? sanitizeSingleLine(data.title, 200) || 'Untitled Document' : undefined;
  const accentColor = rgbToHex(data.accentColor);
  const backgroundColor = data.transparent ? 'transparent' : rgbToHex(data.backgroundColor);
  return {
    ...base,
    type,
    data: {
      ...(title === undefined ? {} : { title }),
      content: htmlToNoteDoc(data.html, data.text),
      ...(accentColor ? { color: accentColor } : {}),
      ...(backgroundColor ? { backgroundColor } : {}),
      ...dimensions,
      ...(type === 'note' ? { autoHeight: true } : {}),
    },
  };
};

const trimmedText = (value: unknown) => typeof value === 'string' ? value.trim() : '';

const archiveCaption = (text: string) => text ? { caption: textToNoteDoc(text), showCaption: true } : {};
const readCaptionText = (value: unknown) => typeof value === 'string' ? stripControlChars(value).trim() : '';

const convertLink = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions): ArchiveItem => {
  const url = trimmedText(data.url);
  const image = trimmedText(data.image);
  const rawIcon = typeof data.icon === 'string' ? data.icon.trim() : (typeof data.favicon === 'string' ? data.favicon.trim() : '');
  const icon = isValidBoardCoverImageUrl(rawIcon) ? rawIcon : '';
  const title = sanitizeSingleLine(data.title, 300);
  const description = sanitizeSingleLine(data.description, 1000);
  const siteName = sanitizeSingleLine(data.siteName, 200);
  const captionText = readCaptionText(data.caption);
  const accentColor = rgbToHex(data.accentColor);
  return {
    ...base,
    type: 'link',
    data: {
      url,
      ...(icon ? { icon } : {}),
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(siteName ? { siteName } : {}),
      ...(image ? { image, mediaType: 'IMAGE', showMedia: true } : { mediaType: 'NO_MEDIA' }),
      ...archiveCaption(captionText),
      ...(accentColor ? { color: accentColor } : {}),
      ...dimensions,
    },
  };
};

const convertFile = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions, options: ArchiveConvertOptions): ArchiveItem => {
  const url = trimmedText(data.url);
  const title = sanitizeSingleLine(data.filename || data.alt, 255);
  const captionText = readCaptionText(data.caption);
  const attachmentId = typeof data.assetId === 'string'
    ? options.attachmentIdByAssetId?.[data.assetId]
    : undefined;
  const details = {
    ...(title ? { title } : {}),
    ...archiveCaption(captionText),
    ...dimensions,
  };
  if (!attachmentId && url) {
    return {
      ...base,
      type: 'link',
      data: { url, image: url, mediaType: 'IMAGE', showMedia: true, ...details },
    };
  }
  return {
    ...base,
    type: 'file',
    data: { attachmentId: attachmentId || null, ...details },
  };
};

const convertTodo = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions): ArchiveItem => {
  const rawTasks = Array.isArray(data.tasks) ? data.tasks : [];
  const tasks = rawTasks
    .map((task: unknown) => {
      const text = isObject(task) && typeof task.text === 'string' ? stripControlChars(task.text).trim() : '';
      if (!text) return null;
      return {
        id: createId(),
        text,
        completed: Boolean(isObject(task) && task.completed),
      };
    })
    .filter(Boolean);
  const title = sanitizeSingleLine(data.title, 200);
  const accentColor = rgbToHex(data.accentColor);
  return {
    ...base,
    type: 'todo',
    data: {
      tasks,
      ...(title ? { title, showTitle: true } : {}),
      ...(accentColor ? { color: accentColor } : {}),
      ...dimensions,
    },
  };
};

const convertComment = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions, commentPosts: ConvertedCommentPost[], newId: string, parentColumnId?: string): ArchiveItem | null => {
  const rawMessages = Array.isArray(data.messages) && data.messages.length > 0
    ? data.messages
    : (typeof data.text === 'string' && data.text.trim() ? [data.text] : []);
  const cleanedMessages = rawMessages
    .map((msg: unknown) => (typeof msg === 'string' ? stripControlChars(msg).trim() : ''))
    .filter(Boolean);
  if (cleanedMessages.length === 0) return null;
  for (const msg of cleanedMessages) {
    commentPosts.push({
      itemId: parentColumnId || newId,
      ...(parentColumnId ? { cardId: newId } : {}),
      messageId: createId(),
      content: textToNoteDoc(msg),
    });
  }
  const accentColor = rgbToHex(data.accentColor);
  return {
    ...base,
    type: 'comment',
    data: {
      messages: [],
      ...(accentColor ? { color: accentColor } : {}),
      ...dimensions,
    },
  };
};

const convertColor = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions): ArchiveItem | null => {
  const swatch = createColorSwatchData(rgbToHex(data.hex || data.color), 'HEX');
  if (!swatch) return null;
  const caption = sanitizeSingleLine(data.label, 120);
  const { width, height } = dimensions;
  return {
    ...base,
    type: 'color',
    data: {
      ...swatch,
      ...(width ? { width: Math.max(COLOR_SWATCH_MIN_WIDTH_GU, (width + 2) / 10) } : {}),
      ...(width && height ? { media: { width, height } } : {}),
      ...(caption ? { caption: textToNoteDoc(caption), captionModified: true } : {})
    }
  };
};

const convertFallback = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions): ArchiveItem | null => {
  // Fallback for table, draw, or unknown types: preserve readable text as a note
  const fallbackText = typeof data.text === 'string'
    ? data.text
    : Array.isArray(data.rows)
      ? data.rows.map((row: unknown) => (Array.isArray(row) ? row.join(' | ') : '')).filter(Boolean).join('\n')
      : '';
  if (!fallbackText) return null;
  const clipped = fallbackText.slice(0, Math.floor(MAX_ITEM_DATA_BYTES / 2));
  return {
    ...base,
    type: 'note',
    data: {
      content: textToNoteDoc(clipped),
      ...dimensions,
      autoHeight: true,
    },
  };
};

const isFiniteArchivePoint = (value: unknown): value is { x: number; y: number } =>
  isObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

const archiveArrowOffset = (data: ArchiveItem) => {
  const { start, end, control } = data;
  if (!isFiniteArchivePoint(start) || !isFiniteArchivePoint(end) || !isFiniteArchivePoint(control)) {
    return { x: 0, y: 0 };
  }
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  const x = Math.round((control.x - midX) * 100) / 100;
  const y = Math.round((control.y - midY) * 100) / 100;
  return Math.hypot(x, y) >= 1 ? { x, y } : { x: 0, y: 0 };
};

const archiveArrowEndpoint = (rawId: unknown, point: unknown, idMap: Map<string, string>, x: number, y: number, defaultX: number) => {
  const id = typeof rawId === 'string' ? idMap.get(rawId) ?? null : null;
  if (id) return { id, point: null };
  return {
    id,
    point: {
      x: x + finiteNumber(isObject(point) ? point.x : undefined, defaultX),
      y: y + finiteNumber(isObject(point) ? point.y : undefined, 0),
    },
  };
};

const convertArrow = (data: ArchiveItem, base: ArchiveItem, idMap: Map<string, string>, x: number, y: number): ArchiveItem => {
  const start = archiveArrowEndpoint(data.startItemId, data.start, idMap, x, y, 0);
  const end = archiveArrowEndpoint(data.endItemId, data.end, idMap, x, y, 120);
  const label = sanitizeSingleLine(data.label, MAX_LINE_LABEL_LENGTH);
  const startArrow = Boolean(data.startMarker);
  const endArrow = data.endMarker !== undefined ? Boolean(data.endMarker) : !startArrow;
  const cpOffset = archiveArrowOffset(data);
  return {
    ...base,
    type: 'arrow',
    data: {
      startId: start.id,
      startPoint: start.point,
      endId: end.id,
      endPoint: end.point,
      cpOffset,
      startArrow,
      endArrow,
      lineWeight: pickLineWeight(data.strokeWidth),
      ...(label ? { lineLabel: label, lineLabelEnabled: true } : {}),
    },
  };
};

type PendingChild = { newBoardId: string; archiveBoardId: string; isTemplate?: boolean };
type BoardContext = { newBoardId?: string; title: string };

export const convertMilaboardArchive = (
  archive: Record<string, unknown>,
  options: ArchiveConvertOptions = {}
): ConvertedArchiveResult => {
  if (!isMilaboardArchive(archive)) {
    throw new Error('Invalid Milaboard archive file.');
  }

  const archiveBoards: Record<string, unknown> = isObject(archive.boards) ? archive.boards : {};
  const childBoards: ConvertedChildBoard[] = [];
  const visitedArchiveBoardIds = new Set<string>();
  const archiveBoardIdToNewBoardId = new Map<string, string>();
  let totalItemCount = 0;

  if (typeof archive.board.id === 'string' && typeof options.rootBoardId === 'string' && options.rootBoardId) {
    archiveBoardIdToNewBoardId.set(archive.board.id, options.rootBoardId);
  }

  const resolveShortcutTarget = (explicitTarget: string | undefined, childBoardId: string | undefined, type: 'board' | 'shortcut', label: string, currentBoardContext: BoardContext) => {
    // Resolve shortcuts pointing to an already-imported board or to the current board itself.
    if (explicitTarget) {
      return archiveBoardIdToNewBoardId.get(explicitTarget);
    }
    if (type === 'shortcut' && childBoardId && archiveBoardIdToNewBoardId.has(childBoardId)) {
      return archiveBoardIdToNewBoardId.get(childBoardId);
    }
    if (
      !childBoardId
      && currentBoardContext.newBoardId
      && label
      && label.toLowerCase() === currentBoardContext.title.trim().toLowerCase()
    ) {
      return currentBoardContext.newBoardId;
    }
    return undefined;
  };

  const convertBoardReference = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions, type: 'board' | 'shortcut', newId: string, pendingChildren: PendingChild[], currentBoardContext: BoardContext): ArchiveItem => {
    const color = rgbToHex(data.iconBackgroundColor) || DEFAULT_BOARD_COLOR;
    const secondaryColor = rgbToHex(data.iconColor);
    const coverAttachmentId = typeof data.coverImageAssetId === 'string'
      ? options.attachmentIdByAssetId?.[data.coverImageAssetId]
      : undefined;
    const coverImage = !coverAttachmentId && isValidBoardCoverImageUrl(data.coverImage)
      ? data.coverImage.trim()
      : undefined;
    const label = sanitizeSingleLine(data.title, 200);
    const explicitTarget = typeof data.targetBoardId === 'string' ? data.targetBoardId : undefined;
    const childBoardId = typeof data.childBoardId === 'string' ? data.childBoardId : undefined;

    const resolvedShortcutTargetId = resolveShortcutTarget(explicitTarget, childBoardId, type, label, currentBoardContext);
    const details = {
      label,
      color,
      ...(secondaryColor ? { secondaryColor } : {}),
      icon: DEFAULT_BOARD_ICON,
      ...(coverAttachmentId ? { coverAttachmentId } : (coverImage ? { coverImage } : {})),
      ...dimensions,
    };
    if (resolvedShortcutTargetId) {
      return { ...base, type: 'shortcut', data: { targetBoardId: resolvedShortcutTargetId, ...details } };
    }

    if (childBoardId && archiveBoards[childBoardId]) {
      archiveBoardIdToNewBoardId.set(childBoardId, newId);
      pendingChildren.push({ newBoardId: newId, archiveBoardId: childBoardId, isTemplate: Boolean(data.isTemplate) });
    }
    return { ...base, type: 'board', data: details };
  };

  const convertColumn = (data: ArchiveItem, base: ArchiveItem, dimensions: ArchiveDimensions, idMap: Map<string, string>, pendingChildren: PendingChild[], commentPosts: ConvertedCommentPost[], currentBoardContext: BoardContext, newId: string): ArchiveItem => {
    const rawCards = Array.isArray(data.cards) ? data.cards : [];
    const cards: ArchiveItem[] = [];
    for (const rawCard of rawCards) {
      const convertedCard = convertItem(rawCard, idMap, true, pendingChildren, commentPosts, currentBoardContext, newId);
      if (convertedCard && canBeColumnCard(convertedCard)) {
        cards.push(convertedCard);
      }
    }
    const accentColor = rgbToHex(data.accentColor);
    const backgroundColor = rgbToHex(data.backgroundColor);
    return {
      ...base,
      type: 'column',
      data: {
        title: sanitizeSingleLine(data.title, 200),
        collapsed: Boolean(data.collapsed),
        ...(accentColor ? { color: accentColor } : {}),
        ...(backgroundColor ? { backgroundColor } : {}),
        cards,
        ...dimensions,
      },
    };
  };

  type ItemConversion = {
    data: ArchiveItem; base: ArchiveItem; dimensions: ArchiveDimensions;
    idMap: Map<string, string>; x: number; y: number;
    pendingChildren: PendingChild[]; commentPosts: ConvertedCommentPost[];
    currentBoardContext: BoardContext; newId: string; parentColumnId?: string;
  };

  const convertReference = (type: 'board' | 'shortcut') =>
    ({ data, base, dimensions, newId, pendingChildren, currentBoardContext }: ItemConversion) =>
      convertBoardReference(data, base, dimensions, type, newId, pendingChildren, currentBoardContext);

  const archiveItemConverters = new Map<string, (item: ItemConversion) => ArchiveItem | null>([
    ['note', ({ data, base, dimensions }) => convertTextCard(data, base, dimensions, 'note')],
    ['document', ({ data, base, dimensions }) => convertTextCard(data, base, dimensions, 'document')],
    ['board', convertReference('board')],
    ['shortcut', convertReference('shortcut')],
    ['column', ({ data, base, dimensions, idMap, pendingChildren, commentPosts, currentBoardContext, newId }) =>
      convertColumn(data, base, dimensions, idMap, pendingChildren, commentPosts, currentBoardContext, newId)],
    ['arrow', ({ data, base, idMap, x, y }) => convertArrow(data, base, idMap, x, y)],
    ['link', ({ data, base, dimensions }) => convertLink(data, base, dimensions)],
    ['file', ({ data, base, dimensions }) => convertFile(data, base, dimensions, options)],
    ['todo', ({ data, base, dimensions }) => convertTodo(data, base, dimensions)],
    ['comment', ({ data, base, dimensions, commentPosts, newId, parentColumnId }) =>
      convertComment(data, base, dimensions, commentPosts, newId, parentColumnId)],
    ['color', ({ data, base, dimensions }) => convertColor(data, base, dimensions) ?? convertFallback(data, base, dimensions)],
  ]);

  const convertItem = (
    raw: unknown,
    idMap: Map<string, string>,
    nested: boolean,
    pendingChildren: PendingChild[],
    commentPosts: ConvertedCommentPost[],
    currentBoardContext: BoardContext,
    parentColumnId?: string
  ): ArchiveItem | null => {
    if (!isObject(raw) || typeof raw.type !== 'string') return null;
    const data = isObject(raw.data) ? raw.data : {};
    const newId = (typeof raw.id === 'string' && idMap.get(raw.id)) || createId();
    const x = finiteNumber(raw.x, 40);
    const y = finiteNumber(raw.y, 40);
    const width = validDimension(raw.width);
    const height = validDimension(raw.height);
    const base = nested ? { id: newId } : { id: newId, x, y };
    const dimensions = { ...(width ? { width } : {}), ...(height ? { height } : {}) };

    if (nested && (raw.type === 'arrow' || raw.type === 'column')) return convertFallback(data, base, dimensions);
    const converter = archiveItemConverters.get(raw.type);
    if (converter) return converter({ data, base, dimensions, idMap, x, y, pendingChildren, commentPosts, currentBoardContext, newId, parentColumnId });
    return convertFallback(data, base, dimensions);
  };

const convertBoard = (
  sourceBoard: Record<string, unknown>,
  currentNewBoardId?: string
  ): { items: ArchiveItem[]; commentPosts: ConvertedCommentPost[]; pendingChildren: PendingChild[] } => {
  const rawItems = Array.isArray(sourceBoard.items) ? sourceBoard.items : [];
  const idMap = new Map<string, string>();
  for (const rawItem of rawItems) {
    if (isObject(rawItem) && typeof rawItem.id === 'string') {
      idMap.set(rawItem.id, createId());
    }
  }

  const currentBoardContext = {
    newBoardId: currentNewBoardId,
    title: typeof sourceBoard.title === 'string' ? sourceBoard.title : '',
  };

  for (const rawItem of rawItems) {
    const data = isObject(rawItem?.data) ? rawItem.data : {};
    if (rawItem?.type === 'board' && typeof data.childBoardId === 'string'
        && archiveBoards[data.childBoardId] && typeof rawItem.id === 'string') {
      archiveBoardIdToNewBoardId.set(data.childBoardId, idMap.get(rawItem.id)!);
    }
  }

  const pendingChildren: PendingChild[] = [];
  const commentPosts: ConvertedCommentPost[] = [];
  const convertedItems: Parameters<typeof keepSectionRenderableArrows>[0] = [];
  for (const rawItem of rawItems) {
    const item = convertItem(rawItem, idMap, false, pendingChildren, commentPosts, currentBoardContext);
    if (!item) continue;
    const normalized = normalizeItemContent(item);
    if (normalized) convertedItems.push(normalized as Parameters<typeof keepSectionRenderableArrows>[0][number]);
  }

  // Create target items before arrows that reference them.
  convertedItems.sort((a, b) => (a.type === 'arrow' ? 1 : 0) - (b.type === 'arrow' ? 1 : 0));

  const renderableItems = keepSectionRenderableArrows(convertedItems);
  const validationError = validateImportedItems(renderableItems);
  if (validationError) {
    throw new Error(`Board "${sourceBoard.title || 'Untitled'}" failed validation: ${validationError}`);
  }

  totalItemCount += renderableItems.length;
  return { items: renderableItems, commentPosts, pendingChildren };
};

if (typeof archive.board.id === 'string') {
  visitedArchiveBoardIds.add(archive.board.id);
}
const rootResult = convertBoard(archive.board, options.rootBoardId);

// BFS queue ensures parent boards are always created before their child boards.
const queue = [...rootResult.pendingChildren];
while (queue.length > 0) {
  const next = queue.shift()!;
  if (visitedArchiveBoardIds.has(next.archiveBoardId)) continue;
  const sourceChild = archiveBoards[next.archiveBoardId];
  if (!isObject(sourceChild)) continue;
  visitedArchiveBoardIds.add(next.archiveBoardId);

  const convertedChild = convertBoard(sourceChild, next.newBoardId);
  const isTemplate = Boolean(next.isTemplate || sourceChild.isTemplate);
  childBoards.push({
    boardId: next.newBoardId,
    title: typeof sourceChild.title === 'string' ? sourceChild.title : 'Untitled Board',
    items: convertedChild.items,
    commentPosts: convertedChild.commentPosts,
    ...(isTemplate ? { isTemplate: true } : {}),
  });
  for (const grandchild of convertedChild.pendingChildren) {
    queue.push(grandchild);
  }
}

return {
  title: typeof archive.board.title === 'string' ? archive.board.title : 'Imported Board',
  items: rootResult.items,
  commentPosts: rootResult.commentPosts,
  childBoards,
  boardCount: 1 + childBoards.length,
  itemCount: totalItemCount,
};
};
