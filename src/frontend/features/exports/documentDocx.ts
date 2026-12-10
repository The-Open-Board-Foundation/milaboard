import { NOTE_TEXT_COLORS, NOTE_HIGHLIGHT_COLORS, isSafeNoteLink } from '../../../shared/domain/noteContent';
import { getCalloutIcon } from '../../../shared/domain/noteCallout';

const CALLOUT_LABELS = new Map<any, any>([['ℹ', 'NOTE'], ['💡', 'TIP'], ['❗', 'IMPORTANT'], ['⚠️', 'WARNING'], ['❌', 'CAUTION']]);
const rgb = (key: any) => ((NOTE_TEXT_COLORS as any)[key] || '#000000').slice(1).toUpperCase();
const highlightRgb = (key: any) => (NOTE_HIGHLIGHT_COLORS as any)[key]?.slice(1).toUpperCase();
const textContent = (nodes: any) => (nodes || []).map((node: any) => node.type === 'text' ? node.text : node.type === 'mention' ? `@${node.attrs?.label || ''}` : node.type === 'hardBreak' ? '\n' : '').join('');
const asArray = (value: any) => Array.isArray(value) ? value : [];

const docxRuns = (nodes: any, { ExternalHyperlink, TextRun }: any) => asArray(nodes).flatMap(node => {
  if (node.type === 'hardBreak') return [new TextRun({ break: 1 })];
  if (node.type === 'boardLink') return [new ExternalHyperlink({ link: node.attrs.href, children: [new TextRun({ text: node.attrs.label })] })];
  const marks = asArray(node.marks);
  const text = node.type === 'mention' ? `@${node.attrs?.label || ''}` : node.text || '';
  const options: any = { text, bold: marks.some(mark => mark.type === 'bold'), italics: marks.some(mark => mark.type === 'italic'), strike: marks.some(mark => mark.type === 'strike') };
  if (marks.some(mark => mark.type === 'underline')) options.underline = {};
  if (marks.some(mark => mark.type === 'code')) options.font = 'Roboto Mono';
  const color = marks.find(mark => mark.type === 'textColor');
  if (color) options.color = rgb(color.attrs?.color);
  const highlight = marks.find(mark => mark.type === 'highlight');
  if (highlight && highlightRgb(highlight.attrs?.color)) options.shading = { fill: highlightRgb(highlight.attrs.color), color: 'auto', type: 'clear' };
  const link = marks.find(mark => mark.type === 'link' && isSafeNoteLink(mark.attrs?.href));
  const run = new TextRun(options);
  return link ? [new ExternalHyperlink({ link: link.attrs.href, children: [run] })] : [run];
});

const docxParagraphStyle = (node: any, quote: boolean, ordinaryIndex: number) => {
  if (quote) return 'Quote';
  if (node.type !== 'paragraph') return undefined;
  if (node.attrs?.size === 'small') return 'Caption';
  return ordinaryIndex === 0 ? 'FirstParagraph' : 'BodyText';
};

const taskMarkerText = (checked: boolean, hasRuns: boolean, boardTasks: boolean) => {
  if (!boardTasks) return checked ? '[x] ' : '[ ] ';
  if (hasRuns) return checked ? '[x] ' : '☐ ';
  return checked ? '[x]' : '[ ]';
};

export function buildDocx(content: any, { Document, ExternalHyperlink, HeadingLevel, LevelFormat, Paragraph, TextRun }: any, { boardTasks = false }: any = {}) {
  const paragraphs: any[] = [];
  const numberingConfig: any[] = [];
  let listIndex = 0;
  let ordinaryParagraphIndex = 0;
  const runsFor = (node: any) => docxRuns(node?.content || [], { ExternalHyperlink, TextRun });
  const indentFor = (depth: number) => (depth ? { indent: { left: 360 * depth } } : {});
  const pushListItemBlocks = (item: any, first: any, depth: number, quote: boolean) => {
    if (first?.type !== 'paragraph') pushBlocks([first], depth + 1, quote);
    pushBlocks(item.content?.slice(1), depth + 1, quote);
  };
  const pushTextBlock = (node: any, depth: number, quote: boolean) => {
    const ordinaryParagraphIndexForNode = node.type === 'paragraph' ? ordinaryParagraphIndex++ : -1;
    const paragraphStyle = docxParagraphStyle(node, quote, ordinaryParagraphIndexForNode);
    const options: import('docx').IParagraphOptions = {
      children: runsFor(node),
      ...((node.type === 'heading' || quote || node.attrs?.size === 'small') ? { spacing: { after: 120 } } : {}),
      ...indentFor(depth),
      ...(node.type === 'heading' ? { heading: HeadingLevel[`HEADING_${Math.min(6, Math.max(1, node.attrs.level || 2))}`] } : {}),
      ...(node.attrs?.textAlign ? { alignment: node.attrs.textAlign === 'center' ? 'center' : 'left' } : {}),
      ...(paragraphStyle ? { style: paragraphStyle } : {})
    };
    paragraphs.push(new Paragraph(options));
  };
  const pushRule = (_node: any, depth: number) => {
    paragraphs.push(new Paragraph({
      border: { bottom: { color: 'CBD5E0', space: 1, style: 'single', size: 6 } },
      spacing: { before: 120, after: 160 },
      ...indentFor(depth)
    }));
  };
  const pushCode = (node: any, depth: number) => {
    const runs = textContent(node.content).split('\n').flatMap((line: any, index: any) => [
      ...(index ? [new TextRun({ break: 1 })] : []),
      new TextRun({ text: line, font: 'Roboto Mono', size: 18 })
    ]);
    paragraphs.push(new Paragraph({ children: runs, shading: { fill: 'F1F3F5', color: 'auto', type: 'clear' }, spacing: { after: 120 }, indent: depth ? { left: 360 * depth } : undefined }));
  };
  const pushTaskList = (node: any, depth: number, quote: boolean) => {
    for (const item of asArray(node.content)) {
      const first = item.content?.[0];
      const firstRuns = first?.type === 'paragraph' ? runsFor(first) : [];
      const taskDepth = Number.isSafeInteger(item.attrs?.depth) ? Math.max(0, item.attrs.depth) : 0;
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: taskMarkerText(item.attrs.checked, firstRuns.length > 0, boardTasks) }), ...firstRuns],
        ...(boardTasks ? { style: 'Compact' } : {}),
        indent: { left: 720 + (depth + taskDepth) * 360 },
        spacing: { after: 60 }
      }));
      pushListItemBlocks(item, first, depth, quote);
    }
  };
  const pushList = (node: any, depth: number, quote: boolean) => {
    const reference = `document-list-${listIndex++}`;
    const ordered = node.type === 'orderedList';
    const format = ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET;
    const marker = ordered ? '%1.' : '•';
    numberingConfig.push({ reference, levels: Array.from({ length: 9 }, (_, level) => ({ level, format, text: marker, start: level === 0 && ordered ? node.attrs?.start || 1 : 1, style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } } })) });
    for (const item of asArray(node.content)) {
      const first = item.content?.[0];
      const firstRuns = first?.type === 'paragraph' ? runsFor(first) : [];
      paragraphs.push(new Paragraph({ children: firstRuns, numbering: { reference, level: 0 }, indent: { left: 720 + depth * 360, hanging: 360 }, spacing: { after: 60 } }));
      pushListItemBlocks(item, first, depth, quote);
    }
  };
  const pushQuote = (node: any, depth: number) => {
    const icon = node.type === 'callout' ? getCalloutIcon(node.attrs?.icon) : null;
    const label = icon ? CALLOUT_LABELS.get(icon) : '';
    if (label || icon) paragraphs.push(new Paragraph({ children: [new TextRun({ text: label || icon, bold: true })], indent: { left: 360 }, border: { left: { color: '718096', space: 8, style: 'single', size: 12 } }, spacing: { after: 60 } }));
    pushBlocks(node.content, depth + 1, true);
  };
  const blockHandlers: Record<string, (node: any, depth: number, quote: boolean) => void> = {
    paragraph: pushTextBlock,
    heading: pushTextBlock,
    horizontalRule: pushRule,
    codeBlock: pushCode,
    taskList: pushTaskList,
    bulletList: pushList,
    orderedList: pushList,
    blockquote: pushQuote,
    callout: pushQuote,
  };
  const pushBlocks = (nodes: any, depth = 0, quote = false) => {
    for (const node of asArray(nodes)) {
      if (Object.hasOwn(blockHandlers, node.type)) blockHandlers[node.type](node, depth, quote);
    }
  };
  pushBlocks(content.content);
  return new Document({
    numbering: { config: numberingConfig },
    styles: {
      default: { document: { run: { font: 'Cambria', size: 24 }, paragraph: { spacing: { after: 100 } } } },
      paragraphStyles: [
        { id: 'BodyText', name: 'Body Text', basedOn: 'Normal', paragraph: { spacing: { before: 180, after: 180 } } },
        { id: 'FirstParagraph', name: 'First Paragraph', basedOn: 'BodyText' },
        ...(boardTasks ? [{ id: 'Compact', name: 'Compact', basedOn: 'BodyText', customStyle: '1', paragraph: { spacing: { before: 36, after: 36 } } }] : []),
        { id: 'Caption', name: 'Caption', basedOn: 'Normal', run: { size: 18, color: '666666' } },
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', run: { color: '4A5568' }, paragraph: { indent: { left: 360 }, border: { left: { color: '718096', space: 8, style: 'single', size: 12 } } } }
      ]
    },
    sections: [{ properties: {}, children: paragraphs }]
  });
}

