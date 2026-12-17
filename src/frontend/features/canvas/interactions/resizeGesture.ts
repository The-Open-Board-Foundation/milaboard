import { useCallback } from 'react';
import { isValidImageAspectRatio } from '../../../../shared/domain/fileImageFrame';
import { getNoteGridUnitsFromWidth, LINK_MIN_WIDTH_GU, NOTE_DEFAULT_MIN_HEIGHT_GU } from '../../../../shared/domain/itemGeometry';
import { hasLinkMediaPoster, isRichLinkMediaVisible } from '../../../../shared/domain/linkMediaDisplay';
import { isValidLinkImageSize } from '../../../../shared/domain/linkImage';
import { measureNoteResizeContent } from '../../../../cards/note/noteResize';
import { isImageResizeUnlockModifierDown } from '../../../../cards/link/linkResize';
import { getCardTool } from '../../../tools/registry';

type ResizeContext = {
  e: any;
  item: any;
  w: number;
  h: number;
  worldPointer: { x: number; y: number };
  zoomScale: number;
  interfaceScaleAtStart: number;
  latest: any;
  nonMediaResizeHistoryRef: any;
};

const pointerOrigin = ({ item, worldPointer }: ResizeContext) => ({
  resizeOriginX: item.x,
  resizeOriginY: item.y,
  resizeStartDistance: worldPointer.x - item.x,
  resizeStartDistanceY: worldPointer.y - item.y
});

const horizontalPointerOrigin = ({ item, worldPointer }: ResizeContext) => ({
  resizeOriginX: item.x,
  resizeStartDistance: worldPointer.x - item.x
});

const hasPositiveWidthGU = (item: any) => Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0;

const startWidthGU = ({ item, w, interfaceScaleAtStart }: ResizeContext) => (
  hasPositiveWidthGU(item) ? item.data.widthGU : getNoteGridUnitsFromWidth(w, interfaceScaleAtStart)
);

/** Reuse the non-media height history for one card element across resize gestures. */
const nonMediaHistory = (historyRef: any, element: any) => {
  if (!element) return new Map<any, any>();
  const existing = historyRef.current.get(element);
  if (existing) return existing;
  const history = new Map<any, any>();
  historyRef.current.set(element, history);
  return history;
};

const scaledHeight = (rect: any, fallback: number, ctx: ResizeContext) => (
  rect ? rect.height / ctx.zoomScale * ctx.interfaceScaleAtStart : fallback * ctx.interfaceScaleAtStart
);

const fileImageDetails = (ctx: ResizeContext) => {
  const { e, item, w, h } = ctx;
  const fileImage = item.type === 'file' ? e.currentTarget.parentElement?.querySelector('img') : null;
  const fileImageAspectRatio = fileImage?.naturalWidth > 0 && fileImage?.naturalHeight > 0
    ? fileImage.naturalWidth / fileImage.naturalHeight : null;
  return {
    startHeight: isValidImageAspectRatio(item.data?.imageFrameAspectRatio) || !fileImageAspectRatio ? h : w / fileImageAspectRatio,
    ...(fileImageAspectRatio ? { fileImageAspectRatio, fileAttachmentId: item.data?.attachmentId } : {})
  };
};

const colorResizeDetails = (ctx: ResizeContext) => {
  const { e, item, h, interfaceScaleAtStart } = ctx;
  if (!(item.type === 'color' && Number.isFinite(item.data?.width) && item.data.width > 0)) return {};
  const colorCard = e.currentTarget.closest?.('[data-color-swatch-card]');
  const colorMedia = colorCard?.querySelector?.('.color-swatch-card__media');
  const mediaHeightCSS = scaledHeight(colorMedia?.getBoundingClientRect?.(), h, ctx);
  const cardHeightCSS = scaledHeight(colorCard?.getBoundingClientRect?.(), h, ctx);
  return {
    colorWidthModel: true,
    startInterfaceScale: interfaceScaleAtStart,
    startWidthGU: item.data.width,
    startOuterHeightGU: cardHeightCSS / (10 * interfaceScaleAtStart),
    nonMediaHeightCSS: Math.max(0, cardHeightCSS - mediaHeightCSS),
    ...pointerOrigin(ctx)
  };
};

const noteHeightDetails = (ctx: ResizeContext) => {
  const { e, item, h, worldPointer, latest } = ctx;
  if (!(item.type === 'note' && typeof item.data?.autoHeight === 'boolean')) return {};
  const noteResizeMetrics = measureNoteResizeContent(e.currentTarget, latest.current.transform?.scale, latest.current.interfaceScale, item.data?.backgroundColor === 'transparent');
  return {
    noteHeightModel: true,
    startHeightGU: h / 10,
    resizeOriginY: item.y,
    resizeStartDistanceY: worldPointer.y - item.y,
    startInterfaceScale: latest.current.interfaceScale,
    startContentHeight: noteResizeMetrics?.contentHeight ?? h,
    minimumHeightGU: noteResizeMetrics?.minimumHeightGU ?? NOTE_DEFAULT_MIN_HEIGHT_GU
  };
};

const hasVisibleLinkImage = (item: any) => item.type === 'link'
  && item.data?.showMedia !== false
  && hasLinkMediaPoster(item.data);

const linkWidthDetails = (ctx: ResizeContext) => {
  const { item } = ctx;
  if (!(item.type === 'link' && hasPositiveWidthGU(item))) return {};
  return {
    linkWidthModel: true,
    startWidthGU: item.data.widthGU,
    minimumWidthGU: hasVisibleLinkImage(item) ? 3 : LINK_MIN_WIDTH_GU,
    ...horizontalPointerOrigin(ctx)
  };
};

const storedContentVisibility = (item: any) => (
  item.data.mediaOnlyDisplay === 'mediaOnly-tooSmall' ? 'mediaOnly-tooSmall' : 'showAll'
);

const richMediaDetails = (ctx: ResizeContext) => {
  const { e, item, h, interfaceScaleAtStart, zoomScale } = ctx;
  if (!(item.type === 'link' && isRichLinkMediaVisible(item.data))) return {};
  const richCard = e.currentTarget.closest?.('.link-video-card');
  const richFrame = richCard?.querySelector?.('.link-video-frame');
  const richCardRect = richCard?.getBoundingClientRect?.();
  const richFrameRect = richFrame?.getBoundingClientRect?.();
  const nonMediaHeightPx = richCardRect && richFrameRect
    ? Math.max(0, (richCardRect.height - richFrameRect.height) / zoomScale * interfaceScaleAtStart)
    : 0;
  return {
    linkRichMediaModel: true,
    startWidthGU: startWidthGU(ctx),
    startMediaIdentity: {
      url: item.data.url,
      provider: item.data.media.provider,
      videoId: item.data.media.videoId,
      hash: item.data.media.hash
    },
    startInterfaceScale: interfaceScaleAtStart,
    startOuterHeightGU: h / 10,
    richCardElement: richCard,
    startNonMediaHeightPx: nonMediaHeightPx,
    measuredNonMediaHeightPx: nonMediaHeightPx,
    contentVisibility: item.data.mediaOnlyDisplay === 'mediaOnly-preference'
      ? 'mediaOnly-preference'
      : storedContentVisibility(item),
    nonMediaHeightToWidthMap: nonMediaHistory(ctx.nonMediaResizeHistoryRef, richCard),
    maxRecordedWidthGU: 0,
    ...pointerOrigin(ctx)
  };
};

const startLinkImageSize = (item: any) => {
  if (isValidLinkImageSize(item.data?.imageFrameSize)) return item.data.imageFrameSize;
  return isValidLinkImageSize(item.data?.imageSize) ? item.data.imageSize : null;
};

const isLinkImageMediaModel = (item: any, startImageSize: any) => hasVisibleLinkImage(item)
  && item.data?.mediaType !== 'RICH'
  && (item.data?.mediaType === 'IMAGE' || item.data?.mediaType === undefined)
  && Boolean(startImageSize);

const imageContentVisibility = (e: any, item: any, imageAspectLockEnabled: boolean) => {
  if (item.data.mediaOnlyDisplay === 'mediaOnly-preference') return 'mediaOnly-preference';
  if (imageAspectLockEnabled && !isImageResizeUnlockModifierDown(e)) return 'showAll';
  return storedContentVisibility(item);
};

const imageMediaDetails = (ctx: ResizeContext) => {
  const { e, item, w, h, interfaceScaleAtStart, zoomScale } = ctx;
  const startImageSize = startLinkImageSize(item);
  if (!isLinkImageMediaModel(item, startImageSize)) return {};
  const imageCard = e.currentTarget.closest?.('.link-image-card');
  const imageFrame = imageCard?.querySelector?.('.link-image-frame');
  const imageFrameRect = imageFrame?.getBoundingClientRect?.();
  const imageAspectLockEnabled = item.data?.mediaType === 'IMAGE';
  return {
    linkImageMediaModel: true,
    startWidthGU: startWidthGU(ctx),
    startImageIdentity: {
      url: item.data.url,
      image: item.data.image,
      mediaType: item.data.mediaType,
      imageSize: item.data.imageSize
    },
    startImageSize,
    ...(Object.hasOwn(item.data, 'imageFrameSize') ? { startImageFrameSize: item.data.imageFrameSize } : {}),
    startInterfaceScale: interfaceScaleAtStart,
    startOuterHeightGU: h / 10,
    startMediaHeightGU: Math.max(0.01, imageFrameRect ? imageFrameRect.height / zoomScale / 10 : startImageSize.height / startImageSize.width * w / 10),
    imageCardElement: imageCard,
    measuredNonMediaHeightPx: imageCard && imageFrameRect
      ? Math.max(0, (imageCard.getBoundingClientRect().height - imageFrameRect.height) / zoomScale * interfaceScaleAtStart)
      : 0,
    contentVisibility: imageContentVisibility(e, item, imageAspectLockEnabled),
    nonMediaHeightToWidthMap: nonMediaHistory(ctx.nonMediaResizeHistoryRef, imageCard),
    maxRecordedWidthGU: 0,
    imageAspectLockEnabled,
    imageResizeModifierDown: isImageResizeUnlockModifierDown(e),
    ...pointerOrigin(ctx)
  };
};

const noteWidthDetails = (ctx: ResizeContext) => {
  const { item } = ctx;
  if (!(item.type === 'note' && hasPositiveWidthGU(item))) return {};
  return { startWidthGU: item.data.widthGU, ...horizontalPointerOrigin(ctx) };
};

export function useResizeGesture({ getItemSize, toWorld, setCursorMode, beginInteraction, latest, nonMediaResizeHistoryRef }: any) {
  const handleResizePointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0 || (item.type === 'column' && item.data?.locked)) return;
    // Resizing must never create a native text selection from nearby content.
    e.preventDefault();
    e.stopPropagation();
    const { w, h } = getItemSize(item);
    const zoomScale = Number.isFinite(latest.current.transform?.scale) && latest.current.transform.scale > 0
      ? latest.current.transform.scale
      : 1;
    const ctx: ResizeContext = {
      e, item, w, h,
      worldPointer: toWorld(e),
      zoomScale,
      interfaceScaleAtStart: latest.current.interfaceScale || 1,
      latest,
      nonMediaResizeHistoryRef
    };
    const resizeDetails = {
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: w,
      ...fileImageDetails(ctx),
      ...colorResizeDetails(ctx),
      ...noteHeightDetails(ctx),
      ...linkWidthDetails(ctx),
      ...richMediaDetails(ctx),
      ...imageMediaDetails(ctx),
      ...noteWidthDetails(ctx),
      pointerId: e.pointerId,
      transformScale: latest.current.transform?.scale,
      interfaceScale: ctx.interfaceScaleAtStart,
      ...(item.type === 'column' ? {
        columnWidthModel: true,
        savedColumnWidth: item.data.width,
        ...horizontalPointerOrigin(ctx)
      } : {})
    };
    beginInteraction('resize', { ...resizeDetails, ...getCardTool(item.type)?.beginResize?.(item, e, resizeDetails) });
    setCursorMode('nwse-resize');
  }, [getItemSize, toWorld, setCursorMode, beginInteraction, latest, nonMediaResizeHistoryRef]);

  return handleResizePointerDown;
}
