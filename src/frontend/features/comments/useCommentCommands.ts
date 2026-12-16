import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { createId } from '../../../shared/id';

/** Scope comment commands to the loaded, writable board in the live workspace. */
export function useCommentCommands({ operationCoordinator, boardKey, actorId, authorName, scopeKey, canWrite, liveStateRef, selectAttachedThread, clearAttachedThreadSelection, attachedThreadSelection }: any) {
  const [pendingCommand, setPendingCommand] = useState<any>(null);
  const [attachedOpenRequest, setAttachedOpenRequest] = useState(null);
  useSyncExternalStore(
    operationCoordinator.subscribe,
    operationCoordinator.getSnapshot,
    operationCoordinator.getSnapshot
  );
  const hasPending = pendingCommand?.scopeKey === scopeKey || operationCoordinator.hasPending;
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
  const isItemReactionCurrent = useCallback(() => {
    const state = liveStateRef?.current;
    return Boolean(state
      && state.actorId === actorId
      && state.boardKey === boardKey
      && state.loadedBoardKey === boardKey
      && state.boardLoaded
      && !state.isReadOnly
      && state.canWriteBoardItems === true);
  }, [actorId, boardKey, liveStateRef]);
  const requestAttachedThread = useCallback((target: any) => {
    if (!canWrite || !isCurrent() || !target?.threadId || !target?.rootItemId || !target?.hostItemId) return false;
    selectAttachedThread?.(target);
    setAttachedOpenRequest({ ...target, scopeKey, scopeToken, token: createId(), reply: true });
    return true;
  }, [canWrite, isCurrent, scopeKey, scopeToken, selectAttachedThread]);
  const openAttachedThread = useCallback((target: any) => {
    const state = liveStateRef?.current;
    if (!state || state.actorId !== actorId || state.boardKey !== boardKey
        || state.loadedBoardKey !== boardKey || !state.boardLoaded
        || !target?.threadId || !target?.rootItemId || !target?.hostItemId
        || selectAttachedThread?.(target) !== true) return false;
    setAttachedOpenRequest({ ...target, scopeKey, scopeToken, token: createId(), reply: false });
    return true;
  }, [actorId, boardKey, liveStateRef, scopeKey, scopeToken, selectAttachedThread]);
  const consumeAttachedThreadRequest = useCallback((token: any) => {
    setAttachedOpenRequest((current: any) => current?.token === token ? null : current);
  }, []);

  const send = useCallback(async (command: any) => {
    if (!canWrite || !isCurrent()) throw new Error('Comments are not available on this board.');
    const token: Record<string, any> = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runCommentCommand(boardKey, command, { isCurrent });
    } finally {
      setPendingCommand((current: any) => current?.token === token ? null : current);
    }
  }, [boardKey, canWrite, isCurrent, operationCoordinator, scopeKey]);

  const deleteAttachedThread = useCallback(async (target: any) => {
    if (!canWrite || !isCurrent() || !target?.threadId || !target?.rootItemId || !target?.hostItemId) return false;
    return send({
      type: 'comment.thread.delete',
      itemId: target.rootItemId,
      ...(target.cardId ? { cardId: target.cardId } : {}),
      threadId: target.threadId
    });
  }, [canWrite, isCurrent, send]);

  const detachAttachedThread = useCallback(async (target: any, destination: any) => {
    if (!canWrite || !isCurrent() || !target?.threadId || !target?.rootItemId
        || (destination?.section === 'unsorted'
          ? (destination.beforeItemId !== null && destination.beforeItemId !== undefined && typeof destination.beforeItemId !== 'string')
          : !Number.isFinite(destination?.x) || !Number.isFinite(destination?.y))) return false;
    return send({
      type: 'comment.thread.detach',
      itemId: target.rootItemId,
      ...(target.cardId ? { cardId: target.cardId } : {}),
      threadId: target.threadId,
      ...(destination.section === 'unsorted'
        ? { section: 'unsorted', beforeItemId: destination.beforeItemId ?? null }
        : { x: destination.x, y: destination.y })
    });
  }, [canWrite, isCurrent, send]);

  const deleteTodoTasks = useCallback(async (command: any) => {
    if (!canWrite || !isItemReactionCurrent()) throw new Error('Task editing is not available on this board.');
    return operationCoordinator.runTodoTaskDeleteCommand(boardKey, { ...command, actorId }, { isCurrent: isItemReactionCurrent });
  }, [actorId, boardKey, canWrite, isItemReactionCurrent, operationCoordinator]);

  const sendItemReaction = useCallback(async ({ itemId, cardId, emoji }: any) => {
    if (!canWrite || !isItemReactionCurrent()) throw new Error('Reactions are not available on this board.');
    const token: Record<string, any> = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runItemReactionCommand(boardKey, {
        type: 'item.react', itemId, ...(cardId ? { cardId } : {}), emoji
      }, { isCurrent: isItemReactionCurrent });
    } finally {
      setPendingCommand((current: any) => current?.token === token ? null : current);
    }
  }, [boardKey, canWrite, isItemReactionCurrent, operationCoordinator, scopeKey]);

  const sendTablePaste = useCallback(async ({ itemId, cardId, destination, clipboard }: any) => {
    if (!canWrite || !isItemReactionCurrent()) throw new Error('Table editing is not available on this board.');
    const token: Record<string, any> = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runTablePasteCommand(boardKey, {
        type: 'table.paste', itemId, ...(cardId ? { cardId } : {}), destination, clipboard
      }, { isCurrent: isItemReactionCurrent });
    } finally {
      setPendingCommand((current: any) => current?.token === token ? null : current);
    }
  }, [boardKey, canWrite, isItemReactionCurrent, operationCoordinator, scopeKey]);

  const sendTaskAssignment = useCallback(async ({ itemId, cardId, taskId, assigneeIds, showAssignments, expectedAssigneeIds }: any) => {
    if (!canWrite || !isItemReactionCurrent()) throw new Error('Task assignments are not available on this board.');
    const assignmentIsCurrent = () => {
      if (!isItemReactionCurrent()) return false;
      const board = operationCoordinator.getBoard(boardKey);
      const root = board?.items?.find((item: any) => item.id === itemId);
      const todo = cardId
        ? root?.type === 'column' ? root.data?.cards?.find((card: any) => card.id === cardId) : null
        : root;
      const task = todo?.type === 'todo' ? todo.data?.tasks?.find((entry: any) => entry.id === taskId) : null;
      if (!task || !Array.isArray(expectedAssigneeIds)) return Boolean(task);
      const current = task.assigneeIds || [];
      return current.length === expectedAssigneeIds.length && expectedAssigneeIds.every((id: string) => current.includes(id));
    };
    if (!assignmentIsCurrent()) throw new Error('The task assignment changed. Reopen the picker and try again.');
    const token: Record<string, any> = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runTaskAssignmentCommand(boardKey, {
        type: 'task.assign', itemId, ...(cardId ? { cardId } : {}), taskId, assigneeIds,
        ...(showAssignments !== undefined ? { showAssignments } : {})
      }, { isCurrent: assignmentIsCurrent });
    } finally {
      setPendingCommand((current: any) => current?.token === token ? null : current);
    }
  }, [boardKey, canWrite, isItemReactionCurrent, operationCoordinator, scopeKey]);

  const sendTaskCut = useCallback(async ({ itemId, cardId, taskId, expectedTask, mutationId, isCurrent: isTaskCurrent }: any) => {
    const current = () => isItemReactionCurrent() && (typeof isTaskCurrent !== 'function' || isTaskCurrent());
    if (!canWrite || !current()) throw new Error('Task editing is not available on this board.');
    const token: Record<string, any> = {};
    setPendingCommand({ scopeKey, token });
    try {
      return await operationCoordinator.runTaskCutCommand(boardKey, {
        type: 'task.cut', itemId, ...(cardId ? { cardId } : {}), taskId, expectedTask
      }, { isCurrent: current, ...(mutationId ? { mutationId } : {}) });
    } finally {
      setPendingCommand((existing: any) => existing?.token === token ? null : existing);
    }
  }, [boardKey, canWrite, isItemReactionCurrent, operationCoordinator, scopeKey]);

  return useMemo(() => ({
    actorId,
    authorName,
    scopeKey,
    scopeToken,
    isCurrent,
    attachedOpenRequest,
    attachedThreadSelection,
    requestAttachedThread,
    openAttachedThread,
    selectAttachedThread,
    clearAttachedThreadSelection,
    deleteAttachedThread,
    deleteTodoTasks,
    consumeAttachedThreadRequest,
    canWrite: Boolean(canWrite),
    canWriteItems: Boolean(canWrite),
    hasPending,
    send,
    detachAttachedThread,
    sendItemReaction,
    sendTablePaste,
    sendTaskAssignment,
    sendTaskCut,
    createTaskCutMutationId: () => operationCoordinator.createTaskCutMutationId(boardKey)
  }), [actorId, attachedOpenRequest, attachedThreadSelection, authorName, boardKey, canWrite, clearAttachedThreadSelection, consumeAttachedThreadRequest, deleteAttachedThread, detachAttachedThread, deleteTodoTasks, hasPending, isCurrent, openAttachedThread, operationCoordinator, requestAttachedThread, scopeKey, scopeToken, selectAttachedThread, send, sendItemReaction, sendTablePaste, sendTaskAssignment, sendTaskCut]);
}
