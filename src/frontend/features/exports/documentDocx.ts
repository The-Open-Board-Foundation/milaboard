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

export function buildDocx(content: any, { Document, ExternalHyperlink, HeadingLevel, LevelFormat, Paragraph, TextRun }: any, { boardTasks = false }: any = {}) {
  const paragraphs: any[] = [];
  const numberingConfig: any[] = [];
  let listIndex = 0;
  let ordinaryParagraphIndex = 0;
  const pushBlocks = (nodes: any, depth = 0, quote = false) => {
    for (const node of asArray(nodes)) {
      if (node.type === 'paragraph' || node.type === 'heading') {
        const ordinaryParagraphIndexForNode = node.type === 'paragraph' ? ordinaryParagraphIndex++ : -1;
        const paragraphStyle = quote ? 'Quote'
          : node.type === 'paragraph' && node.attrs?.size === 'small' ? 'Caption'
            : node.type === 'paragraph' ? (ordinaryParagraphIndexForNode === 0 ? 'FirstParagraph' : 'BodyText')
              : undefined;
        
        const options: import('docx').IParagraphOptions = {
          children: docxRuns(node.content || [], { ExternalHyperlink, TextRun }),
          ...((node.type === 'heading' || quote || node.attrs?.size === 'small') ? { spacing: { after: 120 } } : {}),
          ...(depth ? { indent: { left: 360 * depth } } : {}),
          ...(node.type === 'heading' ? { heading: HeadingLevel[`HEADING_${Math.min(6, Math.max(1, node.attrs.level || 2))}`] } : {}),
          ...(node.attrs?.textAlign ? { alignment: node.attrs.textAlign === 'center' ? 'center' : 'left' } : {}),
          ...(paragraphStyle ? { style: paragraphStyle } : {})
        };
        paragraphs.push(new Paragraph(options));
      } else if (node.type === 'horizontalRule') {
        paragraphs.push(new Paragraph({
          border: { bottom: { color: 'CBD5E0', space: 1, style: 'single', size: 6 } },
          spacing: { before: 120, after: 160 },
          ...(depth ? { indent: { left: 360 * depth } } : {})
        }));
      } else if (node.type === 'codeBlock') {
        const runs = textContent(node.content).split('\n').flatMap((line: any, index: any) => [
          ...(index ? [new TextRun({ break: 1 })] : []),
          new TextRun({ text: line, font: 'Roboto Mono', size: 18 })
        ]);
        paragraphs.push(new Paragraph({ children: runs, shading: { fill: 'F1F3F5', color: 'auto', type: 'clear' }, spacing: { after: 120 }, indent: depth ? { left: 360 * depth } : undefined }));
      } else if (node.type === 'taskList') {
        for (const item of asArray(node.content)) {
          const first = item.content?.[0];
          const firstRuns = first?.type === 'paragraph' ? docxRuns(first.content || [], { ExternalHyperlink, TextRun }) : [];
          const taskDepth = Number.isSafeInteger(item.attrs?.depth) ? Math.max(0, item.attrs.depth) : 0;
          const markerText = boardTasks
            ? (firstRuns.length ? (item.attrs.checked ? '[x] ' : '☐ ') : (item.attrs.checked ? '[x]' : '[ ]'))
            : (item.attrs.checked ? '[x] ' : '[ ] ');
          const marker = new TextRun({ text: markerText });
          paragraphs.push(new Paragraph({
            children: [marker, ...firstRuns],
            ...(boardTasks ? { style: 'Compact' } : {}),
            indent: { left: 720 + (depth + taskDepth) * 360 },
            spacing: { after: 60 }
          }));
          if (first?.type !== 'paragraph') pushBlocks([first], depth + 1, quote);
          pushBlocks(item.content?.slice(1), depth + 1, quote);
        }
      } else if (['bulletList', 'orderedList'].includes(node.type)) {
        const reference = `document-list-${listIndex++}`;
        const format = node.type === 'orderedList' ? LevelFormat.DECIMAL : LevelFormat.BULLET;
        const marker = node.type === 'orderedList' ? '%1.' : '•';
        numberingConfig.push({ reference, levels: Array.from({ length: 9 }, (_, level) => ({ level, format, text: marker, start: level === 0 && node.type === 'orderedList' ? node.attrs?.start || 1 : 1, style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } } })) });
        for (const item of asArray(node.content)) {
          const first = item.content?.[0];
          const firstRuns = first?.type === 'paragraph' ? docxRuns(first.content || [], { ExternalHyperlink, TextRun }) : [];
          paragraphs.push(new Paragraph({ children: firstRuns, numbering: { reference, level: 0 }, indent: { left: 720 + depth * 360, hanging: 360 }, spacing: { after: 60 } }));
          if (first?.type !== 'paragraph') pushBlocks([first], depth + 1, quote);
          pushBlocks(item.content?.slice(1), depth + 1, quote);
        }
      } else if (node.type === 'blockquote' || node.type === 'callout') {
        const icon = node.type === 'callout' ? getCalloutIcon(node.attrs?.icon) : null;
        const label = icon ? CALLOUT_LABELS.get(icon) : '';
        if (label || icon) paragraphs.push(new Paragraph({ children: [new TextRun({ text: label || icon, bold: true })], indent: { left: 360 }, border: { left: { color: '718096', space: 8, style: 'single', size: 12 } }, spacing: { after: 60 } }));
        pushBlocks(node.content, depth + 1, true);
      }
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

