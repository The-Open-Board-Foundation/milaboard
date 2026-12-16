import { createOverlapCandidateIndex, unionBounds } from './overlapCandidateIndex';

const MAX_CHAIN_STEPS = 64;

const validRect = (rect: any) => Boolean(rect)
  && [rect.top, rect.left, rect.right, rect.bottom, rect.width, rect.height].every(Number.isFinite)
  && rect.right > rect.left && rect.bottom > rect.top
  && rect.width > 0 && rect.height > 0
  && Number.isFinite(rect.width * rect.height);

const areaIsZero = (rect: any) => !validRect(rect) || rect.width * rect.height === 0;

const intersects = (left: any, right: any) => left.left < right.right && left.right > right.left
  && left.top < right.bottom && left.bottom > right.top;

const extendBottom = (rect: any, amount: any) => ({ ...rect, bottom: rect.bottom + amount });

const sourceRectOrNull = (rect: any) => validRect(rect) ? rect : null;

const getSavedOriginalY = (originalYById: any, id: any) => {
  if (originalYById instanceof Map) return originalYById.get(id);
  return undefined;
};

const getShrinkObstacleDelta = ({ sourceDelta, sourceRect, query, originalCandidateRects, visitedIds, gridSize }: any) => {
  if (sourceDelta > 0) return 0;

  const strip = {
    top: sourceRect.top + sourceDelta - (2 * gridSize),
    bottom: sourceRect.top,
    left: sourceRect.left,
    right: sourceRect.right,
    width: sourceRect.width,
    height: -sourceDelta + (2 * gridSize)
  };
  let largestDelta = -Infinity;
  for (const obstacle of query(strip)) {
    const rect = originalCandidateRects.get(obstacle.id);
    if (areaIsZero(rect) || obstacle.section !== 'canvas' || obstacle.isLine === true) continue;
    if (intersects(sourceRect, rect) || !intersects(strip, rect) || visitedIds.has(obstacle.id)) continue;
    const obstacleDelta = Math.round((rect.bottom - sourceRect.top) / gridSize) + 1;
    largestDelta = Math.min(Math.max(largestDelta, obstacleDelta), 0);
  }
  return largestDelta;
};

/** Classify how a candidate reacts to a source height change. Returns null when it does not move. */
function candidateMoveKind(sourceDelta: number, zones: any, rect: any) {
  if (sourceDelta > 0 && !intersects(zones.oldSourceRect, rect) && intersects(zones.newPlusThree, rect)) return 'growth';
  if (sourceDelta < 0 && intersects(zones.oldPlusFour, rect) && !intersects(zones.newSourceRect, rect)) return 'shrink';
  if (sourceDelta > 0 && !intersects(zones.oldPlusFour, rect) && intersects(zones.newPlusFour, rect)) return 'no-sync';
  return null;
}

function hasValidSolverInput({ sourceId, before, after, gridSize, originY, candidates, originalYById }: any) {
  return typeof sourceId === 'string' && Boolean(sourceId) && Boolean(before) && Boolean(after)
    && Number.isFinite(gridSize) && gridSize > 0 && Number.isFinite(originY)
    && Array.isArray(candidates) && originalYById instanceof Map;
}

function collectCandidateRects(candidates: any[]) {
  const candidateRects = new Map<any, any>();
  const measurementRects = new Map<any, any>();
  for (const candidate of candidates) {
    const measurementRect = candidate && Object.hasOwn(candidate, 'measurementRect')
      ? candidate.measurementRect
      : candidate?.rect;
    if (candidate && typeof candidate.id === 'string' && candidate.id
        && validRect(candidate.rect) && validRect(measurementRect)) {
      candidateRects.set(candidate.id, candidate.rect);
      measurementRects.set(candidate.id, measurementRect);
    }
  }
  return { candidateRects, measurementRects };
}

function deduplicateMoves(moves: any[]) {
  const deduplicated = new Map<any, any>();
  for (const move of moves) {
    const existing = deduplicated.get(move.id);
    if (!existing || existing.toY <= move.toY) deduplicated.set(move.id, move);
  }
  return [...deduplicated.values()];
}

/**
 * Build native-style automatic overlap moves from measured rectangles.
 * Rectangles and gridSize use raw measured CSS pixels. For a line candidate,
 * rect is its normalized 12px collision rectangle; measurementRect is its raw
 * measured rectangle and is used when that line becomes a recursive source.
 * locationY, originY, and saved original Y values use grid rows. The caller
 * owns item eligibility, measurement capture, persistence, and applying moves.
*/
export const solveMeasuredOverlap = (input: any = {}) => {
  const {
    sourceId,
    beforeSourceRect,
    afterSourceRect,
    isNew = false,
    candidates,
    gridSize,
    originY = 0,
    originalYById = new Map<any, any>()
  } = input;
  const before = sourceRectOrNull(beforeSourceRect);
  const after = sourceRectOrNull(afterSourceRect);
  if (!hasValidSolverInput({ sourceId, before, after, gridSize, originY, candidates, originalYById })) {
    return { moves: [] as any, aborted: true, reason: 'invalid-input' };
  }
  const { candidateRects, measurementRects } = collectCandidateRects(candidates);

  const initialSourceDelta = after.bottom - before.bottom;
  if (initialSourceDelta === 0) return { moves: [], aborted: false, reason: null };
  const index = createOverlapCandidateIndex((candidates as any[]).flatMap((candidate, order) => {
    const rect = candidateRects.get(candidate?.id);
    return rect ? [{ value: candidate, rect, order }] : [];
  }));
  let remainingSteps = MAX_CHAIN_STEPS;
  let chainLimitReached = false;

  const visitedIds = new Set<any>([sourceId]);

  const movableCandidateRect = (candidate: any, currentSourceId: any) => {
    if (!candidate || candidate.locked === true || candidate.annotation === true
        || candidate.id === currentSourceId) return null;
    const rect = candidateRects.get(candidate.id);
    return !rect || areaIsZero(rect) ? null : rect;
  };

  const noSyncMove = (candidate: any) => ({
    id: candidate.id,
    fromY: candidate.locationY,
    toY: candidate.locationY,
    autoPush: true,
    saveOriginalLocation: true,
    noSync: true,
    recursiveSource: null
  });

  const withoutRecursiveSource = (plannedMoves: any[]) => plannedMoves.map(move => {
    const cleanMove = { ...move };
    delete cleanMove.recursiveSource;
    return cleanMove;
  });

  const plan = (currentSourceId: any, oldSourceRect: any, newSourceRect: any, minimumTop: number, currentSourceIsNew: any) => {
    const sourceDelta = newSourceRect.bottom - oldSourceRect.bottom;
    if (sourceDelta === 0) return { moves: [], aborted: false };

    if (remainingSteps-- <= 0 || index.exhausted) {
      chainLimitReached = true;
      return { moves: [], aborted: true };
    }

    const zones = {
      oldSourceRect,
      newSourceRect,
      oldPlusFour: extendBottom(oldSourceRect, 4 * gridSize),
      newPlusThree: extendBottom(newSourceRect, 3 * gridSize),
      newPlusFour: extendBottom(newSourceRect, 4 * gridSize)
    };
    const loopCandidates = index.query(unionBounds(zones.oldPlusFour, zones.newPlusFour), minimumTop);
    const plannedMoves: any[] = [];
    let shouldAbort = false;

    for (const candidate of loopCandidates) {
      const rect = movableCandidateRect(candidate, currentSourceId);
      if (!rect) continue;

      // The native scan checks pre-existing overlap before its canvas-section
      // filter. The caller normally supplies canvas items only.
      if (!currentSourceIsNew && candidate.isLine !== true && intersects(oldSourceRect, rect)) {
        shouldAbort = true;
        break;
      }
      if (candidate.section !== 'canvas') continue;

      const kind = candidateMoveKind(sourceDelta, zones, rect);
      if (!kind || !Number.isFinite(candidate.locationY)) continue;
      plannedMoves.push(kind === 'no-sync'
        ? noSyncMove(candidate)
        : planPushMove(candidate, rect, oldSourceRect, newSourceRect, sourceDelta, kind === 'growth', kind === 'shrink'));
    }

    if (shouldAbort) return { moves: [], aborted: true };
    return { moves: [...planDescendantMoves(plannedMoves, Math.max(minimumTop, oldSourceRect.bottom)), ...withoutRecursiveSource(plannedMoves)], aborted: false };
  };

  const planPushMove = (candidate: any, rect: any, oldSourceRect: any, newSourceRect: any, sourceDelta: any, isGrowthMove: boolean, isShrinkMove: boolean) => {
    visitedIds.add(candidate.id);
    const gap = Math.round((rect.top - (oldSourceRect.bottom + 4)) / gridSize);
    const retainedGap = gap > 3 ? 2 : gap;
    const obstacleDelta = getShrinkObstacleDelta({
      sourceDelta,
      sourceRect: rect,
      query: index.query,
      originalCandidateRects: candidateRects,
      visitedIds,
      gridSize
    });
    const rawDelta = Math.round((newSourceRect.bottom + 4) / gridSize)
      + retainedGap - Math.round(rect.top / gridSize);
    const moveDelta = Math.round(Math.max(obstacleDelta, rawDelta));
    const savedY = getSavedOriginalY(originalYById, candidate.id);
    const savedOriginalY = Number.isFinite(savedY) ? savedY : undefined;
    const shrinkFloor = (isShrinkMove && savedOriginalY) || originY;
    const toY = Math.max(Math.round(rect.top / gridSize) + moveDelta + originY, shrinkFloor);
    const move: any = {
      id: candidate.id,
      fromY: candidate.locationY,
      toY,
      autoPush: true,
      saveOriginalLocation: isGrowthMove && gap > 3
    };
    const movedTop = (toY - originY) * gridSize;
    const movedRect = {
      ...rect,
      top: movedTop,
      bottom: movedTop + rect.height
    };
    move.recursiveSource = {
      id: candidate.id,
      before: measurementRects.get(candidate.id),
      after: movedRect
    };
    return move;
  };

  const planDescendantMoves = (plannedMoves: any[], minimumTop: number) => {
    const descendantMoves: any[] = [];
    for (const move of plannedMoves) {
      if (chainLimitReached || index.exhausted) break;
      if (!move.recursiveSource) continue;
      const { id, before: oldRect, after: newRect } = move.recursiveSource;
      const descendants = plan(id, oldRect, newRect, minimumTop, false);
      descendantMoves.push(...descendants.moves);
    }
    return descendantMoves;
  };

  const result = plan(sourceId, before, after, -Infinity, isNew === true);
  if (chainLimitReached || index.exhausted) return { moves: [], aborted: true, reason: 'local-work-limit' };
  if (result.aborted) return { moves: [], aborted: true, reason: 'pre-existing-overlap' };

  return { moves: deduplicateMoves(result.moves), aborted: false, reason: null };
};
