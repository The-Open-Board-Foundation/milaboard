import { useEffect } from 'react';
import { computeInitialBoardViewport, getBoardViewportStorageKey, loadSavedBoardViewport, saveBoardViewport } from '../features/canvas/boardViewportStorage';

interface WorkspaceViewportStorageOptions {
  authUserId: any;
  operationActorIdentity: any;
  coordinatorBoardKey: string;
  boardLoaded: boolean;
  loadedBoardKey: any;
  restoredViewportBoardKeyRef: React.RefObject<string | null>;
  setTransform: (updater: any, mode?: string, metadata?: any) => void;
  boardRef: React.RefObject<any>;
  items: any[];
  readContentBounds: (items: any[], gridSize: number) => any;
  gridSize: number;
  interfaceScale: number;
  boardViewportLoadSeq: number;
  viewportSize: { width: number; height: number; };
  transform: { x: number; y: number; scale: number; };
}

export function useWorkspaceViewportStorage({
  authUserId, operationActorIdentity, coordinatorBoardKey, boardLoaded, loadedBoardKey,
  restoredViewportBoardKeyRef, setTransform, boardRef, items, readContentBounds, gridSize, interfaceScale,
  boardViewportLoadSeq, viewportSize, transform
}: WorkspaceViewportStorageOptions) {
  const viewportStorageKey = getBoardViewportStorageKey(authUserId || operationActorIdentity, coordinatorBoardKey);
  useEffect(() => {
    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !viewportStorageKey) return;
    if (restoredViewportBoardKeyRef.current === viewportStorageKey) return;
    const saved = loadSavedBoardViewport(viewportStorageKey);
    if (saved) {
      restoredViewportBoardKeyRef.current = viewportStorageKey;
      setTransform(saved, 'default');
      return;
    }
    const rect = boardRef.current?.getBoundingClientRect();
    if (items.length > 0 && (!rect || rect.width <= 0 || rect.height <= 0)) return;
    restoredViewportBoardKeyRef.current = viewportStorageKey;
    if (items.length > 0 && rect) {
      const bounds = readContentBounds(items, gridSize);
      setTransform(computeInitialBoardViewport(bounds, rect, interfaceScale), 'default');
    }
  }, [boardLoaded, boardRef, boardViewportLoadSeq, coordinatorBoardKey, gridSize, interfaceScale, items, loadedBoardKey, readContentBounds, restoredViewportBoardKeyRef, setTransform, viewportSize, viewportStorageKey]);

  useEffect(() => {
    if (!boardLoaded || loadedBoardKey !== coordinatorBoardKey || !viewportStorageKey) return undefined;
    if (restoredViewportBoardKeyRef.current !== viewportStorageKey) return undefined;
    const timer = window.setTimeout(() => {
      if (restoredViewportBoardKeyRef.current === viewportStorageKey) {
        saveBoardViewport(viewportStorageKey, transform);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [boardLoaded, coordinatorBoardKey, loadedBoardKey, restoredViewportBoardKeyRef, transform, viewportStorageKey]);

  return {
    viewportStorageKey
  };
}
