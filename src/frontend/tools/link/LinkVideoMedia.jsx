import { useEffect, useState } from 'react';
import { getLinkMediaEmbedUrl } from '../../../shared/domain/linkMedia.js';
import { LinkButton, ResizeGrabber } from '../shared.jsx';
import './linkVideoMedia.css';

const getPreviewUrl = image => {
  const candidate = typeof image === 'string' ? image : image?.regular;
  if (typeof candidate !== 'string' || !candidate.trim()) return '';
  try {
    const url = new URL(candidate, typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

export default function LinkVideoMedia({ media, image, title, url, width, isSelected, isPreview, isTrashPreview, onOpenLink, titleNode, showCaption, renderCaption, onCaptionPointerDown, onCaptionClick, onCaptionDoubleClick, canEdit, isEditing, onEditClick, isColumnCard, onLinkStart, item, onResizeStart, containerAttributes, headerStyle, headerLinkStyle, captionStyle, bottomSpacer, icon }) {
  const embedUrl = getLinkMediaEmbedUrl(media);
  const previewUrl = getPreviewUrl(image);
  const [activated, setActivated] = useState(false);
  const [frameReady, setFrameReady] = useState(false);

  useEffect(() => {
    if (!activated || frameReady) return undefined;
    const timeout = window.setTimeout(() => setFrameReady(true), 2000);
    return () => window.clearTimeout(timeout);
  }, [activated, frameReady]);

  const canMountFrame = Boolean(embedUrl && activated && !isPreview && !isTrashPreview);
  const posterHeight = `${Math.floor((media.height / media.width) * 100)}%`;
  return (
    <div {...containerAttributes} className="link-video-card group" style={{ width }}>
      <div className="link-video-frame" style={{ paddingTop: posterHeight }}>
        {previewUrl && <img className="link-video-poster" src={previewUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        {canMountFrame && <iframe
          className={`link-video-iframe ${frameReady ? 'is-ready' : ''}`}
          src={`${embedUrl}${embedUrl.includes('?') ? '&' : '?'}autoplay=1`}
          title={title || `${media.provider} video`}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          loading="eager"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          onLoad={() => setFrameReady(true)}
        />}
        {canMountFrame && !frameReady && <div className="link-video-loading" aria-live="polite">Loading video…</div>}
        {canMountFrame && canEdit && !isSelected && <div className="link-video-input-shield" aria-hidden="true" />}
        {!canMountFrame && !isPreview && !isTrashPreview && <button type="button" className="link-video-play" onClick={() => setActivated(true)} aria-label={`Play ${title || `${media.provider} video`}`}>
          <span aria-hidden="true">▶</span>
        </button>}
      </div>
      <div className="link-video-header" style={headerStyle}>
        {icon}
        <a className="min-w-0 truncate" href={url || undefined} target="_blank" rel="noreferrer" aria-label={`Open video on ${media.provider}`} onClick={onOpenLink} style={headerLinkStyle}>{url}</a>
      </div>
      {title && <div className="link-video-title">{titleNode || title}</div>}
      {showCaption && <div className="link-video-caption-region" onPointerDown={onCaptionPointerDown} onClick={onCaptionClick} onDoubleClick={onCaptionDoubleClick}>
        <div className="link-caption-region" style={captionStyle}>{renderCaption()}</div>
      </div>}
      {bottomSpacer}
      {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {canEdit && isSelected && !isEditing && <button type="button" className="absolute right-2 top-2 z-10 rounded bg-black/50 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={onEditClick}>Edit</button>}
      {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => onResizeStart(event, item)} />}
    </div>
  );
}
