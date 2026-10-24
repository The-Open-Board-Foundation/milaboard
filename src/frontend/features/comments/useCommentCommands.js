import { useCallback, useMemo, useState } from 'react';
import { createId } from '../../../shared/id.js';

/** Scope comment commands to the loaded, writable board in the live workspace. */
export function useCommentCommands({ operationCoordinator, boardKey, actorId, authorName, scopeKey, canWrite, liveStateRef }) {
  const [pendingCommand, setPendingCommand] = useState(null);
  const [attachedOpenRequest, setAttachedOpenRequest] = useState(null);
  const scopeToken = useMemo(() => `${scopeKey}\u0000${createId()}`, [scopeKey]);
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
  const requestAttachedThread = useCallback(target => {
    if (!canWrite || !isCurrent() || !target?.threadId || !target?.rootItemId || !target?.hostItemId) return false;
    setAttachedOpenRequest({ ...target, scopeKey, scopeToken, token: createId(), reply: true });
    return true;
  }, [canWrite, isCurrent, scopeKey, scopeToken]);
  const consumeAttachedThreadRequest = useCallback(token => {
    setAttachedOpenRequest(current => current?.token === token ? null : current);
  }, []);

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
    scopeToken,
    isCurrent,
    attachedOpenRequest,
    requestAttachedThread,
    consumeAttachedThreadRequest,
    canWrite: Boolean(canWrite),
    hasPending: pendingCommand?.scopeKey === scopeKey || operationCoordinator.hasPending,
    send
  }), [actorId, attachedOpenRequest, authorName, canWrite, consumeAttachedThreadRequest, isCurrent, operationCoordinator.hasPending, pendingCommand, requestAttachedThread, scopeKey, scopeToken, send]);
}
