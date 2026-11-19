import { useEffect, useState } from 'react';
import { getLinkMediaDimensions, getLinkMediaEmbedUrl } from '../../../shared/domain/linkMedia';
import { LinkButton, ResizeGrabber } from '../shared';
import './linkVideoMedia.css';

const getPreviewUrl = (image: any) => {
  const candidate = typeof image === 'string' ? image : image?.regular;
  if (typeof candidate !== 'string' || !candidate.trim()) return '';
  try {
    const url = new URL(candidate, typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

export default function LinkVideoMedia({ media, image, title, url, width, isSelected, isPreview, isTrashPreview, onOpenLink, titleNode, showCaption, renderCaption, onCaptionPointerDown, onCaptionClick, onCaptionDoubleClick, canEdit, isEditing, onEditClick, isColumnCard, onLinkStart, item, onResizeStart, onResizeReset, containerAttributes, headerStyle, headerLinkStyle, captionStyle, bottomSpacer, icon, mediaOnly, colorBar, labelChips, itemReactionControl, attachedComments }: any) {
  const embedUrl: any = getLinkMediaEmbedUrl(media);
  const mediaDimensions: any = getLinkMediaDimensions(media);
  const previewUrl = getPreviewUrl(image);
  const [activated, setActivated] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [rawResizePreview, setRawResizePreview] = useState(false);
  const [resizeStartMedia, setResizeStartMedia] = useState(null);

  useEffect(() => {
    if (!activated || frameReady) return undefined;
    const timeout = window.setTimeout(() => setFrameReady(true), 2000);
    return () => window.clearTimeout(timeout);
  }, [activated, frameReady]);

  useEffect(() => {
    const finishResizePreview = () => {
      setResizeStartMedia(null);
      setRawResizePreview(false);
    };
    window.addEventListener('pointerup', finishResizePreview);
    window.addEventListener('pointercancel', finishResizePreview);
    window.addEventListener('blur', finishResizePreview);
    const finishOnEscape = (event: any) => { if (event.key === 'Escape') finishResizePreview(); };
    window.addEventListener('keydown', finishOnEscape);
    return () => {
      window.removeEventListener('pointerup', finishResizePreview);
      window.removeEventListener('pointercancel', finishResizePreview);
      window.removeEventListener('blur', finishResizePreview);
      window.removeEventListener('keydown', finishOnEscape);
    };
  }, []);

  const canMountFrame = Boolean(embedUrl && activated && !isPreview && !isTrashPreview);
  const useRawResizeAspect = rawResizePreview && canEdit && resizeStartMedia !== media;
  const posterHeight = `${(useRawResizeAspect ? mediaDimensions.height / mediaDimensions.width * 100 : Math.floor(mediaDimensions.height / mediaDimensions.width * 100))}%`;
  return (
    <div {...containerAttributes} className="link-video-card group" style={{ width }}>
      {colorBar}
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
        {!mediaOnly && !canMountFrame && !isPreview && !isTrashPreview && <button type="button" className="link-video-play" onClick={() => setActivated(true)} aria-label={`Play ${title || `${media.provider} video`}`}>
          <span aria-hidden="true">▶</span>
        </button>}
      </div>
      {!mediaOnly && <div className="link-video-header" style={headerStyle}>
        {icon}
        <a className="min-w-0 truncate" href={url || undefined} target="_blank" rel="noreferrer" aria-label={`Open video on ${media.provider}`} onClick={onOpenLink} style={headerLinkStyle}>{url}</a>
      </div>}
      {mediaOnly && url && <a className="sr-only" href={url} target="_blank" rel="noreferrer" onClick={onOpenLink}>Open video on {media.provider}</a>}
      {!mediaOnly && (titleNode || title) && <div className="link-video-title">{titleNode || title}</div>}
      {!mediaOnly && showCaption && <div className="link-video-caption-region" onPointerDown={onCaptionPointerDown} onClick={onCaptionClick} onDoubleClick={onCaptionDoubleClick}>
        <div className="link-caption-region" style={captionStyle}>{renderCaption()}</div>
      </div>}
      {labelChips}
      {itemReactionControl}
      {!mediaOnly && bottomSpacer}
      {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {canEdit && isSelected && !isEditing && <button type="button" className="absolute right-2 top-2 z-raised rounded bg-black/50 px-2 py-1 text-ui-xs text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={onEditClick}>Edit</button>}
      {attachedComments}
      {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event: any) => { setResizeStartMedia(media); setRawResizePreview(true); onResizeStart(event, item); }} onDoubleClick={onResizeReset} />}
    </div>
  );
}
