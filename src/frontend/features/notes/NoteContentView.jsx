import React, { useContext } from 'react';
import { getNoteContent, isSafeNoteLink, isValidNoteBoardLinkAttrs, NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent.js';
import { BoardLinkPresentationContext, collectBoardLinkIds, useBoardLinkMetadata } from './boardLinkMetadata.js';
import { getNoteMarkForeground } from './noteMarkStyles.js';
import { hasAuthoredQuoteMarks } from '../../../shared/domain/noteQuotes.js';
import { getCalloutIcon } from '../../../shared/domain/noteCallout.js';

const nodeText = node => node?.type === 'text' ? node.text || '' : (node?.content || []).map(nodeText).join('');

const renderInline = (nodes, keyPrefix = 'inline', boardLinkMetadata = {}, publicPresentation = null) => (nodes || []).map((node, index) => {
  const key = `${keyPrefix}-${index}`;
  if (node?.type === 'hardBreak') return <br key={key} />;
  if (node?.type === 'boardLink' && isValidNoteBoardLinkAttrs(node.attrs)) {
    const metadata = boardLinkMetadata[node.attrs.boardId];
    const color = metadata?.color || '#c5c6dc';
    if (publicPresentation) {
      const isInScope = publicPresentation.boardIds?.has(node.attrs.boardId);
      const content = <><svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false"><path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" /><path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="#323b4a" strokeWidth="1.2" /></svg><span className="node-inlineBoardLink-title">{node.attrs.label}</span></>;
      const basePath = publicPresentation.basePath || (publicPresentation.token ? `/publish/${encodeURIComponent(publicPresentation.token)}` : null);
      const href = node.attrs.boardId === publicPresentation.rootId
        ? basePath
        : basePath ? `${basePath}/${encodeURIComponent(node.attrs.boardId)}` : null;
      return isInScope && href
        ? <a key={key} className="node-inlineBoardLink" href={href}>{content}</a>
        : <span key={key} className="node-inlineBoardLink" aria-label={node.attrs.label}>{content}</span>;
    }
    return <a key={key} className="node-inlineBoardLink" data-board-id={node.attrs.boardId} href={node.attrs.href} target="_blank" rel="noopener noreferrer">
      <svg className="node-inlineBoardLink-icon" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true" focusable="false">
        <path d="M2.25 3.25h11.5v10.5H2.25z" fill={color} stroke={color} strokeWidth="1.5" />
        <path d="M5.25 3.25v10.5m5.5-10.5v10.5" fill="none" stroke="#323b4a" strokeWidth="1.2" />
      </svg>
      <span className="node-inlineBoardLink-title">{metadata?.title || node.attrs.label}</span>
    </a>;
  }
  if (node?.type === 'mention') {
    const label = typeof node.attrs?.label === 'string' ? node.attrs.label : '';
    return <span key={key} className="note-mention" style={{ color: 'var(--mila-accent)', fontWeight: 500 }}>@{label}</span>;
  }
  if (node?.type !== 'text') return null;
  let child = node.text || '';
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') child = <strong key={`${key}-bold`}>{child}</strong>;
    else if (mark.type === 'italic') child = <em key={`${key}-italic`}>{child}</em>;
    else if (mark.type === 'strike') child = <s key={`${key}-strike`}>{child}</s>;
    else if (mark.type === 'underline') child = <u key={`${key}-underline`}>{child}</u>;
    else if (mark.type === 'code') child = <code key={`${key}-code`} className="note-inline-code">{child}</code>;
    else if (mark.type === 'textColor') {
      const color = NOTE_TEXT_COLORS[mark.attrs?.color];
      if (color) child = <span key={`${key}-color`} style={{ color }}>{child}</span>;
    } else if (mark.type === 'highlight') {
      const color = NOTE_HIGHLIGHT_COLORS[mark.attrs?.color];
      if (color) child = <span key={`${key}-highlight`} style={{ backgroundColor: color, color: getNoteMarkForeground(null, mark.attrs?.color) }}>{child}</span>;
    } else if (mark.type === 'link' && isSafeNoteLink(mark.attrs?.href)) {
      child = <a key={`${key}-link`} href={mark.attrs.href} target="_blank" rel="noopener noreferrer">{child}</a>;
    }
  }
  return <React.Fragment key={key}>{child}</React.Fragment>;
});

const renderBlock = (node, key, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation) => {
  const children = Array.isArray(node?.content) ? node.content : [];
  if (node?.type === 'paragraph') {
    return <p key={key} className={node.attrs?.size === 'small' ? 'note-small-text' : undefined} style={{ textAlign: node.attrs?.textAlign === 'center' ? 'center' : undefined }}>{renderInline(children, key, boardLinkMetadata, publicPresentation)}</p>;
  }
  if (node?.type === 'heading') {
    const Tag = node.attrs?.level === 2 ? 'h2' : 'h1';
    return <Tag key={key} style={{ textAlign: node.attrs?.textAlign === 'center' ? 'center' : undefined }}>{renderInline(children, key, boardLinkMetadata, publicPresentation)}</Tag>;
  }
  if (node?.type === 'horizontalRule') return <hr key={key} className="note-horizontal-rule" />;
  if (node?.type === 'blockquote') return <blockquote key={key} className={hasAuthoredQuoteMarks(nodeText(children[0]), nodeText(children.at(-1))) ? 'note-authored-quotes' : undefined}>{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</blockquote>;
  if (node?.type === 'callout') {
    const ordinal = calloutOrdinal.current++;
    const icon = getCalloutIcon(node.attrs?.icon);
    const iconElement = calloutIconRequest
      ? <button type="button" className="note-callout-icon" aria-label={`Change callout icon ${icon}`} onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={event => { event.preventDefault(); event.stopPropagation(); calloutIconRequest(ordinal); }}>{icon}</button>
      : <span className="note-callout-icon" aria-hidden="true">{icon}</span>;
    return <aside key={key} className="note-callout" data-callout-icon={icon}>{iconElement}<div className="note-callout-content">{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</div></aside>;
  }
  if (node?.type === 'bulletList' || node?.type === 'orderedList') {
    const Tag = node.type === 'bulletList' ? 'ul' : 'ol';
    return <Tag key={key} start={node.type === 'orderedList' && node.attrs?.start !== 1 ? node.attrs?.start : undefined}>{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</Tag>;
  }
  if (node?.type === 'listItem') return <li key={key}>{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</li>;
  if (node?.type === 'taskList') return <ul key={key} className="note-task-list">{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</ul>;
  if (node?.type === 'taskItem') return <li key={key} className="note-task-item"><span aria-hidden="true">{node.attrs?.checked ? '☑' : '□'}</span><div>{children.map((child, index) => renderBlock(child, `${key}-${index}`, calloutIconRequest, calloutOrdinal, boardLinkMetadata, publicPresentation))}</div></li>;
  if (node?.type === 'codeBlock') return <pre key={key}><code dir="auto"><span className="code-content">{children.map((child, index) => renderInline([child], `${key}-${index}`, boardLinkMetadata, publicPresentation))}</span></code></pre>;
  return null;
};

export default function NoteContentView({ data, className = '', onCalloutIconClick = null, disableBoardLinkMetadata = false }) {
  const doc = getNoteContent(data);
  const publicPresentation = useContext(BoardLinkPresentationContext);
  const boardLinkMetadata = useBoardLinkMetadata(disableBoardLinkMetadata ? [] : collectBoardLinkIds(doc));
  if (!doc) return null;
  const calloutOrdinal = { current: 0 };
  return <div className={`note-rich-content ${className}`}>{doc.content.map((node, index) => renderBlock(node, `block-${index}`, onCalloutIconClick, calloutOrdinal, boardLinkMetadata, publicPresentation))}</div>;
}
