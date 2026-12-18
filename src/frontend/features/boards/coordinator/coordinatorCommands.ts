import {
  firstById, equal, SAFE_ENTITY_ID, clone, sameItems, findNotePlacement, currentViewCheck,
  singleBoardBody, notePlacementRef, expectedGroupRevisionField
} from './coordinatorBoardCache';
import { MAX_OPERATIONS, MAX_BOARD_ITEMS } from '../../../../shared/domain/limits';
import { hasValidItemSection } from '../../../../shared/domain/itemSections';
import { isValidCloneEntityId } from '../cloneIntents';
import { prepareServerItemCommand } from '../serverItemCommands';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../../shared/domain/operationTypes';
import { normalizeTodoDepths } from '../../../../shared/domain/todoContent';
import { isLabelableItemType } from '../../../../shared/domain/itemLabels';
import { isCommentOperationType } from '../../../../shared/domain/commentOperations';
import { validateItemReactionOperation, isItemReactionOperationType } from '../../../../shared/domain/itemReactions';
import { isTablePasteOperationType } from '../../../../shared/domain/tablePaste';
import { isTaskAssignmentOperationType, isTaskCutOperationType } from '../../../../shared/domain/taskAssignments';
import { COLUMN_CONVERSION_OPERATION } from '../../../../shared/domain/columnConversion';
import { api } from '../../../lib/api';
import { boardPath } from '../../../../shared/api/routes';
import { validateTrashRestoreOperation } from '../../../../shared/domain/trashRestore';
import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorScheduler } from './coordinatorScheduler';
import type { CoordinatorAccess } from './coordinatorAccess';
import type { CoordinatorRemote } from './coordinatorRemote';

const todoDeleteRequestIsValid = ({ itemId, columnId, taskIds, expectedTasks }: any) => typeof itemId === 'string'
  && Array.isArray(taskIds) && taskIds.length > 0
  && taskIds.every(taskId => typeof taskId === 'string') && new Set<any>(taskIds).size === taskIds.length
  && Array.isArray(expectedTasks) && expectedTasks.length === taskIds.length
  && (columnId === undefined || typeof columnId === 'string');
const findTodoDeleteTarget = (items: any, itemId: any, columnId: any) => {
  const hostId = columnId || itemId;
  const host = items.find((item: any) => item.id === hostId);
  if (!columnId) return { hostId, host, target: host };
  return { hostId, host, target: host?.type === 'column' ? host.data?.cards?.find((card: any) => card.id === itemId) : null };
};
const assertTodoTasksUnchanged = (taskIds: any[], currentTasks: any[], expectedTasks: any[]) => {
  const currentTasksById = firstById(currentTasks);
  const expectedTasksById = firstById(expectedTasks);
  if (taskIds.some(taskId => {
    const currentTask = currentTasksById.get(taskId);
    const expectedTask = expectedTasksById.get(taskId);
    return !currentTask || !expectedTask || !equal(currentTask, expectedTask);
  })) throw new Error('A task changed before deletion. Retry from the current board.');
};
const commentThreadDeletableBy = (thread: any, actorId: any) => {
  const messages = Array.isArray(thread?.data?.messages) ? thread.data.messages : [];
  if (messages.length === 0) return thread.data?.creatorId === actorId;
  return messages.every((message: any) => message?.authorId === actorId);
};
const assertTaskCommentsDeletable = (commentsToDelete: any[], actorId: any) => {
  for (const thread of commentsToDelete) {
    if (!commentThreadDeletableBy(thread, actorId)) {
      throw new Error('This task has a comment thread that contains another person’s messages or belongs to another person. Keep the task or ask its author to remove the thread.');
    }
  }
  if (commentsToDelete.length + 1 > MAX_OPERATIONS) {
    throw new Error('This deletion includes too many comment threads. Delete fewer tasks at one time.');
  }
};
const labelTargetRefIsValid = (target: any) => typeof target.itemId === 'string' && SAFE_ENTITY_ID.test(target.itemId)
  && (target.containerId === undefined || (typeof target.containerId === 'string' && SAFE_ENTITY_ID.test(target.containerId)));
const findLabelTargetItem = (items: any, target: any) => (target.containerId
  ? items.find((row: any) => row.type === 'column' && row.id === target.containerId)?.data?.cards?.find((card: any) => card.id === target.itemId)
  : items.find((row: any) => row.id === target.itemId));
const newLabelDetailsAreValid = (label: any, cleanName: string, targets: any) => Boolean(cleanName) && cleanName.length <= 30
  && /^#[0-9a-fA-F]{6}$/.test(label?.color || '')
  && Array.isArray(targets) && targets.length > 0 && targets.length <= MAX_BOARD_ITEMS;

const quickNoteTransferIsValid = (sourceNoteId: any, sourceRevision: any, { x, y, section }: any) => typeof sourceNoteId === 'string'
  && SAFE_ENTITY_ID.test(sourceNoteId)
  && Number.isSafeInteger(sourceRevision) && sourceRevision >= 1
  && Number.isFinite(x) && Number.isFinite(y)
  && hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x, y, section, data: {} });

const validNotePlacement = (placement: any) => Boolean(placement) && isValidCloneEntityId(placement.itemId)
  && (placement.containerId == null || isValidCloneEntityId(placement.containerId));
const syncPlacementsMatch = (sourcePlacement: any, targetPlacement: any, source: any, target: any, options: any) => sourcePlacement.containerId === (source.containerId || null)
  && targetPlacement.containerId === (target.containerId || null)
  && sourcePlacement.item.data?.syncedNote?.groupId === options.expectedSourceData?.syncedNote?.groupId
  && equal(sourcePlacement.item.data, options.expectedSourceData)
  && equal(targetPlacement.item.data, options.expectedTargetData)
  && !targetPlacement.item.data?.syncedNote;

export function createCoordinatorCommands(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  scheduler: CoordinatorScheduler,
  access: CoordinatorAccess,
  remote: CoordinatorRemote,
  getStore: () => CoordinatorStore
) {
  const {
    actor, state, recoveryInvalid, storageReadable, interactionTokens, boards,
    pendingTaskCutSettlements, past, dirtyBoardIds
  } = runtime;
  const { boardKey, dirty } = cache;
  const { update, settleTaskCut, emit, recoveryWriter } = persistence;
  const { schedule } = scheduler;
  const { boardAllowed, accessGenerationSnapshot } = access;
  const { drainRemote } = remote;

  const isOwnedTemplateBoard = (board: any, rootBoard: any) => (
    board.accessRole === 'owner' && board.payload?.ownerUserId === rootBoard.payload?.ownerUserId
    && board.payload?.kind === 'board' && (board.payload?.containerMode || 'board') === 'board'
  );

  async function runItemCommand(id: string, command: Record<string, any>, { isCurrent, mutationId: requestedMutationId }: any = {}) {
    const currentView = () => {
      try { return typeof isCurrent === 'function' && isCurrent() === true; }
      catch { return false; }
    };
    const verifyCommandAvailable = () => {
      if (!currentView()) throw new Error('The board changed before the change could be saved.');
      if (!actor || !state.active || recoveryInvalid || !storageReadable || state.recovering || state.protocolBlocked
          || interactionTokens.size > 0 || state.historyBusy) {
        throw new Error('This change is unavailable while the board is busy.');
      }
      if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before changing this item.');
    };
    verifyCommandAvailable();
    const prepared = prepareServerItemCommand(command);
    const commandSnapshot = prepared.snapshot;

    const key = boardKey(id);
    const initialActor = actor;
    const initialBoard = boards.get(key);
    const captureInitialBoard = () => {
      const initialStableId = initialBoard?.stableId;
      const initialRequestId = initialBoard?.requestId;
      const initialBoardRevision = initialBoard?.revision;
      const initialBoardDesired = initialBoard ? clone(initialBoard.desired) : null;
      const initialBoardBaseline = initialBoard ? clone(initialBoard.baseline) : null;
      const initialShared = initialBoard?.shared;
      const initialAccessGeneration = initialBoard?.accessGeneration || 0;
      if (!initialBoard || !boardAllowed(initialBoard)) throw new Error('This board cannot accept changes.');
      if (!initialBoard.epoch) throw new Error('The board is out of date. Reload the board before saving.');
      return { initialStableId, initialRequestId, initialBoardRevision, initialBoardDesired,
        initialBoardBaseline, initialShared, initialAccessGeneration };
    };
    const { initialStableId, initialRequestId, initialBoardRevision, initialBoardDesired,
      initialBoardBaseline, initialShared, initialAccessGeneration } = captureInitialBoard();
    const isBoardTemplateCommand = commandSnapshot.type === 'board.template';
    const isBoardApplyTemplateCommand = commandSnapshot.type === 'board.applyTemplate';
    const captureTemplateBoard = (templateKey: any) => {
      const board = templateKey ? boards.get(templateKey) : null;
      return { board, revision: board?.revision, accessGeneration: board?.accessGeneration || 0 };
    };
    const templateTargetKey = isBoardTemplateCommand ? boardKey(commandSnapshot.boardId) : null;
    const { board: initialTemplateTarget, revision: initialTemplateTargetRevision,
      accessGeneration: initialTemplateTargetAccessGeneration } = captureTemplateBoard(templateTargetKey);
    const verifyInitialTemplateTarget = () => {
      if (isBoardTemplateCommand && (!initialTemplateTarget || initialBoard.shared
          || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
          || !boardAllowed(initialTemplateTarget) || initialTemplateTarget.shared
          || !isOwnedTemplateBoard(initialTemplateTarget, initialBoard))) {
        throw new Error('Only an active board owned by this account can become a template.');
      }
    };
    verifyInitialTemplateTarget();
    const applyTemplateSourceKey = isBoardApplyTemplateCommand ? boardKey(commandSnapshot.templateBoardId) : null;
    const { board: initialApplyTemplateSource, revision: initialApplyTemplateSourceRevision,
      accessGeneration: initialApplyTemplateSourceAccessGeneration } = captureTemplateBoard(applyTemplateSourceKey);
    const verifyInitialApplyTemplateSource = () => {
      if (isBoardApplyTemplateCommand && (!initialApplyTemplateSource || initialBoard.shared
          || initialBoard.accessRole !== 'owner' || typeof initialBoard.payload?.ownerUserId !== 'string'
          || !boardAllowed(initialApplyTemplateSource) || initialApplyTemplateSource.shared
          || !isOwnedTemplateBoard(initialApplyTemplateSource, initialBoard)
          || initialApplyTemplateSource.payload?.isTemplate !== true
          || commandSnapshot.sourceRevisions[initialApplyTemplateSource.stableId] !== initialApplyTemplateSource.revision)) {
        throw new Error('The custom template is not available to this account. Reload the template list and retry.');
      }
    };
    verifyInitialApplyTemplateSource();

    const matchesApplyBoardRefresh = (rootBoard: any) => (
      isBoardApplyTemplateCommand && rootBoard && initialBoard
        && rootBoard.stableId === initialStableId && rootBoard.requestId === initialRequestId
        && rootBoard.shared === initialShared && rootBoard.revision === initialBoardRevision
        && sameItems(rootBoard.desired, initialBoardDesired) && sameItems(rootBoard.baseline, initialBoardBaseline)
        && (rootBoard.accessGeneration || 0) === initialAccessGeneration
        && !(rootBoard.remotePayload && rootBoard.remotePayload.revision > rootBoard.revision)
    );

    const itemCommandViewError = (rootBoard: any, equivalentApplyBoardRefresh: boolean, viewIsCurrent: boolean) => {
      return isBoardApplyTemplateCommand && !viewIsCurrent
        ? 'The board view changed while preparing the template. Retry from the current board.'
        : isBoardApplyTemplateCommand && rootBoard !== initialBoard && !equivalentApplyBoardRefresh
          ? 'The destination board changed while preparing the template. Reload it and retry.'
          : 'The board changed while saving. Retry the change from the current board.';
    };
    const verifyItemCommandAfterFlush = (rootBoard: any, equivalentApplyBoardRefresh: boolean) => {
      const viewIsCurrent = currentView();
      if (!state.active || actor !== initialActor || !viewIsCurrent || recoveryInvalid || !storageReadable
          || state.recovering || state.protocolBlocked || interactionTokens.size > 0
          || (rootBoard !== initialBoard && !equivalentApplyBoardRefresh)
          || !rootBoard || rootBoard.stableId !== initialStableId || rootBoard.requestId !== initialRequestId
          || rootBoard.shared !== initialShared || (rootBoard.accessGeneration || 0) !== initialAccessGeneration) {
        throw new Error(itemCommandViewError(rootBoard, equivalentApplyBoardRefresh, viewIsCurrent));
      }
    };
    const verifyItemCommandCanSend = (rootBoard: any) => {
      if (state.flight || dirty() || state.status !== 'saved') {
        throw new Error(state.error || 'Finish saving board changes before sending this change. The request has not been sent.');
      }
      if (interactionTokens.size > 0 || !boardAllowed(rootBoard) || !rootBoard.epoch) {
        throw new Error('Board access changed before the change could be sent.');
      }
    };

    if (commandSnapshot.type === 'task.cut' && requestedMutationId) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      pendingTaskCutSettlements.set(requestedMutationId, { promise, resolve });
    }

    state.historyBusy = true;
    state.preparingConversion = prepared.locksBoard;
    update();
    try {
      await getStore().flush();
      const rootBoard = boards.get(key);
      const equivalentApplyBoardRefresh = matchesApplyBoardRefresh(rootBoard);
      verifyItemCommandAfterFlush(rootBoard, equivalentApplyBoardRefresh);
      verifyItemCommandCanSend(rootBoard);
      const templateTarget = isBoardTemplateCommand ? boards.get(templateTargetKey) : null;
      const verifyTemplateTarget = () => {
        if (isBoardTemplateCommand && (templateTarget !== initialTemplateTarget
            || !templateTarget || !boardAllowed(templateTarget) || templateTarget.shared
            || templateTarget.revision !== initialTemplateTargetRevision
            || (templateTarget.accessGeneration || 0) !== initialTemplateTargetAccessGeneration
            || (templateTarget.remotePayload && templateTarget.remotePayload.revision > templateTarget.revision)
            || !isOwnedTemplateBoard(templateTarget, rootBoard)
            || templateTarget.payload?.trashed || templateTarget.payload?.readOnly)) {
          throw new Error('The target board changed or is no longer available. Reload and retry.');
        }
      };
      verifyTemplateTarget();
      const applyTemplateSource = isBoardApplyTemplateCommand ? boards.get(applyTemplateSourceKey) : null;
      const verifyApplyTemplateSource = () => {
        if (isBoardApplyTemplateCommand && (applyTemplateSource !== initialApplyTemplateSource
            || !applyTemplateSource || !boardAllowed(applyTemplateSource) || applyTemplateSource.shared
            || applyTemplateSource.revision !== initialApplyTemplateSourceRevision
            || (applyTemplateSource.accessGeneration || 0) !== initialApplyTemplateSourceAccessGeneration
            || (applyTemplateSource.remotePayload && applyTemplateSource.remotePayload.revision > applyTemplateSource.revision)
            || !isOwnedTemplateBoard(applyTemplateSource, rootBoard)
            || applyTemplateSource.payload?.isTemplate !== true
            || commandSnapshot.sourceRevisions[applyTemplateSource.stableId] !== applyTemplateSource.revision)) {
          throw new Error('The custom template changed or is no longer available. Reload and retry.');
        }
      };
      verifyApplyTemplateSource();
      const verifyTemplateDestination = () => {
        if (isBoardApplyTemplateCommand && (rootBoard.shared || rootBoard.accessRole !== 'owner'
            || rootBoard.payload?.ownerUserId !== applyTemplateSource.payload?.ownerUserId
            || rootBoard.payload?.kind !== 'board' || (rootBoard.payload?.containerMode || 'board') !== 'board'
            || rootBoard.payload?.isTemplate === true || rootBoard.payload?.trashed || rootBoard.payload?.readOnly
            || rootBoard.desired.length > 0 || rootBoard.baseline.length > 0)) {
          throw new Error('Apply a custom template only to an active, empty board owned by this account.');
        }
      };
      verifyTemplateDestination();

      const prepareItemOperation = () => {
        const parent = prepared.target(rootBoard.desired, rootBoard.revision);
        const expectedItemRevision = parent?.revision;
        if (!isBoardTemplateCommand && (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0)) {
          throw new Error('The item is out of date. Reload the board and retry.');
        }

        const isNoteConversion = commandSnapshot.type === NOTE_CONVERT_TYPE_OPERATION;
        const targetPlacement: any = isNoteConversion ? findNotePlacement(rootBoard.desired, commandSnapshot.itemId) : null;
        if (isNoteConversion && (!targetPlacement || targetPlacement.containerId !== (commandSnapshot.containerId || null))) {
          throw new Error('The note changed before conversion. Reload the board and retry.');
        }
        const operation = isBoardApplyTemplateCommand ? commandSnapshot : isBoardTemplateCommand ? {
          type: 'board.template', boardId: templateTarget.stableId,
          expectedBoardRevision: templateTarget.revision, isTemplate: commandSnapshot.isTemplate
        } : commandSnapshot.type === 'board.background' ? {
          ...commandSnapshot, boardId: rootBoard.stableId, expectedBoardRevision: rootBoard.revision
        } : isNoteConversion ? {
          type: NOTE_CONVERT_TYPE_OPERATION, boardId: rootBoard.stableId, id: commandSnapshot.itemId,
          ...(targetPlacement.containerId ? { containerId: targetPlacement.containerId } : {}),
          expectedItemRevision,
          ...(targetPlacement.item.data?.syncedNote ? { expectedGroupRevision: targetPlacement.item.data.syncedNote.revision } : {}),
          targetType: commandSnapshot.targetType
        } : {
          ...commandSnapshot,
          boardId: rootBoard.stableId,
          expectedItemRevision
        };
        const operationError = prepared.validate(operation);
        if (operationError) throw new Error(operationError);
        return operation;
      };
      const reserveMutationId = () => {
        const mutationId = requestedMutationId || `${rootBoard.epoch}:${crypto.randomUUID()}`;
        if (typeof mutationId !== 'string' || mutationId.length > 200
            || !mutationId.startsWith(`${rootBoard.epoch}:`) || mutationId.length <= String(rootBoard.epoch).length + 1) {
          throw new Error('This cut expired. Retry the cut from the current board.');
        }
        return mutationId;
      };
      const prepareItemFlight = (operation: any, mutationId: string) => {
        return {
          root: key,
          kind: 'edit',
          captured: { [key]: clone(rootBoard.desired), ...(templateTarget && templateTargetKey !== key
            ? { [templateTargetKey]: clone(templateTarget.desired) } : {}), ...(applyTemplateSource && applyTemplateSourceKey !== key
            ? { [applyTemplateSourceKey]: clone(applyTemplateSource.desired) } : {}) },
          accessGenerations: accessGenerationSnapshot([key, ...(templateTarget ? [templateTargetKey] : []),
            ...(applyTemplateSource ? [applyTemplateSourceKey] : [])]),
          body: {
            mutationId,
            baseRevision: rootBoard.revision,
            boardRevisions: { [rootBoard.stableId]: rootBoard.revision,
              ...(templateTarget ? { [templateTarget.stableId]: templateTarget.revision } : {}),
              ...(applyTemplateSource ? { [applyTemplateSource.stableId]: applyTemplateSource.revision } : {}) },
            operations: [operation]
          }
        };
      };
      const operation = prepareItemOperation();
      const mutationId = reserveMutationId();
      state.flight = prepareItemFlight(operation, mutationId);
      state.status = 'saving';
      state.error = '';
      update();
      await getStore().flush();
      if (past.some((entry: any) => entry.mutationId === mutationId)) {
        settleTaskCut(mutationId, true);
        return true;
      }
      throw new Error(state.error || 'Waiting to save. We’ll try again automatically.');
    } finally {
      state.historyBusy = false;
      state.preparingConversion = false;
      if (state.flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  const commandEditingBlocked = (checkStorageWarning = false) => !actor || !state.active || recoveryInvalid || !storageReadable
    || (checkStorageWarning && !recoveryWriter.latestIsDurable) || state.recovering || state.protocolBlocked
    || interactionTokens.size > 0 || state.historyBusy;
  const snapshotCommandBoard = (key: any) => {
    const board = boards.get(key);
    return {
      actor, board, stableId: board?.stableId, requestId: board?.requestId,
      shared: board?.shared, accessGeneration: board?.accessGeneration || 0
    };
  };
  const commandBoardChanged = (snapshot: any, board: any) => board !== snapshot.board || !board
    || board.stableId !== snapshot.stableId || board.requestId !== snapshot.requestId
    || board.shared !== snapshot.shared || (board.accessGeneration || 0) !== snapshot.accessGeneration;
  const commandSessionChanged = (snapshot: any, currentView: any, checkStorageWarning = false) => !state.active
    || actor !== snapshot.actor || !currentView() || recoveryInvalid || !storageReadable
    || (checkStorageWarning && !recoveryWriter.latestIsDurable) || state.recovering || state.protocolBlocked || interactionTokens.size > 0;
  const assertCommandSettled = (message: string) => {
    if (state.flight || dirty() || state.status !== 'saved') throw new Error(state.error || message);
  };
  async function submitCommandFlight(nextFlight: any, pendingMessage: string) {
    const mutationId = nextFlight.body.mutationId;
    state.flight = nextFlight;
    state.status = 'saving';
    state.error = '';
    update();
    await getStore().flush();
    if (past.some((entry: any) => entry.mutationId === mutationId)) return true;
    throw new Error(state.error || pendingMessage);
  }
  async function runExclusiveCommand(task: () => Promise<any>) {
    state.historyBusy = true;
    update();
    try {
      await getStore().flush();
      return await task();
    } finally {
      state.historyBusy = false;
      if (state.flight || dirty()) schedule();
      else drainRemote();
      emit();
    }
  }

  const buildTodoTaskDeleteOperations = (rootBoard: any, { hostId, itemId, columnId, expectedItemRevision, commentsToDelete, nextData }: any) => {
    const cardField = columnId ? { cardId: itemId } : {};
    const operations = commentsToDelete.map((thread: any) => ({
      type: 'comment.thread.delete',
      boardId: rootBoard.stableId,
      itemId: hostId,
      ...cardField,
      threadId: thread.id,
      expectedItemRevision
    }));
    operations.push({
      type: columnId ? 'nested-card.patch' : 'item.patch',
      boardId: rootBoard.stableId,
      itemId: hostId,
      ...cardField,
      expectedItemRevision,
      changes: { data: nextData }
    });
    return operations;
  };
  const prepareTodoTaskDelete = (rootBoard: any, { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle }: any) => {
    const { hostId, host, target } = findTodoDeleteTarget(rootBoard.desired, itemId, columnId);
    if (target?.type !== 'todo') throw new Error('The to-do list is no longer on this board.');
    const expectedItemRevision = host.revision;
    if (!Number.isSafeInteger(expectedItemRevision) || expectedItemRevision < 0) {
      throw new Error('The to-do list is out of date. Reload the board and retry.');
    }
    const taskIdSet = new Set<any>(taskIds);
    const currentTasks = Array.isArray(target.data?.tasks) ? target.data.tasks : [];
    assertTodoTasksUnchanged(taskIds, currentTasks, expectedTasks);
    const hasComments = Array.isArray(target.data?.attachedComments);
    const currentComments = hasComments ? target.data.attachedComments : [];
    const commentsToDelete = currentComments.filter((thread: any) => taskIdSet.has(thread?.taskId));
    assertTaskCommentsDeletable(commentsToDelete, actorId);

    let nextTasks = normalizeTodoDepths(currentTasks.filter((task: any) => !taskIdSet.has(task.id)));
    if (!nextTasks.length && fallbackTask) nextTasks = [fallbackTask];
    const nextComments = currentComments.filter((thread: any) => !taskIdSet.has(thread?.taskId));
    const nextData = {
      ...target.data,
      tasks: nextTasks,
      ...(hasComments ? { attachedComments: nextComments } : {}),
      ...(showTitle ? { showTitle: true } : {}),
      modifiedAt: Date.now()
    };
    return buildTodoTaskDeleteOperations(rootBoard, { hostId, itemId, columnId, expectedItemRevision, commentsToDelete, nextData });
  };
  const assertTodoTaskDeleteAllowed = (currentView: any, request: any) => {
    if (!currentView()) throw new Error('The board changed before the task could be deleted.');
    if (typeof request.actorId !== 'string' || !request.actorId) throw new Error('The current account is unavailable. Reload the board and retry.');
    if (commandEditingBlocked()) {
      throw new Error('Task deletion is unavailable while the board is busy.');
    }
    if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before deleting this task.');
    if (!todoDeleteRequestIsValid(request)) throw new Error('The task deletion request is invalid.');
  };
  const assertCommandBoardEditable = (board: any, deniedMessage: string, epochMessage: string) => {
    if (!board || !boardAllowed(board)) throw new Error(deniedMessage);
    if (!board.epoch) throw new Error(epochMessage);
  };

  async function runTodoTaskDeleteCommand(id: string, { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle = false, isCurrent }: any = {}) {
    const currentView = currentViewCheck(isCurrent);
    const request = { actorId, itemId, columnId, taskIds, expectedTasks, fallbackTask, showTitle };
    assertTodoTaskDeleteAllowed(currentView, request);

    const key = boardKey(id);
    const snapshot = snapshotCommandBoard(key);
    assertCommandBoardEditable(snapshot.board, 'This board cannot accept changes.', 'The board is out of date. Reload the board before saving.');

    return runExclusiveCommand(async () => {
      const rootBoard = boards.get(key);
      if (commandSessionChanged(snapshot, currentView) || commandBoardChanged(snapshot, rootBoard)) {
        throw new Error('The board changed while saving. Retry the task deletion from the current board.');
      }
      assertCommandSettled('Finish saving board changes before deleting this task. The request was not sent.');
      if (!boardAllowed(rootBoard) || !rootBoard.epoch) throw new Error('Board access changed before the task deletion could be sent.');

      const operations = prepareTodoTaskDelete(rootBoard, request);
      return submitCommandFlight({
        root: key,
        kind: 'edit',
        durableRequest: 'todo-task-delete',
        captured: { [key]: clone(rootBoard.desired) },
        accessGenerations: accessGenerationSnapshot([key]),
        body: singleBoardBody(rootBoard, `${rootBoard.epoch}:${crypto.randomUUID()}`, operations)
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }

  async function createAndAssignLinkLabel(rootId: string, label: {name:string,color:string}, targets: Array<{itemId:string,containerId?:string}>, { isCurrent }: any = {}) {
    const currentView = currentViewCheck(isCurrent);
    const cleanName = typeof label?.name === 'string' ? label.name.trim() : '';
    if (!currentView() || !newLabelDetailsAreValid(label, cleanName, targets)) {
      throw new Error('The new label details are invalid or no longer current.');
    }
    if (commandEditingBlocked(true)) {
      throw new Error('Label creation is unavailable while the board is busy.');
    }
    if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before creating a label.');
    const key = boardKey(rootId);
    const snapshot = snapshotCommandBoard(key);
    const initialBoard = snapshot.board;
    const targetRefs = targets.map(target => ({
      itemId: target.itemId,
      ...(target.containerId ? { containerId: target.containerId } : {})
    }));
    const targetKeys = targetRefs.map(target => target.itemId);
    if (!initialBoard || !boardAllowed(initialBoard) || !initialBoard.epoch
        || !targetRefs.every(labelTargetRefIsValid)
        || new Set<any>(targetKeys).size !== targetKeys.length) {
      throw new Error('The selected items cannot accept a new label.');
    }
    const targetItemsMatch = (items: any) => targetRefs.every(target => isLabelableItemType(findLabelTargetItem(items, target)));
    if (!targetItemsMatch(initialBoard.desired)) throw new Error('The selected items changed. Try again.');

    return runExclusiveCommand(async () => {
      const board = boards.get(key);
      if (commandSessionChanged(snapshot, currentView, true) || commandBoardChanged(snapshot, board)) {
        throw new Error('The board changed while preparing the new label. Retry from the current board.');
      }
      assertCommandSettled('Finish saving board changes before creating a label.');
      if (!boardAllowed(board) || !board.epoch || !targetItemsMatch(board.desired)) {
        throw new Error('Board access or item selection changed before the label could be created.');
      }
      return submitCommandFlight({
        root: key,
        kind: 'edit',
        captured: { [key]: clone(board.desired) },
        accessGenerations: accessGenerationSnapshot([key]),
        body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, [{ type: 'labels.createAndAssign', boardId: board.stableId,
          label: { name: cleanName, color: label.color.toLowerCase() }, targets: targetRefs }])
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }


  async function transferQuickNote(targetBoardKey: string, sourceNoteId: string, sourceRevision: number, { x, y, section = 'canvas', isCurrent }: any) {
    const currentView = currentViewCheck(isCurrent);
    if (!currentView()) throw new Error('The Quick Notes view changed before transfer started.');
    if (!quickNoteTransferIsValid(sourceNoteId, sourceRevision, { x, y, section })) {
      throw new Error('The Quick Note transfer details are invalid.');
    }
    if (commandEditingBlocked()) {
      throw new Error('Quick Note transfer is unavailable while the board is busy.');
    }
    if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before transferring a Quick Note.');

    const key = boardKey(targetBoardKey);
    const snapshot = snapshotCommandBoard(key);
    assertCommandBoardEditable(snapshot.board, 'This board cannot accept a Quick Note.', 'The board is out of date. Reload the board before transferring a Quick Note.');

    return runExclusiveCommand(async () => {
      const target = boards.get(key);
      if (commandSessionChanged(snapshot, currentView) || commandBoardChanged(snapshot, target)) {
        throw new Error('The board changed while preparing the Quick Note transfer. Retry from the current board.');
      }
      assertCommandSettled('Finish saving board changes before transferring this Quick Note.');
      if (!boardAllowed(target) || !target.epoch || interactionTokens.size > 0) {
        throw new Error('Board access changed before the Quick Note could be transferred.');
      }
      return submitCommandFlight({
        root: key,
        kind: 'quick-note-transfer',
        captured: { [key]: clone(target.desired) },
        accessGenerations: { [key]: target.accessGeneration || 0 },
        quickNoteSourceId: sourceNoteId,
        body: {
          sourceRevision,
          targetBoardId: target.stableId,
          baseRevision: target.revision,
          mutationId: `${target.epoch}:${crypto.randomUUID()}`,
          x,
          y,
          section
        }
      }, 'Waiting to save. We’ll try again automatically.');
    });
  }

  const noteSyncOperation = (board: any, source: any, target: any, options: any) => {
    const sourcePlacement = findNotePlacement(board.desired, source.itemId);
    const targetPlacement = findNotePlacement(board.desired, target.itemId);
    if (!sourcePlacement || !targetPlacement || !syncPlacementsMatch(sourcePlacement, targetPlacement, source, target, options)) {
      throw new Error('A note changed while the sync prompt was open. The copy remains independent.');
    }
    if (sourcePlacement.item.type !== targetPlacement.item.type) {
      throw new Error('Synced copies must have the same note or document type.');
    }
    const groupRevision = sourcePlacement.item.data?.syncedNote?.revision;
    if (sourcePlacement.item.data?.syncedNote && (!Number.isSafeInteger(groupRevision) || groupRevision < 1)) {
      throw new Error('The source note has invalid sync data. Reload the board and retry.');
    }
    const boardId = board.requestId || board.stableId;
    return {
      type: 'note.sync',
      source: notePlacementRef(boardId, source.itemId, sourcePlacement.containerId),
      target: notePlacementRef(boardId, target.itemId, targetPlacement.containerId),
      ...expectedGroupRevisionField(groupRevision)
    };
  };

  return {
    actions: {
      createAndAssignLinkLabel,
      async runNoteSync(id: any, source: any, target: any, options: Record<string, any> = {}) {
        if (commandEditingBlocked()) {
          throw new Error('This change is unavailable while the board is busy.');
        }
        if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before syncing notes.');
        const key = boardKey(id);
        const snapshot = snapshotCommandBoard(key);
        const initialBoard = snapshot.board;
        const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
        if (!initialBoard || !boardAllowed(initialBoard) || !validNotePlacement(source) || !validNotePlacement(target)
            || source.itemId === target.itemId
            || typeof initialBoard.payload?.ownerUserId !== 'string' || !isCurrent()) {
          throw new Error('The notes are not available to sync on this board.');
        }
        if (!initialBoard.epoch) throw new Error('The board is out of date. Reload the board before syncing notes.');
        return runExclusiveCommand(async () => {
          const board = boards.get(key);
          if (!state.active || actor !== snapshot.actor || !isCurrent() || commandBoardChanged(snapshot, board)) {
            throw new Error('The board changed while preparing the synced copy. Retry from the current board.');
          }
          if (state.flight || dirty() || state.status !== 'saved' || interactionTokens.size > 0) {
            throw new Error(state.error || 'Finish saving board changes before syncing these notes.');
          }
          if (!boardAllowed(board) || board.payload?.ownerUserId !== initialBoard.payload?.ownerUserId) {
            throw new Error('The board is no longer available to sync these notes.');
          }
          const operation = noteSyncOperation(board, source, target, options);
          return submitCommandFlight({
            root: key,
            kind: 'edit',
            captured: { [key]: clone(board.desired) },
            accessGenerations: accessGenerationSnapshot([key]),
            body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, [operation])
          }, 'Waiting to save. We’ll try again automatically.');
        });
      },
      runCommentCommand(id: any, command: any, options: any) {
        if (!isCommentOperationType(command?.type)) return Promise.reject(new Error('Invalid comment command.'));
        return runItemCommand(id, command, options);
      },
      runTodoTaskDeleteCommand(id: any, command: any, options: any) {
        return runTodoTaskDeleteCommand(id, { ...command, ...options });
      },
      async runSelectionReaction(id: string, itemIds: string[], emoji: string, actorId: string, isCurrent: () => boolean, placements?: ReadonlyMap<string, string | null>) {
        if (!actorId || !itemIds.length || itemIds.length > MAX_OPERATIONS || new Set(itemIds).size !== itemIds.length
            || commandEditingBlocked(true) || !isCurrent()) {
          throw new Error('Reactions are unavailable for this selection.');
        }
        const key = boardKey(id);
        const snapshot = snapshotCommandBoard(key);
        assertCommandBoardEditable(snapshot.board, 'This board cannot accept reactions.', 'Reload the board before adding reactions.');
        return runExclusiveCommand(async () => {
          const board = boards.get(key);
          if (commandSessionChanged(snapshot, isCurrent, true) || commandBoardChanged(snapshot, board) || !boardAllowed(board)) {
            throw new Error('The board or selection changed before reactions could be saved.');
          }
          assertCommandSettled('Finish saving this board before adding reactions.');
          const topById = new Map<string, any>(board.desired.map((item: any) => [item.id, item]));
          const childrenByColumn = new Map<string, Map<string, any>>();
          const notes = itemIds.map(itemId => {
            const columnId = placements?.get(itemId);
            const column = columnId ? topById.get(columnId) : null;
            if (!columnId) return { note: topById.get(itemId), column: null };
            if (column?.type !== 'column') return { note: null, column: null };
            let children = childrenByColumn.get(columnId);
            if (!children) {
              children = new Map((column.data?.cards ?? []).map((card: any) => [card.id, card]));
              childrenByColumn.set(columnId, children);
            }
            return { note: children.get(itemId), column };
          });
          if (notes.some(({ note }) => note?.type !== 'note')) throw new Error('Some selected notes are no longer available.');
          const alreadyReacted = ({ note }: { note: any }) => note.data?.reactions?.some((reaction: any) =>
            reaction.emoji === emoji && reaction.userIds?.includes(actorId)) === true;
          const remove = notes.every(alreadyReacted);
          const operations = notes.filter(entry => remove || !alreadyReacted(entry)).map(({ note, column }) => ({
            type: 'item.react', boardId: board.stableId, itemId: column?.id ?? note.id,
            ...(column ? { cardId: note.id } : {}), expectedItemRevision: column ? column.revision : note.revision, emoji
          }));
          if (operations.some(operation => validateItemReactionOperation(operation))) {
            throw new Error('A selected note or reaction is invalid. Reload the board and try again.');
          }
          return submitCommandFlight({
            root: key, kind: 'edit', captured: { [key]: clone(board.desired) },
            accessGenerations: accessGenerationSnapshot([key]),
            body: singleBoardBody(board, `${board.epoch}:${crypto.randomUUID()}`, operations)
          }, 'Waiting to save. We’ll try again automatically.');
        });
      },
      runItemReactionCommand(id: any, command: any, options: any) {
        if (!isItemReactionOperationType(command?.type)) return Promise.reject(new Error('Invalid item reaction command.'));
        return runItemCommand(id, command, options);
      },
      runTablePasteCommand(id: any, command: any, options: any) {
        if (!isTablePasteOperationType(command?.type)) return Promise.reject(new Error('Invalid table paste command.'));
        return runItemCommand(id, command, options);
      },
      runTaskAssignmentCommand(id: any, command: any, options: any) {
        if (!isTaskAssignmentOperationType(command?.type)) return Promise.reject(new Error('Invalid task assignment command.'));
        return runItemCommand(id, command, options);
      },
      runTaskCutCommand(id: any, command: any, options: any) {
        if (!isTaskCutOperationType(command?.type)) return Promise.reject(new Error('Invalid task cut command.'));
        return runItemCommand(id, command, options);
      },
      waitForTaskCut(mutationId: any) {
        return pendingTaskCutSettlements.get(mutationId)?.promise || null;
      },
      createTaskCutMutationId(id: any) {
        const board = boards.get(boardKey(id));
        if (!actor || !state.active || !board || !boardAllowed(board) || !board.epoch) return null;
        return `${board.epoch}:${crypto.randomUUID()}`;
      },
      transferQuickNote(targetBoardKey: any, sourceNoteId: any, sourceRevision: any, options: any) {
        return transferQuickNote(targetBoardKey, sourceNoteId, sourceRevision, options);
      },
      convertColumn(id: any, itemId: any, options: any) {
        return runItemCommand(id, { type: COLUMN_CONVERSION_OPERATION, itemId,
          ...(options?.colorSelection ? { colorSelection: options.colorSelection } : {}),
          ...(options?.boardPaletteJson ? { boardPaletteJson: options.boardPaletteJson } : {}) }, options);
      },
      setBoardBackground(id: any, background: any, options: any) {
        return runItemCommand(id, { type: 'board.background', background }, options);
      },

      async getBoardTemplateState(id: string, targetBoardId: string, options: {isCurrent?: () => boolean} = {}) {
        const { isCurrent } = options;
        const currentView = () => {
          try { return typeof isCurrent === 'function' && isCurrent() === true; }
          catch { return false; }
        };
        const rootBoard = boards.get(boardKey(id));
        if (!currentView() || !rootBoard || !boardAllowed(rootBoard) || rootBoard.shared
            || rootBoard.accessRole !== 'owner' || typeof rootBoard.payload?.ownerUserId !== 'string') return null;
        const payload = await api.get(boardPath(targetBoardId));
        if (!currentView() || boards.get(boardKey(id)) !== rootBoard
            || payload?.ownerUserId !== rootBoard.payload.ownerUserId || payload?.accessRole !== 'owner'
            || payload?.readOnly || payload?.trashed || payload?.kind !== 'board'
            || (payload?.containerMode || 'board') !== 'board' || payload?.isTemplate === undefined) return null;
        return { isTemplate: payload.isTemplate === true, revision: payload.revision };
      },

      async setBoardTemplate(id: string, targetBoardId: string, isTemplate: boolean, options: {isCurrent?: () => boolean, expectedCurrent?: boolean} = {}) {
        const { isCurrent, expectedCurrent } = options;
        const currentView = () => {
          try { return typeof isCurrent === 'function' && isCurrent() === true; }
          catch { return false; }
        };
        if (!currentView() || typeof targetBoardId !== 'string' || typeof isTemplate !== 'boolean'
            || typeof expectedCurrent !== 'boolean') {
          throw new Error('The board changed before template status could be saved.');
        }
        const rootBoard = boards.get(boardKey(id));
        if (!rootBoard || !boardAllowed(rootBoard) || rootBoard.shared || rootBoard.accessRole !== 'owner'
            || typeof rootBoard.payload?.ownerUserId !== 'string') throw new Error('Only the board owner can change template status.');
        const payload = await api.get(boardPath(targetBoardId));
        if (!currentView() || boards.get(boardKey(id)) !== rootBoard) {
          throw new Error('The board changed while template status was loading. Retry from the current board.');
        }
        if (payload?.ownerUserId !== rootBoard.payload?.ownerUserId || payload?.accessRole !== 'owner'
            || payload?.readOnly || payload?.trashed || payload?.kind !== 'board'
            || (payload?.containerMode || 'board') !== 'board' || !Number.isSafeInteger(payload?.revision)
            || payload?.operationEpoch !== rootBoard.epoch || typeof payload?.isTemplate !== 'boolean') {
          throw new Error('Only an active board owned by this account can become a template.');
        }
        if (payload.isTemplate !== expectedCurrent) {
          throw new Error('The board template status changed. Reopen the menu and retry.');
        }
        if (payload.isTemplate === isTemplate) return true;
        getStore().registerBoard(targetBoardId, payload);
        const registeredTarget = boards.get(boardKey(targetBoardId));
        if (!registeredTarget || registeredTarget.revision !== payload.revision
            || registeredTarget.payload?.isTemplate !== payload.isTemplate
            || (registeredTarget.remotePayload && registeredTarget.remotePayload.revision > registeredTarget.revision)
            || dirtyBoardIds.has(boardKey(targetBoardId))) {
          throw new Error('The target board changed while loading. Reopen the menu and retry.');
        }
        return runItemCommand(id, { type: 'board.template', boardId: payload.boardId, isTemplate }, { isCurrent });
      },

      async applyBoardTemplate(id: string, command: {templateBoardId: string, sourceRevisions: Record<string, number>}, options: {isCurrent?: () => boolean} = {}) {
        const currentView = () => {
          try { return typeof options.isCurrent === 'function' && options.isCurrent() === true; }
          catch { return false; }
        };
        if (!currentView() || typeof command?.templateBoardId !== 'string'
            || !command.sourceRevisions || typeof command.sourceRevisions !== 'object'
            || Array.isArray(command.sourceRevisions)) throw new Error('The board view changed before the template could be applied.');
        const targetKey = boardKey(id);
        const target = boards.get(targetKey);
        if (!target || !boardAllowed(target) || target.shared || target.accessRole !== 'owner'
            || typeof target.payload?.ownerUserId !== 'string' || !target.epoch) {
          throw new Error('Only the board owner can apply a custom template.');
        }
        const payload = await api.get(boardPath(command.templateBoardId));
        if (!currentView() || boards.get(targetKey) !== target) throw new Error('The board view changed while loading the template. Retry from the current board.');
        if (payload?.boardId !== command.templateBoardId || payload?.ownerUserId !== target.payload.ownerUserId
            || payload?.accessRole !== 'owner' || payload?.readOnly || payload?.trashed
            || payload?.kind !== 'board' || (payload?.containerMode || 'board') !== 'board'
            || payload?.isTemplate !== true || !Number.isSafeInteger(payload?.revision)
            || payload?.operationEpoch !== target.epoch
            || command.sourceRevisions[command.templateBoardId] !== payload.revision) {
          throw new Error('The custom template changed or is no longer available. Reload the template list and retry.');
        }
        getStore().registerBoard(command.templateBoardId, payload);
        const registered = boards.get(boardKey(command.templateBoardId));
        if (!registered || registered.revision !== payload.revision || registered.payload?.isTemplate !== true
            || (registered.remotePayload && registered.remotePayload.revision > registered.revision)
            || dirtyBoardIds.has(boardKey(command.templateBoardId))) {
          throw new Error('The custom template changed while loading. Reload the template list and retry.');
        }
        return runItemCommand(id, {
          type: 'board.applyTemplate', templateBoardId: payload.boardId,
          sourceRevisions: command.sourceRevisions
        }, { isCurrent: options.isCurrent });
      },
      convertNote(id: any, itemId: any, targetType: any, options: Record<string, any> = {}) {
        const key = boardKey(id);
        const placement = findNotePlacement(boards.get(key)?.desired, itemId);
        return runItemCommand(id, {
          type: NOTE_CONVERT_TYPE_OPERATION, itemId,
          ...(placement?.containerId ? { containerId: placement.containerId } : {}), targetType
        }, options);
      },
      async restoreTrash(id: any, trashItemId: any, options: Record<string, any> = {}) {
        const isCurrent = typeof options?.isCurrent === 'function' ? options.isCurrent : () => true;
        const verifyRestoreAvailable = () => {
          if (!isCurrent()) throw new Error('The trash view changed before restore started.');
          if (!actor || !state.active || recoveryInvalid || !storageReadable || state.recovering || interactionTokens.size > 0 || state.historyBusy) {
            throw new Error('Trash restore is unavailable while the board is busy.');
          }
          if (state.status === 'conflict') throw new Error(state.error || 'Resolve the current board conflict before restoring an item.');
          if (typeof trashItemId !== 'string' || !trashItemId) throw new Error('The trash item ID is invalid.');
        };
        verifyRestoreAvailable();
        const key = boardKey(id);
        const rootBoard = boards.get(key);
        const requestedDestination = options?.destination || null;
        const destinationKey = requestedDestination ? boardKey(requestedDestination.key) : key;
        const destinationBoard = boards.get(destinationKey);
        const initialActor = actor;
        const initialStableId = rootBoard?.stableId;
        if (!rootBoard || !boardAllowed(rootBoard)) throw new Error('This board cannot restore items from trash.');
        if (!rootBoard.epoch) throw new Error('The board is out of date. Reload the board before restoring an item.');
        const verifyRestorePlacement = () => {
          if (!['canvas', 'unsorted'].includes(requestedDestination.section)
              || !Number.isFinite(requestedDestination.x) || !Number.isFinite(requestedDestination.y)
              || (requestedDestination.containerId !== undefined
                && (typeof requestedDestination.containerId !== 'string' || !requestedDestination.containerId))
              || (requestedDestination.position !== undefined
                && (!Number.isSafeInteger(requestedDestination.position) || requestedDestination.position < 0))) {
            throw new Error('The restore destination is invalid.');
          }
        };
        const verifyRestoreDestination = () => {
          if (requestedDestination) {
            if (!destinationBoard || !boardAllowed(destinationBoard)) throw new Error('This board cannot receive a restored item.');
            if (typeof requestedDestination.key !== 'string' || !requestedDestination.key
                || typeof requestedDestination.boardId !== 'string' || requestedDestination.boardId !== destinationBoard.stableId
                || (requestedDestination.namespace !== 'owner' && requestedDestination.namespace !== 'shared')
                || destinationBoard.shared !== (requestedDestination.namespace === 'shared')) {
              throw new Error('The restore destination changed. Reload the trash list.');
            }
            if (typeof rootBoard.payload?.ownerUserId !== 'string'
                || destinationBoard.payload?.ownerUserId !== rootBoard.payload.ownerUserId) {
              throw new Error('Items can only be restored within the same account.');
            }
            verifyRestorePlacement();
          }
        };
        verifyRestoreDestination();

        state.historyBusy = true;
        update();
        try {
          await getStore().flush();
          const verifyRestoreDestinationAfterFlush = () => {
            if (requestedDestination && (!boardAllowed(destinationBoard)
                || destinationBoard.stableId !== requestedDestination.boardId
                || destinationBoard.shared !== (requestedDestination.namespace === 'shared')
                || typeof rootBoard.payload?.ownerUserId !== 'string'
                || destinationBoard.payload?.ownerUserId !== rootBoard.payload.ownerUserId)) {
              throw new Error('The restore destination is no longer available.');
            }
          };
          const verifyRestoreAfterFlush = () => {
            if (!isCurrent()) throw new Error('The trash view changed while restore was waiting.');
            if (!state.active || actor !== initialActor || boards.get(key) !== rootBoard || rootBoard.stableId !== initialStableId
                || (requestedDestination && boards.get(destinationKey) !== destinationBoard)) {
              throw new Error('The board changed while trash restore was waiting. Reload the trash list.');
            }
            if (state.flight || dirty() || state.status !== 'saved') {
              throw new Error(state.error || 'Finish saving board changes before restoring an item.');
            }
            if (!boardAllowed(rootBoard)) throw new Error('This board can no longer restore items from trash.');
            if (!rootBoard.epoch) throw new Error('The board is out of date. Reload the board before restoring an item.');
            verifyRestoreDestinationAfterFlush();
            if (!isCurrent()) throw new Error('The trash view changed before restore started.');
          };
          verifyRestoreAfterFlush();

          const prepareRestore = () => {
            const sameStableBoard = requestedDestination && destinationBoard.stableId === rootBoard.stableId;
            if (sameStableBoard && (destinationBoard.revision !== rootBoard.revision
                || !sameItems(destinationBoard.desired, rootBoard.desired))) {
              throw new Error('The board changed while trash restore was waiting. Reload the trash list.');
            }
            const participants = sameStableBoard ? [...boards.entries()].filter(([, board]) => board.stableId === rootBoard.stableId)
              : requestedDestination ? [[key, rootBoard], [destinationKey, destinationBoard]]
                : [[key, rootBoard]];
            if (requestedDestination?.containerId
                && !destinationBoard.desired.some((item: any) => item?.id === requestedDestination.containerId && item.type === 'column')) {
              throw new Error('The destination column is no longer available.');
            }
            const captured = Object.fromEntries(participants.map(([boardKey, board]) => [boardKey, clone(board.desired)]));
            const revisionParticipants = sameStableBoard ? [[key, rootBoard]]
              : requestedDestination ? [[key, rootBoard], [destinationKey, destinationBoard]]
                : [[key, rootBoard]];
            const boardRevisions = Object.fromEntries(revisionParticipants.map(([, board]) => [board.stableId, board.revision]));
            const restoreOperation = requestedDestination
              ? {
                type: 'item.restoreTo', trashItemId,
                destination: {
                  boardId: destinationBoard.stableId,
                  section: requestedDestination.section,
                  x: requestedDestination.x,
                  y: requestedDestination.y,
                  ...(requestedDestination.containerId ? { containerId: requestedDestination.containerId } : {}),
                  ...(requestedDestination.position !== undefined ? { position: requestedDestination.position } : {})
                }
              }
              : { type: 'item.restore', trashItemId };
            if (requestedDestination) {
              const operationError = validateTrashRestoreOperation(restoreOperation);
              if (operationError) throw new Error(operationError);
            }
            return { captured, boardRevisions, restoreOperation };
          };
          const { captured, boardRevisions, restoreOperation } = prepareRestore();

          state.flight = {
            root: key,
            kind: 'edit',
            captured,
            accessGenerations: accessGenerationSnapshot(Object.keys(captured)),
            body: {
              mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`,
              baseRevision: rootBoard.revision,
              boardRevisions,
              operations: [restoreOperation]
            }
          };
          state.status = 'saving';
          state.error = '';
          update();
          await getStore().flush();
          if (state.flight || state.status !== 'saved') throw new Error(state.error || 'The trash item could not be restored. Your request is kept for recovery.');
          return true;
        } finally {
          state.historyBusy = false;
          if (state.flight || dirty()) schedule();
          else drainRemote();
          emit();
        }
      },
    }
  };
}

export type CoordinatorCommands = ReturnType<typeof createCoordinatorCommands>;
