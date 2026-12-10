import { MAX_ITEM_DATA_BYTES } from './limits';
import { isValidCalloutIcon } from './noteCallout';

export const NOTE_TEXT_COLORS = Object.freeze({
  default: null,
  blue: '#4ebafd',
  green: '#4eb85a',
  orange: '#ff8d22',
  red: '#f52929',
  grey: '#5f6672'
});

export const NOTE_HIGHLIGHT_COLORS = Object.freeze({
  none: null,
  darkgrey: '#000000',
  blue: '#8ae0ff',
  green: '#c9f201',
  yellow: '#ffce26',
  pink: '#ffa4de',
  grey: '#e8e9eb'
});

export const MAX_NOTE_DEPTH = 32;
export const MAX_NOTE_NODES = 5_000;
const MAX_LINK_LENGTH = 2_048;
const MAX_CODE_LANGUAGE_LENGTH = 64;
const MAX_LIST_START = 1_000_000;
const BLOCK_TYPES = new Set<string>(['paragraph', 'heading', 'horizontalRule', 'blockquote', 'callout', 'bulletList', 'orderedList', 'taskList', 'codeBlock']);
const INLINE_TYPES = new Set<string>(['text', 'hardBreak', 'mention', 'boardLink']);
const MARK_TYPES = new Set<string>(['bold', 'italic', 'strike', 'underline', 'code', 'link', 'textColor', 'highlight']);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const keysOnly = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
const utf8Length = (value: string) => new TextEncoder().encode(value).byteLength;
export const isPlainTextNoteWithinLimits = (value: unknown): value is string => {
  if (typeof value !== 'string' || utf8Length(value) > MAX_ITEM_DATA_BYTES) return false;
  let lines = 1;
  let textLines = 0;
  let lineHasText = false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 10 || code === 13) {
      lines += 1;
      if (lineHasText) textLines += 1;
      lineHasText = false;
      if (code === 13 && value.charCodeAt(index + 1) === 10) index += 1;
    } else lineHasText = true;
    if (1 + lines + textLines > MAX_NOTE_NODES) return false;
  }
  if (lineHasText) textLines += 1;
  return 1 + lines + textLines <= MAX_NOTE_NODES;
};
const hasControlChars = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};
const hasMentionControl = (value: string) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
};
const hasMentionLabelControl = hasMentionControl;
const hasMentionIdWhitespaceOrControl = (value: string) => /\s/u.test(value) || hasMentionControl(value);
export const isValidNoteMentionAttrs = (attrs: unknown) => isObject(attrs)
  && keysOnly(attrs, ['userId', 'label'])
  && typeof attrs.userId === 'string' && attrs.userId.length > 0 && attrs.userId.length <= 128
  && !hasMentionIdWhitespaceOrControl(attrs.userId)
  && typeof attrs.label === 'string' && attrs.label.trim().length > 0 && attrs.label.length <= 200
  && !hasMentionLabelControl(attrs.label);

const isValidBoardId = (value: unknown): value is string => typeof value === 'string'
  && value.length >= 1 && value.length <= 128 && /^[0-9A-Za-z_-]+$/.test(value);
const isValidBoardLabel = (value: unknown): value is string => typeof value === 'string'
  && value.trim().length > 0 && utf8Length(value) <= MAX_ITEM_DATA_BYTES && !hasMentionLabelControl(value);

/** Validate the immutable board reference data stored by an inline board link. */
export const isValidNoteBoardLinkAttrs = (attrs: unknown): attrs is { boardId: string; label: string; href: string } => {
  if (!isObject(attrs) || !keysOnly(attrs, ['boardId', 'label', 'href'])
      || !own(attrs, 'boardId') || !own(attrs, 'label') || !own(attrs, 'href')
      || !isValidBoardId(attrs.boardId) || !isValidBoardLabel(attrs.label)
      || !isSafeNoteLink(attrs.href)) return false;
  try {
    const url = new URL(attrs.href);
    return ['http:', 'https:'].includes(url.protocol)
      && !url.search && !url.hash && !attrs.href.includes('?') && !attrs.href.includes('#')
      && url.pathname === `/shared/${encodeURIComponent(attrs.boardId)}`;
  } catch {
    return false;
  }
};

export const createNoteContent = (text = ''): NoteDocument => {
  const value = typeof text === 'string' ? text : '';
  const paragraphs = value.replace(/\r\n?/g, '\n').split('\n').map(line => ({
    type: 'paragraph',
    ...(line ? { content: [{ type: 'text', text: line }] } : {})
  }));
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
};

export const isSafeNoteLink = (href: unknown): href is string => {
  if (typeof href !== 'string' || !href || href.length > MAX_LINK_LENGTH || href.trim() !== href
      || href.startsWith('//') || hasControlChars(href)) return false;
  try {
    const url = new URL(href);
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return false;
    if (url.protocol === 'mailto:') return url.pathname.includes('@') && !url.pathname.startsWith('@');
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
};

const validTextAlignment = (attrs: Record<string, unknown>) =>
  !own(attrs, 'textAlign') || new Set<unknown>(['left', 'center']).has(attrs.textAlign);

const validateTextBlockAttrs = (attrs: Record<string, unknown>, type: string) => {
  if (type === 'paragraph') {
    if (!keysOnly(attrs, ['size', 'textAlign'])) return 'Paragraph attributes are invalid.';
    if (own(attrs, 'size') && !new Set<unknown>(['normal', 'small']).has(attrs.size)) return 'Paragraph size is invalid.';
    if (!validTextAlignment(attrs)) return 'Paragraph alignment is invalid.';
    return null;
  }
  if (type === 'heading') {
    if (!keysOnly(attrs, ['level', 'textAlign'])
        || !own(attrs, 'level') || !new Set<unknown>([1, 2]).has(attrs.level)
        || !validTextAlignment(attrs)) return 'Heading attributes are invalid.';
    return null;
  }
  if (type === 'orderedList') {
    if (!keysOnly(attrs, ['start']) || (own(attrs, 'start')
        && (typeof attrs.start !== 'number' || !Number.isSafeInteger(attrs.start) || attrs.start < 1 || attrs.start > MAX_LIST_START))) return 'Ordered-list attributes are invalid.';
    return null;
  }
  return null;
};

const validateCodeBlockAttrs = (attrs: Record<string, unknown>) => {
  if (!keysOnly(attrs, ['language'])) return 'Code-block attributes are invalid.';
  if (own(attrs, 'language') && attrs.language !== null
      && (typeof attrs.language !== 'string' || attrs.language.length > MAX_CODE_LANGUAGE_LENGTH
        || hasControlChars(attrs.language))) return 'Code-block language is invalid.';
  return null;
};

const requiredAttributeErrors = new Map([
  ['heading', 'Heading attributes are invalid.'],
  ['taskItem', 'Task-item attributes are invalid.']
]);

const validateAttrs = (node: Record<string, unknown>, type: string) => {
  if (!own(node, 'attrs')) return requiredAttributeErrors.get(type) ?? null;
  const attrs = node.attrs;
  if (!isObject(attrs)) return 'Note node attributes are invalid.';
  if (type === 'callout') {
    if (!keysOnly(attrs, ['icon']) || (own(attrs, 'icon') && !isValidCalloutIcon(attrs.icon))) return 'Callout attributes are invalid.';
    return null;
  }
  if (['paragraph', 'heading', 'orderedList'].includes(type)) return validateTextBlockAttrs(attrs, type);
  if (type === 'taskItem') {
    if (!keysOnly(attrs, ['checked']) || typeof attrs.checked !== 'boolean') return 'Task-item attributes are invalid.';
    return null;
  }
  if (type === 'codeBlock') return validateCodeBlockAttrs(attrs);
  return 'This note node does not allow attributes.';
};

const validateMarkAttrs = (type: string, attrs: Record<string, unknown>) => {
  if (type === 'link') {
    if (!keysOnly(attrs, ['href']) || !isSafeNoteLink(attrs.href)) return 'A note link is invalid.';
  } else if (type === 'textColor') {
    if (!keysOnly(attrs, ['color']) || (typeof attrs.color !== 'string' || !Object.hasOwn(NOTE_TEXT_COLORS, attrs.color))) return 'A note text color is invalid.';
  } else if (type === 'highlight') {
    if (!keysOnly(attrs, ['color']) || (typeof attrs.color !== 'string' || !Object.hasOwn(NOTE_HIGHLIGHT_COLORS, attrs.color))) return 'A note highlight is invalid.';
  } else return 'This note mark does not allow attributes.';
  return null;
};

const validateMarks = (marks: unknown) => {
  if (!Array.isArray(marks) || marks.length > MARK_TYPES.size) return 'Note text marks are invalid.';
  const used = new Set<string>();
  for (const mark of marks) {
    if (!isObject(mark) || typeof mark.type !== 'string' || !MARK_TYPES.has(mark.type)
        || !keysOnly(mark, ['type', 'attrs']) || used.has(mark.type)) return 'A note text mark is invalid.';
    used.add(mark.type);
    if (!own(mark, 'attrs')) {
      if (['link', 'textColor', 'highlight'].includes(mark.type)) return 'This note mark requires attributes.';
      continue;
    }
    if (!isObject(mark.attrs)) return 'Note mark attributes are invalid.';
    const error = validateMarkAttrs(mark.type, mark.attrs);
    if (error) return error;
  }
  return null;
};

type NoteValidationState = { nodes: number; textBytes: number };

const childRoles = new Map([
  ['paragraph', 'inline'], ['heading', 'inline'], ['bulletList', 'list'],
  ['orderedList', 'list'], ['taskList', 'taskList'], ['codeBlock', 'textOnly'],
]);

const validateNodeRole = (type: string, role: string) => {
  if (role === 'block' && !BLOCK_TYPES.has(type)) return 'A note block type is invalid.';
  if (role === 'inline' && !INLINE_TYPES.has(type)) return 'A note inline type is invalid.';
  if (role === 'list' && type !== 'listItem') return 'A bullet-list child is invalid.';
  if (role === 'taskList' && type !== 'taskItem') return 'A task-list child is invalid.';
  if (role === 'textOnly' && type !== 'text') return 'A code block can contain text only.';
  return null;
};

const validateTextNode = (node: Record<string, unknown>, state: NoteValidationState, role: string) => {
  if (typeof node.text !== 'string' || !node.text || own(node, 'content') || own(node, 'attrs')) return 'A note text node is invalid.';
  state.textBytes += utf8Length(node.text);
  if (state.textBytes > MAX_ITEM_DATA_BYTES) return 'Note text is too large.';
  if (role === 'textOnly' && Array.isArray(node.marks) && node.marks.some((mark: { type?: string } | null) => mark?.type === 'code')) {
    return 'Code-block text cannot have an inline-code mark.';
  }
  return own(node, 'marks') ? validateMarks(node.marks) : null;
};

const requiredChildTypes = new Set(['blockquote', 'callout', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem']);

const hasNoteChildren = (node: Record<string, unknown>) =>
  own(node, 'content') && Array.isArray(node.content) && node.content.length > 0;

const validateChildContent = (node: Record<string, unknown>, type: string, role: string) => {
  const hasContent = own(node, 'content');
  const hasChildren = hasNoteChildren(node);
  if (type === 'doc') {
    return role === 'root' && hasChildren
      ? null : 'A note document must contain block nodes.';
  }
  if (type === 'hardBreak') return hasContent || own(node, 'attrs') ? 'A hard break is invalid.' : null;
  if (type === 'horizontalRule') return hasContent ? 'A horizontal rule is invalid.' : null;
  if (requiredChildTypes.has(type)) {
    return hasChildren
      ? null : 'This note block must contain child nodes.';
  }
  if (['paragraph', 'heading', 'codeBlock'].includes(type)) {
    if (!hasContent || Array.isArray(node.content)) return null;
    return type === 'codeBlock' ? 'Code-block content is invalid.' : 'Paragraph content is invalid.';
  }
  return 'A note node type is invalid.';
};

const validateListChildren = (children: { type?: string }[], type: string) => {
  if (type !== 'listItem' && type !== 'taskItem') return null;
  if (children[0]?.type !== 'paragraph') return 'A list item must start with a paragraph.';
  if (type === 'listItem' && children.some(child => child?.type === 'taskItem')) return 'A list item cannot contain a task item.';
  return null;
};

const noteReferenceValidators = new Map<string, { valid: (attrs: unknown) => boolean; error: string }>([
  ['mention', { valid: isValidNoteMentionAttrs, error: 'A note mention is invalid.' }],
  ['boardLink', { valid: isValidNoteBoardLinkAttrs, error: 'A note board link is invalid.' }],
]);

const validateNode = (node: unknown, depth: number, state: NoteValidationState, role = 'block'): string | null => {
  if (depth > MAX_NOTE_DEPTH) return 'Note content is too deeply nested.';
  state.nodes += 1;
  if (state.nodes > MAX_NOTE_NODES) return 'Note content has too many nodes.';
  if (!isObject(node) || typeof node.type !== 'string' || !keysOnly(node, ['type', 'attrs', 'content', 'text', 'marks'])) {
    return 'A note node is invalid.';
  }
  const type = node.type;
  const roleError = validateNodeRole(type, role);
  if (roleError) return roleError;
  const reference = noteReferenceValidators.get(type);
  if (reference) {
    return keysOnly(node, ['type', 'attrs']) && reference.valid(node.attrs) ? null : reference.error;
  }
  if (type === 'text') return validateTextNode(node, state, role);
  if (own(node, 'text') || own(node, 'marks')) return 'This note node has invalid inline fields.';
  const attrsError = validateAttrs(node, type);
  if (attrsError) return attrsError;
  return validateNodeContent(node, type, role, depth, state);
};

const validateNodeContent = (node: Record<string, unknown>, type: string, role: string, depth: number, state: NoteValidationState): string | null => {
  const contentError = validateChildContent(node, type, role);
  if (contentError) return contentError;
  if (!own(node, 'content') || !Array.isArray(node.content)) return null;
  return validateChildren(node.content, type, depth, state);
};

const validateChildren = (children: { type?: string }[], type: string, depth: number, state: NoteValidationState): string | null => {
  const listError = validateListChildren(children, type);
  if (listError) return listError;
  const childRole = childRoles.get(type) ?? 'block';
  for (const child of children) {
    const error: string | null = validateNode(child, depth + 1, state, childRole);
    if (error) return error;
  }
  return null;
};

export const validateNoteContent = (doc: unknown) => {
  if (!isObject(doc) || doc.type !== 'doc' || !keysOnly(doc, ['type', 'content'])) return 'A note document is invalid.';
  let bytes;
  try { bytes = utf8Length(JSON.stringify(doc)); }
  catch { return 'A note document is invalid.'; }
  if (bytes > MAX_ITEM_DATA_BYTES) return 'Note content is too large.';
  return validateNode(doc, 0, { nodes: 0, textBytes: 0 }, 'root');
};

export const normalizeNoteData = (data: unknown) => {
  if (!isObject(data) || (own(data, 'text') && own(data, 'content'))) return null;
  const normalized = { ...data };
  let content;
  if (own(data, 'content')) content = data.content;
  else if (own(data, 'text')) {
    if (!isPlainTextNoteWithinLimits(data.text)) return null;
    content = createNoteContent(data.text);
  } else content = createNoteContent();
  if (validateNoteContent(content)) return null;
  delete normalized.text;
  normalized.content = content;
  return normalized as Record<string, unknown> & { content: NoteDocument };
};

export type NoteDocument = { type: 'doc'; content: NoteNode[]; [key: string]: unknown };

export const getNoteContent = (data: unknown): NoteDocument | null => {
  if (!isObject(data) || (own(data, 'content') && own(data, 'text'))) return null;
  if (own(data, 'content')) return validateNoteContent(data.content) ? null : data.content as NoteDocument;
  if (typeof data.text === 'string') {
    if (!isPlainTextNoteWithinLimits(data.text)) return null;
    const content = createNoteContent(data.text);
    return validateNoteContent(content) ? null : content;
  }
  return createNoteContent();
};

interface NoteNode { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: NoteNode[] }

const inlineText = (nodes: NoteNode[] | undefined) => (nodes || []).map((node: NoteNode) => (
  node?.type === 'text' ? node.text
    : node?.type === 'hardBreak' ? '\n'
      : node?.type === 'mention' ? `@${typeof node.attrs?.label === 'string' ? node.attrs.label : ''}`
        : node?.type === 'boardLink' ? typeof node.attrs?.label === 'string' ? node.attrs.label : ''
      : ''
)).join('');
const blockText = (node: NoteNode): string => {
  if (['paragraph', 'heading', 'codeBlock'].includes(node?.type)) return inlineText(node.content);
  if (node?.type === 'text') return node.text || '';
  if (node?.type === 'hardBreak') return '\n';
  if (Array.isArray(node?.content)) return node.content.map(blockText).join('\n');
  return '';
};

export const getNoteText = (data: unknown) => {
  const content = getNoteContent(data);
  return content ? content.content.map(blockText).join('\n') : '';
};
