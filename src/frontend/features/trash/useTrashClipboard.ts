import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cloneBoardItems } from '../../../shared/domain/boardItems';
import { SECTION_CANVAS, SECTION_UNSORTED } from '../../../shared/domain/itemSections';
import { placeItemsAtCenter, placeItemsAtPoint } from '../boards/itemPlacement';
import { getItemSize } from '../canvas/interactions/geometry';
import {
  getTrashClipboardEntry, readTrashClipboardItem, type TrashClipboardIntent, type TrashClipboardSource
} from './trashClipboardSource';

type TrashPasteOptions = {
  section?: typeof SECTION_CANVAS | typeof SECTION_UNSORTED;
  point?: { x: number; y: number };
};

type Packet = {
  source: TrashClipboardSource;
  intent: TrashClipboardIntent;
  scopeKey: string;
  clipboardRevision: number;
};

const isOwnedBoard = (current: any) => current?.namespace === 'owner' && current.accessRole === 'owner'
  && current.actorId && current.ownerUserId === current.actorId && current.canWriteBoardItems
  && current.loadedBoardKey === current.boardKey && current.boardLoaded && !current.isReadOnly && !current.boardTrashed
  && !current.drawingMode && !current.presentationActive;

export function useTrashClipboard({
  scopeKey, clipboardRevision, stateRef, coordinator, prepareNavigation, isNavigationCurrent,
  setAllItems, setSelectedItemIds, setNestedSelection, getItemDimensions, onNotice, onUnauthorized
}: any) {
  const [packet, setPacket] = useState<Packet | null>(null);
  const packetRef = useRef<Packet | null>(null);
  const flightRef = useRef<AbortController | null>(null);
  const canPaste = Boolean(packet && packet.scopeKey === scopeKey && packet.clipboardRevision === clipboardRevision);
  if (packet && !canPaste) setPacket(null);

  const clear = useCallback(() => {
    packetRef.current = null;
    flightRef.current?.abort();
    setPacket(null);
  }, []);

  useLayoutEffect(() => {
    const nativeClipboard = navigator.clipboard;
    document.addEventListener('copy', clear, true);
    document.addEventListener('cut', clear, true);
    document.addEventListener('paste', clear, true);
    window.addEventListener('blur', clear);
    nativeClipboard?.addEventListener?.('clipboardchange', clear);
    return () => {
      packetRef.current = null;
      flightRef.current?.abort();
      document.removeEventListener('copy', clear, true);
      document.removeEventListener('cut', clear, true);
      document.removeEventListener('paste', clear, true);
      window.removeEventListener('blur', clear);
      nativeClipboard?.removeEventListener?.('clipboardchange', clear);
    };
  }, [clear, scopeKey, clipboardRevision]);

  const prepare = useCallback(async (entry: any, signal: AbortSignal): Promise<TrashClipboardSource | null> => {
    const current = stateRef.current;
    if (!scopeKey || !isOwnedBoard(current)) return null;
    const candidate = getTrashClipboardEntry(entry, current.stableBoardId, current.actorId);
    if (!candidate) return null;
    const preview = await readTrashClipboardItem(candidate, signal);
    const latest = stateRef.current;
    return preview && !signal.aborted && isOwnedBoard(latest) && latest.actorId === candidate.actorId
      && latest.stableBoardId === candidate.boardId && latest.boardKey === current.boardKey
      ? { ...candidate, fingerprint: preview.fingerprint, canCopy: preview.canCopy } : null;
  }, [scopeKey, stateRef]);

  const stage = useCallback((source: TrashClipboardSource, intent: TrashClipboardIntent) => {
    const current = stateRef.current;
    if (!scopeKey || !isOwnedBoard(current) || current.actorId !== source.actorId
        || current.stableBoardId !== source.boardId || (intent === 'copy' && !source.canCopy)) return false;
    flightRef.current?.abort();
    const next = { source, intent, scopeKey, clipboardRevision };
    packetRef.current = next;
    setPacket(next);
    return true;
  }, [clipboardRevision, scopeKey, stateRef]);

  const tryPaste = useCallback((options: TrashPasteOptions = {}) => {
    const staged = packetRef.current;
    if (!staged || !scopeKey || staged.scopeKey !== scopeKey || staged.clipboardRevision !== clipboardRevision) return false;
    if (flightRef.current) return true;
    const initial = stateRef.current;
    const matchesBoard = (current: any) => Boolean(isOwnedBoard(current) && current.actorId === staged.source.actorId
      && current.stableBoardId === staged.source.boardId && current.boardKey === initial?.boardKey);
    if (!matchesBoard(initial)) {
      clear();
      return true;
    }

    const controller = new AbortController();
    flightRef.current = controller;
    const { signal } = controller;
    const isActive = () => !signal.aborted && packetRef.current === staged && matchesBoard(stateRef.current);
    const paste = async () => {
      const ticket = await prepareNavigation();
      const isCurrent = () => isActive() && isNavigationCurrent(ticket);
      if (!ticket || !isCurrent()) return false;
      await coordinator.flush();
      if (!isCurrent()) return false;
      const board = coordinator.getBoard(initial.boardKey);
      if (!board || board.hasLocalChanges || !Number.isSafeInteger(board.revision) || !board.payload?.operationEpoch
          || coordinator.status !== 'saved' || coordinator.hasPending || coordinator.hasActiveInteraction
          || board.payload.ownerUserId !== staged.source.actorId) {
        throw new Error('Save pending board changes before pasting from Trash.');
      }

      const preview = await readTrashClipboardItem(staged.source, signal, staged.intent === 'copy');
      const isPlacementCurrent = () => {
        const latest = coordinator.getBoard(initial.boardKey);
        return isCurrent() && latest?.revision === board.revision && !latest.hasLocalChanges
          && latest.payload?.operationEpoch === board.payload?.operationEpoch;
      };
      if (!isCurrent()) return false;
      if (!isPlacementCurrent()) throw new Error('The board changed before paste. Copy or cut the Trash item again.');
      if (!preview || (staged.source.fingerprint && preview.fingerprint !== staged.source.fingerprint)) {
        throw new Error('The Trash item changed or is no longer available.');
      }
      if (staged.intent === 'copy' && !preview.canCopy) throw new Error('The Trash item has dependencies that cannot be copied.');

      const current = stateRef.current;
      const section = options.section === SECTION_UNSORTED ? SECTION_UNSORTED : SECTION_CANVAS;
      const rect = current.boardRef?.current?.getBoundingClientRect();
      if (section === SECTION_CANVAS && !rect && !options.point) throw new Error('The canvas is not ready for paste.');
      const item = preview.item;
      const positioned = section === SECTION_UNSORTED ? { x: 0, y: 0 } : options.point
        ? placeItemsAtPoint([item], options.point, current.snapToGrid, current.gridSize)[0]
        : placeItemsAtCenter([item], (rect.width / 2 - current.transform.x) / current.transform.scale,
          (rect.height / 2 - current.transform.y) / current.transform.scale, current.gridSize,
          (candidate: any) => getItemSize(candidate, current.gridSize, getItemDimensions), current.snapToGrid)[0];
      const { x, y } = positioned;
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('The paste location is unavailable.');

      if (staged.intent === 'cut') {
        await coordinator.restoreTrash(current.boardKey, item.id, {
          isCurrent: isPlacementCurrent,
          destination: { key: current.boardKey, boardId: staged.source.boardId, namespace: 'owner', section, x, y }
        });
        if (isCurrent()) {
          setNestedSelection(null);
          setSelectedItemIds([item.id]);
        }
        return true;
      }

      const [copy] = cloneBoardItems([item]);
      const added = setAllItems((items: any[]) => isPlacementCurrent()
        ? [...items, { id: copy.id, type: copy.type, data: copy.data, section, x, y }] : items);
      if (added === false) throw new Error('The board changed before the copy could be placed.');
      if (isCurrent()) {
        setNestedSelection(null);
        setSelectedItemIds([copy.id]);
      }
      await coordinator.flush();
      if (coordinator.status !== 'saved' || coordinator.getBoard(current.boardKey)?.hasLocalChanges) {
        throw new Error(coordinator.error || 'The copy is waiting to be saved. Check board recovery before retrying.');
      }
      return true;
    };

    void paste().then(ok => {
      if ((!ok || staged.intent === 'cut') && packetRef.current === staged) clear();
    }).catch(error => {
      if (!isActive()) return;
      clear();
      if (error?.status === 401) onUnauthorized?.();
      else onNotice(error instanceof Error ? error.message : 'The Trash item could not be pasted.');
    }).finally(() => {
      if (flightRef.current === controller) flightRef.current = null;
    });
    return true;
  }, [clear, clipboardRevision, coordinator, getItemDimensions, isNavigationCurrent, onNotice, onUnauthorized,
    prepareNavigation, scopeKey, setAllItems, setNestedSelection, setSelectedItemIds, stateRef]);

  return { canPaste, prepare, stage, tryPaste };
}
