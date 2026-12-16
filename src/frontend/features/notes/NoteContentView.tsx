import React, { useContext, type ReactNode } from 'react';
import type { NoteMark, NoteNode, TextRange } from './noteTypes';
import { getNoteContent, isSafeNoteLink, isValidNoteBoardLinkAttrs, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent';
import { BoardLinkPresentationContext, collectBoardLinkIds, useBoardLinkMetadata } from './boardLinkMetadata';
import { getNoteMarkForeground } from './noteMarkStyles';
import { hasAuthoredQuoteMarks } from '../../../shared/domain/noteQuotes';
import { getCalloutIcon } from '../../../shared/domain/noteCallout';
import { compileCanvasSearchQuery, findCanvasSearchRanges } from '../search/canvasSearchQuery';

/** What the board link metadata hook returns: one entry for each board id. */
type BoardLinkMetadata = Record<string, { color?: string; title?: string } | undefined>;

/** Where board links lead in a public view. */
interface PublicPresentation {
  boardIds?: Set<string>;
  embed?: boolean;
  basePath?: string;
  token?: string;
  rootId?: string;
}

type CalloutIconRequest = (ordinal: number) => void;

interface NoteContentViewProps {
  data: unknown;
  className?: string;
  onCalloutIconClick?: CalloutIconRequest | null;
  disableBoardLinkMetadata?: boolean;
  searchQuery?: string | null;
}

const nodeText = (node: NoteNode | undefined): string => node?.type === 'text' ? node.text || '' : (node?.content || []).map(nodeText).join('');

const findInlineRanges = (nodes: readonly NoteNode[] | undefined, searchQuery: string | null) => {
  const regex = compileCanvasSearchQuery(searchQuery, 'word', 'gi');
  const rangesByIndex = new Map<number, TextRange[]>();
  if (!regex) return rangesByIndex;
  let run: { index: number; start: number; end: number }[] = [];
  let runText = '';
  const flush = () => {
    if (!run.length) return;
    const matches = findCanvasSearchRanges(runText, regex);
    for (const match of matches) {
      run.forEach(entry => {
        const from = Math.max(match.from, entry.start);
        const to = Math.min(match.to, entry.end);
        if (from < to) {
          const ranges = rangesByIndex.get(entry.index) || [];
          ranges.push({ from: from - entry.start, to: to - entry.start });
          rangesByIndex.set(entry.index, ranges);
        }
      });
    }
    run = [];
    runText = '';
  };
  (Array.isArray(nodes) ? nodes : []).forEach((node, index) => {
    if (node?.type !== 'text' || typeof node.text !== 'string') {
      flush();
      return;
    }
    const start = runText.length;
    runText += node.text;
    run.push({ index, start, end: runText.length });
  });
  flush();
  return rangesByIndex;
};

const renderMatchedText = (value: string, ranges: TextRange[] | undefined, key: string) => {
  if (!ranges?.length) return value;
  const parts: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range: TextRange, index: number) => {
    if (range.from > cursor) parts.push(value.slice(cursor, range.from));
    parts.push(<span key={`${key}-search-${index}`} className="mila-search-text-match">{value.slice(range.from, range.to)}</span>);
    cursor = range.to;
  });
  if (cursor < value.length) parts.push(value.slice(cursor));
  return parts;
};

const renderBoardLinkIcon = (color: string) => (
  <svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false">
    <path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" />
    <path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="var(--mila-ink)" strokeWidth="1.2" />
  </svg>
);

const getPublicBoardLinkHref = (boardId: string, publicPresentation: PublicPresentation) => {
  const basePath = publicPresentation.basePath || (publicPresentation.token ? `/publish/${encodeURIComponent(publicPresentation.token)}` : null);
  if (boardId === publicPresentation.rootId) return basePath;
  return basePath ? `${basePath}/${encodeURIComponent(boardId)}` : null;
};

type BoardLinkAttrs = { boardId: string; label: string; href?: string };

const renderBoardLink = (attrs: BoardLinkAttrs, key: string, boardLinkMetadata: BoardLinkMetadata, publicPresentation: PublicPresentation | null) => {
  const metadata = boardLinkMetadata[attrs.boardId];
  const color = metadata?.color || '#c5c6dc';
  if (publicPresentation) {
    const isInScope = publicPresentation.boardIds?.has(attrs.boardId);
    const content = <>{renderBoardLinkIcon(color)}<span className="node-inlineBoardLink-title">{attrs.label}</span></>;
    const href = getPublicBoardLinkHref(attrs.boardId, publicPresentation);
    return isInScope && href
      ? <a key={key} className="node-inlineBoardLink" href={href} target={publicPresentation.embed ? '_blank' : undefined}
          rel={publicPresentation.embed ? 'noopener noreferrer' : undefined}>{content}</a>
      : <span key={key} className="node-inlineBoardLink" aria-label={attrs.label}>{content}</span>;
  }
  return <a key={key} className="node-inlineBoardLink" data-board-id={attrs.boardId} href={attrs.href} target="_blank" rel="noopener noreferrer">
    {renderBoardLinkIcon(color)}
    <span className="node-inlineBoardLink-title">{metadata?.title || attrs.label}</span>
  </a>;
};

const SIMPLE_MARK_TAGS = new Map<string, 'strong' | 'em' | 's' | 'u'>([['bold', 'strong'], ['italic', 'em'], ['strike', 's'], ['underline', 'u']]);

const getMarkColor = (palette: Record<string, string | null>, color: unknown) => (typeof color === 'string' ? palette[color] : null);

const applyMark = (child: ReactNode, mark: NoteMark, key: string): ReactNode => {
  const Tag = SIMPLE_MARK_TAGS.get(mark.type);
  if (Tag) return <Tag key={`${key}-${mark.type}`}>{child}</Tag>;
  if (mark.type === 'code') return <code key={`${key}-code`} className="note-inline-code">{child}</code>;
  if (mark.type === 'textColor') {
    const color = getMarkColor(NOTE_TEXT_COLORS as Record<string, string | null>, mark.attrs?.color);
    return color ? <span key={`${key}-color`} style={{ color }}>{child}</span> : child;
  }
  if (mark.type === 'highlight') {
    const color = getMarkColor(NOTE_HIGHLIGHT_COLORS as Record<string, string | null>, mark.attrs?.color);
    return color ? <span key={`${key}-highlight`} style={{ backgroundColor: color, color: getNoteMarkForeground(null, mark.attrs?.color) }}>{child}</span> : child;
  }
  if (mark.type === 'link' && isSafeNoteLink(mark.attrs?.href)) {
    return <a key={`${key}-link`} href={mark.attrs?.href as string} target="_blank" rel="noopener noreferrer">{child}</a>;
  }
  return child;
};

const renderInline = (nodes: readonly NoteNode[] | undefined, keyPrefix = 'inline', boardLinkMetadata: BoardLinkMetadata = {}, publicPresentation: PublicPresentation | null = null, searchQuery: string | null = null) => {
  const inlineRanges = findInlineRanges(nodes, searchQuery);
  return (nodes || []).map((node: NoteNode, index: number) => {
    const key = `${keyPrefix}-${index}`;
    if (node?.type === 'hardBreak') return <br key={key} />;
    if (node?.type === 'boardLink' && isValidNoteBoardLinkAttrs(node.attrs)) return renderBoardLink(node.attrs as BoardLinkAttrs, key, boardLinkMetadata, publicPresentation);
    if (node?.type === 'mention') {
      const label = typeof node.attrs?.label === 'string' ? node.attrs?.label : '';
      return <span key={key} className="note-mention" style={{ color: 'var(--mila-accent)', fontWeight: 500 }}>@{label}</span>;
    }
    if (node?.type !== 'text') return null;
    const child = (node.marks || []).reduce<ReactNode>((current, mark) => applyMark(current, mark, key), renderMatchedText(node.text || '', inlineRanges.get(index), key));
    return <React.Fragment key={key}>{child}</React.Fragment>;
  });
};

interface BlockRenderContext {
  calloutIconRequest: CalloutIconRequest | null;
  calloutOrdinal: { current: number };
  boardLinkMetadata: BoardLinkMetadata;
  publicPresentation: PublicPresentation | null;
  searchQuery: string | null;
}

type BlockRenderer = (node: NoteNode, children: readonly NoteNode[], key: string, ctx: BlockRenderContext) => ReactNode;

const centerAlign = (node: NoteNode) => (node.attrs?.textAlign === 'center' ? 'center' as const : undefined);
const inlineOf = (children: readonly NoteNode[], key: string, ctx: BlockRenderContext) => renderInline(children, key, ctx.boardLinkMetadata, ctx.publicPresentation, ctx.searchQuery);
const blocksOf = (children: readonly NoteNode[], key: string, ctx: BlockRenderContext) => children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, ctx));

const renderCallout: BlockRenderer = (node, children, key, ctx) => {
  const ordinal = ctx.calloutOrdinal.current++;
  const icon = getCalloutIcon(node.attrs?.icon);
  const request = ctx.calloutIconRequest;
  const iconElement = request
    ? <button type="button" className="note-callout-icon" aria-label={`Change callout icon ${icon}`} onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={event => { event.preventDefault(); event.stopPropagation(); request(ordinal); }}>{icon}</button>
    : <span className="note-callout-icon" aria-hidden="true">{icon}</span>;
  return <aside key={key} className="note-callout" data-callout-icon={icon}>{iconElement}<div className="note-callout-content">{blocksOf(children, key, ctx)}</div></aside>;
};

const renderList: BlockRenderer = (node, children, key, ctx) => {
  const Tag = node.type === 'bulletList' ? 'ul' : 'ol';
  const start = node.type === 'orderedList' && typeof node.attrs?.start === 'number' && node.attrs.start !== 1 ? node.attrs.start : undefined;
  return <Tag key={key} start={start}>{blocksOf(children, key, ctx)}</Tag>;
};

const BLOCK_RENDERERS = new Map<string, BlockRenderer>([
  ['paragraph', (node, children, key, ctx) => <p key={key} className={node.attrs?.size === 'small' ? 'note-small-text' : undefined} style={{ textAlign: centerAlign(node) }}>{inlineOf(children, key, ctx)}</p>],
  ['heading', (node, children, key, ctx) => {
    const Tag = node.attrs?.level === 2 ? 'h2' : 'h1';
    return <Tag key={key} style={{ textAlign: centerAlign(node) }}>{inlineOf(children, key, ctx)}</Tag>;
  }],
  ['horizontalRule', (_node, _children, key) => <hr key={key} className="note-horizontal-rule" />],
  ['blockquote', (_node, children, key, ctx) => <blockquote key={key} className={hasAuthoredQuoteMarks(nodeText(children[0]), nodeText(children.at(-1))) ? 'note-authored-quotes' : undefined}>{blocksOf(children, key, ctx)}</blockquote>],
  ['callout', renderCallout],
  ['bulletList', renderList],
  ['orderedList', renderList],
  ['listItem', (_node, children, key, ctx) => <li key={key}>{blocksOf(children, key, ctx)}</li>],
  ['taskList', (_node, children, key, ctx) => <ul key={key} className="note-task-list">{blocksOf(children, key, ctx)}</ul>],
  ['taskItem', (node, children, key, ctx) => <li key={key} className="note-task-item"><span aria-hidden="true">{node.attrs?.checked ? '☑' : '□'}</span><div>{blocksOf(children, key, ctx)}</div></li>],
  ['codeBlock', (_node, children, key, ctx) => <pre key={key}><code dir="auto"><span className="code-content">{inlineOf(children, key, ctx)}</span></code></pre>],
]);

function renderBlock(node: NoteNode | undefined, key: string, ctx: BlockRenderContext): ReactNode {
  const render = node?.type ? BLOCK_RENDERERS.get(node.type) : undefined;
  if (!node || !render) return null;
  return render(node, Array.isArray(node.content) ? node.content : [], key, ctx);
}

export default function NoteContentView({ data, className = '', onCalloutIconClick = null, disableBoardLinkMetadata = false, searchQuery = null }: NoteContentViewProps) {
  const doc = getNoteContent(data);
  const publicPresentation = useContext(BoardLinkPresentationContext);
  const boardLinkMetadata = useBoardLinkMetadata(disableBoardLinkMetadata ? [] : collectBoardLinkIds(doc));
  if (!doc) return null;
  const ctx: BlockRenderContext = { calloutIconRequest: onCalloutIconClick, calloutOrdinal: { current: 0 }, boardLinkMetadata, publicPresentation, searchQuery };
  return <div className={`note-rich-content ${className}`}>{doc.content.map((node: NoteNode, index: number) => renderBlock(node, `block-${index}`, ctx))}</div>;
}
