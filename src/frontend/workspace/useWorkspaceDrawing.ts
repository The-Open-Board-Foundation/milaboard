import type { useBoardTemplates } from '../features/templates/useBoardTemplates';
import { useDrawingEyeDropper } from '../hooks/useDrawingEyeDropper';
import { translateSelectedStrokes, reorderSelectedStrokes } from '../lib/drawingSelection';
import { useEffect, useCallback } from 'react';
import { createAnnotationData, getAnnotationCrop, groupAnnotationStrokes } from '../lib/annotationGeometry';
import { keepSectionRenderableArrows, removeItems } from '../../shared/domain/boardItems';
import { matchesDrawingTargetSnapshot, translateDrawingStrokes } from '../../cards/draw/drawingTargetSnapshot';
import { isFilePreviewPath } from '../lib/routes';
import { createId } from '../../shared/id';
import { isCanvasNavigationEditorOrOverlayTarget } from '../features/canvas/navigationGuards';
import { getItemDimensions as getSavedItemDimensions } from '../../shared/domain/itemGeometry';

interface WorkspaceDrawingOptions {
  setDrawingMode: (value: any) => void;
  drawingMode: any;
  canWriteLoadedBoard: boolean;
  presentationActive: boolean;
  boardIdentity: string;
  changeDrawingBrush: (value: any, property: any) => void;
  setItemActionNotice: React.Dispatch<any>;
  cancelDrawingPathRef: React.RefObject<() => boolean>;
  boardRef: React.RefObject<any>;
  transform: { x: number; y: number; scale: number; };
  gridSize: number;
  updateAllItemsForCurrentScope: (updater: any) => any;
  setAllItems: (updater: any, imported?: boolean) => any;
  setItems: (update: any) => any;
  setSelectedItemIds: React.Dispatch<any>;
  isTrashOpen: boolean;
  isKeyboardShortcutsOpen: boolean;
  isSettingsOpen: boolean;
  sharedModalOpen: boolean;
  isSearchOpen: boolean;
  isNotificationsOpen: boolean;
  filePreviewOverlayOpen: boolean;
  boardTemplates: ReturnType<typeof useBoardTemplates>;
  isAccountMenuOpen: boolean;
  isMoreToolbarOpen: boolean;
  contextMenu: any;
  presentationFocusItem: { item: any; containerId: any; } | null;
  redoDrawing: () => void;
  undoDrawing: () => void;
}

export function useWorkspaceDrawing({
  setDrawingMode, drawingMode, canWriteLoadedBoard, presentationActive, boardIdentity, changeDrawingBrush,
  setItemActionNotice, cancelDrawingPathRef, boardRef, transform, gridSize, updateAllItemsForCurrentScope,
  setAllItems, setItems, setSelectedItemIds, isTrashOpen, isKeyboardShortcutsOpen, isSettingsOpen,
  sharedModalOpen, isSearchOpen, isNotificationsOpen, filePreviewOverlayOpen, boardTemplates, isAccountMenuOpen,
  isMoreToolbarOpen, contextMenu, presentationFocusItem, redoDrawing, undoDrawing
}: WorkspaceDrawingOptions) {
  const startDrawing = useCallback(() => setDrawingMode({ tool: 'pen', itemId: null, strokes: [] }), [setDrawingMode]);
  const { open: pickDrawingColor, cancel: cancelDrawingColorPick } = useDrawingEyeDropper(
    drawingMode && canWriteLoadedBoard && !presentationActive
      ? JSON.stringify([boardIdentity, drawingMode.itemId, drawingMode.columnId, drawingMode.tool]) : null,
    color => changeDrawingBrush((current: any) => current.color === color
      ? current : { ...current, color, previousColor: current.color }, 'color'),
    setItemActionNotice
  );
  const discardDrawing = useCallback(() => {
    cancelDrawingPathRef.current?.();
    setDrawingMode(null);
  }, [cancelDrawingPathRef, setDrawingMode]);

  const saveDrawing = useCallback(() => {
    if (!drawingMode) return;

    const drawingConflict = () => {
      setItemActionNotice('The drawing target changed while you were editing. Your draft is still open. Discard it before editing the latest target.');
    };
    const getCurrentTargetGeometry = () => {
      if (!drawingMode.columnId) return null;
      const board: any = boardRef.current;
      if (!board) return null;
      const cardElement = [...board.querySelectorAll('[data-column-card-id]')]
        .find(element => element.getAttribute('data-column-card-id') === drawingMode.itemId);
      if (!cardElement) return null;
      const boardRect = board.getBoundingClientRect();
      const cardRect = cardElement.getBoundingClientRect();
      const scale = transform?.scale || 1;
      return {
        origin: {
          x: (cardRect.left - boardRect.left - (transform?.x || 0)) / scale,
          y: (cardRect.top - boardRect.top - (transform?.y || 0)) / scale
        },
        size: { width: cardRect.width / scale, height: cardRect.height / scale }
      };
    };

    if (drawingMode.itemId) {
      const targetSnapshot = drawingMode.targetSnapshot;
      const nestedGeometry = getCurrentTargetGeometry();
      let conflict = false;
      let invalid = false;
      let applied = false;
      const mutateTarget = (previous: any, target: any, drawingStrokes: any) => {
        if (drawingStrokes.length === 0) {
          if (drawingMode.columnId) {
            applied = true;
            return keepSectionRenderableArrows(previous.map((item: any) => item.id === drawingMode.columnId
              ? { ...item, data: { ...item.data, cards: (item.data.cards || []).filter((card: any) => card.id !== drawingMode.itemId) } }
              : item));
          }
          applied = true;
          return removeItems(previous, [drawingMode.itemId]);
        }

        const crop = getAnnotationCrop(drawingStrokes, gridSize);
        if (!crop) { invalid = true; return previous; }
        applied = true;
        if (drawingMode.columnId) {
          return previous.map((item: any) => item.id === drawingMode.columnId
            ? { ...item, data: { ...item.data, cards: (item.data.cards || []).map((card: any) => card.id === drawingMode.itemId
                ? { ...card, type: 'draw', data: createAnnotationData(drawingStrokes, crop, target.data) }
                : card) } }
            : item);
        }
        return previous.map((item: any) => item.id === drawingMode.itemId
          ? { ...item, x: crop.left, y: crop.top, data: createAnnotationData(drawingStrokes, crop, target.data) }
          : item);
      };

      if (drawingMode.columnId) {
        updateAllItemsForCurrentScope((previous: any) => {
          const column = previous.find((item: any) => item.id === drawingMode.columnId && item.type === 'column');
          const target = column?.data?.cards?.find((card: any) => card.id === drawingMode.itemId && card.type === 'draw');
          if (!target || !nestedGeometry || !matchesDrawingTargetSnapshot(targetSnapshot, target, {
            containerId: drawingMode.columnId,
            size: nestedGeometry.size
          })) {
            conflict = true;
            return previous;
          }
          const dx = nestedGeometry.origin.x - targetSnapshot.origin.x;
          const dy = nestedGeometry.origin.y - targetSnapshot.origin.y;
          return mutateTarget(previous, target, translateDrawingStrokes(drawingMode.strokes, dx, dy));
        });
      } else {
        setAllItems((previous: any) => {
          const target = previous.find((item: any) => item.id === drawingMode.itemId && item.type === 'draw');
          if (!target || !matchesDrawingTargetSnapshot(targetSnapshot, target, {
            size: getSavedItemDimensions(target)
          })) {
            conflict = true;
            return previous;
          }
          const dx = (target.x ?? 0) - targetSnapshot.origin.x;
          const dy = (target.y ?? 0) - targetSnapshot.origin.y;
          return mutateTarget(previous, target, translateDrawingStrokes(drawingMode.strokes, dx, dy));
        });
      }
      if (conflict) {
        drawingConflict();
        return;
      }
      if (invalid) {
        setItemActionNotice('The drawing could not be saved. Your draft is still open.');
        return;
      }
      if (!applied) {
        setItemActionNotice('The drawing could not be saved. Your draft is still open.');
        return;
      }
    } else if (drawingMode.strokes.length > 0) {
      const createdAt = Date.now();
      const newItems = groupAnnotationStrokes(drawingMode.strokes, gridSize).map(({ strokes, crop }: any) => ({
        id: createId(), type: 'draw', x: crop.left, y: crop.top,
        data: createAnnotationData(strokes, crop, { createdAt })
      }));
      if (newItems.length) {
        if (setItems((prev: any) => [...prev, ...newItems]) === false) {
          setItemActionNotice('The drawing could not be saved. Your draft is still open.');
          return;
        }
        setSelectedItemIds(newItems.map(item => item.id));
      }
    }
    setDrawingMode(null);
  }, [boardRef, drawingMode, gridSize, setAllItems, setItemActionNotice, setItems, setSelectedItemIds, setDrawingMode, transform, updateAllItemsForCurrentScope]);

  useEffect(() => {
    if (!drawingMode || isTrashOpen) return;
    const isArrowKey = (key: any) => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key);
    const isIgnoredKeyEvent = (e: any) => isKeyboardShortcutsOpen || e.defaultPrevented
      || (e.repeat && !(drawingMode.tool === 'select' && isArrowKey(e.key))) || e.isComposing || e.keyCode === 229;
    const isOverlayOpen = () => isSettingsOpen || sharedModalOpen || isSearchOpen || isTrashOpen || isNotificationsOpen
      || isFilePreviewPath() || filePreviewOverlayOpen || boardTemplates.open || isAccountMenuOpen || isMoreToolbarOpen
      || contextMenu.visible || presentationActive || presentationFocusItem;
    const handleHistoryAndSaveKeys = (e: any, modifier: boolean) => {
      const key = e.key.toLowerCase();
      const undoShortcut = modifier && !e.shiftKey && key === 'z';
      const redoShortcut = modifier && ((e.shiftKey && key === 'z') || (!e.shiftKey && key === 'y'));
      if (undoShortcut || redoShortcut) {
        e.preventDefault();
        cancelDrawingPathRef.current?.();
        if (redoShortcut) redoDrawing();
        else undoDrawing();
        return true;
      }
      if (modifier && !e.shiftKey && key === 's') {
        e.preventDefault();
        saveDrawing();
        return true;
      }
      return false;
    };
    const handleEscapeKey = (e: any) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      e.preventDefault();
      if (cancelDrawingColorPick()) return true;
      if (drawingMode.tool === 'select' && drawingMode.selectedStrokeIds?.length) setDrawingMode((current: any) => current ? { ...current, selectedStrokeIds: [] } : current);
      else if (drawingMode.popup) setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
      else discardDrawing();
      return true;
    };
    const handleSelectionKeys = (e: any, modifier: boolean) => {
      if (drawingMode.tool !== 'select' || e.altKey) return false;
      const ids = drawingMode.selectedStrokeIds || [];
      if (modifier && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, selectedStrokeIds: current.strokes.map((stroke: any) => stroke.id) } : current);
        return true;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, strokes: current.strokes.filter((stroke: any) => !ids.includes(stroke.id)), selectedStrokeIds: [] } : current);
        return true;
      }
      const offsets: Record<string, any> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!offsets[e.key]) return false;
      e.preventDefault();
      if (ids.length) setDrawingMode((current: any) => {
        if (!current) return current;
        const [dx, dy] = offsets[e.key];
        const amount = e.shiftKey ? 10 : 1;
        const strokes = modifier && e.shiftKey && dy
          ? reorderSelectedStrokes(current.strokes, ids, dy < 0)
          : translateSelectedStrokes(current.strokes, ids, dx * amount, dy * amount);
        return { ...current, strokes };
      });
      return true;
    };
    const drawingToolForKey = (key: string, size: any) => {
      if (['s', 'v'].includes(key)) return 'select';
      if (key === 'e') return 'eraser';
      return size || ['d', 'm', 'b'].includes(key) ? 'pen' : null;
    };
    const handleToolKeys = (e: any) => {
      const key = e.key.toLowerCase();
      if (key === 'c' && drawingMode.tool === 'pen') {
        e.preventDefault();
        setDrawingMode((current: any) => current ? { ...current, popup: current.popup === 'color' ? null : 'color' } : current);
        return;
      }
      if (key === 'i' && e.isTrusted && pickDrawingColor()) {
        e.preventDefault();
        return;
      }
      if (key === 'x') {
        e.preventDefault();
        changeDrawingBrush((current: any) => ({ ...current, color: current.previousColor, previousColor: current.color }), 'color');
        return;
      }
      const size = ({ 1: 4, 2: 8, 3: 16, 4: 32 } as any)[key];
      const tool = drawingToolForKey(key, size);
      if (tool) {
        e.preventDefault();
        if (size) changeDrawingBrush((current: any) => ({ ...current, size }), 'size');
        setDrawingMode((current: any) => current ? { ...current, tool, popup: null, selectedStrokeIds: [], selectionMarquee: false } : current);
      }
    };
    const handleDrawKeys = (e: any) => {
      if (isIgnoredKeyEvent(e) || isOverlayOpen()) return;
      if (isCanvasNavigationEditorOrOverlayTarget(e.target)
          || isCanvasNavigationEditorOrOverlayTarget(document.activeElement)) return;

      const modifier = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (handleHistoryAndSaveKeys(e, modifier) || handleEscapeKey(e) || handleSelectionKeys(e, modifier)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      handleToolKeys(e);
    };
    window.addEventListener('keydown', handleDrawKeys);
    return () => window.removeEventListener('keydown', handleDrawKeys);
  }, [drawingMode, saveDrawing, discardDrawing, undoDrawing, redoDrawing, isTrashOpen, isKeyboardShortcutsOpen, isSettingsOpen, sharedModalOpen, isSearchOpen, isNotificationsOpen, filePreviewOverlayOpen, boardTemplates.open, isAccountMenuOpen, isMoreToolbarOpen, contextMenu.visible, presentationActive, presentationFocusItem, setDrawingMode, changeDrawingBrush, pickDrawingColor, cancelDrawingColorPick, cancelDrawingPathRef]);

  return {
    startDrawing, discardDrawing, saveDrawing
  };
}
