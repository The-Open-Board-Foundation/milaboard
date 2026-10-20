import { useCallback, useMemo, useState } from 'react';

/** Scope comment commands to the loaded, writable board in the live workspace. */
export function useCommentCommands({ operationCoordinator, boardKey, actorId, authorName, scopeKey, canWrite, liveStateRef }) {
  const [pendingCommand, setPendingCommand] = useState(null);
  const isCurrent = useCallback(() => {
    const state = liveStateRef?.current;
    return Boolean(state
      && state.actorId === actorId
      && state.boardKey === boardKey
      && state.loadedBoardKey === boardKey
      && state.boardLoaded
      && !state.isReadOnly
      && state.canWriteComments === true);
  }, [actorId, boardKey, liveStateRef]);

  const send = useCallback(async (command) => {
    if (!canWrite || !isCurrent()) throw new Error('Comments are not available on this board.');
    const token = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runCommentCommand(boardKey, command, { isCurrent });
    } finally {
      setPendingCommand(current => current?.token === token ? null : current);
    }
  }, [boardKey, canWrite, isCurrent, operationCoordinator, scopeKey]);

  return useMemo(() => ({
    actorId,
    authorName,
    scopeKey,
    canWrite: Boolean(canWrite),
    hasPending: pendingCommand?.scopeKey === scopeKey || operationCoordinator.hasPending,
    send
  }), [actorId, authorName, canWrite, operationCoordinator.hasPending, pendingCommand, scopeKey, send]);
}
