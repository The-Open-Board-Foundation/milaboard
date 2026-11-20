import React, { useContext, type ReactNode } from 'react';
import type { NoteNode, TextRange } from './noteTypes';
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

const findInlineRanges = (nodes: NoteNode[] | undefined, searchQuery: string | null) => {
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

const renderInline = (nodes: NoteNode[] | undefined, keyPrefix = 'inline', boardLinkMetadata: BoardLinkMetadata = {}, publicPresentation: PublicPresentation | null = null, searchQuery: string | null = null) => {
  const inlineRanges = findInlineRanges(nodes, searchQuery);
  return (nodes || []).map((node: NoteNode, index: number) => {
  const key = `${keyPrefix}-${index}`;
  if (node?.type === 'hardBreak') return <br key={key} />;
  if (node?.type === 'boardLink' && isValidNoteBoardLinkAttrs(node.attrs)) {
    const attrs = node.attrs;
    const metadata = boardLinkMetadata[attrs.boardId];
    const color = metadata?.color || '#c5c6dc';
    if (publicPresentation) {
      const isInScope = publicPresentation.boardIds?.has(attrs.boardId);
      const content = <><svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false"><path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" /><path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="var(--mila-ink)" strokeWidth="1.2" /></svg><span className="node-inlineBoardLink-title">{attrs.label}</span></>;
      const basePath = publicPresentation.basePath || (publicPresentation.token ? `/publish/${encodeURIComponent(publicPresentation.token)}` : null);
      const href = attrs.boardId === publicPresentation.rootId
        ? basePath
        : basePath ? `${basePath}/${encodeURIComponent(attrs.boardId)}` : null;
      return isInScope && href
        ? <a key={key} className="node-inlineBoardLink" href={href}>{content}</a>
        : <span key={key} className="node-inlineBoardLink" aria-label={attrs.label}>{content}</span>;
    }
    return <a key={key} className="node-inlineBoardLink" data-board-id={attrs.boardId} href={attrs.href} target="_blank" rel="noopener noreferrer">
      <svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false">
        <path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" />
        <path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="var(--mila-ink)" strokeWidth="1.2" />
      </svg>
      <span className="node-inlineBoardLink-title">{metadata?.title || attrs.label}</span>
    </a>;
  }
  if (node?.type === 'mention') {
    const label = typeof node.attrs?.label === 'string' ? node.attrs?.label : '';
    return <span key={key} className="note-mention" style={{ color: 'var(--mila-accent)', fontWeight: 500 }}>@{label}</span>;
  }
  if (node?.type !== 'text') return null;
  let child: ReactNode = renderMatchedText(node.text || '', inlineRanges.get(index), key);
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') child = <strong key={`${key}-bold`}>{child}</strong>;
    else if (mark.type === 'italic') child = <em key={`${key}-italic`}>{child}</em>;
    else if (mark.type === 'strike') child = <s key={`${key}-strike`}>{child}</s>;
    else if (mark.type === 'underline') child = <u key={`${key}-underline`}>{child}</u>;
    else if (mark.type === 'code') child = <code key={`${key}-code`} className="note-inline-code">{child}</code>;
    else if (mark.type === 'textColor') {
      const color = typeof mark.attrs?.color === 'string' ? (NOTE_TEXT_COLORS as Record<string, string | null>)[mark.attrs.color] : null;
      if (color) child = <span key={`${key}-color`} style={{ color }}>{child}</span>;
    } else if (mark.type === 'highlight') {
      const color = typeof mark.attrs?.color === 'string' ? (NOTE_HIGHLIGHT_COLORS as Record<string, string | null>)[mark.attrs.color] : null;
      if (color) child = <span key={`${key}-highlight`} style={{ backgroundColor: color, color: getNoteMarkForeground(null, mark.attrs?.color) }}>{child}</span>;
    } else if (mark.type === 'link' && isSafeNoteLink(mark.attrs?.href)) {
      child = <a key={`${key}-link`} href={mark.attrs?.href} target="_blank" rel="noopener noreferrer">{child}</a>;
    }
  }
  return <React.Fragment key={key}>{child}</React.Fragment>;
  });
};

const renderBlock = (node: NoteNode | undefined, key: string, calloutIconRequest: CalloutIconRequest | null, calloutOrdinal: { current: number }, boardLinkMetadata: BoardLinkMetadata, publicPresentation: PublicPresentation | null, searchQuery: string | null): ReactNode => {
  const children = Array.isArray(node?.content) ? node.content : [];
  if (node?.type === 'paragraph') {
    return <p key={key} className={node.attrs?.size === 'small' ? 'note-small-text' : undefined} style={{ textAlign: node.attrs?.textAlign === 'center' ? 'center' : undefined }}>{renderInline(children, key, boardLinkMetadata, publicPresentation, searchQuery)}</p>;
  }
  if (node?.type === 'heading') {
    const Tag = node.attrs?.level === 2 ? 'h2' : 'h1';
    return <Tag key={key} style={{ textAlign: node.attrs?.textAlign === 'center' ? 'center' : undefined }}>{renderInline(children, key, boardLinkMetadata, publicPresentation, searchQuery)}</Tag>;
  }
  if (node?.type === 'horizontalRule') return <hr key={key} className="note-horizontal-rule" />;
  if (node?.type === 'blockquote') return <blockquote key={key} className={hasAuthoredQuoteMarks(nodeText(children[0]), nodeText(children.at(-1))) ? 'note-authored-quotes' : undefined}>{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</blockquote>;
  if (node?.type === 'callout') {
    const ordinal = calloutOrdinal.current++;
    const icon = getCalloutIcon(node.attrs?.icon);
    const iconElement = calloutIconRequest
      ? <button type="button" className="note-callout-icon" aria-label={`Change callout icon ${icon}`} onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={event => { event.preventDefault(); event.stopPropagation(); calloutIconRequest(ordinal); }}>{icon}</button>
      : <span className="note-callout-icon" aria-hidden="true">{icon}</span>;
    return <aside key={key} className="note-callout" data-callout-icon={icon}>{iconElement}<div className="note-callout-content">{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</div></aside>;
  }
  if (node?.type === 'bulletList' || node?.type === 'orderedList') {
    const Tag = node.type === 'bulletList' ? 'ul' : 'ol';
    return <Tag key={key} start={node.type === 'orderedList' && typeof node.attrs?.start === 'number' && node.attrs.start !== 1 ? node.attrs.start : undefined}>{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</Tag>;
  }
  if (node?.type === 'listItem') return <li key={key}>{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</li>;
  if (node?.type === 'taskList') return <ul key={key} className="note-task-list">{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</ul>;
  if (node?.type === 'taskItem') return <li key={key} className="note-task-item"><span aria-hidden="true">{node.attrs?.checked ? '☑' : '□'}</span><div>{children.map((child: NoteNode, index: number) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</div></li>;
  if (node?.type === 'codeBlock') return <pre key={key}><code dir="auto"><span className="code-content">{renderInline(children, key, boardLinkMetadata, publicPresentation, searchQuery)}</span></code></pre>;
  return null;
};

export default function NoteContentView({ data, className = '', onCalloutIconClick = null, disableBoardLinkMetadata = false, searchQuery = null }: NoteContentViewProps) {
  const doc = getNoteContent(data);
  const publicPresentation = useContext(BoardLinkPresentationContext);
  const boardLinkMetadata = useBoardLinkMetadata(disableBoardLinkMetadata ? [] : collectBoardLinkIds(doc));
  if (!doc) return null;
  const calloutOrdinal = { current: 0 };
  return <div className={`note-rich-content ${className}`}>{doc.content.map((node: NoteNode, index: number) => renderBlock(node, `block-${index}`, onCalloutIconClick, calloutOrdinal, boardLinkMetadata, publicPresentation, searchQuery))}</div>;
}
