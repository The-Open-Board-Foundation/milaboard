import { useEffect, useCallback, useMemo } from 'react';
import { isCanvasNavigationEditorOrOverlayTarget, isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards';

interface WorkspaceCanvasNavigationOptions {
  canNavigateCanvasBase: boolean;
  isSearchOpen: boolean;
  dragState: React.RefObject<null>;
  boardRef: React.RefObject<any>;
  setSearchLaunch: React.Dispatch<any>;
  setIsSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  canNavigateCanvas: boolean;
  zoomByStep: (direction: any, items?: any[], gridSize?: number) => void;
  items: any[];
  gridSize: number;
  toggleFitContent: (items: any, gridSize: any, margin?: number) => void;
  viewportSize: { width: number; height: number; };
  manualZoomMinScale: any;
  handleWheel: (event: any, items?: any[], gridSize?: number, cachedMinimum?: { scale: number; width: number; height: number; }) => void;
}

export function useWorkspaceCanvasNavigation({
  canNavigateCanvasBase, isSearchOpen, dragState, boardRef, setSearchLaunch, setIsSearchOpen, canNavigateCanvas,
  zoomByStep, items, gridSize, toggleFitContent, viewportSize, manualZoomMinScale, handleWheel
}: WorkspaceCanvasNavigationOptions) {
  useEffect(() => {
    const openSearch = (event: any) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey
          || !canNavigateCanvasBase || isSearchOpen || dragState.current
          || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'f') return;
      const isBoardTextEditor = (target: any) => {
        if (!(target instanceof Element)) return false;
        const editor = target.closest('[contenteditable="true"], [contenteditable="plaintext-only"]');
        return Boolean(editor && (boardRef.current?.contains(editor) || editor.closest('#unsorted-dropzone')));
      };
      const editingBoardText = isBoardTextEditor(event.target) || isBoardTextEditor(document.activeElement);
      if (key === 'f' && !editingBoardText && (isCanvasNavigationEditorOrOverlayTarget(document.activeElement)
          || isCanvasNavigationEditorOrOverlayTarget(event.target))) return;
      event.preventDefault();
      setSearchLaunch(null);
      if (key === 'f' && editingBoardText && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setIsSearchOpen(true);
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [boardRef, canNavigateCanvasBase, dragState, isSearchOpen, setIsSearchOpen, setSearchLaunch]);

  useEffect(() => {
    const handleCanvasKeys = (event: any) => {
      if (event.defaultPrevented || event.altKey || !canNavigateCanvas || dragState.current
          || isCanvasNavigationEditorOrOverlayTarget(document.activeElement)
          || isCanvasNavigationEditorOrOverlayTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '_'].includes(key)) {
        event.preventDefault();
        zoomByStep(key === '+' || key === '=' ? 1 : -1, items, gridSize);
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'z') {
        event.preventDefault();
        toggleFitContent(items, gridSize);
      }
    };
    window.addEventListener('keydown', handleCanvasKeys);
    return () => window.removeEventListener('keydown', handleCanvasKeys);
  }, [canNavigateCanvas, dragState, gridSize, items, toggleFitContent, zoomByStep]);

  const cachedWheelMinimum = useMemo(() => viewportSize.width > 0 && viewportSize.height > 0
    ? { scale: manualZoomMinScale, ...viewportSize } : undefined, [manualZoomMinScale, viewportSize]);
  const handleBoardWheel = useCallback((event: any) => {
    if (!canNavigateCanvas || dragState.current || isCanvasNavigationTargetExcluded(event.target)) return;
    handleWheel(event, items, gridSize, cachedWheelMinimum);
  }, [cachedWheelMinimum, canNavigateCanvas, dragState, gridSize, handleWheel, items]);

  return {
    handleBoardWheel
  };
}
