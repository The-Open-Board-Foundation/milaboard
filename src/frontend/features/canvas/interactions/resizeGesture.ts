import { useCallback } from 'react';
import { getNoteGridUnitsFromWidth, LINK_MIN_WIDTH_GU, NOTE_DEFAULT_MIN_HEIGHT_GU } from '../../../../shared/domain/itemGeometry';
import { hasLinkMediaPoster, isRichLinkMediaVisible } from '../../../../shared/domain/linkMediaDisplay';
import { isValidLinkImageSize } from '../../../../shared/domain/linkImage';
import { measureNoteResizeContent } from '../../../tools/note/noteResize';
import { isImageResizeUnlockModifierDown } from '../../../tools/link/linkResize';
import { getCardTool } from '../../../tools/registry';

export function useResizeGesture({ getItemSize, toWorld, setCursorMode, beginInteraction, latest, nonMediaResizeHistoryRef }: any) {
  const handleResizePointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0) return;
    // Resizing must never create a native text selection from nearby content.
    e.preventDefault();
    e.stopPropagation();
    const { w, h } = getItemSize(item);
    const fileImage = item.type === 'file' ? e.currentTarget.parentElement?.querySelector('img') : null;
    const fileImageAspectRatio = fileImage?.naturalWidth > 0 && fileImage?.naturalHeight > 0
      ? fileImage.naturalWidth / fileImage.naturalHeight : null;
    const worldPointer = toWorld(e);
    const colorWidthModel = item.type === 'color' && Number.isFinite(item.data?.width) && item.data.width > 0;
    const colorCard = colorWidthModel ? e.currentTarget.closest?.('[data-color-swatch-card]') : null;
    const colorMedia = colorCard?.querySelector?.('.color-swatch-card__media');
    const colorMediaRect = colorMedia?.getBoundingClientRect?.();
    const colorCardRect = colorCard?.getBoundingClientRect?.();
    const zoomScale = Number.isFinite(latest.current.transform?.scale) && latest.current.transform.scale > 0
      ? latest.current.transform.scale
      : 1;
    const interfaceScaleAtStart = latest.current.interfaceScale || 1;
    const mediaHeightCSS = colorMediaRect ? colorMediaRect.height / zoomScale * interfaceScaleAtStart : h * interfaceScaleAtStart;
    const cardHeightCSS = colorCardRect ? colorCardRect.height / zoomScale * interfaceScaleAtStart : h * interfaceScaleAtStart;
    const noteHeightModel = item.type === 'note' && typeof item.data?.autoHeight === 'boolean';
    const linkWidthModel = item.type === 'link'
      && Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0;
    const linkRichMediaModel = item.type === 'link'
      && isRichLinkMediaVisible(item.data);
    const hasVisibleLinkImage = item.type === 'link'
      && item.data?.showMedia !== false
      && hasLinkMediaPoster(item.data);
    const startImageSize = isValidLinkImageSize(item.data?.imageFrameSize)
      ? item.data.imageFrameSize
      : (isValidLinkImageSize(item.data?.imageSize) ? item.data.imageSize : null);
    const linkImageMediaModel = hasVisibleLinkImage
      && item.data?.mediaType !== 'RICH'
      && (item.data?.mediaType === 'IMAGE' || item.data?.mediaType === undefined)
      && Boolean(startImageSize);
    const imageCard = linkImageMediaModel ? e.currentTarget.closest?.('.link-image-card') : null;
    const imageFrame = imageCard?.querySelector?.('.link-image-frame');
    const imageFrameRect = imageFrame?.getBoundingClientRect?.();
    const imageAspectLockEnabled = item.data?.mediaType === 'IMAGE';
    const richCard = linkRichMediaModel ? e.currentTarget.closest?.('.link-video-card') : null;
    const richFrame = richCard?.querySelector?.('.link-video-frame');
    const richCardRect = richCard?.getBoundingClientRect?.();
    const richFrameRect = richFrame?.getBoundingClientRect?.();
    const noteResizeMetrics = noteHeightModel
      ? measureNoteResizeContent(e.currentTarget, latest.current.transform?.scale, latest.current.interfaceScale, item.data?.backgroundColor === 'transparent')
      : null;
    const resizeDetails = {
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: w,
      startHeight: fileImageAspectRatio ? w / fileImageAspectRatio : h,
      ...(fileImageAspectRatio ? { fileImageAspectRatio, fileAttachmentId: item.data?.attachmentId } : {}),
      ...(colorWidthModel ? {
        colorWidthModel: true,
        startInterfaceScale: interfaceScaleAtStart,
        startWidthGU: item.data.width,
        startOuterHeightGU: cardHeightCSS / (10 * interfaceScaleAtStart),
        nonMediaHeightCSS: Math.max(0, cardHeightCSS - mediaHeightCSS),
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(noteHeightModel ? {
        noteHeightModel: true,
        startHeightGU: h / 10,
        resizeOriginY: item.y,
        resizeStartDistanceY: worldPointer.y - item.y,
        startInterfaceScale: latest.current.interfaceScale,
        startContentHeight: noteResizeMetrics?.contentHeight ?? h,
        minimumHeightGU: noteResizeMetrics?.minimumHeightGU ?? NOTE_DEFAULT_MIN_HEIGHT_GU
      } : {}),
      ...(linkWidthModel ? {
        linkWidthModel: true,
        startWidthGU: item.data.widthGU,
        minimumWidthGU: hasVisibleLinkImage ? 3 : LINK_MIN_WIDTH_GU,
        resizeOriginX: item.x,
        resizeStartDistance: worldPointer.x - item.x
      } : {}),
      ...(linkRichMediaModel ? {
        linkRichMediaModel: true,
        startWidthGU: Number.isFinite(item.data.widthGU) && item.data.widthGU > 0
          ? item.data.widthGU
          : getNoteGridUnitsFromWidth(w, interfaceScaleAtStart),
        startMediaIdentity: {
          url: item.data.url,
          provider: item.data.media.provider,
          videoId: item.data.media.videoId,
          hash: item.data.media.hash
        },
        startInterfaceScale: interfaceScaleAtStart,
        startOuterHeightGU: h / 10,
        richCardElement: richCard,
        startNonMediaHeightPx: richCardRect && richFrameRect
          ? Math.max(0, (richCardRect.height - richFrameRect.height) / zoomScale * interfaceScaleAtStart)
          : 0,
        measuredNonMediaHeightPx: richCardRect && richFrameRect
          ? Math.max(0, (richCardRect.height - richFrameRect.height) / zoomScale * interfaceScaleAtStart)
          : 0,
        contentVisibility: item.data.mediaOnlyDisplay === 'mediaOnly-preference'
          ? 'mediaOnly-preference'
          : (item.data.mediaOnlyDisplay === 'mediaOnly-tooSmall' ? 'mediaOnly-tooSmall' : 'showAll'),
        nonMediaHeightToWidthMap: richCard
          ? (nonMediaResizeHistoryRef.current.get(richCard) || (() => {
            const history = new Map<any, any>();
            nonMediaResizeHistoryRef.current.set(richCard, history);
            return history;
          })())
          : new Map<any, any>(),
        maxRecordedWidthGU: 0,
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(linkImageMediaModel ? {
        linkImageMediaModel: true,
        startWidthGU: Number.isFinite(item.data.widthGU) && item.data.widthGU > 0
          ? item.data.widthGU
          : getNoteGridUnitsFromWidth(w, interfaceScaleAtStart),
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
        contentVisibility: item.data.mediaOnlyDisplay === 'mediaOnly-preference'
          ? 'mediaOnly-preference'
          : (imageAspectLockEnabled && !isImageResizeUnlockModifierDown(e)
            ? 'showAll'
            : (item.data.mediaOnlyDisplay === 'mediaOnly-tooSmall' ? 'mediaOnly-tooSmall' : 'showAll')),
        nonMediaHeightToWidthMap: imageCard
          ? (nonMediaResizeHistoryRef.current.get(imageCard) || (() => {
            const history = new Map<any, any>();
            nonMediaResizeHistoryRef.current.set(imageCard, history);
            return history;
          })())
          : new Map<any, any>(),
        maxRecordedWidthGU: 0,
        imageAspectLockEnabled,
        imageResizeModifierDown: isImageResizeUnlockModifierDown(e),
        resizeOriginX: item.x,
        resizeOriginY: item.y,
        resizeStartDistance: worldPointer.x - item.x,
        resizeStartDistanceY: worldPointer.y - item.y
      } : {}),
      ...(item.type === 'note' && Number.isFinite(item.data?.widthGU) && item.data.widthGU > 0
        ? {
            startWidthGU: item.data.widthGU,
            resizeOriginX: item.x,
            resizeStartDistance: worldPointer.x - item.x
          }
        : {}),
      pointerId: e.pointerId,
      transformScale: latest.current.transform?.scale,
      interfaceScale: interfaceScaleAtStart
    };
    beginInteraction('resize', { ...resizeDetails, ...getCardTool(item.type)?.beginResize?.(item, e, resizeDetails) });
    setCursorMode('nwse-resize');
  }, [getItemSize, toWorld, setCursorMode, beginInteraction, latest, nonMediaResizeHistoryRef]);

  return handleResizePointerDown;
}
