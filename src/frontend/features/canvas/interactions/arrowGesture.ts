import { useCallback } from 'react';
import { lineCurveFromPoint } from '../../../../shared/domain/lineCurve';

export function useArrowGesture({ boardRef, getItemSize, toWorld, liveLinkRef, beginInteraction, setSelectedItemIds }: any) {
  const handleLinkPointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const { w, h } = item.connectionDimensions
      ? { w: item.connectionDimensions.width, h: item.connectionDimensions.height } : getItemSize(item);
    const cx = item.x + w / 2;
    const cy = item.y + h / 2;
    beginInteraction('linking', { startItemId: item.id, startConnectionPoint: { x: cx, y: cy }, pointerId: e.pointerId });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // The link drag still works through normal bubbling if pointer capture is unavailable.
    }

    const { x: worldX, y: worldY } = toWorld(e);

    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
  }, [boardRef, getItemSize, toWorld, liveLinkRef, beginInteraction]);

  const handleArrowCurvePointerDown = useCallback((e: any, item: any, curve: any) => {
    if (e.button !== 0 || !curve || item.data?.locked) return;
    e.stopPropagation();
    beginInteraction('curve_arrow', { itemId: item.id, startX: e.clientX, startY: e.clientY, curve, pointerId: e.pointerId });
  }, [beginInteraction]);

  const handleArrowAnchorPointerDown = useCallback((e: any, item: any, anchor: any, curve: any) => {
    if (e.button !== 0 || item.data?.locked) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    const offset = item.data?.cpOffset;
    const lineCurve = !item.data?.lineCurve && offset && (offset.x || offset.y) && curve
      ? lineCurveFromPoint(curve.start, curve.end, curve.handle) : null;
    beginInteraction('anchor_arrow', { itemId: item.id, anchor, pointerId: e.pointerId,
      curveEndpoints: curve ? { start: { ...curve.start }, end: { ...curve.end } } : null,
      shiftKey: Boolean(e.shiftKey),
      legacyCurvePromotions: lineCurve ? new Map<any, any>([[item.id, { curve: lineCurve, offset: { ...offset } }]]) : new Map<any, any>() });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Endpoint dragging continues through the board/window handlers without capture.
    }
  }, [setSelectedItemIds, boardRef, beginInteraction]);

  const handleArrowMovePointerDown = useCallback((e: any, item: any) => {
    if (e.button !== 0 || item.data?.locked) return;
    if (item.data.startId || item.data.endId || !item.data.startPoint || !item.data.endPoint
        || !Number.isFinite(item.x) || !Number.isFinite(item.y)
        || ![item.data.startPoint.x, item.data.startPoint.y, item.data.endPoint.x, item.data.endPoint.y].every(Number.isFinite)) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    beginInteraction('move_arrow', {
      itemId: item.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startItemX: item.x,
      startItemY: item.y,
      startPoint: item.data.startPoint,
      endPoint: item.data.endPoint
    });
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Whole-line dragging continues through the board/window handlers without capture.
    }
  }, [setSelectedItemIds, boardRef, beginInteraction]);

  return { handleLinkPointerDown, handleArrowCurvePointerDown, handleArrowAnchorPointerDown, handleArrowMovePointerDown };
}
