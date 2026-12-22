import { isSharedBoardShortcut } from '../../../shared/domain/sharedBoardShortcut';
import { useCallback } from 'react';
import { findBoardReference, getAvailableBoardReferenceId, sharedShortcutPath } from '../../lib/boardReferences';
import { getBoardPathForId, getSharedBoardPath } from '../../lib/routes';

/** Link actions share the navigation save barrier and never grant board access. */
export function useBoardReferenceActions({ stateRef, prepareBoardNavigation, onNotice, onClose }: any) {
  const capture = useCallback((item: any) => {
    const state = stateRef.current;
    const live = findBoardReference(state?.allItems, item?.id);
    const targetId = getAvailableBoardReferenceId(live, state?.childCounts);
    if (!state?.boardLoaded || state.loadedBoardKey !== state.boardKey || !targetId) {
      onNotice('Board is not available.');
      onClose();
      return null;
    }
    return { itemId: live.id, targetId, boardKey: state.boardKey, actor: state.actorIdentity };
  }, [onClose, onNotice, stateRef]);
  const isCurrent = useCallback((source: any) => stateRef.current?.boardKey === source.boardKey
    && stateRef.current?.actorIdentity === source.actor, [stateRef]);
  const prepare = useCallback(async (source: any) => {
    const state = await prepareBoardNavigation(source.targetId);
    if (!state || !isCurrent(source)) return null;
    const item = findBoardReference(state.allItems, source.itemId);
    if (getAvailableBoardReferenceId(item, state.childCounts) !== source.targetId) return null;
    if (isSharedBoardShortcut(item) && !sharedShortcutPath(item)) return null;
    return { state, item };
  }, [isCurrent, prepareBoardNavigation]);

  const openBoardInNewContext = useCallback(async (item: any, features = '', contextLabel = 'new tab') => {
    const source = capture(item);
    if (!source) return;
    // Open during the user gesture. Detach the opener before any asynchronous work.
    const popup = window.open('about:blank', '_blank', features);
    if (!popup) {
      onNotice(`The browser blocked the board ${contextLabel}. Allow popups for this site and try again.`);
      onClose();
      return;
    }
    try {
      popup.opener = null;
      onClose();
      const prepared = await prepare(source);
      if (!prepared) { popup.close(); return; }
      const { state, item: live } = prepared;
      const path = sharedShortcutPath(live) ?? (state.namespace === 'shared' ? getSharedBoardPath(source.targetId)
        : getBoardPathForId(source.targetId, live.data?.label, state.homeBoardId));
      if (!popup.closed) popup.location.replace(new URL(path, window.location.origin).href);
    } catch {
      popup.close();
      if (isCurrent(source)) onNotice('The board could not be opened. Try again.');
    }
  }, [capture, isCurrent, onClose, onNotice, prepare]);

  const openBoardInNewTab = useCallback((item: any) => openBoardInNewContext(item), [openBoardInNewContext]);
  const openBoardInNewWindow = useCallback((item: any) => openBoardInNewContext(item, 'popup=yes', 'window'), [openBoardInNewContext]);

  const copyBoardLink = useCallback(async (item: any) => {
    const source = capture(item);
    if (!source) return;
    onClose();
    try {
      const prepared = await prepare(source);
      if (!prepared) return;
      // This route resolves both owner and member access, without private ancestor names.
      const url = new URL(sharedShortcutPath(prepared.item) ?? getSharedBoardPath(source.targetId), window.location.origin).href;
      try {
        await navigator.clipboard.writeText(url);
        if (isCurrent(source)) onNotice('Board link copied. Only people with access can open it.');
      } catch {
        if (isCurrent(source)) onNotice({ message: 'Clipboard access is blocked. Copy this link:', url });
      }
    } catch {
      if (isCurrent(source)) onNotice('The board link could not be copied. Try again.');
    }
  }, [capture, isCurrent, onClose, onNotice, prepare]);
  return { openBoardInNewTab, openBoardInNewWindow, copyBoardLink };
}
