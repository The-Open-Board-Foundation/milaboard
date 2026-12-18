import { useCallback, useLayoutEffect } from 'react';
import { appendDrawingPoint, getDrawingPressure } from '../../../../shared/domain/drawingStrokes';
import { updateLiveStroke } from '../../../lib/strokes';
import { isImageResizeUnlockModifierDown } from '../../../../cards/link/linkResize';
import { movedCanvasTouch } from '../canvasTouchGestures';
import { type PointerContext } from './pointerContext';

export function usePointerFrame({
  touchCandidateRef, clearTouchCandidate, liveDrawingStrokeRef, drawingToolbarHiddenRef,
  setDrawingToolbarHidden, toWorld, livePointsRef, latest, liveStrokeRef, dragStateRef, pendingMoveRef,
  rafRef, processPointerMove, dragEdgeScrollRef, handlePointerMoveRef
}: Pick<PointerContext,
  'touchCandidateRef' | 'clearTouchCandidate' | 'liveDrawingStrokeRef' | 'drawingToolbarHiddenRef' |
  'setDrawingToolbarHidden' | 'toWorld' | 'livePointsRef' | 'latest' | 'liveStrokeRef' | 'dragStateRef' |
  'pendingMoveRef' | 'rafRef' | 'processPointerMove' | 'dragEdgeScrollRef' | 'handlePointerMoveRef'
>) {
  const handlePointerMove = useCallback((e: any) => {
    // Returns true when the touch candidate consumes this move.
    const handleTouchCandidateMove = () => {
      const touchCandidate: any = touchCandidateRef.current;
      if (touchCandidate?.pointerId !== e.pointerId) return false;
      if (!touchCandidate.activated && movedCanvasTouch(touchCandidate.startX, touchCandidate.startY, e.clientX, e.clientY)) {
        if (performance.now() < touchCandidate.deadlineAt) {
          clearTouchCandidate(e.pointerId);
          return true;
        }
        touchCandidate.activateWhenReady();
      }
      return touchCandidate.activated && !touchCandidate.acceptedTouchMove;
    };

    const trackLinkMediaResizePointer = (activeDrag: any) => {
      if (activeDrag.linkRichMediaModel || activeDrag.linkImageMediaModel) {
        activeDrag.latestResizePointer = {
          clientX: e.clientX,
          clientY: e.clientY,
          altKey: Boolean(e.altKey)
        };
      }
      if (activeDrag.linkImageMediaModel) activeDrag.imageResizeModifierDown = isImageResizeUnlockModifierDown(e);
    };

    // Drawing keeps full pointer fidelity through refs and the live SVG node.
    const extendDrawingStroke = () => {
      if (liveDrawingStrokeRef.current && e.pageY > window.innerHeight - 120 && !drawingToolbarHiddenRef.current) {
        drawingToolbarHiddenRef.current = true;
        setDrawingToolbarHidden(true);
      }
      const { x: worldX, y: worldY } = toWorld(e);
      const stroke = appendDrawingPoint(liveDrawingStrokeRef.current, {
        x: worldX,
        y: worldY,
        pressure: getDrawingPressure(e)
      });
      if (stroke === liveDrawingStrokeRef.current) return;
      liveDrawingStrokeRef.current = stroke;
      livePointsRef.current = stroke.points;
      latest.current.onDrawingPathUpdate?.(stroke);
      updateLiveStroke(liveStrokeRef.current, {
        ...stroke,
        color: latest.current.adaptStrokeColor(stroke.color)
      });
    };

    if (handleTouchCandidateMove()) return;
    const activeDrag = dragStateRef.current;
    if (!activeDrag) return;
    if (e.pointerId !== undefined && activeDrag.pointerId !== undefined && e.pointerId !== activeDrag.pointerId) return;
    trackLinkMediaResizePointer(activeDrag);

    if (activeDrag.type === 'drawing') {
      extendDrawingStroke();
      return;
    }

    // Coalesce pointer movement to one update per frame.
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const move = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (move && dragStateRef.current) {
          processPointerMove(move);
          const type = dragStateRef.current?.type;
          if (type === 'drag' || type === 'marquee') dragEdgeScrollRef.current?.update(move);
        }
      });
    }
  }, [dragStateRef, pendingMoveRef, rafRef, touchCandidateRef, clearTouchCandidate, liveDrawingStrokeRef, drawingToolbarHiddenRef, toWorld, livePointsRef, latest, liveStrokeRef, setDrawingToolbarHidden, processPointerMove, dragEdgeScrollRef]);

  useLayoutEffect(() => {
    handlePointerMoveRef.current = handlePointerMove;
  }, [handlePointerMove, handlePointerMoveRef]);

  // Applies any still-pending move so pointer-up logic sees final positions.
  const flushPendingMove = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const move = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (move && dragStateRef.current) processPointerMove(move);
  }, [rafRef, pendingMoveRef, dragStateRef, processPointerMove]);

  return { handlePointerMove, flushPendingMove };
}
