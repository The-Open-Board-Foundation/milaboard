import { getNoteContent, isSafeNoteLink } from './noteContent';
import { getCalloutIcon } from './noteCallout';
import { noteMarkdownToPlainText } from './noteMarkdownPlainText';

interface NoteMark { type: string; attrs: { href: string } }
interface NoteNode {
  type: string;
  text: string;
  attrs: { label: string; href: string; checked: boolean; level: number; language: string; icon: string };
  marks?: NoteMark[];
  content: NoteNode[];
}
interface RenderMark { key: string; open: string; close: string }

const CALLOUT_ALERT_TYPES = new Map<string, string>([
  ['ℹ', 'NOTE'], ['💡', 'TIP'], ['❗', 'IMPORTANT'],
  ['⚠️', 'WARNING'], ['❌', 'CAUTION']
]);

const inlineText = (nodes: NoteNode[]) => (nodes || []).map((node: NoteNode) => (
  node.type === 'text' ? node.text
    : node.type === 'mention' ? `@${node.attrs?.label || ''}`
      : node.type === 'boardLink' ? node.attrs.label
      : node.type === 'hardBreak' ? '\n' : ''
)).join('');

export const escapeMarkdownText = (input: unknown) => String(input)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/([\\`*_{}\x5B\x5D()#+\-.!|~])/g, '\\$1');

const longestBacktickRun = (value: string) => {
  let longest = 0;
  let current = 0;
  for (const char of value) {
    if (char === '`') {
      current += 1;
      longest = Math.max(longest, current);
    } else current = 0;
  }
  return longest;
};

const escapeCodeSpan = (value: string) => {
  if (!value) return '';
  const backticks = longestBacktickRun(value);
  const delimiter = '`'.repeat(backticks + 1);
  const needsPadding = backticks > 0;
  return `${delimiter}${needsPadding ? ' ' : ''}${value}${needsPadding ? ' ' : ''}${delimiter}`;
};

const escapeNoteText = (value: string, startOfLine = false) => {
  let escaped = value.replace(/[`*\\~[\]_]/g, (char: string, index: number) => (
    char === '_' && /\w/.test(value[index - 1] || '') && /\w/.test(value[index + 1] || '')
      ? char : `\\${char}`
  ));
  if (startOfLine) escaped = escaped
    .replace(/^(\+ |[-*>])/, '\\$&')
    .replace(/^(\s*)(#{1,6})(\s|$)/, '$1\\$2$3')
    .replace(/^(\s*\d+)\.\s/, '$1\\. ');
  return escaped;
};

const encodeDestination = (href: string) => href.replace(/[()\\<>\s]/g, (char: string) => (
  [...new TextEncoder().encode(char)].map(byte => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join('')
));

const formatMarkdownLink = (escapedLabel: string, href: unknown) => (
  isSafeNoteLink(href) ? `[${escapedLabel}](${encodeDestination(href)})` : escapedLabel
);

export const markdownLink = (label: unknown, href: unknown) => formatMarkdownLink(escapeMarkdownText(String(label)), href);

const INLINE_MARKS = [
  ['bold', '**', '**'], ['italic', '_', '_'],
  ['strike', '~~', '~~'], ['underline', '<u>', '</u>']
];
const inlineMarks = (node: NoteNode) => {
  const marks = node.marks || [];
  const link = marks.find((mark: NoteMark) => mark.type === 'link' && isSafeNoteLink(mark.attrs?.href));
  const result = link ? [{ key: `link:${link.attrs.href}`, open: '[', close: `](${encodeDestination(link.attrs.href)})` }] : [];
  for (const [type, open, close] of INLINE_MARKS) {
    if (marks.some((mark: NoteMark) => mark.type === type)) result.push({ key: type, open, close });
  }
  return result;
};
const commonMarks = (left: RenderMark[], right: RenderMark[]) => {
  let length = 0;
  while (length < left.length && length < right.length && left[length].key === right[length].key) length += 1;
  return left.slice(0, length);
};

const renderInline = (nodes: NoteNode[]) => {
  let active: RenderMark[] = [];
  let output = '';
  let lastTextIndex = nodes.length - 1;
  while (lastTextIndex >= 0 && nodes[lastTextIndex].type === 'hardBreak') lastTextIndex -= 1;
  const write = (text: string, marks: RenderMark[]) => {
    const shared = commonMarks(active, marks).length;
    for (let index = active.length - 1; index >= shared; index -= 1) output += active[index].close;
    for (let index = shared; index < marks.length; index += 1) output += marks[index].open;
    active = marks;
    output += text;
  };
  nodes.forEach((node: NoteNode, index: number) => {
    const marks = inlineMarks(node);
    if (node.type === 'hardBreak') {
      if (index < lastTextIndex) write('\\\n', marks);
      return;
    }
    const startOfLine = index === 0 || nodes[index - 1].type === 'hardBreak';
    if (node.type === 'boardLink') {
      const marks = inlineMarks(node);
      const link = markdownLink(node.attrs.label, node.attrs.href);
      write(link, marks);
      return;
    }
    const raw = node.type === 'mention' ? `@${node.attrs?.label || ''}` : node.text;
    if (node.marks?.some((mark: NoteMark) => mark.type === 'code')) {
      write(escapeCodeSpan(raw), marks);
      return;
    }
    const leading = raw.match(/^\s*/)?.[0] || '';
    const trailing = raw.match(/\s*$/)?.[0] || '';
    const core = raw.slice(leading.length, raw.length - trailing.length);
    const previous = index ? inlineMarks(nodes[index - 1]) : [];
    const next = index + 1 < nodes.length ? inlineMarks(nodes[index + 1]) : [];
    if (!core) {
      write(escapeNoteText(raw, startOfLine), commonMarks(commonMarks(previous, marks), next));
      return;
    }
    if (leading) write(escapeNoteText(leading), commonMarks(previous, marks));
    write(escapeNoteText(core, startOfLine), marks);
    if (trailing) write(escapeNoteText(trailing), commonMarks(marks, next));
  });
  write('', []);
  return output;
};

const indentLines = (value: string, indent: number) => value.split('\n').map((line: string) => `${' '.repeat(indent)}${line}`).join('\n');
const prefixQuote = (value: string, alertType: string | null = null) => {
  const body = value.split('\n').map((line: string) => line ? `> ${line}` : '>').join('\n');
  return alertType ? `> [!${alertType}]\n${body}` : body;
};

const renderCodeBlock = (node: NoteNode) => {
  const value = inlineText(node.content);
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(value) + 1));
  const rawLanguage = node.attrs?.language;
  const language = typeof rawLanguage === 'string' && /^[A-Za-z0-9_+-]+$/.test(rawLanguage) ? rawLanguage : '';
  return `${fence}${language}\n${value}\n${fence}`;
};

const renderList = (node: NoteNode, indent = 0): string => {
  let ordinal = 1;
  return node.content.map((item: NoteNode) => {
    const marker = node.type === 'bulletList' ? '- '
      : node.type === 'taskList' ? (item.attrs.checked ? '- [x] ' : '- [ ] ')
        : `${ordinal++}. `;
    const first = item.content[0];
    const firstText = renderBlock(first);
    const continuationIndent = indent + 4;
    const firstLines = firstText.split('\n');
    const lines = [`${' '.repeat(indent)}${marker}${firstLines[0]}`,
      ...firstLines.slice(1).map((line: string) => `${' '.repeat(continuationIndent)}${line}`)];
    for (const block of item.content.slice(1)) {
      const rendered = renderBlock(block, continuationIndent);
      lines.push('', ...rendered.split('\n'));
    }
    return lines.join('\n');
  }).join('\n\n');
};

const renderBlock = (node: NoteNode, indent = 0): string => {
  if (node.type === 'paragraph') return indentLines(node.content?.length ? renderInline(node.content) : '\u00a0', indent);
  if (node.type === 'heading') return indentLines(`${'#'.repeat(node.attrs.level + 1)} ${renderInline(node.content || [])}`, indent);
  if (node.type === 'horizontalRule') return indentLines('---', indent);
  if (node.type === 'codeBlock') return indentLines(renderCodeBlock(node), indent);
  if (['bulletList', 'orderedList', 'taskList'].includes(node.type)) return renderList(node, indent);
  if (node.type === 'blockquote' || node.type === 'callout') {
    const icon = node.type === 'callout' ? getCalloutIcon(node.attrs?.icon) : null;
    const alertType = icon ? CALLOUT_ALERT_TYPES.get(icon) || icon : null;
    return indentLines(prefixQuote(renderBlocks(node.content), alertType), indent);
  }
  if (node.type === 'listItem' || node.type === 'taskItem') return renderBlocks(node.content, indent);
  return '';
};

const renderBlocks = (nodes: NoteNode[], indent = 0): string => nodes.map((node: NoteNode) => renderBlock(node, indent)).filter(Boolean).join('\n\n');

export const noteToMarkdown = (data: unknown) => {
  const doc = getNoteContent(data);
  return doc ? renderBlocks(doc.content as NoteNode[]).trim() : '';
};

export const noteToPlainText = (data: unknown) => noteMarkdownToPlainText(noteToMarkdown(data));
