import { useEffect, useState, type CSSProperties, type HTMLAttributes, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import type { ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import type { LinkMedia } from '../../shared/domain/linkMedia';
import { getLinkMediaDimensions, getLinkMediaEmbedUrl } from '../../shared/domain/linkMedia';
import { LinkButton, ResizeGrabber } from '../../frontend/tools/shared';
import './linkVideoMedia.css';

const getPreviewUrl = (image: string | { regular?: string } | null | undefined) => {
  const candidate = typeof image === 'string' ? image : image?.regular;
  if (typeof candidate !== 'string' || !candidate.trim()) return '';
  try {
    const url = new URL(candidate, typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

interface LinkVideoMediaProps {
  media: LinkMedia;
  image?: string | { regular?: string } | null | undefined;
  title?: string | undefined;
  url?: string;
  width?: number;
  isSelected?: boolean | undefined;
  isPreview?: boolean | undefined;
  isTrashPreview?: boolean | undefined;
  onOpenLink?: (event: ReactMouseEvent<HTMLElement>) => void;
  titleNode?: ReactNode;
  showCaption?: boolean;
  renderCaption?: () => ReactNode;
  onCaptionPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onCaptionClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  onCaptionDoubleClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  canEdit: boolean;
  isEditing?: boolean | undefined;
  onEditClick?: () => void;
  isColumnCard?: boolean | undefined;
  onLinkStart?: ToolContext['onLinkStart'];
  item: ToolItem;
  onResizeStart?: ToolContext['onResizeStart'];
  onResizeReset?: (event: ReactMouseEvent<HTMLElement>) => void;
  containerAttributes?: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement>; 'data-card-selected'?: string; 'data-card-face'?: string };
  headerStyle?: CSSProperties;
  headerLinkStyle?: CSSProperties;
  captionStyle?: CSSProperties;
  bottomSpacer?: ReactNode;
  icon?: ReactNode;
  mediaOnly?: boolean;
  colorBar?: ReactNode;
  labelChips?: ReactNode;
  itemReactionControl?: ReactNode;
  attachedComments?: ReactNode;
}

const getAutoplayEmbedUrl = (embedUrl: string | null | undefined) => `${embedUrl}${embedUrl?.includes('?') ? '&' : '?'}autoplay=1`;

const getPosterHeight = (mediaDimensions: { width?: number; height?: number } | null | undefined, useRawResizeAspect: boolean) => {
  const ratio = (mediaDimensions?.height ?? 0) / (mediaDimensions?.width ?? 1) * 100;
  return `${useRawResizeAspect ? ratio : Math.floor(ratio)}%`;
};

export default function LinkVideoMedia({ media, image, title, url, width, isSelected, isPreview, isTrashPreview, onOpenLink, titleNode, showCaption, renderCaption, onCaptionPointerDown, onCaptionClick, onCaptionDoubleClick, canEdit, isEditing, onEditClick, isColumnCard, onLinkStart, item, onResizeStart, onResizeReset, containerAttributes, headerStyle, headerLinkStyle, captionStyle, bottomSpacer, icon, mediaOnly, colorBar, labelChips, itemReactionControl, attachedComments }: LinkVideoMediaProps) {
  const renderVideoFrame = () => (
    <div className="link-video-frame" style={{ paddingTop: posterHeight }}>
      {previewUrl && <img className="link-video-poster" src={previewUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      {canMountFrame && <iframe
        className={`link-video-iframe ${frameReady ? 'is-ready' : ''}`}
        src={getAutoplayEmbedUrl(embedUrl)}
        title={videoTitle}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        loading="eager"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        onLoad={() => setFrameReady(true)}
      />}
      {canMountFrame && !frameReady && <div className="link-video-loading" aria-live="polite">Loading video…</div>}
      {canMountFrame && canEdit && !isSelected && <div className="link-video-input-shield" aria-hidden="true" />}
      {!mediaOnly && !canMountFrame && !isPreview && !isTrashPreview && <button type="button" className="link-video-play" onClick={() => setActivated(true)} aria-label={`Play ${videoTitle}`}>
        <span aria-hidden="true">▶</span>
      </button>}
    </div>
  );
  const renderVideoHeader = () => {
    if (!mediaOnly) return (
      <div className="link-video-header" style={headerStyle}>
        {icon}
        <a className="min-w-0 truncate" href={url || undefined} target="_blank" rel="noreferrer" aria-label={`Open video on ${media.provider}`} onClick={onOpenLink} style={headerLinkStyle}>{url}</a>
      </div>
    );
    return url && <a className="sr-only" href={url} target="_blank" rel="noreferrer" onClick={onOpenLink}>Open video on {media.provider}</a>;
  };
  const renderVideoTitle = () => (!mediaOnly && (titleNode || title) && <div className="link-video-title">{titleNode || title}</div>);
  const renderVideoCaption = () => (
    !mediaOnly && showCaption && <div className="link-video-caption-region" onPointerDown={onCaptionPointerDown} onClick={onCaptionClick} onDoubleClick={onCaptionDoubleClick}>
      <div className="link-caption-region" style={captionStyle}>{renderCaption?.()}</div>
    </div>
  );
  const renderImagePickerButton = () => (canEdit && isSelected && !isEditing && <button type="button" className="absolute right-2 top-2 z-raised rounded bg-black/50 px-2 py-1 text-ui-xs text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={onEditClick}>Edit</button>);
  const renderResizeControl = () => (canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => { setResizeStartMedia(media); setRawResizePreview(true); onResizeStart(event, item); }} onDoubleClick={onResizeReset} />);

  const embedUrl = getLinkMediaEmbedUrl(media);
  const mediaDimensions = getLinkMediaDimensions(media);
  const previewUrl = getPreviewUrl(image);
  const [activated, setActivated] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [rawResizePreview, setRawResizePreview] = useState(false);
  const [resizeStartMedia, setResizeStartMedia] = useState<LinkMedia | null>(null);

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
    const finishOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') finishResizePreview(); };
    window.addEventListener('keydown', finishOnEscape);
    return () => {
      window.removeEventListener('pointerup', finishResizePreview);
      window.removeEventListener('pointercancel', finishResizePreview);
      window.removeEventListener('blur', finishResizePreview);
      window.removeEventListener('keydown', finishOnEscape);
    };
  }, []);

  const videoTitle = title || `${media.provider} video`;
  const canMountFrame = Boolean(embedUrl && activated && !isPreview && !isTrashPreview);
  const useRawResizeAspect = rawResizePreview && canEdit && resizeStartMedia !== media;
  const posterHeight = getPosterHeight(mediaDimensions, useRawResizeAspect);
  return (
    <div {...containerAttributes} className="link-video-card group" style={{ width }}>
      {colorBar}
      {renderVideoFrame()}
      {renderVideoHeader()}
      {renderVideoTitle()}
      {renderVideoCaption()}
      {labelChips}
      {itemReactionControl}
      {!mediaOnly && bottomSpacer}
      {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {renderImagePickerButton()}
      {attachedComments}
      {renderResizeControl()}
    </div>
  );
}
