import { findLineAttachmentTarget, getFixedLineAttachment, updateLineAttachmentHover } from '../../../../cards/arrow/lineAttachment';
import { applyLegacyLineCurves } from '../../../../cards/arrow/legacyLineCurves';
import { lineCurveFromPoint } from '../../../../shared/domain/lineCurve';
import { snapLineEndpoint } from '../../../../cards/arrow/lineSnap';
import { createId } from '../../../../shared/id';
import { hasCurrentInteractionScope, type PointerContext } from './pointerContext';

export function moveArrow({
  activeDrag, move, boardRef, latest, dragStateRef, processPointerMoveRef, worldX, worldY, liveLinkRef,
  getItemSize, dxWorld, dyWorld, setItems
}: Pick<PointerContext,
  'activeDrag' | 'move' | 'boardRef' | 'latest' | 'dragStateRef' | 'processPointerMoveRef' | 'worldX' | 'worldY' |
  'liveLinkRef' | 'getItemSize' | 'dxWorld' | 'dyWorld' | 'setItems'
>) {
  function trackLineAttachmentHover() {
    if (activeDrag.type === 'linking' || activeDrag.type === 'anchor_arrow') {
      activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
      const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
      const excluded = activeDrag.type === 'linking' ? activeDrag.startItemId
        : original?.data?.[activeDrag.anchor === 'start' ? 'endId' : 'startId'];
      const target = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById, excluded);
      activeDrag.hasHoveredAttachmentTarget = Boolean(target);
      updateLineAttachmentHover(activeDrag, target, move, () => dragStateRef.current === activeDrag
        && hasCurrentInteractionScope(latest.current, activeDrag, true), () => {
          if (activeDrag.lastPointer && dragStateRef.current === activeDrag) processPointerMoveRef.current?.({ ...activeDrag.lastPointer });
        });
    }
  }

  trackLineAttachmentHover();

  function moveNewLine() {
    activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
    const endpoint = move.shiftKey && activeDrag.startConnectionPoint
      ? snapLineEndpoint(activeDrag.startConnectionPoint, { x: worldX, y: worldY }, { shiftKey: true })
      : { x: worldX, y: worldY };
    const target = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById, activeDrag.startItemId);
    const attached = target && !target.blocked && !target.fixedPointDisabled
      && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === target.item.id
      ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
        shiftKey: Boolean(move.shiftKey), fixedPoint: activeDrag.startConnectionPoint,
        gridSize: 10
      }) : null;
    if (liveLinkRef.current) {
      const startItem = latest.current.itemById.get(activeDrag.startItemId);
      const size = startItem && getItemSize(startItem);
      const origin = startItem ? { x: startItem.x + size.w / 2, y: startItem.y + size.h / 2 } : activeDrag.startConnectionPoint;
      const previewPoint = attached?.point || endpoint;
      if (origin) liveLinkRef.current.setAttribute('d', `M ${origin.x},${origin.y} L ${previewPoint.x},${previewPoint.y}`);
    }
    return;
  }

  if (activeDrag.type === 'linking') {
    return moveNewLine();
  }

  if (activeDrag.type === 'curve_arrow') {
    const curve = activeDrag.curve;
    const handle = { x: curve.handle.x + dxWorld, y: curve.handle.y + dyWorld };
    const snap = Math.hypot(handle.x - curve.straightHandle.x, handle.y - curve.straightHandle.y) < 20;
    const lineCurve = snap ? null : lineCurveFromPoint(curve.start, curve.end, handle);
    setItems((prev: any) => prev.map((item: any) => {
      if (item.id !== activeDrag.itemId) return item;
      const data = { ...item.data };
      if (lineCurve) { data.lineCurve = lineCurve; delete data.cpOffset; }
      else if (snap) { data.cpOffset = { x: 0, y: 0 }; delete data.lineCurve; }
      else return item;
      return { ...item, data };
    }));
    return;
  }

  function moveLineEndpoint() {
    activeDrag.lastPointer = { clientX: move.clientX, clientY: move.clientY, shiftKey: Boolean(move.shiftKey) };
    const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
    const fixed = activeDrag.curveEndpoints?.[activeDrag.anchor === 'start' ? 'end' : 'start'];
    const oppositeAnchor = activeDrag.anchor === 'start' ? 'end' : 'start';
    const oppositeIsFree = !original?.data?.[`${oppositeAnchor}Id`];
    const offset = original?.data?.cpOffset;
    const hasCurve = Boolean(original?.data?.lineCurve || (offset && (offset.x || offset.y)));
    const autoSnap = !move.shiftKey && oppositeIsFree && !activeDrag.hasHoveredAttachmentTarget && !hasCurve;
    const endpoint = fixed
      ? snapLineEndpoint(fixed, { x: worldX, y: worldY }, { shiftKey: Boolean(move.shiftKey), autoSnap, gridSize: 10 })
      : { x: worldX, y: worldY };
    const target: any = findLineAttachmentTarget(move, boardRef.current, latest.current.itemById,
      original?.data?.[`${activeDrag.anchor === 'start' ? 'end' : 'start'}Id`]);
    const attached = target && !target.blocked && !target.fixedPointDisabled
      && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === target.item.id
      ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
        shiftKey: Boolean(move.shiftKey), fixedPoint: fixed, gridSize: 10
      }) : null;
    setItems((prev: any) => applyLegacyLineCurves(prev, activeDrag.legacyCurvePromotions).map((item: any) => {
      if (item.id !== activeDrag.itemId) return item;
      const point = attached?.point || endpoint;
      const data = { ...item.data, [`${activeDrag.anchor}Id`]: attached ? target.item.id : null,
        [`${activeDrag.anchor}Point`]: attached ? null : point };
      if (attached) data[`${activeDrag.anchor}Anchor`] = attached.anchor;
      else delete data[`${activeDrag.anchor}Anchor`];
      return { ...item, data };
    }));
    return;
  }

  if (activeDrag.type === 'anchor_arrow') {
    return moveLineEndpoint();
  }

  if (activeDrag.type === 'move_arrow') {
    const wrapperX = activeDrag.startItemX + dxWorld;
    const wrapperY = activeDrag.startItemY + dyWorld;
    const startPoint = { ...activeDrag.startPoint, x: activeDrag.startPoint.x + dxWorld, y: activeDrag.startPoint.y + dyWorld };
    const endPoint = { ...activeDrag.endPoint, x: activeDrag.endPoint.x + dxWorld, y: activeDrag.endPoint.y + dyWorld };
    if (![wrapperX, wrapperY, startPoint.x, startPoint.y, endPoint.x, endPoint.y].every(Number.isFinite)) return;
    setItems((prev: any) => prev.map((item: any) => {
      if (item.id !== activeDrag.itemId) return item;
      return {
        ...item,
        x: wrapperX,
        y: wrapperY,
        data: {
          ...item.data,
          startPoint,
          endPoint
        }
      };
    }));
    return;
  }
}

export function finishArrow({
  boardRef, activeDrag, toWorld, e, latest, setItems, setSelectedItemIds, liveLinkRef
}: Pick<PointerContext,
  'boardRef' | 'activeDrag' | 'toWorld' | 'e' | 'latest' | 'setItems' | 'setSelectedItemIds' | 'liveLinkRef'
>) {
  function releaseArrowPointer() {
    try {
      if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
        boardRef.current.releasePointerCapture(activeDrag.pointerId);
      }
    } catch {
      // Ignore stale pointer ids after the browser has already released capture.
    }
  }

  function finishNewLine() {
    const { x: worldX, y: worldY } = toWorld(e);

    const target = findLineAttachmentTarget(e, boardRef.current, latest.current.itemById, activeDrag.startItemId);
    const targetItem = target && !target.blocked ? target.item : null;
    const attached = targetItem && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === targetItem.id
      ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
        shiftKey: Boolean(e.shiftKey), fixedPoint: activeDrag.startConnectionPoint,
        gridSize: 10
      }) : null;
    const anchor = attached?.anchor;

    const arrowId = createId();
    setItems((prev: any) => [...prev, {
      id: arrowId, type: 'arrow', x: 0, y: 0,
      data: {
        startId: activeDrag.startItemId,
        endId: targetItem ? targetItem.id : null,
        endPoint: targetItem ? null : (e.shiftKey && activeDrag.startConnectionPoint
          ? snapLineEndpoint(activeDrag.startConnectionPoint, { x: worldX, y: worldY }, { shiftKey: true })
          : { x: worldX, y: worldY }),
        ...(anchor ? { endAnchor: anchor } : {}),
        cpOffset: { x: 0, y: 0 }
      }
    }]);
    setSelectedItemIds([arrowId]);
    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
    releaseArrowPointer();
  }

  function finishLineEndpoint() {
    const { x: worldX, y: worldY } = toWorld(e);

    const original = activeDrag.itemsBefore?.find((item: any) => item.id === activeDrag.itemId);
    const excluded = original?.data?.[activeDrag.anchor === 'start' ? 'endId' : 'startId'];
    const target = findLineAttachmentTarget(e, boardRef.current, latest.current.itemById, excluded);
    const targetItem = target && !target.blocked ? target.item : null;
    function resolveReleasedEndpoint() {
      const oppositeAnchor = activeDrag.anchor === 'start' ? 'end' : 'start';
      const fixed = activeDrag.curveEndpoints?.[oppositeAnchor];
      const oppositeIsFree = !original?.data?.[`${oppositeAnchor}Id`];
      const offset = original?.data?.cpOffset;
      const hasCurve = Boolean(original?.data?.lineCurve || (offset && (offset.x || offset.y)));
      const endpoint = fixed ? snapLineEndpoint(fixed, { x: worldX, y: worldY }, {
        shiftKey: Boolean(e.shiftKey),
        autoSnap: !e.shiftKey && oppositeIsFree && !target && !hasCurve,
        gridSize: 10
      }) : { x: worldX, y: worldY };
      const attached = targetItem && activeDrag.lineAttachmentHover?.ready && activeDrag.lineAttachmentHover.itemId === targetItem.id
        ? getFixedLineAttachment(target, boardRef.current, latest.current.transform, { x: worldX, y: worldY }, {
          shiftKey: Boolean(e.shiftKey), fixedPoint: fixed, gridSize: 10
        }) : null;
      const anchor = attached?.anchor;
      const resolvedEndpoint = attached?.point || endpoint;
      return { anchor, resolvedEndpoint };
    }

    const { anchor, resolvedEndpoint } = resolveReleasedEndpoint();

    if (target?.blocked) {
      if (original?.data?.[`${activeDrag.anchor}Id`] === target.item.id) {
        setItems((prev: any) => prev.map((item: any) => item.id === activeDrag.itemId ? original : item));
      }
    } else if (targetItem) {
      setItems((prev: any) => prev.map((item: any) => {
        if (item.id !== activeDrag.itemId) return item;
        const data = { ...item.data, [`${activeDrag.anchor}Id`]: targetItem.id, [`${activeDrag.anchor}Point`]: null };
        if (anchor) data[`${activeDrag.anchor}Anchor`] = anchor;
        else delete data[`${activeDrag.anchor}Anchor`];
        return { ...item, data };
      }));
    } else if (!targetItem) {
      setItems((prev: any) => prev.map((item: any) => {
        if (item.id !== activeDrag.itemId) return item;
        const data = { ...item.data, [`${activeDrag.anchor}Id`]: null, [`${activeDrag.anchor}Point`]: resolvedEndpoint };
        delete data[`${activeDrag.anchor}Anchor`];
        return { ...item, data };
      }));
    }
    releaseArrowPointer();
  }

  if (activeDrag?.type === 'linking') finishNewLine();
  if (activeDrag?.type === 'anchor_arrow') finishLineEndpoint();
  if (activeDrag?.type === 'move_arrow') releaseArrowPointer();
}
