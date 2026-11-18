import { compileCanvasSearchQuery, findCanvasSearchRanges } from './canvasSearchQuery';

export default function SearchHighlightText({ value, query, mode = 'phrase' }: any) {
  const text = typeof value === 'string' ? value : '';
  const regex = compileCanvasSearchQuery(query, mode, 'gi');
  const ranges = findCanvasSearchRanges(text, regex);
  if (!ranges.length) return text;

  const parts: any[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    if (range.from > cursor) parts.push(text.slice(cursor, range.from));
    parts.push(<span key={`match-${index}`} className="mila-search-text-match">{text.slice(range.from, range.to)}</span>);
    cursor = range.to;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
