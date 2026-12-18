import { getColumnResizeWidth } from './columnResize';
import { captureLegacyLineCurves, applyLegacyLineCurves } from '../../../../cards/arrow/legacyLineCurves';
import { useLayoutEffect } from 'react';
import { getCardTool } from '../../../tools/registry';
import { restoreCancelledInteraction } from './boardState';
import { getNoteGridUnitsFromWidth, getNoteWidthFromGridUnits, IMAGE_MIN_DIMENSION, LINK_MIN_WIDTH_GU, NOTE_DEFAULT_MIN_HEIGHT_GU, NOTE_MIN_WIDTH_GU } from '../../../../shared/domain/itemGeometry';
import { COLOR_SWATCH_MIN_WIDTH_GU } from '../../../../shared/domain/colorSwatch';
import { hasLinkMediaPoster, isRichLinkMediaVisible } from '../../../../shared/domain/linkMediaDisplay';
import { isValidLinkImageSize } from '../../../../shared/domain/linkImage';
import { measureNoteResizeContent } from '../../../../cards/note/noteResize';
import { getColorResizeData } from '../../../../cards/color/colorResize';
import { getLinkImageResizeData, getRichMediaNonMediaHeight, getRichMediaResizeData, hasSameLinkImageResizeIdentity } from '../../../../cards/link/linkResize';
import { hasCurrentInteractionScope, type PointerContext } from './pointerContext';

const isLinkMediaResizePending = (activeDrag: any, latestState: any) => activeDrag?.type === 'resize'
  && Boolean(activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel)
  && Boolean(activeDrag.latestResizeWorldPoint)
  && Boolean(activeDrag.latestResizeRequest)
  && hasCurrentInteractionScope(latestState, activeDrag, true);

const matchesLinkResizeIdentity = (item: any, activeDrag: any) => {
  if (!activeDrag.linkRichMediaModel) return hasSameLinkImageResizeIdentity(item, activeDrag.startImageIdentity);
  const identity = activeDrag.startMediaIdentity;
  return item.data.url === identity.url
    && item.data.media?.provider === identity.provider
    && item.data.media?.videoId === identity.videoId
    && item.data.media?.hash === identity.hash;
};

const measureLinkNonMediaHeightPx = (activeDrag: any, transform: any) => {
  const historyNode = activeDrag.richCardElement || activeDrag.imageCardElement;
  const frame = historyNode?.querySelector?.(activeDrag.imageCardElement ? '.link-image-frame' : '.link-video-frame');
  const cardRect = historyNode?.getBoundingClientRect?.();
  const frameRect = frame?.getBoundingClientRect?.();
  if (!cardRect || !frameRect) return null;
  const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
  const zoomScale = Number.isFinite(transform?.scale) && transform.scale > 0 ? transform.scale : 1;
  return Math.max(0, (cardRect.height - frameRect.height) / zoomScale * interfaceScaleAtStart);
};

const recordLinkNonMediaMeasurement = (activeDrag: any, widthGU: number, nonMediaHeightPx: number, measurementChanged: boolean, previousMeasuredHeightPx: number) => {
  if (activeDrag.contentVisibility !== 'showAll' || widthGU < 12 || nonMediaHeightPx <= 0) return previousMeasuredHeightPx;
  const measuredHeightPx = measurementChanged ? nonMediaHeightPx : previousMeasuredHeightPx;
  if (measurementChanged) activeDrag.measuredNonMediaHeightPx = measuredHeightPx;
  const history = activeDrag.nonMediaHeightToWidthMap;
  const heightGU = nonMediaHeightPx / (10 * (activeDrag.startInterfaceScale || 1));
  const priorWidthGU = history?.get(heightGU);
  if (!priorWidthGU || widthGU < priorWidthGU) history?.set(heightGU, widthGU);
  activeDrag.maxRecordedWidthGU = Math.max(activeDrag.maxRecordedWidthGU || 0, widthGU);
  return measuredHeightPx;
};

const findRecordedLinkSize = (history: any, widthGU: number) => {
  let recordedSize = { heightGU: 0, widthGU: 0 };
  history?.forEach((recordedWidthGU: any, recordedHeightGU: any) => {
    if (recordedWidthGU <= widthGU && recordedWidthGU > recordedSize.widthGU) {
      recordedSize = { heightGU: recordedHeightGU, widthGU: recordedWidthGU };
    }
  });
  return recordedSize;
};

const resolveGrownTooSmallVisibility = (activeDrag: any, widthGU: number, outerHeightGU: number, fallback: any) => {
  const history = activeDrag.nonMediaHeightToWidthMap;
  const widthExceedsRecorded = widthGU >= (activeDrag.maxRecordedWidthGU || 0) + 3;
  const recordedSize = findRecordedLinkSize(history, widthGU);
  if (!history?.size || widthExceedsRecorded) {
    return { visibility: 'showAll', effectiveNonMediaHeightPx: 0, shouldRecompute: fallback.shouldRecompute };
  }
  if (recordedSize.heightGU <= outerHeightGU - 4) {
    const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
    return {
      visibility: 'showAll',
      effectiveNonMediaHeightPx: recordedSize.heightGU * 10 * interfaceScaleAtStart,
      shouldRecompute: fallback.shouldRecompute
    };
  }
  return { ...fallback, shouldRecompute: false };
};

const resolveLinkResizeVisibility = (activeDrag: any, requestedSize: any, measuredHeightPx: number, shouldRecompute: boolean, sizeGrew: boolean) => {
  const { widthGU, outerHeightGU } = requestedSize;
  const visibility = activeDrag.contentVisibility || 'showAll';
  const fallback = { visibility, effectiveNonMediaHeightPx: widthGU < 12 ? 0 : measuredHeightPx, shouldRecompute };
  if (visibility === 'mediaOnly-tooSmall') {
    return sizeGrew ? resolveGrownTooSmallVisibility(activeDrag, widthGU, outerHeightGU, fallback) : { ...fallback, shouldRecompute: false };
  }
  const interfaceScaleAtStart = activeDrag.startInterfaceScale || 1;
  if (visibility === 'showAll' && widthGU >= 12 && outerHeightGU - measuredHeightPx / (10 * interfaceScaleAtStart) < 4) {
    return { visibility: 'mediaOnly-tooSmall', effectiveNonMediaHeightPx: 0, shouldRecompute: true };
  }
  return fallback;
};

const computeLinkMediaResizePatch = (activeDrag: any, currentItem: any, nonMediaHeightPx: number) => {
  const requestedSize = activeDrag.latestResizeRequest;
  const { widthGU, outerHeightGU } = requestedSize;
  const lastSize = activeDrag.lastProcessedResizeRequest || {
    widthGU: activeDrag.startWidthGU,
    outerHeightGU: activeDrag.startOuterHeightGU
  };
  const sizeGrew = widthGU > lastSize.widthGU || outerHeightGU > lastSize.outerHeightGU;
  const previousMeasuredHeightPx = activeDrag.measuredNonMediaHeightPx ?? activeDrag.startNonMediaHeightPx ?? 0;
  const measurementChanged = nonMediaHeightPx > 0 && Math.abs(nonMediaHeightPx - previousMeasuredHeightPx) >= 1;
  if (activeDrag.contentVisibility === 'mediaOnly-preference') return null;

  const measuredHeightPx = recordLinkNonMediaMeasurement(activeDrag, widthGU, nonMediaHeightPx, measurementChanged, previousMeasuredHeightPx);

  // Locked IMAGE records content measurements but never hides metadata or
  // changes the saved frame aspect.
  if (activeDrag.linkImageMediaModel && activeDrag.imageAspectLockEnabled && !activeDrag.imageResizeModifierDown) {
    activeDrag.lastProcessedResizeRequest = requestedSize;
    return null;
  }

  const { visibility, effectiveNonMediaHeightPx, shouldRecompute } = resolveLinkResizeVisibility(
    activeDrag, requestedSize, measuredHeightPx, measurementChanged || sizeGrew, sizeGrew
  );
  activeDrag.contentVisibility = visibility;
  activeDrag.lastProcessedResizeRequest = requestedSize;
  if (!shouldRecompute) return null;
  activeDrag.measuredNonMediaHeightPx = effectiveNonMediaHeightPx;
  const calculationItem = { ...currentItem, data: { ...currentItem.data, mediaOnlyDisplay: visibility } };
  const getResizeData = activeDrag.linkRichMediaModel ? getRichMediaResizeData : getLinkImageResizeData;
  const patch: any = getResizeData(
    activeDrag, calculationItem, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale || 1,
    effectiveNonMediaHeightPx, false
  );
  if (!patch) return null;
  patch.mediaOnlyDisplay = visibility;
  return patch;
};

const applyLinkMediaResizePatch = (data: any, patch: any, activeDrag: any) => {
  if (activeDrag.linkRichMediaModel) data.media = patch.media;
  else if (patch.updateFrameSize) data.imageFrameSize = patch.imageFrameSize;
  else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) data.imageFrameSize = activeDrag.startImageFrameSize;
  else delete data.imageFrameSize;
  return data;
};

const isSameLinkMediaResizeData = (nextData: any, currentData: any) => JSON.stringify(nextData.media) === JSON.stringify(currentData.media)
  && JSON.stringify(nextData.imageFrameSize) === JSON.stringify(currentData.imageFrameSize)
  && nextData.widthGU === currentData.widthGU
  && nextData.width === currentData.width
  && nextData.mediaOnlyDisplay === currentData.mediaOnlyDisplay;

const applyLinkResizeMovePatch = (nextData: any, currentItem: any, activeDrag: any, worldPoint: any, nonMediaHeight: any) => {
  if (!matchesLinkResizeIdentity(currentItem, activeDrag)) return false;
  const getResizeData = activeDrag.linkRichMediaModel ? getRichMediaResizeData : getLinkImageResizeData;
  const patch: any = getResizeData(activeDrag, currentItem, worldPoint, activeDrag.startInterfaceScale, nonMediaHeight, false);
  if (!patch) return false;
  nextData.widthGU = patch.widthGU;
  nextData.width = patch.width;
  applyLinkMediaResizePatch(nextData, patch, activeDrag);
  nextData.mediaOnlyDisplay = patch.mediaOnlyDisplay;
  if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
  else delete nextData.height;
  return true;
};

const linkMediaResizeDataChanged = (currentData: any, nextData: any, activeDrag: any) => {
  const displayChanged = currentData.mediaOnlyDisplay !== nextData.mediaOnlyDisplay;
  if (activeDrag.linkRichMediaModel && (JSON.stringify(currentData.media) !== JSON.stringify(nextData.media) || displayChanged)) return true;
  return Boolean(activeDrag.linkImageMediaModel
    && (JSON.stringify(currentData.imageFrameSize) !== JSON.stringify(nextData.imageFrameSize) || displayChanged));
};

const noteResizeHeightChanged = (currentItem: any, nextData: any, activeDrag: any, newHeight: any) => {
  if (currentItem.type !== 'note') return false;
  if (!activeDrag.noteHeightModel) return currentItem.data.minHeight !== newHeight;
  return currentItem.data.minHeightGU !== nextData.minHeightGU || currentItem.data.maxHeightGU !== nextData.maxHeightGU;
};

export function useLinkResizeMeasurement({
  dragStateRef, latest, items, setItems, transform, interfaceScale, resizeModifierRevision
}: Pick<PointerContext,
  'dragStateRef' | 'latest' | 'items' | 'setItems' | 'transform' | 'interfaceScale' | 'resizeModifierRevision'
>) {
  useLayoutEffect(() => {
    const activeDrag = dragStateRef.current;
    if (!isLinkMediaResizePending(activeDrag, latest.current)) return;

    const currentItem = items.find((item: any) => item.id === activeDrag.itemId && item.type === 'link');
    if (!currentItem || !matchesLinkResizeIdentity(currentItem, activeDrag)) return;

    const nonMediaHeightPx = measureLinkNonMediaHeightPx(activeDrag, latest.current.transform);
    if (nonMediaHeightPx == null) return;
    const patch = computeLinkMediaResizePatch(activeDrag, currentItem, nonMediaHeightPx);
    if (!patch) return;

    const nextData = applyLinkMediaResizePatch(
      { ...currentItem.data, widthGU: patch.widthGU, width: patch.width, mediaOnlyDisplay: patch.mediaOnlyDisplay },
      patch,
      activeDrag
    );
    if (Object.hasOwn(currentItem.data, 'height')) nextData.height = currentItem.data.height;
    else delete nextData.height;
    if (isSameLinkMediaResizeData(nextData, currentItem.data)) return;

    setItems((previous: any) => previous.map((item: any) => {
      if (dragStateRef.current !== activeDrag || !hasCurrentInteractionScope(latest.current, activeDrag, true)) return item;
      if (item.id !== activeDrag.itemId || item.type !== 'link') return item;
      if (!matchesLinkResizeIdentity(item, activeDrag)) return item;
      const data = applyLinkMediaResizePatch({
        ...item.data,
        widthGU: patch.widthGU,
        width: patch.width,
        mediaOnlyDisplay: patch.mediaOnlyDisplay
      }, patch, activeDrag);
      return { ...item, data };
    }));
  }, [items, transform, interfaceScale, resizeModifierRevision, dragStateRef, setItems, latest]);
}

export function prepareResize({
  activeDrag, move, worldX, latest, boardRef, transform, setItems, worldY
}: Pick<PointerContext,
  'activeDrag' | 'move' | 'worldX' | 'latest' | 'boardRef' | 'transform' | 'setItems' | 'worldY'
>) {
  const columnResizeWidth = activeDrag.columnWidthModel && Math.abs(move.clientX - activeDrag.startX) > 0.5
    ? getColumnResizeWidth(activeDrag.startWidth, activeDrag.resizeStartDistance, worldX - activeDrag.resizeOriginX)
    : activeDrag.startWidth;
  function captureResizeCurves() {
    const didResize = activeDrag.columnWidthModel
      ? columnResizeWidth !== activeDrag.startWidth
      : Math.abs(move.clientX - activeDrag.startX) > 0.5 || Math.abs(move.clientY - activeDrag.startY) > 0.5;
    if (activeDrag.type === 'resize' && !activeDrag.legacyCurvesCaptured
        && didResize) {
      activeDrag.legacyCurvesCaptured = true;
      activeDrag.legacyCurvePromotions = captureLegacyLineCurves(latest.current.allItems, [activeDrag.itemId], {
        board: boardRef.current, transform, getDimensions: latest.current.getItemDimensions,
        cache: latest.current.columnLineCache, interfaceScale: latest.current.interfaceScale
      });
      if (activeDrag.legacyCurvePromotions.size) setItems((previous: any) => applyLegacyLineCurves(previous, activeDrag.legacyCurvePromotions));
    }
  }

  captureResizeCurves();
  function trackLinkMediaResize() {
    if (activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel) {
      activeDrag.latestResizeWorldPoint = { x: worldX, y: worldY };
      const currentLink = latest.current.items.find((item: any) => item.id === activeDrag.itemId && item.type === 'link');
      const requestPatch = activeDrag.linkRichMediaModel
        ? (currentLink && getRichMediaResizeData(
          activeDrag, currentLink, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale,
          getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale), false
        ))
        : (currentLink && hasSameLinkImageResizeIdentity(currentLink, activeDrag.startImageIdentity)
          ? getLinkImageResizeData(
            activeDrag, currentLink, activeDrag.latestResizeWorldPoint, activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale), false
          )
          : null);
      if (requestPatch) activeDrag.latestResizeRequest = {
        widthGU: requestPatch.requestedOuterWidthGU,
        outerHeightGU: requestPatch.requestedOuterHeightGU
      };
    }
  }

  trackLinkMediaResize();

  return columnResizeWidth;
}

export function resizeDraggedItem({
  activeDrag, columnResizeWidth, gridSize, snapToGrid, dxWorld, dyWorld, worldX, worldY, latest, toWorld,
  move, setItems
}: Pick<PointerContext,
  'activeDrag' | 'columnResizeWidth' | 'gridSize' | 'snapToGrid' | 'dxWorld' | 'dyWorld' | 'worldX' | 'worldY' |
  'latest' | 'toWorld' | 'move' | 'setItems'
>) {
  function resizeItem(prev: any) {
    const currentItem = prev.find((i: any) => i.id === activeDrag.itemId);
    if (!currentItem) return prev;
    if (activeDrag.columnWidthModel) {
      if (currentItem.type !== 'column' || currentItem.data.locked) return prev;
      const savedWidth = columnResizeWidth === activeDrag.startWidth ? activeDrag.savedColumnWidth : columnResizeWidth;
      if (currentItem.data.width === savedWidth) return prev;
      const data = { ...currentItem.data };
      if (savedWidth === undefined) delete data.width;
      else data.width = savedWidth;
      return prev.map((item: any) => item === currentItem ? { ...item, data } : item);
    }

    function getResizeDimensions() {
      let newWidth = Math.max(gridSize * 3, snapToGrid(activeDrag.startWidth + dxWorld));
      let newHeight = Math.max(gridSize * 2, snapToGrid(activeDrag.startHeight + dyWorld));

      const naturalAspectRatio = currentItem.type === 'file' && currentItem.data.attachmentId === activeDrag.fileAttachmentId
        ? activeDrag.fileImageAspectRatio : currentItem.data.imageAspectRatio;
      const fileAspectRatio = currentItem.data.imageFrameAspectRatio ?? naturalAspectRatio;
      if (currentItem.type === 'file' && Number.isFinite(fileAspectRatio) && fileAspectRatio > 0) {
        const ratio = fileAspectRatio;
        const requestedWidth = Math.max(activeDrag.startWidth + dxWorld, (activeDrag.startHeight + dyWorld) * ratio);
        // Image media has a four-grid-unit minimum in both dimensions.
        newWidth = Math.max(IMAGE_MIN_DIMENSION, IMAGE_MIN_DIMENSION * ratio, snapToGrid(requestedWidth));
        newHeight = newWidth / ratio;
      } else if (currentItem.type === 'draw' && currentItem.data.scaleStrokes === true) {
        const ratio = currentItem.data.originalWidth / currentItem.data.originalHeight;
        const requestedWidth = Math.max(activeDrag.startWidth + dxWorld, (activeDrag.startHeight + dyWorld - 2) * ratio + 2);
        newWidth = Math.max(gridSize, snapToGrid(requestedWidth), 2.01);
        newHeight = (newWidth - 2) / ratio + 2;
      } else if (currentItem.type === 'draw') {
        const ratio = activeDrag.startWidth / activeDrag.startHeight;
        const mouseWidth = activeDrag.startWidth + dxWorld;
        const mouseHeight = activeDrag.startHeight + dyWorld;
        if (mouseWidth / ratio > mouseHeight) {
          newWidth = Math.max(gridSize * 2, snapToGrid(mouseWidth));
          newHeight = newWidth / ratio;
        } else {
          newHeight = Math.max(gridSize * 2, snapToGrid(mouseHeight));
          newWidth = newHeight * ratio;
        }
      }
      return { newWidth, newHeight, fileAspectRatio };
    }

    const { newWidth, newHeight, fileAspectRatio } = getResizeDimensions();

    const nextData = currentItem.type === 'color'
      ? { ...currentItem.data, width: newWidth }
      : { ...currentItem.data, width: newWidth, height: newHeight };
    const cardResizePatch = getCardTool(currentItem.type)?.computeResize?.(
      activeDrag,
      currentItem,
      { x: worldX, y: worldY },
      { zoomScale: latest.current.transform?.scale }
    );
    if (cardResizePatch) Object.assign(nextData, cardResizePatch);
    if (currentItem.type === 'file' && Number.isFinite(fileAspectRatio) && fileAspectRatio > 0) {
      nextData.imageAspectRatio = currentItem.data.imageFrameAspectRatio ? currentItem.data.imageAspectRatio : fileAspectRatio;
    }
    function applyNoteAndLinkWidth() {
      if (currentItem.type === 'note') {
        if (activeDrag.noteHeightModel) {
          const pointerWorld = toWorld(move);
          const startDistance = activeDrag.resizeStartDistanceY;
          const distance = pointerWorld.y - activeDrag.resizeOriginY;
          const rawHeightGU = Number.isFinite(startDistance) && startDistance > 0
            ? activeDrag.startHeightGU * distance / startDistance
            : (activeDrag.startHeight + dyWorld) / 10;
          const previewHeightGU = Math.max(activeDrag.minimumHeightGU, rawHeightGU);
          nextData.height = previewHeightGU * 10;
          nextData.autoHeight = false;
          nextData.minHeightGU = previewHeightGU;
          nextData.maxHeightGU = previewHeightGU;
        } else {
          nextData.minHeight = newHeight;
        }
        if (Number.isFinite(activeDrag.startWidthGU) && activeDrag.startWidthGU > 0) {
          const pointerWorld = toWorld(move);
          const startDistance = activeDrag.resizeStartDistance;
          const distance = pointerWorld.x - activeDrag.resizeOriginX;
          const widthGU = Number.isFinite(startDistance) && startDistance > 0
            ? Math.max(NOTE_MIN_WIDTH_GU, activeDrag.startWidthGU * distance / startDistance)
            : Math.max(NOTE_MIN_WIDTH_GU, getNoteGridUnitsFromWidth(activeDrag.startWidth + dxWorld, latest.current.interfaceScale));
          nextData.widthGU = Math.round(widthGU * 100) / 100;
          nextData.width = nextData.widthGU * 10 - 2;
        }
      }
      if (currentItem.type === 'link' && activeDrag.linkWidthModel) {
        const pointerWorld = toWorld(move);
        const startDistance = activeDrag.resizeStartDistance;
        const distance = pointerWorld.x - activeDrag.resizeOriginX;
        const minimumWidthGU = activeDrag.minimumWidthGU || LINK_MIN_WIDTH_GU;
        const widthGU = Number.isFinite(startDistance) && startDistance > 0
          ? Math.max(minimumWidthGU, activeDrag.startWidthGU * distance / startDistance)
          : Math.max(minimumWidthGU, getNoteGridUnitsFromWidth(activeDrag.startWidth + dxWorld, latest.current.interfaceScale));
        nextData.widthGU = Math.round(widthGU * 100) / 100;
        nextData.width = nextData.widthGU * 10 - 2;
      }
    }

    applyNoteAndLinkWidth();
    function applyLinkMediaResize() {
      if (currentItem.type !== 'link' || (!activeDrag.linkRichMediaModel && !activeDrag.linkImageMediaModel)) return true;
      return applyLinkResizeMovePatch(
        nextData,
        currentItem,
        activeDrag,
        toWorld(move),
        getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale)
      );
    }

    if (!applyLinkMediaResize()) return prev;
    if (currentItem.type === 'color' && activeDrag.colorWidthModel) {
      Object.assign(nextData, getColorResizeData(activeDrag, toWorld(move), currentItem.data));
    }
    function resizeDataChanged() {
      return currentItem.data.width !== nextData.width || currentItem.data.widthGU !== nextData.widthGU || currentItem.data.height !== nextData.height
          || linkMediaResizeDataChanged(currentItem.data, nextData, activeDrag)
          || noteResizeHeightChanged(currentItem, nextData, activeDrag, newHeight);
    }

    if (resizeDataChanged()) {
      return prev.map((item: any) => item.id === activeDrag.itemId ? { ...item, data: nextData } : item);
    }
    return prev;
  }

  setItems(resizeItem);
}

export function finishNoteHeightResize({
  activeDrag, e, latest, toWorld, setItems, setEditingItemId
}: Pick<PointerContext,
  'activeDrag' | 'e' | 'latest' | 'toWorld' | 'setItems' | 'setEditingItemId'
>) {
  if (activeDrag?.noteHeightModel) {
    const moved = Math.abs(e.clientX - activeDrag.startX) > 0.5 || Math.abs(e.clientY - activeDrag.startY) > 0.5;
    if (moved) {
      const currentItem = latest.current.itemById.get(activeDrag.itemId);
      function measureNoteAtFinalWidth() {
        const noteElement = [...document.querySelectorAll('[data-board-item-id]')]
          .find(element => element.getAttribute('data-board-item-id') === activeDrag.itemId);
        const noteCard: any = noteElement?.querySelector?.('.mila-canvas-note') || null;
        const originalInlineWidth = noteCard?.style.width;
        if (noteCard && Number.isFinite(activeDrag.startWidthGU)) {
          const pointerWorld = toWorld(e);
          const startDistance = activeDrag.resizeStartDistance;
          const distance = pointerWorld.x - activeDrag.resizeOriginX;
          const unsnappedWidthGU = Number.isFinite(startDistance) && startDistance > 0
            ? Math.max(NOTE_MIN_WIDTH_GU, activeDrag.startWidthGU * distance / startDistance)
            : activeDrag.startWidthGU;
          const widthGU = Math.max(NOTE_MIN_WIDTH_GU, Math.abs(unsnappedWidthGU - 34) < 2 ? 34 : Math.round(unsnappedWidthGU));
          noteCard.style.width = `${getNoteWidthFromGridUnits(widthGU, latest.current.interfaceScale)}px`;
        }
        const measured = measureNoteResizeContent(
          noteCard || noteElement,
          latest.current.transform?.scale,
          latest.current.interfaceScale,
          currentItem?.data?.backgroundColor === 'transparent'
        );
        if (noteCard && originalInlineWidth !== undefined) noteCard.style.width = originalInlineWidth;
        return { measured };
      }

      const { measured } = measureNoteAtFinalWidth();
      function commitNoteHeight() {
        if (currentItem?.type === 'note') {
          const contentHeight = measured?.contentHeight ?? activeDrag.startContentHeight ?? 0;
          const interfaceScaleAtStart = activeDrag.startInterfaceScale || latest.current.interfaceScale || 1;
          const nativeGrid = 10 * interfaceScaleAtStart;
          const pointerWorld = toWorld(e);
          const startDistance = activeDrag.resizeStartDistanceY;
          const distance = pointerWorld.y - activeDrag.resizeOriginY;
          const rawHeightGU = Number.isFinite(startDistance) && startDistance > 0
            ? activeDrag.startHeightGU * distance / startDistance
            : activeDrag.startHeightGU || activeDrag.startHeight / 10;
          const containerGU = Math.max(
            measured?.minimumHeightGU || activeDrag.minimumHeightGU || NOTE_DEFAULT_MIN_HEIGHT_GU,
            Math.round(rawHeightGU) - 2 / nativeGrid
          );
          const overflow = contentHeight - containerGU * nativeGrid;
          const heightFields: any = { autoHeight: overflow >= 0 && overflow <= 20, height: containerGU * 10 };
          if (overflow > 20) heightFields.maxHeightGU = containerGU;
          else if (overflow < 0) heightFields.minHeightGU = containerGU;
          const committedMax = overflow > 20;
          setItems((previous: any) => previous.map((item: any) => {
            if (item.id !== activeDrag.itemId) return item;
            const data = { ...item.data, ...heightFields };
            if (heightFields.minHeightGU === undefined) delete data.minHeightGU;
            if (heightFields.maxHeightGU === undefined) delete data.maxHeightGU;
            return { ...item, data };
          }));
          if (committedMax) setEditingItemId(null);
        }
      }

      commitNoteHeight();
    } else {
      setItems((previous: any) => restoreCancelledInteraction(previous, activeDrag));
    }
  }
}

export function commitWidthResize({
  activeDrag, e, toWorld, setItems, latest
}: Pick<PointerContext,
  'activeDrag' | 'e' | 'toWorld' | 'setItems' | 'latest'
>) {
  function getMovedMediaResizePointer() {
    const releasePointer = activeDrag.releaseResizePointer || { clientX: activeDrag.startX, clientY: activeDrag.startY };
    const moved = Math.abs(releasePointer.clientX - activeDrag.startX) > 0.5
      || Math.abs(releasePointer.clientY - activeDrag.startY) > 0.5;
    return moved ? releasePointer : null;
  }

  function finishWidthResize() {
    if (activeDrag?.type !== 'resize') return;
    if (activeDrag.colorWidthModel) {
      const moved = Math.abs(e.clientX - activeDrag.startX) > 0.5 || Math.abs(e.clientY - activeDrag.startY) > 0.5;
      if (moved) {
        const worldPoint = toWorld(e);
        setItems((previous: any) => {
          const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'color');
          if (!currentItem) return previous;
          const previewPatch = getColorResizeData(activeDrag, worldPoint, currentItem.data);
          const dataPatch = {
            ...previewPatch,
            width: Math.max(COLOR_SWATCH_MIN_WIDTH_GU, Math.round(previewPatch.width))
          };
          if (dataPatch.width === currentItem.data.width
              && dataPatch.media.width === currentItem.data.media?.width
              && dataPatch.media.height === currentItem.data.media?.height) return previous;
          return previous.map((item: any) => item.id === activeDrag.itemId
            ? { ...item, data: { ...item.data, ...dataPatch } }
            : item);
        });
      }
    } else if (activeDrag.linkRichMediaModel) {
      const releasePointer = getMovedMediaResizePointer();
      if (releasePointer) {
        setItems((previous: any) => {
          const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'link'
            && isRichLinkMediaVisible(item.data));
          if (!currentItem) return previous;
          const identity = activeDrag.startMediaIdentity;
          if (currentItem.data.url !== identity.url
              || currentItem.data.media.provider !== identity.provider
              || currentItem.data.media.videoId !== identity.videoId
              || currentItem.data.media.hash !== identity.hash) return previous;
          const patch = getRichMediaResizeData(
            activeDrag,
            currentItem,
            toWorld(releasePointer),
            activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
            true
          );
          if (!patch) return previous;
          return previous.map((item: any) => item.id === activeDrag.itemId
            ? { ...item, data: {
              ...item.data,
              widthGU: patch.widthGU,
              width: patch.width,
              media: patch.media,
              mediaOnlyDisplay: patch.mediaOnlyDisplay
            } }
            : item);
        });
      }
    } else if (activeDrag.linkImageMediaModel) {
      const releasePointer = getMovedMediaResizePointer();
      if (releasePointer) {
        setItems((previous: any) => {
          const currentItem = previous.find((item: any) => item.id === activeDrag.itemId && item.type === 'link'
            && item.data?.showMedia !== false && hasLinkMediaPoster(item.data));
          if (!hasSameLinkImageResizeIdentity(currentItem, activeDrag.startImageIdentity)) return previous;
          const frameSize = isValidLinkImageSize(currentItem.data.imageFrameSize)
            ? currentItem.data.imageFrameSize
            : currentItem.data.imageSize;
          if (!isValidLinkImageSize(frameSize)) return previous;
          const patch: any = getLinkImageResizeData(
            activeDrag,
            currentItem,
            toWorld(releasePointer),
            activeDrag.startInterfaceScale,
            getRichMediaNonMediaHeight(activeDrag, latest.current.transform?.scale, activeDrag.startInterfaceScale),
            true
          );
          if (!patch) return previous;
          return previous.map((item: any) => {
            if (item.id !== activeDrag.itemId) return item;
            const data = { ...item.data, widthGU: patch.widthGU, width: patch.width, mediaOnlyDisplay: patch.mediaOnlyDisplay };
            if (patch.updateFrameSize) data.imageFrameSize = patch.imageFrameSize;
            else if (Object.hasOwn(activeDrag, 'startImageFrameSize')) data.imageFrameSize = activeDrag.startImageFrameSize;
            else delete data.imageFrameSize;
            return { ...item, data };
          });
        });
      }
    } else if (Number.isFinite(activeDrag.startWidthGU)) {
      setItems((previous: any) => {
        const currentItem = previous.find((item: any) => item.id === activeDrag.itemId
          && (item.type === 'note' || item.type === 'link'));
        if (!Number.isFinite(currentItem?.data?.widthGU)) return previous;
        const unsnappedWidthGU = currentItem.data.widthGU;
        const isNoteWidth = currentItem.type === 'note';
        const snappedWidthGU = isNoteWidth && Math.abs(unsnappedWidthGU - 34) < 2
          ? 34
          : Math.round(unsnappedWidthGU);
        const minimumWidthGU = isNoteWidth
          ? NOTE_MIN_WIDTH_GU
          : (currentItem.data.image ? 3 : LINK_MIN_WIDTH_GU);
        const widthGU = Math.max(minimumWidthGU, snappedWidthGU);
        if (currentItem.data.widthGU === widthGU && currentItem.data.width === widthGU * 10 - 2) return previous;
        return previous.map((item: any) => item.id === activeDrag.itemId
          ? { ...item, data: { ...item.data, widthGU, width: widthGU * 10 - 2 } }
          : item);
      });
    }
  }

  finishWidthResize();
}
