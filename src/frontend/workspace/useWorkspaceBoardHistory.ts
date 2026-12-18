import { useCallback } from 'react';

interface WorkspaceBoardHistoryOptions {
  drawingMode: any;
  runRowHistory: (start: () => boolean | undefined) => boolean;
  setSelectedItemIds: React.Dispatch<any>;
  setAttachedThreadSelection: React.Dispatch<any>;
  setEditingItemId: React.Dispatch<any>;
  undo: () => boolean;
  redo: () => boolean;
}

export function useWorkspaceBoardHistory({
  drawingMode, runRowHistory, setSelectedItemIds, setAttachedThreadSelection, setEditingItemId, undo, redo
}: WorkspaceBoardHistoryOptions) {
  const applyBoardHistory = useCallback((start: () => boolean) => {
    if (drawingMode) return false;
    if (!runRowHistory(start)) return;
    setSelectedItemIds([]);
    setAttachedThreadSelection(null);
    setEditingItemId(null);
  }, [drawingMode, runRowHistory, setAttachedThreadSelection, setEditingItemId, setSelectedItemIds]);
  const handleUndo = useCallback(() => applyBoardHistory(undo), [applyBoardHistory, undo]);
  const handleRedo = useCallback(() => applyBoardHistory(redo), [applyBoardHistory, redo]);

  return {
    handleUndo, handleRedo
  };
}
