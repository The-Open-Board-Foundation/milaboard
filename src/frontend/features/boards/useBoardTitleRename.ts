import { useCallback } from 'react';
import { boardPathFor, boardReferenceOriginalLocationPath } from '../../../shared/api/routes';
import { getBoardTitle } from '../../../shared/domain/containerContent';
import { itemSection } from '../../../shared/domain/itemSections';
import { api } from '../../lib/api';
import { canEditPayload } from './useBoardReferenceToolbarDrop';

export function useBoardTitleRename({
  stateRef, coordinator, finishActiveEditor, refreshBoard, styleBoardTitle, onNotice
}: any) {
  return useCallback(async (title: string, expectedTitle: string) => {
    const source = stateRef.current;
    const isCurrent = () => {
      const current = stateRef.current;
      return current?.actorIdentity === source?.actorIdentity
        && current?.boardIdentity === source?.boardIdentity
        && current?.stableBoardId === source?.stableBoardId
        && current?.boardLoaded && current.loadedBoardKey === current.boardKey
        && current.canWriteBoardItems;
    };
    if (!isCurrent() || typeof source.ownerUserId !== 'string' || source.stableBoardId === source.homeBoardId) {
      throw new Error('The board cannot be renamed here.');
    }
    if (await finishActiveEditor() === false) throw new Error('Finish the open editor before renaming this board.');
    await coordinator.flush();
    const assertReady = () => {
      if (!isCurrent()) throw new Error('The board changed. Open the board and try again.');
      if (coordinator.status !== 'saved' || coordinator.hasPending || coordinator.storageWriteWarning
          || coordinator.recoveryInvalid || coordinator.recoveryUnavailable || coordinator.protocolBlocked) {
        throw new Error(coordinator.error || 'Resolve pending board changes before renaming.');
      }
    };
    assertReady();

    // The visible breadcrumb trail can omit an ancestor or use a shortcut.
    const location = await api.get(boardReferenceOriginalLocationPath(source.stableBoardId), { cache: 'no-store' });
    if (location?.targetBoardId !== source.stableBoardId || !location.parentBoardId
        || !['owner', 'shared'].includes(location.namespace)) throw new Error('The original board card is unavailable.');
    const shared = location.namespace === 'shared';
    const parentKey = shared ? `shared:${location.parentBoardId}` : location.parentBoardId;
    const parent = await api.get(boardPathFor(shared, location.parentBoardId), { cache: 'no-store' });
    assertReady();
    if (!canEditPayload(parent, location.parentBoardId) || parent.ownerUserId !== source.ownerUserId) {
      throw new Error('You need edit access to the board that contains this board card.');
    }
    if (!Number.isSafeInteger(parent.revision) || parent.revision < 0 || !parent.operationEpoch) {
      throw new Error('The parent board revision is unavailable. Reload and try again.');
    }
    const rootId = location.containerId || source.stableBoardId;
    const findRoot = (items: any[]) => items.find(item => item.id === rootId && itemSection(item) === location.section);
    const findCard = (root: any) => location.containerId
      ? root?.type === 'column' && root.data?.cards?.find((card: any) => card.id === source.stableBoardId && card.type === 'board')
      : root?.type === 'board' && root;
    const root = findRoot(parent.items || []);
    const card = findCard(root);
    if (!card || !Number.isSafeInteger(root.revision)) throw new Error('The original board card moved. Reload and try again.');
    if (card.data.label !== title && getBoardTitle(card.data.label) !== expectedTitle) {
      if (isCurrent()) await refreshBoard().catch(() => {});
      throw new Error('The board title changed. Cancel and reopen the editor to see the current title.');
    }
    if (card.data.label !== title) {
      coordinator.registerBoard(parentKey, parent);
      const registered = coordinator.getBoard(parentKey);
      const registeredRoot = findRoot(registered?.items || []);
      if (!registered || registered.hasLocalChanges || registered.revision !== parent.revision
          || registeredRoot?.revision !== root.revision || findCard(registeredRoot)?.data.label !== card.data.label) {
        throw new Error('The parent board changed. Reload and try again.');
      }
      const updatedCard = {
        ...card,
        data: styleBoardTitle(card.data, { ...card.data, label: title, modifiedAt: Date.now() }, {
          locale: source.locale, createdAt: parent.createdAt, palette: parent.defaultColorPalette, items: registered.items
        })
      };
      const next = registered.items.map((item: any) => item !== registeredRoot ? item : location.containerId
        ? { ...item, data: { ...item.data, cards: item.data.cards.map((entry: any) => entry.id === card.id ? updatedCard : entry) } }
        : updatedCard);
      coordinator.observeBoard(parentKey, next, false, registered.items);
      await coordinator.flush();
      if (coordinator.status !== 'saved' || coordinator.getBoard(parentKey)?.hasLocalChanges
          || findCard(findRoot(coordinator.getBoard(parentKey)?.items || []))?.data.label !== title) {
        throw new Error(coordinator.error || 'The title could not be saved. Check board recovery and try again.');
      }
    }
    if (isCurrent()) {
      try { await refreshBoard(); }
      catch { onNotice('The title was saved. Refresh the board to update its breadcrumb.'); }
    }
  }, [coordinator, finishActiveEditor, onNotice, refreshBoard, stateRef, styleBoardTitle]);
}
