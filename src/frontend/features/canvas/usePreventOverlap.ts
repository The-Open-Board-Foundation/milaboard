import { useEffect, useRef } from 'react';
import { itemSection } from '../../../shared/domain/itemSections';
import { translateItemPosition } from '../../../shared/domain/itemTranslation';
import { getOverlapCandidate, getOverlapSourceTransition } from './overlapGeometry';
import { solveMeasuredOverlap } from './overlapSolver';

const MIN_HEIGHT_CHANGE = 4;
const COORDINATOR_RETRY_MS = 50;
const MAX_PENDING_MS = 1500;

function samePosition(left: any, right: any) {
  return left?.x === right?.x && left?.y === right?.y && left?.type === right?.type
    && itemSection(left) === itemSection(right);
}

function sameAutomaticTarget(item: any, target: any) {
  return samePosition(item, target) && (item.type !== 'arrow'
    || (item.data?.startPoint?.x === target.data?.startPoint?.x && item.data?.startPoint?.y === target.data?.startPoint?.y
      && item.data?.endPoint?.x === target.data?.endPoint?.x && item.data?.endPoint?.y === target.data?.endPoint?.y));
}

/** Plan measured changes only after a local content edit. A load or viewport change supplies geometry only. */
export function usePreventOverlap({
  actorKey, boardKey, items, getItemDimensions, getNextPendingTransition,
  isPendingTransitionCurrent, consumeTransition, discardPendingTransitions,
  geometryVersion, gridSize, enabled, boardLoaded, loadedBoardKey, readOnly,
  presentationActive, drawingMode, dragState, stateRef, setAllItems, operationCoordinator
}: any) {
  const anchors = useRef(new Map<string, { y: number; target: any }>());
  const historyVersion = operationCoordinator.historyActionVersion;

  useEffect(() => {
    anchors.current.clear();
    return () => { discardPendingTransitions(); };
  }, [actorKey, boardKey, discardPendingTransitions, gridSize, historyVersion]);

  useEffect(() => {
    if (!anchors.current.size) return;
    const anchoredItems = new Set<string>();
    for (const item of items) {
      const anchor = anchors.current.get(item.id);
      if (!anchor) continue;
      if (sameAutomaticTarget(item, anchor.target)) anchoredItems.add(item.id);
    }
    for (const id of anchors.current.keys()) {
      if (!anchoredItems.has(id)) anchors.current.delete(id);
    }
  }, [items]);

  useEffect(() => {
    const isCurrentBoard = () => {
      const live = stateRef.current;
      return enabled && boardLoaded && loadedBoardKey === boardKey && !presentationActive && !drawingMode
        && live?.boardKey === boardKey && live.actorIdentity === actorKey
        && live.boardLoaded && live.loadedBoardKey === boardKey && live.preventOverlap
        && !live.presentationActive && !live.drawingMode && live.gridSize === gridSize
        && operationCoordinator.historyActionVersion === historyVersion;
    };
    const canPlan = () => !readOnly && !dragState?.current && !operationCoordinator.hasActiveInteraction
      && stateRef.current?.canWriteBoardItems && operationCoordinator.canApplyOptimisticPositionChanges;
    if (!isCurrentBoard()) {
      discardPendingTransitions();
      return;
    }

    const drain = () => {
      const event = getNextPendingTransition();
      if (!event || !isCurrentBoard()) return;
      if (Date.now() - event.createdAt > MAX_PENDING_MS) {
        consumeTransition(event.sequence);
        return;
      }
      if (!canPlan()) return;
      const liveItems = stateRef.current.items;
      const sourceItem = liveItems.find((item: any) => item.id === event.itemId);
      const consume = () => consumeTransition(event.sequence);
      const heightChange = Math.abs(event.current.height - event.previous.height);
      if (!sourceItem || sourceItem.data?.locked || heightChange <= MIN_HEIGHT_CHANGE
          || !isPendingTransitionCurrent(sourceItem, event.sequence)) {
        consume();
        return;
      }
      const source = getOverlapSourceTransition(sourceItem, event, gridSize);
      const coordinatorItems = operationCoordinator.getBoard(boardKey)?.items;
      if (!source || !Array.isArray(coordinatorItems)) {
        consume();
        return;
      }
      const sourceInCoordinator = coordinatorItems.find((item: any) => item.id === event.itemId);
      if (!isPendingTransitionCurrent(sourceInCoordinator, event.sequence)) {
        consume();
        return;
      }

      const byId = new Map<string, any>();
      const candidates = [];
      const originalYById = new Map<string, number>();
      for (const item of coordinatorItems) {
        if (itemSection(item) !== 'canvas') continue;
        byId.set(item.id, item);
        const candidate = getOverlapCandidate(item, getItemDimensions(item), gridSize);
        if (candidate) candidates.push(candidate);
        const anchor = anchors.current.get(item.id);
        if (anchor && sameAutomaticTarget(item, anchor.target)) originalYById.set(item.id, anchor.y);
      }
      const plan = solveMeasuredOverlap({ ...source, candidates, gridSize, originalYById });
      if (plan.aborted || !plan.moves.length) {
        consume();
        return;
      }

      const positions = [];
      const translated = new Map<string, any>();
      const nextAnchors = new Map<string, { y: number; target: any }>();
      for (const move of plan.moves) {
        const item = byId.get(move.id);
        const y = move.toY * gridSize;
        if (!item || !Number.isFinite(y)) continue;
        const next = move.noSync || y === item.y ? item : translateItemPosition(item, 0, y - item.y);
        if (!next) continue;
        const previousAnchor = originalYById.get(item.id);
        if (previousAnchor !== undefined || move.saveOriginalLocation) {
          nextAnchors.set(item.id, { y: previousAnchor ?? move.fromY, target: next });
        }
        if (next === item) continue;
        translated.set(item.id, next);
        positions.push({ id: item.id, expectedX: item.x, expectedY: item.y, x: next.x, y: next.y });
      }

      const isCurrent = () => isCurrentBoard() && canPlan() && stateRef.current.items === liveItems
        && operationCoordinator.getBoard(boardKey)?.items === coordinatorItems;
      if (isCurrent()) {
        let accepted = positions.length === 0;
        if (positions.length) {
          const capture = operationCoordinator.capturePositionFollowup?.(boardKey);
          if (capture) {
            const request = operationCoordinator.savePositionFollowup(capture, positions, { isCurrent });
            accepted = operationCoordinator.getBoard(boardKey)?.items !== coordinatorItems;
            void Promise.resolve(request).catch(() => {});
          } else {
            accepted = Boolean(operationCoordinator.applyPositionChanges?.(boardKey, positions, { isCurrent })?.accepted);
          }
        }
        if (accepted) {
          // Keep the latest card content and Unsorted order. Only apply the approved translations.
          if (translated.size) setAllItems((previous: any[]) => {
            let changed = false;
            const next = previous.map(item => {
              const target = translated.get(item.id);
              if (!target || !sameAutomaticTarget(item, byId.get(item.id))) return item;
              const moved = translateItemPosition(item, 0, target.y - item.y);
              if (!moved) return item;
              changed = true;
              return moved;
            });
            return changed ? next : previous;
          });
          for (const [id, anchor] of nextAnchors) anchors.current.set(id, anchor);
        }
      }
      consume();
    };

    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      drain();
      if (getNextPendingTransition() && isCurrentBoard()) {
        timer = setTimeout(step, canPlan() ? 0 : COORDINATOR_RETRY_MS);
      }
    };
    if (getNextPendingTransition()) timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [actorKey, boardKey, boardLoaded, drawingMode, dragState, enabled, geometryVersion,
    getItemDimensions, getNextPendingTransition, isPendingTransitionCurrent, consumeTransition, discardPendingTransitions,
    gridSize, historyVersion, loadedBoardKey, operationCoordinator, presentationActive, readOnly, setAllItems, stateRef]);
}
