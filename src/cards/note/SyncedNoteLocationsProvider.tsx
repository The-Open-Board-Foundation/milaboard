import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../frontend/lib/api';
import { SyncedNoteLocationsContext } from './SyncedNoteLocationsContext';
import SyncedNoteLocationsPopup from './SyncedNoteLocationsPopup';
import { syncedNoteLocationsPath } from '../../shared/api/routes';

const findLiveNote = (items: any, noteId: any) => {
  for (const item of items || []) {
    if ((item?.type === 'note' || item?.type === 'document') && item.id === noteId) return item;
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) {
      const card = item.data.cards.find((candidate: any) => (candidate?.type === 'note' || candidate?.type === 'document') && candidate.id === noteId);
      if (card) return card;
    }
  }
  return null;
};

export function SyncedNoteLocationsProvider({ actorKey, boardId, boardKey, boardLoaded, allItems, openBoard, sharedBoardMode, homeBoardId, children }: any) {
  const [active, setActive] = useState<any>(null);
  const activeRef = useRef<any>(null);
  const abortRef = useRef<any>(null);
  const requestSequenceRef = useRef(0);
  const currentRef = useRef<any>(null);
  useLayoutEffect(() => {
    currentRef.current = { actorKey, boardId, boardKey, boardLoaded, allItems, openBoard };
  }, [actorKey, allItems, boardId, boardKey, boardLoaded, openBoard]);

  const close = useCallback((reason = 'close') => {
    const current: any = activeRef.current;
    activeRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    setActive(null);
    if (reason === 'escape' && current?.anchor?.isConnected) current.anchor.focus({ preventScroll: true });
  }, []);

  const isRequestCurrent = useCallback((request: any) => {
    const current: any = currentRef.current || {};
    const liveNote = findLiveNote(current.allItems, request.noteId);
    const metadata = liveNote?.data?.syncedNote;
    return activeRef.current?.token === request.token
      && current.boardLoaded === true
      && current.actorKey === request.actorKey
      && current.boardId === request.boardId
      && current.boardKey === request.boardKey
      && request.anchor?.isConnected === true
      && liveNote?.id === request.noteId
      && metadata?.groupId === request.groupId
      && metadata?.revision === request.revision;
  }, []);

  const toggle = useCallback(async (item: any, anchor: any) => {
    const metadata = item?.data?.syncedNote;
    if (!boardLoaded || !actorKey || !boardId || !boardKey
        || typeof metadata?.groupId !== 'string' || !Number.isSafeInteger(metadata.revision)
        || findLiveNote(allItems, item.id)?.data?.syncedNote?.groupId !== metadata.groupId
        || findLiveNote(allItems, item.id)?.data?.syncedNote?.revision !== metadata.revision
        || !anchor?.isConnected) return;

    const current: any = activeRef.current;
    if (current?.noteId === item.id && current.groupId === metadata.groupId
        && current.boardKey === boardKey) {
      close();
      return;
    }

    close();
    const request = {
      token: ++requestSequenceRef.current,
      actorKey,
      boardId,
      boardKey,
      noteId: item.id,
      groupId: metadata.groupId,
      revision: metadata.revision,
      anchor,
      status: 'loading',
      copyCount: 0
    };
    const controller = new AbortController();
    activeRef.current = request;
    abortRef.current = controller;
    setActive(request);

    try {
      const query = new URLSearchParams({ sourceBoardId: boardId });
      const result = await api.get(`${syncedNoteLocationsPath(item.id)}?${query}`, { signal: controller.signal });
      if (!isRequestCurrent(request)) return;
      const locations = Array.isArray(result?.locations) ? result.locations : [];
      const ready = {
        ...request,
        status: 'ready',
        locations,
        hasInaccessibleCopies: result?.hasInaccessibleCopies === true
      };
      activeRef.current = ready;
      setActive(ready);
    } catch (error: any) {
      if (error?.name === 'AbortError' || !isRequestCurrent(request)) return;
      const failed = { ...request, status: 'error', locations: [] as any, hasInaccessibleCopies: false };
      activeRef.current = failed;
      setActive(failed);
    }
  }, [actorKey, allItems, boardId, boardKey, boardLoaded, close, isRequestCurrent]);

  useEffect(() => {
    if (!active) return;
    if (!isRequestCurrent(active)) queueMicrotask(() => {
      if (activeRef.current?.token === active.token && !isRequestCurrent(active)) close();
    });
  }, [active, actorKey, allItems, boardId, boardKey, boardLoaded, close, isRequestCurrent]);

  useEffect(() => () => {
    activeRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const activeNote: any = active && findLiveNote(allItems, active.noteId);
  const activeMetadata = activeNote?.data?.syncedNote;
  const activeIsCurrent = Boolean(active
    && boardLoaded
    && actorKey === active.actorKey
    && boardId === active.boardId
    && boardKey === active.boardKey
    && active.anchor?.isConnected
    && activeNote?.id === active.noteId
    && activeMetadata?.groupId === active.groupId
    && activeMetadata?.revision === active.revision);
  const visibleActive = activeIsCurrent ? active : null;
  const value = useMemo(() => ({ active: visibleActive, toggle }), [toggle, visibleActive]);
  return (
    <SyncedNoteLocationsContext.Provider value={value}>
      {children}
      {visibleActive && typeof document !== 'undefined' && createPortal(
        <SyncedNoteLocationsPopup entry={visibleActive} onClose={close} onOpenBoard={openBoard}
          sharedBoardMode={sharedBoardMode} homeBoardId={homeBoardId} />,
        document.body
      )}
    </SyncedNoteLocationsContext.Provider>
  );
}

