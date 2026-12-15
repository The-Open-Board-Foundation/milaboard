import { useCallback, useEffect, type RefObject } from 'react';

interface WorkspacePresenceOptions {
  boardRef: RefObject<HTMLElement | null>;
  transform: { x: number; y: number; scale: number };
  selectedItemIds: string[];
  sendPresence: (payload: { cursor?: { x: number; y: number } | null; selection?: string[] }) => void;
  handlePointerMove: (event: any) => void;
  handlePointerLeave: (event: any) => void;
}

export function useWorkspacePresence({
  boardRef, transform, selectedItemIds, sendPresence, handlePointerMove, handlePointerLeave
}: WorkspacePresenceOptions) {
  const handleLivePointerMove = useCallback((event: any) => {
    handlePointerMove(event);
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    sendPresence({ cursor: {
      x: (event.clientX - rect.left - transform.x) / transform.scale,
      y: (event.clientY - rect.top - transform.y) / transform.scale
    } });
  }, [handlePointerMove, boardRef, sendPresence, transform]);

  const handleLivePointerLeave = useCallback((event: any) => {
    handlePointerLeave(event);
    sendPresence({ cursor: null });
  }, [handlePointerLeave, sendPresence]);

  useEffect(() => {
    sendPresence({ selection: selectedItemIds.slice(0, 50) });
  }, [selectedItemIds, sendPresence]);

  return { handleLivePointerMove, handleLivePointerLeave };
}
