import { sameItems, clone, pruneSyncedNoteCopies } from './coordinatorBoardCache';
import { restoreCancelledInteraction } from '../../canvas/interactions/boardState';
import { pruneBoardCloneSources } from '../cloneIntents';
import { pruneCommentCloneSources } from '../../../../cards/comment/commentCloneIntents';
import { pruneMentionCloneSources } from '../mentionCloneIntents';
import { pruneLabelCloneSources } from '../../labels/labelCloneIntents';
import { pruneTaskAssignmentCloneSources } from '../taskAssignmentCloneIntents';
import { pruneTodoSharedCloneSources } from '../todoSharedCloneIntents';
import type { CoordinatorRuntime } from './coordinatorTypes';

export function createCoordinatorCache(
  runtime: CoordinatorRuntime
) {
  const { actor, boards, dirtyBoardIds, state } = runtime;

  const boardKey = (id: any) => {
    if (!actor || String(id).startsWith('shared:')) return id;
    if (id === 'home') return actor;
    return id;
  };

  const refreshDirty = (id: any, board = boards.get(id)) => {
    if (board && !sameItems(board.baseline, board.desired)) dirtyBoardIds.add(id);
    else {
      dirtyBoardIds.delete(id);
      if (board) delete board.archiveImportPending;
    }
  };
  const applyInteractionRollback = (id: any, board: any, interaction: any) => {
    if (!board || !interaction) return false;
    const next = restoreCancelledInteraction(clone(board.desired), interaction);
    if (!Array.isArray(next) || sameItems(board.desired, next)) return false;
    board.desired = clone(next);
    board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
    board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
    board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
    board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
    board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
    board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
    board.syncedNoteCopies = pruneSyncedNoteCopies(board.syncedNoteCopies, board.desired, board.baseline);
    refreshDirty(id, board);
    return true;
  };
  for (const [id, board] of boards) refreshDirty(id, board);
  const dirty = () => dirtyBoardIds.size > 0;
  const hasUnresolvedRecovery = () => dirty() || Boolean(state.flight);
  const pruneItemCloneSources = (board: any) => {
    board.cloneSources = pruneBoardCloneSources(board.cloneSources, board.desired, board.baseline);
    board.commentCloneSources = pruneCommentCloneSources(board.commentCloneSources, board.desired, board.baseline);
    board.mentionCloneSources = pruneMentionCloneSources(board.mentionCloneSources, board.desired, board.baseline);
    board.labelCloneSources = pruneLabelCloneSources(board.labelCloneSources, board.desired, board.baseline);
    board.taskAssignmentCloneSources = pruneTaskAssignmentCloneSources(board.taskAssignmentCloneSources, board.desired, board.baseline);
    board.todoSharedCloneSources = pruneTodoSharedCloneSources(board.todoSharedCloneSources, board.desired, board.baseline);
  };
  const clearRemotePayload = (board: any) => {
    delete board.remotePayload;
    delete board.remoteAccessGeneration;
  };

  return {
    hasUnresolvedRecovery,
    dirty,
    boardKey,
    applyInteractionRollback,
    clearRemotePayload,
    pruneItemCloneSources,
    refreshDirty
  };
}

export type CoordinatorCache = ReturnType<typeof createCoordinatorCache>;
