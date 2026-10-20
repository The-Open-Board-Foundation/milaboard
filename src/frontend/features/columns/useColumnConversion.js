import { useCallback } from 'react';

export function useColumnConversion({ stateRef, operationCoordinator, prepareNavigation, isNavigationCurrent, onClose, onNotice, onConverted }) {
  return useCallback(async item => {
    const source = stateRef.current;
    if (!source || source.isReadOnly || item?.type !== 'column') return false;
    const { actorIdentity, boardKey } = source;
    onClose();
    const ticket = await prepareNavigation();
    const isCurrent = () => Boolean(ticket && isNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    if (!isCurrent()) return false;
    try {
      await operationCoordinator.convertColumn(boardKey, item.id, { isCurrent });
      if (isCurrent()) onConverted(item.id);
      return true;
    } catch (error) {
      if (isCurrent()) onNotice(error.message || 'The column could not be converted.');
      return false;
    }
  }, [isNavigationCurrent, onClose, onConverted, onNotice, operationCoordinator, prepareNavigation, stateRef]);
}
