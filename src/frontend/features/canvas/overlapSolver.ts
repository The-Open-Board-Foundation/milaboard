const MAX_CANDIDATES = 150;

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

const getShrinkObstacleDelta = ({ sourceDelta, sourceRect, candidates, originalCandidateRects, visitedIds, gridSize }: any) => {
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
  for (const obstacle of candidates) {
    const rect = originalCandidateRects.get(obstacle.id);
    if (areaIsZero(rect) || obstacle.section !== 'canvas' || obstacle.isLine === true) continue;
    if (intersects(sourceRect, rect) || !intersects(strip, rect) || visitedIds.has(obstacle.id)) continue;
    const obstacleDelta = Math.round((rect.bottom - sourceRect.top) / gridSize) + 1;
    largestDelta = Math.min(Math.max(largestDelta, obstacleDelta), 0);
  }
  return largestDelta;
};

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
    originalYById = new Map<any, any>(),
    allowLargeCandidateSet = false
  } = input;
  const before = sourceRectOrNull(beforeSourceRect);
  const after = sourceRectOrNull(afterSourceRect);
  if (typeof sourceId !== 'string' || !sourceId || !before || !after
      || !Number.isFinite(gridSize) || gridSize <= 0 || !Number.isFinite(originY)
      || !Array.isArray(candidates) || !(originalYById instanceof Map)) {
    return { moves: [] as any, aborted: true, reason: 'invalid-input' };
  }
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

  const initialSourceDelta = after.bottom - before.bottom;
  if (initialSourceDelta === 0) return { moves: [], aborted: false, reason: null };
  if (candidates.length > MAX_CANDIDATES && allowLargeCandidateSet !== true) {
    return { moves: [], aborted: true, reason: 'candidate-limit' };
  }

  const visitedIds = new Set<any>([sourceId]);

  const plan = (currentSourceId: any, oldSourceRect: any, newSourceRect: any, loopCandidates: any, currentSourceIsNew: any) => {
    const sourceDelta = newSourceRect.bottom - oldSourceRect.bottom;
    if (sourceDelta === 0) return { moves: [], aborted: false };

    const oldPlusFour = extendBottom(oldSourceRect, 4 * gridSize);
    const newPlusThree = extendBottom(newSourceRect, 3 * gridSize);
    const newPlusFour = extendBottom(newSourceRect, 4 * gridSize);
    const recursiveCandidates: any[] = [];
    const plannedMoves: any[] = [];
    let shouldAbort = false;

    for (const candidate of loopCandidates) {
      if (!candidate || candidate.locked === true || candidate.annotation === true
          || candidate.id === currentSourceId) continue;
      const rect = candidateRects.get(candidate.id);
      if (!rect || areaIsZero(rect)) continue;

      // The native scan checks pre-existing overlap before its canvas-section
      // filter. The caller normally supplies canvas items only.
      if (!currentSourceIsNew && candidate.isLine !== true && intersects(oldSourceRect, rect)) {
        shouldAbort = true;
        break;
      }
      if (candidate.section !== 'canvas') continue;
      if (rect.top >= oldSourceRect.bottom) recursiveCandidates.push(candidate);

      const isGrowthMove = sourceDelta > 0 && !intersects(oldSourceRect, rect)
        && intersects(newPlusThree, rect);
      const isShrinkMove = sourceDelta < 0 && intersects(oldPlusFour, rect)
        && !intersects(newSourceRect, rect);
      const isNoSyncMove = sourceDelta > 0 && !intersects(oldPlusFour, rect)
        && intersects(newPlusFour, rect);

      if (!isGrowthMove && !isShrinkMove) {
        if (isNoSyncMove && Number.isFinite(candidate.locationY)) {
          plannedMoves.push({
            id: candidate.id,
            fromY: candidate.locationY,
            toY: candidate.locationY,
            autoPush: true,
            saveOriginalLocation: true,
            noSync: true,
            recursiveSource: null
          });
        }
        continue;
      }
      if (!Number.isFinite(candidate.locationY)) continue;

      visitedIds.add(candidate.id);
      const gap = Math.round((rect.top - (oldSourceRect.bottom + 4)) / gridSize);
      const retainedGap = gap > 3 ? 2 : gap;
      const obstacleDelta = getShrinkObstacleDelta({
        sourceDelta,
        sourceRect: rect,
        candidates,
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
      plannedMoves.push(move);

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
    }

    if (shouldAbort) return { moves: [], aborted: true };

    const descendantMoves: any[] = [];
    for (const move of plannedMoves) {
      if (!move.recursiveSource) continue;
      const { id, before: oldRect, after: newRect } = move.recursiveSource;
      const descendants = plan(id, oldRect, newRect, recursiveCandidates, false);
      descendantMoves.push(...descendants.moves);
    }
    const cleanMoves = plannedMoves.map(move => {
      const cleanMove = { ...move };
      delete cleanMove.recursiveSource;
      return cleanMove;
    });
    return { moves: [...descendantMoves, ...cleanMoves], aborted: false };
  };

  const result = plan(sourceId, before, after, candidates, isNew === true);
  if (result.aborted) return { moves: [], aborted: true, reason: 'pre-existing-overlap' };

  const deduplicated = new Map<any, any>();
  for (const move of result.moves) {
    const existing = deduplicated.get(move.id);
    if (!existing || existing.toY <= move.toY) deduplicated.set(move.id, move);
  }
  return { moves: [...deduplicated.values()], aborted: false, reason: null };
};
