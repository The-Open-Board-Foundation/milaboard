import { resolveBoardBackground } from '../../shared/domain/boardBackground';
import type { useWorkspacePreferences } from './useWorkspacePreferences';

interface WorkspaceBackgroundOptions {
  backgroundScope: string;
  itemPresentationActorIdentity: string | null;
  coordinatorBoardKey: string;
  stableBoardId: string;
  stateRef: React.RefObject<any>;
  backgroundQueueRef: React.RefObject<any>;
  coordinatorBoard: any;
  setBoardBackgroundDraft: React.Dispatch<any>;
  operationCoordinator: any;
  setItemActionNotice: React.Dispatch<any>;
  canvasSettings: ReturnType<typeof useWorkspacePreferences>['canvasSettings'];
}

export function useWorkspaceBackground({
  backgroundScope, itemPresentationActorIdentity, coordinatorBoardKey, stableBoardId, stateRef,
  backgroundQueueRef, coordinatorBoard, setBoardBackgroundDraft, operationCoordinator, setItemActionNotice,
  canvasSettings
}: WorkspaceBackgroundOptions) {
  const queueBoardBackground = (change: any) => {
    const scope = backgroundScope;
    const expectedActor = itemPresentationActorIdentity;
    const expectedKey = coordinatorBoardKey;
    const expectedId = stableBoardId;
    const isCurrent = () => {
      const current: any = stateRef.current;
      return Boolean(current && current.actorIdentity === expectedActor && current.boardKey === expectedKey
        && current.loadedBoardKey === expectedKey && current.stableBoardId === expectedId
        && current.boardLoaded);
    };
    if (!isCurrent() || stateRef.current?.isReadOnly) return;
    let queue: any = backgroundQueueRef.current;
    if (!queue || queue.scope !== scope || !queue.running) {
      queue = { scope, running: false, pending: false, background: coordinatorBoard?.payload?.background ?? null };
      backgroundQueueRef.current = queue;
    }
    queue.background = change(queue.background);
    queue.pending = true;
    setBoardBackgroundDraft({ scope, background: queue.background });
    if (queue.running) return;
    queue.running = true;
    void (async () => {
      try {
        while (queue.pending && isCurrent() && backgroundQueueRef.current === queue) {
          const background = queue.background;
          queue.pending = false;
          await operationCoordinator.setBoardBackground(expectedKey, background, { isCurrent });
        }
        if (backgroundQueueRef.current === queue) setBoardBackgroundDraft(null);
      } catch (error: any) {
        if (backgroundQueueRef.current === queue && isCurrent()) {
          setBoardBackgroundDraft(null);
          setItemActionNotice(error?.message || 'The board background could not be saved.');
        }
      } finally {
        queue.running = false;
      }
    })();
  };

  const setBoardBackgroundColor = (color: any) => queueBoardBackground((current: any) => ({ ...current, color }));
  const toggleDotGrid = () => queueBoardBackground((current: any) => {
    const resolved = resolveBoardBackground(current, { gridStyle: canvasSettings.gridStyle, color: null });
    return { ...current, showGrid: resolved.gridStyle === 'none' };
  });
  const resetBoardBackground = () => queueBoardBackground((): any => null);

  return {
    setBoardBackgroundColor, toggleDotGrid, resetBoardBackground
  };
}
