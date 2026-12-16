import { normalizeNoteData, NOTE_TEXT_COLORS, NOTE_HIGHLIGHT_COLORS } from '../../../shared/domain/noteContent';
import { isSafeNoteLink } from '../../../shared/domain/noteContent';
import { getCalloutIcon } from '../../../shared/domain/noteCallout';
import { noteToMarkdown, noteToPlainText } from '../../../shared/domain/noteTextExport';
import { MAX_EXPORT_OUTPUT_BYTES } from './collectExportBoards';
import { loadDocumentPdfFonts } from './documentPdfFonts';
import { buildDocx } from './documentDocx';

type PdfRuntime = typeof import('pdfmake/src/browser-extensions/index.js').default;
let pdfRuntime: Promise<PdfRuntime> | undefined;

export function loadPdfRuntime() {
  pdfRuntime ??= import('pdfmake/src/browser-extensions/index.js')
    .then(({ default: pdfMake }) => pdfMake)
    .catch(error => {
      pdfRuntime = undefined;
      throw error;
    });
  return pdfRuntime;
}

const CALLOUT_LABELS = new Map<any, any>([['ℹ', 'NOTE'], ['💡', 'TIP'], ['❗', 'IMPORTANT'], ['⚠️', 'WARNING'], ['❌', 'CAUTION']]);
const cleanTitle = (value: any) => typeof value === 'string' && value.trim() ? value.trim() : 'New Document';
const safeFilename = (title: any, date = new Date()) => {
  const base = Array.from(cleanTitle(title).normalize('NFC'), character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? '-' : character;
  }).join('').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '') || 'New Document';
  const pad = (value: any) => String(value).padStart(2, '0');
  const timestamp = `${pad(date.getUTCFullYear() % 100)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;
  return `${Array.from(base).slice(0, 120).join('')}-${timestamp}`;
};
const checkBytes = (value: any) => {
  if (new TextEncoder().encode(value).byteLength > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
};
const textContent = (nodes: any) => (nodes || []).map((node: any) => node.type === 'text' ? node.text : node.type === 'mention' ? `@${node.attrs?.label || ''}` : node.type === 'hardBreak' ? '\n' : '').join('');
const asArray = (value: any) => Array.isArray(value) ? value : [];

const cjkCharacter = /[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\u3000-\u303f\uff00-\uffef]/u;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const hasCjkText = (nodes: any): any => asArray(nodes).some(node => {
  if (node.type === 'text' && cjkCharacter.test(node.text || '')) return true;
  if (node.type === 'mention' && cjkCharacter.test(`@${node.attrs?.label || ''}`)) return true;
  if (node.type === 'boardLink' && cjkCharacter.test(node.attrs?.label || '')) return true;
  return hasCjkText(node.content);
});

const sameRunStyle = (left: any, right: any) => {
  const leftKeys = Object.keys(left).filter(key => key !== 'text');
  const rightKeys = Object.keys(right).filter(key => key !== 'text');
  return leftKeys.length === rightKeys.length && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
};

const appendPdfTextRuns = (output: any, text: any, properties: Record<string, any> = {}) => {
  for (const { segment } of graphemeSegmenter.segment(text)) {
    const run: any = { ...properties, text: segment };
    if (cjkCharacter.test(segment)) run.font = 'NotoSansCJKjp';
    const previous = output.at(-1);
    if (previous && sameRunStyle(previous, run)) previous.text += segment;
    else output.push(run);
  }
  return output;
};

function applyPdfMarkStyles(result: Record<string, any>, marks: any[]) {
  const has = (type: string) => marks.some(mark => mark.type === type);
  if (has('bold')) result.bold = true;
  if (has('italic')) result.italics = true;
  if (has('strike')) result.decoration = 'lineThrough';
  if (has('underline')) result.decoration = result.decoration ? ['underline', 'lineThrough'] : 'underline';
  if (has('code')) { result.font = 'Code'; result.fontSize = 9; }
}

function pdfInlineStyle(node: any) {
  const marks = asArray(node.marks);
  const link = marks.find(mark => mark.type === 'link' && isSafeNoteLink(mark.attrs?.href));
  const text = node.type === 'mention' ? `@${node.attrs?.label || ''}` : node.text || '';
  const result: Record<string, any> = {};
  applyPdfMarkStyles(result, marks);
  const color = marks.find(mark => mark.type === 'textColor');
  if (color) result.color = (NOTE_TEXT_COLORS as any)[color.attrs?.color] || undefined;
  const highlight = marks.find(mark => mark.type === 'highlight');
  if (highlight) result.background = (NOTE_HIGHLIGHT_COLORS as any)[highlight.attrs?.color] || undefined;
  if (link) result.link = link.attrs.href;
  return { text, ...result };
}

const pdfInline = (nodes: any) => {
  const output: any[] = [];
  for (const node of asArray(nodes)) {
    if (node.type === 'hardBreak') { output.push({ text: '\n' }); continue; }
    if (node.type === 'boardLink') {
      appendPdfTextRuns(output, node.attrs.label, { link: node.attrs.href });
      continue;
    }
    const { text, ...result } = pdfInlineStyle(node);
    appendPdfTextRuns(output, text, result);
  }
  return output;
};

function appendPdfTasks(output: any[], node: any, depth: number) {
  for (const item of asArray(node.content)) {
    const blocks = pdfBlocks(item.content, depth + 1);
    const marker = item.attrs.checked ? '[x] ' : '[ ] ';
    if (blocks.length && typeof blocks[0] === 'object' && 'text' in blocks[0]) {
      blocks[0] = { ...blocks[0], text: [{ text: marker }, ...(Array.isArray(blocks[0].text) ? blocks[0].text : [{ text: blocks[0].text }])], margin: [18 * (depth + 1), 2, 0, 6] };
      output.push(...blocks);
    } else output.push({ text: marker, margin: [18 * (depth + 1), 2, 0, 6] }, ...blocks);
  }
}

function appendPdfQuote(output: any[], node: any, depth: number) {
  const icon = node.type === 'callout' ? getCalloutIcon(node.attrs?.icon) : null;
  const label = icon ? CALLOUT_LABELS.get(icon) : '';
  const stack = [...(icon ? [{ text: label || 'CALLOUT', bold: true, margin: [0, 0, 0, 3] }] : []), ...pdfBlocks(node.content, depth + 1)];
  const borderColor = icon ? '#718096' : '#cbd5e0';
  output.push({ table: { widths: ['*'], body: [[{ stack, margin: [8, 2, 0, 4], color: '#4a5568' }]] }, layout: { hLineWidth: () => 0, vLineWidth: (index: any) => index === 0 ? 2 : 0, vLineColor: () => borderColor, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 3, 0, 8] });
}

function appendPdfParagraph(output: any[], node: any) {
  const small = node.attrs?.size === 'small';
  output.push({
    text: node.content?.length ? pdfInline(node.content) : ' ', alignment: node.attrs?.textAlign || 'left',
    fontSize: small ? 8.4 * 9 / 11 : 8.4,
    ...(small ? { margin: [0, 2, 0, 6] } : { lineHeight: 1.210, margin: [0, 0.8625, 0, 6.3395] })
  });
}

function appendPdfList(output: any[], node: any, depth: number) {
  const items = asArray(node.content).map(item => {
    const blocks = pdfBlocks(item.content, depth + 1);
    if (!blocks.length) return ' ';
    return blocks.length === 1 ? blocks[0] : { stack: blocks };
  });
  output.push({ [node.type === 'orderedList' ? 'ol' : 'ul']: items, start: node.type === 'orderedList' ? (node.attrs?.start || 1) : undefined, margin: [18 * depth, 0, 0, 6] });
}

const PDF_BLOCK_APPENDERS: Record<string, (output: any[], node: any, depth: number) => void> = {
  paragraph: (output, node) => appendPdfParagraph(output, node),
  heading: (output, node) => {
    output.push({ text: pdfInline(node.content || []), style: `heading${node.attrs.level}`, alignment: node.attrs?.textAlign || 'left', margin: [0, 10, 0, 5] });
  },
  horizontalRule: (output, _node, depth) => {
    output.push({
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: Math.max(0, 481.92 - 18 * depth), y2: 0, lineWidth: 0.75, lineColor: '#cbd5e0' }],
      margin: [18 * depth, 6, 0, 8]
    });
  },
  codeBlock: (output, node) => {
    output.push({ text: appendPdfTextRuns([], textContent(node.content)), style: 'code', margin: [0, 4, 0, 8] });
  },
  taskList: appendPdfTasks,
  bulletList: appendPdfList,
  orderedList: appendPdfList,
  blockquote: appendPdfQuote,
  callout: appendPdfQuote,
};

function pdfBlocks(nodes: any, depth = 0) {
  const output: any[] = [];
  for (const node of asArray(nodes)) {
    if (Object.hasOwn(PDF_BLOCK_APPENDERS, node.type)) PDF_BLOCK_APPENDERS[node.type](output, node, depth);
  }
  return output;
}

/** Create a downloadable single-document file from validated note-compatible content. */
export async function createDocumentExport({ title, content }: any, format: any) {
  if (!['pdf', 'docx', 'markdown', 'text'].includes(format)) throw new TypeError('Choose PDF, Word, Markdown, or plain text.');
  const normalized = normalizeNoteData({ content });
  if (!normalized) throw new TypeError('This document contains invalid rich text and cannot be exported.');
  const documentTitle = cleanTitle(title);
  const sourceBytes = JSON.stringify({ title: documentTitle, content: normalized.content });
  checkBytes(sourceBytes);
  const filenameBase = safeFilename(documentTitle);
  let blob;
  let extension;
  if (format === 'markdown') {
    const text = `${noteToMarkdown(normalized)}\n`;
    checkBytes(text);
    blob = new Blob([text], { type: 'text/markdown;charset=utf-8' }); extension = 'md';
  } else if (format === 'text') {
    const text = `${noteToPlainText(normalized)}\n`;
    checkBytes(text);
    blob = new Blob([text], { type: 'text/plain;charset=utf-8' }); extension = 'txt';
  } else if (format === 'docx') {
    const docx = await import('docx');
    const doc = buildDocx(normalized.content, docx);
    blob = await docx.Packer.toBlob(doc); extension = 'docx';
  } else {
    const definition: import('pdfmake/interfaces').TDocumentDefinitions = {
      info: { title: documentTitle },
      content: pdfBlocks(normalized.content.content),
      styles: {
        heading1: { fontSize: 18, bold: true }, heading2: { fontSize: 15, bold: true },
        code: { font: 'Code', fontSize: 9, background: '#f1f3f5', margin: [4, 2, 4, 2] }
      }, defaultStyle: { font: 'Inter', fontSize: 8.4, color: '#323b4a' },
      pageSize: { width: 595.92, height: 841.92 }, pageMargins: [57, 57, 57, 57]
    };
    const pdfMake = await loadPdfRuntime();
    await loadDocumentPdfFonts(pdfMake, { includeCjk: hasCjkText(normalized.content.content) });
    blob = await pdfMake.createPdf(definition).getBlob(); extension = 'pdf';
  }
  if (blob.size > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  return { blob, filename: `${filenameBase}.${extension}` };
}


export async function createBoardTextPdf(title: string, text: string, signal: AbortSignal) {
  checkBytes(text);
  signal.throwIfAborted();
  const pdfMake = await loadPdfRuntime();
  await loadDocumentPdfFonts(pdfMake, { includeCjk: cjkCharacter.test(text) });
  signal.throwIfAborted();
  const content = text.split('\n').map(line => ({ text: appendPdfTextRuns([], line || ' ') }));
  const blob = await pdfMake.createPdf({
    info: { title }, defaultStyle: { font: 'Inter', fontSize: 10, color: '#323b4a' },
    pageSize: 'A4', pageMargins: 42, content
  }).getBlob();
  signal.throwIfAborted();
  if (blob.size > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  return blob;
}
