import { useToolbarDragPreview } from '../tools/useToolbarDragPreview';
import type { DraggedColumnCard, DraggedTodoTask } from '../tools/toolContext';
import { useState, useRef, useCallback } from 'react';

export function useWorkspaceDragSession() {
  const [isDraggingOverTrash, setIsDraggingOverTrash] = useState(false);
  const [isDraggingOverUnsorted, setIsDraggingOverUnsorted] = useState(false);
  const [unsortedItemDropPreview, setUnsortedItemDropPreview] = useState(null);
  const [toolbarDragState, setToolbarDragState] = useState<any>(null);
  const { previewHostRef, start: startToolbarDragPreview, stop: stopToolbarDragPreview } = useToolbarDragPreview();
  const toolbarDragStateRef = useRef<any>(toolbarDragState);
  const colorPaletteCycleRef = useRef<any>({ boardKey: null, index: 0 });
  const toolbarDwellCancelRef = useRef<any>(null);
  const toolbarDwellScheduleRef = useRef<any>(null);
  const setToolbarDragSession = useCallback((next: any) => {
    const resolved = typeof next === 'function' ? next(toolbarDragStateRef.current) : next;
    toolbarDragStateRef.current = resolved;
    setToolbarDragState(resolved);
  }, []);
  const columnDropTargetRef = useRef<{ id: string | null; index: number | null }>({ id: null, index: null });
  const [{ id: dropTargetColumnId, index: dropTargetColumnIndex }, setColumnDropTarget] =
    useState<{ id: string | null; index: number | null }>({ id: null, index: null });
  const setDropTargetColumnId = useCallback((id: string | null, index: number | null = null) => {
    const current = columnDropTargetRef.current;
    if (current.id === id && current.index === index) return;
    const next = { id, index };
    columnDropTargetRef.current = next;
    setColumnDropTarget(next);
  }, []);
  const clearToolbarDrag = useCallback(() => {
    stopToolbarDragPreview();
    const session: any = toolbarDragStateRef.current;
    toolbarDwellCancelRef.current?.({ clearNavigationHistory: true });
    toolbarDragStateRef.current = null;
    setToolbarDragState(null);
    if (session) setDropTargetColumnId(null);
  }, [setDropTargetColumnId, stopToolbarDragPreview]);
  const [dropTargetBoardItemId, setDropTargetBoardItemId] = useState(null);
  const [dropTargetBreadcrumbBoardId, setDropTargetBreadcrumbBoardId] = useState<string | null>(null);
  const finishDragForBoardTransferRef = useRef<any>(null);
  const boardDropHoverRef = useRef<any>({ request: 0, itemId: null, containerId: null, targetId: null, token: null });
  const [draggedTodoTask, setDraggedTodoTask] = useState<DraggedTodoTask | null>(null);
  const [draggedColumnCard, setDraggedColumnCard] = useState<DraggedColumnCard | null>(null);
  const [draggedIds, setDraggedIds] = useState<Set<string> | null>(null);
  const [dragVisualInput, setDragVisualInput] = useState<any>(null);
  const clearDraggedIds = useCallback(() => {
    setDraggedIds(null);
    setDragVisualInput(null);
  }, []);


  return {
    toolbarDragState, toolbarDwellCancelRef, boardDropHoverRef, setDropTargetBoardItemId, setDropTargetColumnId,
    toolbarDwellScheduleRef, toolbarDragStateRef, clearToolbarDrag, draggedIds, setIsDraggingOverUnsorted,
    setUnsortedItemDropPreview, setToolbarDragSession, finishDragForBoardTransferRef,
    setDropTargetBreadcrumbBoardId, clearDraggedIds, setDraggedIds, setDraggedColumnCard, setDraggedTodoTask,
    setDragVisualInput, isDraggingOverTrash, setIsDraggingOverTrash, isDraggingOverUnsorted, colorPaletteCycleRef,
    startToolbarDragPreview, dropTargetColumnId, draggedColumnCard, dragVisualInput, dropTargetBreadcrumbBoardId,
    dropTargetBoardItemId, draggedTodoTask, dropTargetColumnIndex, unsortedItemDropPreview, previewHostRef
  };
}
