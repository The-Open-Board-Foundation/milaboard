import { useCallback, useReducer } from 'react';
import { createId } from '../../shared/id';

const HISTORY_LIMIT = 100;

const targetKey = (mode: any) => mode
  ? `${mode.itemId ?? ''}\u0000${mode.columnId ?? ''}`
  : null;

const sameStrokes = (left: any, right: any) => Array.isArray(left) && Array.isArray(right)
  && left.length === right.length
  && left.every((stroke, index) => stroke === right[index]);

const resetState = (mode: any, scopeKey: any) => ({
  mode,
  past: [] as any,
  future: [] as any,
  scopeKey,
  targetKey: targetKey(mode)
});

function setDrawingState(state: any, action: any) {
  const scopeKey = action.scopeKey;
  const current = state.scopeKey === scopeKey ? state : resetState(null, scopeKey);
  const nextMode = typeof action.value === 'function' ? action.value(current.mode) : action.value;
  if (!nextMode) return resetState(null, scopeKey);

  const nextTargetKey = targetKey(nextMode);
  if (!current.mode || current.targetKey !== nextTargetKey) {
    return resetState({ ...nextMode, strokes: nextMode.strokes.map((stroke: any) => stroke.id ? stroke : { ...stroke, id: createId() }) }, scopeKey);
  }

  if (sameStrokes(current.mode.strokes, nextMode.strokes)) {
    return { ...current, mode: nextMode };
  }

  return {
    ...current,
    mode: nextMode,
    past: [...current.past, current.mode.strokes].slice(-HISTORY_LIMIT),
    future: []
  };
}

function stepDrawingHistory(state: any, action: any) {
  if (state.scopeKey !== action.scopeKey || !state.mode) return state;
  const from = action.type === 'undo' ? state.past : state.future;
  if (from.length === 0) return state;
  const to = action.type === 'undo' ? state.future : state.past;
  const strokes = from[from.length - 1];
  return {
    ...state,
    mode: { ...state.mode, strokes },
    past: action.type === 'undo' ? from.slice(0, -1) : [...to, state.mode.strokes].slice(-HISTORY_LIMIT),
    future: action.type === 'undo' ? [...to, state.mode.strokes].slice(-HISTORY_LIMIT) : from.slice(0, -1)
  };
}

export function drawingStateReducer(state: any, action: any) {
  if (action.type === 'reset') return resetState(null, action.scopeKey);
  if (action.type === 'set') return setDrawingState(state, action);

  if (action.type === 'undo' || action.type === 'redo') return stepDrawingHistory(state, action);

  if (action.type === 'erase') {
    if (state.scopeKey !== action.scopeKey || !state.mode || action.strokes.length === 0) return state;
    let current = state;
    action.strokes.forEach((stroke: any) => {
      if (!current.mode.strokes.includes(stroke)) return;
      current = {
        ...current,
        mode: { ...current.mode, strokes: current.mode.strokes.filter((candidate: any) => candidate !== stroke) },
        past: [...current.past, current.mode.strokes].slice(-HISTORY_LIMIT),
        future: []
      };
    });
    return current;
  }

  if (action.type === 'restore') {
    if (!action.snapshot || action.snapshot.scopeKey !== action.scopeKey
      || state.scopeKey !== action.scopeKey || !state.mode
      || state.targetKey !== action.snapshot.targetKey) return state;
    return {
      mode: action.snapshot.mode,
      past: action.snapshot.past,
      future: action.snapshot.future,
      scopeKey: action.snapshot.scopeKey,
      targetKey: action.snapshot.targetKey
    };
  }

  return state;
}

export function useDrawingState(scopeKey: any) {
  const [state, dispatch] = useReducer(drawingStateReducer, null, () => resetState(null, scopeKey));
  if (state.scopeKey !== scopeKey) dispatch({ type: 'reset', scopeKey });
  const setDrawingMode = useCallback((value: any) => dispatch({ type: 'set', value, scopeKey }), [scopeKey]);
  const undoDrawing = useCallback(() => dispatch({ type: 'undo', scopeKey }), [scopeKey]);
  const redoDrawing = useCallback(() => dispatch({ type: 'redo', scopeKey }), [scopeKey]);
  const removeDrawingStrokes = useCallback((strokes: any) => dispatch({ type: 'erase', strokes, scopeKey }), [scopeKey]);
  const captureDrawingHistory = useCallback(() => ({
    mode: state.mode,
    past: state.past,
    future: state.future,
    scopeKey: state.scopeKey,
    targetKey: state.targetKey
  }), [state]);
  const restoreDrawingHistory = useCallback((snapshot: any) => {
    dispatch({ type: 'restore', snapshot, scopeKey });
  }, [scopeKey]);

  const activeState = state.scopeKey === scopeKey ? state : resetState(null, scopeKey);
  return {
    drawingMode: activeState.mode,
    setDrawingMode,
    undoDrawing,
    redoDrawing,
    removeDrawingStrokes,
    canUndoDrawing: activeState.past.length > 0,
    canRedoDrawing: activeState.future.length > 0,
    captureDrawingHistory,
    restoreDrawingHistory
  };
}
