import { useEffect, useRef, useState } from 'react';
import { itemSection } from '../../../shared/domain/itemSections';
import { getItemDimensions as getSavedItemDimensions } from '../../../shared/domain/itemGeometry';
import { translateItemPosition } from '../../../shared/domain/itemTranslation';
import { getOverlapCandidate, getOverlapSourceTransition } from './overlapGeometry';
import { solveMeasuredOverlap } from './overlapSolver';

const MIN_HEIGHT_CHANGE = 4;
const PAGE_WARMUP_MS = 5000;
const BOARD_IDLE_MS = 1000;
const PLAN_LIMIT = 15;
const PLAN_QUIET_MS = 1000;
export const MAX_CANVAS_ITEMS = 150;
const NEW_SOURCE_TYPES = new Set<any>(['note', 'todo', 'draw']);

export function exceedsOverlapItemLimit(items: any[]) {
  if (items.length <= MAX_CANVAS_ITEMS) return false;
  let canvasCount = 0;
  for (const item of items) {
    if (itemSection(item) === 'canvas' && ++canvasCount > MAX_CANVAS_ITEMS) return true;
  }
  return false;
}

const boardItemKey = (actor: any, board: any, itemId: any) => `${actor || ''}\u0000${board || ''}\u0000${itemId}`;
const itemPositionSignature = (item: any) => {
  const data = item?.type === 'arrow' ? item.data : null;
  return JSON.stringify([
    item?.x, item?.y, data?.startPoint?.x, data?.startPoint?.y,
    data?.endPoint?.x, data?.endPoint?.y
  ]);
};
const itemPlanningSignature = (item: any) => JSON.stringify([
  item?.id, item?.type, item?.x, item?.y, itemSection(item), item?.data
]);
const sameItemGeometry = (left: any, right: any) => Array.isArray(left) && Array.isArray(right)
  && left.length === right.length
  && left.every((item, index) => itemPlanningSignature(item) === itemPlanningSignature(right[index]));
const validNumber = (value: any) => Number.isFinite(value);

function matchesSourceGeometry(item: any, measured: any) {
  return item && measured && item.type === measured.type && item.x === measured.x && item.y === measured.y
    && itemSection(item) === measured.section;
}

function canUseSourceTransition(previous: any, current: any, type: string) {
  const heightChange = Math.abs(current.height - previous.height);
  return previous.type === type && current.type === type && previous.devicePixelRatio === current.devicePixelRatio
    && !(heightChange <= MIN_HEIGHT_CHANGE || (type === 'todo' && heightChange === 6));
}

function isOverlapPlanBoardCurrent(state: any, boardKey: string, actorKey: string, gridSize: number) {
  return state && state.boardKey === boardKey && state.actorIdentity === actorKey && state.boardLoaded
    && state.loadedBoardKey === boardKey && !state.isReadOnly && state.preventOverlap === true
    && !state.presentationActive && !state.drawingMode && state.gridSize === gridSize;
}

function matchesPlannedGeometry(items: any[], planned: any[]) {
  return items.length === planned.length && items.every((item, index) =>
    planned[index]?.[0] === item.id && planned[index]?.[1] === itemPlanningSignature(item));
}

const getNewSourceRects = (item: any, size: any, gridSize: any) => {
  if (!NEW_SOURCE_TYPES.has(item?.type) || !Number.isFinite(gridSize) || gridSize <= 0
      || !Number.isFinite(item?.x) || !Number.isFinite(item?.y)
      || !Number.isFinite(size?.width) || size.width <= 0
      || !Number.isFinite(size?.height) || size.height <= 0) return null;
  const beforeTop = item.y - (8 * gridSize);
  const makeRect = (top: any) => ({
    left: item.x, top, right: item.x + size.width, bottom: top + size.height,
    width: size.width, height: size.height
  });
  return { sourceId: item.id, beforeSourceRect: makeRect(beforeTop), afterSourceRect: makeRect(item.y) };
};

/** Apply native-style measured overlap moves to one loaded canvas scope. */
export function usePreventOverlap({
  actorKey,
  boardKey,
  items,
  getNextPendingTransition,
  hasPendingTransition,
  isPendingTransitionCurrent,
  consumeTransition,
  discardPendingTransitions,
  geometryVersion,
  gridSize,
  enabled,
  overItemLimit,
  boardLoaded,
  loadedBoardKey,
  readOnly,
  presentationActive,
  drawingMode,
  dragState,
  stateRef,
  setAllItems,
  operationCoordinator
}: any) {
  const [warmupTick, setWarmupTick] = useState(0);
  const mountAt = useRef<any>(null);
  const boardLoadedAt = useRef<any>({ key: null, at: 0 });
  const knownItemIds = useRef(new Set<any>());
  const originalYByActor = useRef(new Map<any, any>());
  const previousPositions = useRef(new Map<any, any>());
  const autoTargets = useRef(new Map<any, any>());
  const eligibleNewIds = useRef(new Set<any>());
  const planCounter = useRef<{ count: number, timer: any }>({ count: 0, timer: null });
  const drainTimer = useRef<any>(null);
  const lastHistoryActionVersion = useRef(operationCoordinator.historyActionVersion || 0);
  const lastGridSize = useRef(gridSize);
  const lastScope = useRef<any>(null);
  const wasOverItemLimit = useRef(false);

  useEffect(() => () => {
    clearTimeout(planCounter.current.timer);
    clearTimeout(drainTimer.current);
  }, []);
  useEffect(() => {
    clearTimeout(drainTimer.current);
    drainTimer.current = null;
    mountAt.current = Date.now();
    const delay = Math.max(0, mountAt.current + PAGE_WARMUP_MS - Date.now());
    const timer = setTimeout(() => setWarmupTick(value => value + 1), delay);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!boardLoaded || loadedBoardKey !== boardKey) return undefined;
    const timer = setTimeout(() => setWarmupTick(value => value + 1), BOARD_IDLE_MS);
    return () => clearTimeout(timer);
  }, [boardKey, boardLoaded, loadedBoardKey]);

  useEffect(() => {
    const getItemIds = (source: any[]) => new Set<any>(source.map(item => item?.id).filter(Boolean));
    const actor = actorKey || 'anonymous';
    const scope = `${actor}\u0000${boardKey || ''}`;
    if (lastScope.current !== scope) {
      clearTimeout(drainTimer.current);
      drainTimer.current = null;
      lastScope.current = scope;
      wasOverItemLimit.current = false;
    }
    const loaded = Boolean(boardLoaded && loadedBoardKey === boardKey);
    const updateBoardLoad = () => {
      if (boardLoadedAt.current.key !== scope) {
        boardLoadedAt.current = { key: scope, at: loaded ? Date.now() : 0 };
        eligibleNewIds.current.clear();
        knownItemIds.current = overItemLimit ? new Set() : getItemIds(items || []);
        previousPositions.current.clear();
      } else if (loaded && !boardLoadedAt.current.at) {
        boardLoadedAt.current.at = Date.now();
        knownItemIds.current = overItemLimit ? new Set() : getItemIds(items || []);
        eligibleNewIds.current.clear();
      }
    };
    updateBoardLoad();

    const trackManualPositionChanges = () => {
      const currentPositions = new Map<any, any>();
      let manualPositionChanged = false;
      for (const item of items || []) {
        if (!item?.id || !validNumber(item.x) || !validNumber(item.y)) continue;
        const key = boardItemKey(actor, boardKey, item.id);
        const prior = previousPositions.current.get(key);
        const autoTarget = autoTargets.current.get(key);
        const signature = itemPositionSignature(item);
        if (prior && prior !== signature) {
          if (autoTarget === signature) autoTargets.current.delete(key);
          else {
            originalYByActor.current.delete(key);
            autoTargets.current.delete(key);
            manualPositionChanged = true;
          }
        }
        currentPositions.set(key, signature);
      }
      previousPositions.current = currentPositions;
      if (manualPositionChanged) discardPendingTransitions();
    };

    const readPlanningContext = () => {
      const live = stateRef.current;
      const sameScope = live?.boardKey === boardKey && live?.actorIdentity === actorKey;
      const historyVersion = operationCoordinator.historyActionVersion || 0;
      const historyChanged = historyVersion !== lastHistoryActionVersion.current;
      lastHistoryActionVersion.current = historyVersion;
      const gridChanged = lastGridSize.current !== gridSize;
      lastGridSize.current = gridSize;
      return { live, sameScope, historyVersion, historyChanged, gridChanged };
    };
    const { live, sameScope, historyVersion, historyChanged, gridChanged } = readPlanningContext();

    if (overItemLimit || (Array.isArray(live?.items) && live.items !== items && exceedsOverlapItemLimit(live.items))) {
      clearTimeout(drainTimer.current);
      drainTimer.current = null;
      discardPendingTransitions();
      eligibleNewIds.current.clear();
      knownItemIds.current.clear();
      previousPositions.current.clear();
      if (!wasOverItemLimit.current) {
        const scopePrefix = boardItemKey(actor, boardKey, '');
        for (const key of originalYByActor.current.keys()) {
          if (key.startsWith(scopePrefix)) originalYByActor.current.delete(key);
        }
        for (const key of autoTargets.current.keys()) {
          if (key.startsWith(scopePrefix)) autoTargets.current.delete(key);
        }
        wasOverItemLimit.current = true;
      }
      return;
    }

    trackManualPositionChanges();

    const readWarmup = () => {
      const pageWarm = Number.isFinite(mountAt.current) && Date.now() - mountAt.current >= PAGE_WARMUP_MS;
      const boardWarm = loaded && boardLoadedAt.current.at > 0
        && Date.now() - boardLoadedAt.current.at >= BOARD_IDLE_MS;
      const interaction = Boolean(dragState?.current || operationCoordinator.hasActiveInteraction);
      return { pageWarm, boardWarm, interaction };
    };
    const { pageWarm, boardWarm, interaction } = readWarmup();
    const currentIds = getItemIds(items || []);
    if (wasOverItemLimit.current) {
      knownItemIds.current = currentIds;
      wasOverItemLimit.current = false;
    }
    const newlyAddedIds = [...currentIds].filter(id => !knownItemIds.current.has(id));
    const canPlan = () => enabled && loaded && sameScope && !readOnly && !presentationActive
      && !drawingMode && !interaction && !historyChanged && !gridChanged && pageWarm && boardWarm;
    const planningAllowed = canPlan();
    if (planningAllowed) newlyAddedIds.forEach(id => eligibleNewIds.current.add(id));
    for (const id of eligibleNewIds.current) if (!currentIds.has(id)) eligibleNewIds.current.delete(id);
    if (!planningAllowed) {
      discardPendingTransitions();
      eligibleNewIds.current.clear();
      knownItemIds.current = currentIds;
      return;
    }

    const currentItems = live?.items;
    if (!Array.isArray(currentItems)) return;
    const byId = new Map<any, any>(currentItems.map(item => [item.id, item]));
    knownItemIds.current = getItemIds(currentItems);

    const optimisticPositionChangesReady = operationCoordinator.canApplyOptimisticPositionChanges;
    if (!optimisticPositionChangesReady) {
      discardPendingTransitions();
      return;
    }

    const processTransition = () => {
      const sourceEvent = getNextPendingTransition();
      if (!sourceEvent) return;
      const consumeEvent = () => {
        consumeTransition(sourceEvent.sequence);
        if (!getNextPendingTransition() || drainTimer.current !== null) return;
        drainTimer.current = setTimeout(() => {
          drainTimer.current = null;
          if (getNextPendingTransition()) setWarmupTick(value => value + 1);
        }, 0);
      };
      const sourceItem = byId.get(sourceEvent.itemId);
      const eventCurrent = sourceEvent.current;
      const eventPrevious = sourceEvent.previous;
      const getSourceTransition = () => {
        if (!matchesSourceGeometry(sourceItem, eventCurrent) || itemSection(sourceItem) !== 'canvas') {
          consumeEvent();
          return;
        }
        if (!isPendingTransitionCurrent(sourceItem, sourceEvent.sequence)) {
          consumeEvent();
          return;
        }

        let source = null;
        let isNew = false;
        if (eventPrevious) {
          if (!canUseSourceTransition(eventPrevious, eventCurrent, sourceItem.type)) {
            consumeEvent();
            return;
          }
          source = getOverlapSourceTransition(sourceItem, sourceEvent, gridSize);
        } else if (eligibleNewIds.current.has(sourceEvent.itemId)) {
          source = getNewSourceRects(sourceItem, eventCurrent, gridSize);
          isNew = Boolean(source);
          eligibleNewIds.current.delete(sourceEvent.itemId);
        }
        if (!source) {
          consumeEvent();
          return;
        }
        return { source, isNew };
      };
      const sourceTransition = getSourceTransition();
      if (!sourceTransition) return;
      const { source, isNew } = sourceTransition;

      const solveTransition = () => {
        const canvasItems = currentItems.filter(candidate => itemSection(candidate) === 'canvas');
        const measuredCandidates = new Map<any, any>(sourceEvent.candidateSizes.map((candidate: any) => [candidate.id, candidate]));
        const candidates = canvasItems
          .map(candidate => {
            const measured = measuredCandidates.get(candidate.id);
            // Use the saved geometry if no event-time measurement exists. A newer
            // live measurement belongs to a later event and must not leak backward.
            const size = measured?.type === candidate.type
              ? { width: measured.width, height: measured.height }
              : getSavedItemDimensions(candidate);
            return getOverlapCandidate(candidate, size, gridSize);
          })
          .filter(Boolean);
        const scopedOriginalY = new Map<any, any>();
        for (const candidate of candidates) {
          const value = originalYByActor.current.get(boardItemKey(actor, boardKey, candidate!.id));
          if (Number.isFinite(value)) scopedOriginalY.set(candidate!.id, value);
        }
        const plan = solveMeasuredOverlap({
          ...source,
          isNew,
          candidates,
          gridSize,
          originY: 0,
          originalYById: scopedOriginalY
        });
        return plan;
      };
      const plan = solveTransition();
      if (!plan) return;
      if (plan.aborted || !plan.moves.length) {
        consumeEvent();
        return;
      }

      const stagePlan = () => {
        const moveById = new Map<any, any>(plan.moves.map((move: any) => [move.id, move]));
        const plannedGeometry = currentItems.map(item => [item.id, itemPlanningSignature(item)]);
        const positions: any[] = [];
        const nextItemById = new Map<any, any>();
        const stagedOriginals: any[] = [];
        for (const item of currentItems) {
          const move = moveById.get(item.id);
          if (!move) continue;
          const nextY = move.toY * gridSize;
          if (!Number.isFinite(nextY)) continue;
          if (move.saveOriginalLocation) {
            stagedOriginals.push([boardItemKey(actor, boardKey, item.id), move.fromY]);
          }
          if (move.noSync || nextY === item.y) continue;
          const translated = item.type === 'arrow'
            ? translateItemPosition(item, 0, nextY - item.y)
            : { ...item, y: nextY };
          if (!translated) continue;
          nextItemById.set(item.id, translated);
          positions.push({ id: item.id, expectedX: item.x, expectedY: item.y, x: translated.x, y: translated.y });
        }
        return { plannedGeometry, positions, nextItemById, stagedOriginals };
      };
      const { plannedGeometry, positions, nextItemById, stagedOriginals } = stagePlan();

      const isCurrentPositionPlan = () => {
        const current = stateRef.current;
        const currentSource = current?.items?.find((item: any) => item.id === sourceEvent.itemId);
        return Boolean(isOverlapPlanBoardCurrent(current, boardKey, actorKey, gridSize)
          && !dragState?.current && !operationCoordinator.hasActiveInteraction
          && operationCoordinator.historyActionVersion === historyVersion
          && operationCoordinator.canApplyOptimisticPositionChanges
          && sameItemGeometry(current.items, currentItems)
          && matchesSourceGeometry(currentSource, eventCurrent)
          && isPendingTransitionCurrent(currentSource, sourceEvent.sequence)
          && hasPendingTransition(sourceEvent.sequence));
      };
      const applyPlan = () => {
        const coordinatorItems = operationCoordinator.getBoard(boardKey)?.items || [];
        const coordinatorCanvasItems = coordinatorItems.filter((item: any) => itemSection(item) === 'canvas');
        if (!sameItemGeometry(coordinatorCanvasItems, currentItems)
            || !matchesPlannedGeometry(coordinatorCanvasItems, plannedGeometry)) return;

        const capture = operationCoordinator.capturePositionFollowup?.(boardKey);
        let accepted: boolean;
        let nextItems: any;
        if (capture) {
          const request = operationCoordinator.savePositionFollowup(capture, positions, { isCurrent: isCurrentPositionPlan });
          nextItems = operationCoordinator.getBoard(boardKey)?.items || [];
          const optimisticById = new Map<any, any>(nextItems.map((item: any) => [item.id, item]));
          accepted = positions.every(position => {
            const item = optimisticById.get(position.id);
            return item?.x === position.x && item?.y === position.y;
          });
          void Promise.resolve(request).catch(() => {});
        } else {
          const result = operationCoordinator.applyPositionChanges?.(boardKey, positions, { isCurrent: isCurrentPositionPlan });
          accepted = Boolean(result?.accepted && Array.isArray(result.items));
          nextItems = result?.items;
        }
        if (accepted) {
          setAllItems((previous: any) => {
            if (!Array.isArray(previous)) return previous;
            const canvas = previous.filter((item: any) => itemSection(item) === 'canvas');
            return sameItemGeometry(canvas, coordinatorCanvasItems) ? nextItems : previous;
          });
          stagedOriginals.forEach(([key, value]) => originalYByActor.current.set(key, value));
          for (const [id, item] of nextItemById) autoTargets.current.set(boardItemKey(actor, boardKey, id), itemPositionSignature(item));
          consumeEvent();
        }
      };

      if (!isCurrentPositionPlan() || stateRef.current?.items !== currentItems) return;

      const counter: any = planCounter.current;
      counter.count += 1;
      if (counter.count >= PLAN_LIMIT) {
        discardPendingTransitions();
        return;
      }
      clearTimeout(counter.timer);
      counter.timer = setTimeout(() => { counter.count = 0; }, PLAN_QUIET_MS);

      if (!positions.length) {
        if (isCurrentPositionPlan()) stagedOriginals.forEach(([key, value]) => originalYByActor.current.set(key, value));
        consumeEvent();
        return;
      }

      applyPlan();
    };
    processTransition();
  }, [actorKey, boardKey, boardLoaded, drawingMode, dragState, enabled, geometryVersion,
    getNextPendingTransition, hasPendingTransition, isPendingTransitionCurrent, consumeTransition, discardPendingTransitions,
    gridSize, items, loadedBoardKey, operationCoordinator, overItemLimit, presentationActive,
    operationCoordinator.canApplyOptimisticPositionChanges, operationCoordinator.changeVersion,
    operationCoordinator.hasActiveInteraction, operationCoordinator.historyActionVersion,
    operationCoordinator.status, readOnly, setAllItems, stateRef, warmupTick]);
}
