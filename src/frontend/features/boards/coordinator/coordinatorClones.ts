import { sameItems, ID_CLONE_SOURCE_KINDS, clone, equal } from './coordinatorBoardCache';
import { sameTaskAssignmentCloneSource, collectTodoTaskIds, isValidTaskAssignmentCloneSource } from '../taskAssignmentCloneIntents';
import { isSafeCrossOwnerTodoCopyItem, matchesCrossOwnerTodoCopySnapshot, validateTodoSharedCloneOperation } from '../../../../shared/domain/todoSharedClone';
import { sameTodoSharedCloneSource, isValidTodoSharedCloneSource } from '../todoSharedCloneIntents';
import { findTodoPlacement, cloneSourceKey, findClonePlacement } from '../coordinatorCloneSources';
import { MAX_OPERATIONS, MAX_BOARD_REQUEST_BYTES } from '../../../../shared/domain/limits';
import { api } from '../../../lib/api';
import { boardCloneManifestPath, boardPathFor, sharedBoardPath } from '../../../../shared/api/routes';
import { isValidCloneEntityId } from '../cloneIntents';
import { isValidCommentCloneSource, findCommentThread } from '../../../../cards/comment/commentCloneIntents';
import { validateCommentCloneOperation } from '../../../../shared/domain/commentClone';
import { isValidLabelCloneSourceForDestination, findLabeledItemPlacement, findLabeledItem } from '../../labels/labelCloneIntents';
import { validateLabelCloneOperation } from '../../../../shared/domain/labelClone';
import { isValidMentionCloneSource } from '../mentionCloneIntents';
import { validateMentionCloneOperation } from '../../../../shared/domain/mentionClone';
import { validateTaskAssignmentCloneOperation, validateTaskCutPasteOperation } from '../../../../shared/domain/taskAssignments';
import type { CoordinatorRuntime } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';

export function createCoordinatorClones(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence
) {
  const { state, actor, recoveryInvalid, storageReadable, interactionTokens, boards } = runtime;
  const { dirty } = cache;
  const { update } = persistence;

  const cloneFlightBlocked = (sent: any) => !state.active || !actor || recoveryInvalid || !storageReadable || state.recovering
    || state.status === 'conflict' || interactionTokens.size > 0 || state.flight !== sent;
  const capturedBoardIsCurrent = (sent: any, id: any, captured: any) => {
    const board = boards.get(id);
    return Boolean(board) && sameItems(captured, board.desired)
      && board.revision === sent.body.boardRevisions?.[board.stableId]
      && !(board.remotePayload && board.remotePayload.revision > board.revision);
  };
  const idCloneEntryIsCurrent = (kind: any, entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !kind.same(board[kind.field]?.[entry.itemId], entry.source)) return false;
    return kind.collect(board.desired).has(entry.itemId) && !kind.collect(board.baseline).has(entry.itemId);
  };
  const taskAssignmentCloneEntryIsCurrent = (entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !sameTaskAssignmentCloneSource(board.taskAssignmentCloneSources?.[entry.itemId], entry.source)) return false;
    const desiredTasks = collectTodoTaskIds(board.desired).get(entry.itemId);
    const baselineTasks = collectTodoTaskIds(board.baseline).get(entry.itemId);
    return Boolean(desiredTasks) && !baselineTasks && entry.source.tasks.every((task: any) => desiredTasks.has(task.targetTaskId));
  };
  const todoSharedPlacementsMatch = (entry: any, desired: any, captured: any, baseline: any) => Boolean(desired && captured) && !baseline
    && isSafeCrossOwnerTodoCopyItem(desired.item)
    && isSafeCrossOwnerTodoCopyItem(captured.item)
    && desired.containerId === captured.containerId
    && entry.source.tasks.length === desired.item.data.tasks.length
    && entry.source.tasks.every((task: any, index: any) => task.targetTaskId === desired.item.data.tasks[index]?.id);
  const todoSharedCloneEntryIsCurrent = (sent: any, entry: any) => {
    const board = boards.get(entry.boardKey);
    if (!board || !sameTodoSharedCloneSource(board.todoSharedCloneSources?.[entry.itemId], entry.source)
        || !isValidTodoSharedCloneSource(entry.source, board.payload?.ownerUserId)) return false;
    return todoSharedPlacementsMatch(
      entry,
      findTodoPlacement(board.desired, entry.itemId),
      findTodoPlacement(sent.captured?.[entry.boardKey], entry.itemId),
      findTodoPlacement(board.baseline, entry.itemId)
    );
  };
  const cloneFlightIsCurrent = (sent: any) => {
    if (cloneFlightBlocked(sent)) return false;
    if (!Object.entries<any>(sent.captured || {}).every(([id, captured]) => capturedBoardIsCurrent(sent, id, captured))) return false;
    if (!ID_CLONE_SOURCE_KINDS.every(kind => (sent[kind.field] || []).every((entry: any) => idCloneEntryIsCurrent(kind, entry)))) return false;
    if (!(sent.taskAssignmentCloneSources || []).every(taskAssignmentCloneEntryIsCurrent)) return false;
    return (sent.todoSharedCloneSources || []).every((entry: any) => todoSharedCloneEntryIsCurrent(sent, entry));
  };

  const cloneFlightHasNewerRemote = (sent: any) => Object.keys(sent.captured || {}).some(id => {
    const board = boards.get(id);
    return board?.remotePayload && board.remotePayload.revision > board.revision;
  });

  const buildCloneRequestBody = (sent: any, addedOperations: any[]) => {
    const baseOperations = sent.body.operations.map(clone);
    const reorderOperations = baseOperations.filter((operation: any) => operation.type === 'item.reorder');
    const orderedBaseOperations = baseOperations.filter((operation: any) => operation.type !== 'item.reorder');
    const completedOperations = [...orderedBaseOperations, ...addedOperations, ...reorderOperations];
    if (completedOperations.length > MAX_OPERATIONS) {
      throw Object.assign(new Error(`This edit exceeds the ${MAX_OPERATIONS} operation limit. Your edits are still in this tab.`), { status: 413 });
    }
    const completedBody = { ...sent.body, operations: completedOperations };
    let serializedBody: string;
    try { serializedBody = JSON.stringify(completedBody); }
    catch { throw Object.assign(new Error('These changes cannot be encoded for saving. Your edits are still in this tab.'), { status: 400 }); }
    if (new TextEncoder().encode(serializedBody).byteLength > MAX_BOARD_REQUEST_BYTES) {
      throw Object.assign(new Error(`This save is larger than ${Math.round(MAX_BOARD_REQUEST_BYTES / (1024 * 1024))} MiB. Your edits are still in this tab.`), { status: 413 });
    }
    return { body: completedBody, serializedBody };
  };

  const getCloneDestinationOwner = (destination: ReturnType<typeof boards.get>) => destination?.payload?.ownerUserId;

  const completeCloneManifest = async (sent: any) => {
    if (!sent.cloneManifestPending) return true;
    function checkCloneFlight(conflictMessage = 'A board changed while preparing this copy. Your pending changes are kept for recovery.') {
      if (cloneFlightIsCurrent(sent)) return true;
      if (state.flight === sent && cloneFlightHasNewerRemote(sent)) {
        state.status = 'conflict';
        state.error = conflictMessage;
        update();
        return false;
      }
      if (state.flight === sent) {
        state.flight = null;
        if (state.status !== 'conflict') { state.status = dirty() ? 'saving' : 'saved'; state.error = ''; }
        update();
      }
      return false;
    }

    if (!checkCloneFlight()) return false;
    const destination = boards.get(sent.root);
    const ownerUserId = getCloneDestinationOwner(destination);
    const hasCloneSources = (entries: unknown) => Array.isArray(entries) && entries.length > 0;
    const hasBoardSources = hasCloneSources(sent.cloneSources);
    const hasCommentSources = hasCloneSources(sent.commentCloneSources);
    const hasLabelSources = hasCloneSources(sent.labelCloneSources);
    const hasMentionSources = hasCloneSources(sent.mentionCloneSources);
    const hasTaskAssignmentSources = hasCloneSources(sent.taskAssignmentCloneSources);
    const hasTodoSharedCloneSources = hasCloneSources(sent.todoSharedCloneSources);
    const hasSources = [
      hasBoardSources, hasCommentSources, hasLabelSources, hasMentionSources,
      hasTaskAssignmentSources, hasTodoSharedCloneSources
    ].some(Boolean);
    const hasKnownSourceOwner = () => hasSources && typeof ownerUserId === 'string';
    if (!destination || !hasKnownSourceOwner()) {
      throw Object.assign(new Error('The copied board source information is incomplete. Your edits are still in this tab.'), { status: 409 });
    }
    const addedOperations: any[] = [];

    if (hasBoardSources) {
      function collectBoardSources() {
        const sourceDescriptors = new Map<any, any>();
        for (const entry of sent.cloneSources) {
          if (entry.source.ownerUserId !== ownerUserId) {
            throw Object.assign(new Error('A copied board belongs to another account.'), { status: 403 });
          }
          sourceDescriptors.set(cloneSourceKey(entry.source), {
            boardId: entry.source.boardId,
            namespace: entry.source.namespace
          });
        }
        return sourceDescriptors;
      }

      const sourceDescriptors = collectBoardSources();
      const requestId = destination.requestId || sent.root;
      const manifest = await api.post(boardCloneManifestPath(destination.shared, requestId), {
        sources: [...sourceDescriptors.values()]
      });
      if (!checkCloneFlight()) return false;
      function appendBoardCloneOperation() {
        if (!manifest || manifest.ownerUserId !== ownerUserId || !Array.isArray(manifest.sources)
            || !manifest.revisions || typeof manifest.revisions !== 'object' || Array.isArray(manifest.revisions)) {
          throw Object.assign(new Error('The server returned an invalid copy manifest. Your edits are still in this tab.'), { status: 409 });
        }
        const sourceByRequest = new Map<any, any>();
        for (const source of manifest.sources) {
          if (!source || typeof source.requestedBoardId !== 'string'
              || !['owner', 'shared'].includes(source.namespace) || !isValidCloneEntityId(source.boardId)) {
            throw Object.assign(new Error('The server returned an invalid copy manifest. Your edits are still in this tab.'), { status: 409 });
          }
          const key = `${source.namespace}\u0000${source.requestedBoardId}`;
          if (sourceByRequest.has(key)) throw Object.assign(new Error('The server returned duplicate copy sources.'), { status: 409 });
          sourceByRequest.set(key, source.boardId);
        }
        if (sourceByRequest.size !== sourceDescriptors.size) {
          throw Object.assign(new Error('The server returned an incomplete copy manifest. Your edits are still in this tab.'), { status: 409 });
        }
        const sourceRevisions = Object.create(null);
        for (const [id, value] of Object.entries<any>(manifest.revisions)) {
          if (!isValidCloneEntityId(id) || !Number.isSafeInteger(value) || value < 0) {
            throw Object.assign(new Error('The server returned invalid source revisions. Your edits are still in this tab.'), { status: 409 });
          }
          sourceRevisions[id] = value;
        }
        const sources: any[] = [];
        for (const entry of sent.cloneSources) {
          const requestKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourceBoardId = sourceByRequest.get(requestKey);
          if (!sourceBoardId || !Object.hasOwn(sourceRevisions, sourceBoardId)) {
            throw Object.assign(new Error('The server returned an incomplete copy manifest. Your edits are still in this tab.'), { status: 409 });
          }
          sources.push({ sourceBoardId, newBoardId: entry.itemId });
        }
        addedOperations.push({ type: 'boards.clone', sources, sourceRevisions });
      }

      appendBoardCloneOperation();
    }

    if (hasCommentSources) {
      function collectCommentSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.commentCloneSources) {
          if (!isValidCommentCloneSource(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied comment belongs to another account or has invalid source data.'), { status: 403 });
          }
          const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectCommentSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(boardPathFor(source.namespace === 'shared', source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The source comment is no longer available to copy.'), { status: 409 });
        }
        loadedSources.set(key, payload);
      }));

      if (!checkCloneFlight('A board changed while preparing this comment copy. Your pending changes are kept for recovery.')) return false;

      function appendCommentCloneOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.commentCloneSources) {
          const sourceKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourcePayload = loadedSources.get(sourceKey);
          const sourceThread = findCommentThread(sourcePayload?.items, entry.source.threadId);
          const destinationBoard = boards.get(entry.boardKey);
          const capturedThread = findCommentThread(sent.captured?.[entry.boardKey], entry.itemId);
          if (!sourceThread || !Array.isArray(sourceThread.data?.messages) || sourceThread.data.messages.length === 0
              || !capturedThread || !equal(capturedThread.data?.messages, sourceThread.data.messages)
              || !destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The original comment changed. Copy it again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceThreadId: entry.source.threadId, newThreadId: entry.itemId });
          group.sourceRevisions[entry.source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          if (validateCommentCloneOperation({ type: 'comments.clone', ...operation })) {
            throw Object.assign(new Error('The copied comment operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push({ type: 'comments.clone', ...operation });
        }
      }

      appendCommentCloneOperations();
    }

    if (hasLabelSources) {
      function collectLabelSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.labelCloneSources) {
          if (!isValidLabelCloneSourceForDestination(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied item has invalid label source information.'), { status: 403 });
          }
          const key = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          if (!sourceBoards.has(key)) sourceBoards.set(key, entry.source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectLabelSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(boardPathFor(source.namespace === 'shared', source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== source.ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The source item is no longer available to copy.'), { status: 409 });
        }
        loadedSources.set(key, payload);
      }));

      if (!checkCloneFlight('A board changed while preparing this Link copy. Your pending changes are kept for recovery.')) return false;

      function appendLabelCloneOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.labelCloneSources) {
          const sourceKey = `${entry.source.namespace}\u0000${entry.source.boardId}`;
          const sourcePayload = loadedSources.get(sourceKey);
          const destinationBoard = boards.get(entry.boardKey);
          const crossOwnerSource = entry.source.ownerUserId !== destinationBoard?.payload?.ownerUserId;
          const sourcePlacement = crossOwnerSource
            ? findLabeledItemPlacement(sourcePayload?.items, entry.source.itemId, entry.source.containerId ?? null)
            : { item: findLabeledItem(sourcePayload?.items, entry.source.itemId), containerId: entry.source.containerId ?? null };
          const sourceItem = sourcePlacement?.item;
          const capturedItem = findLabeledItem(sent.captured?.[entry.boardKey], entry.itemId);
          if (!sourceItem || !capturedItem
              || (crossOwnerSource && sourcePlacement.containerId !== (entry.source.containerId ?? null))
              || !equal(Array.isArray(capturedItem.data?.labels) ? capturedItem.data.labels : [],
                Array.isArray(sourceItem.data?.labels) ? sourceItem.data.labels : [])
              || !destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The source item labels changed. Copy the item again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceItemId: entry.source.itemId,
            sourceContainerId: entry.source.containerId ?? null, newItemId: entry.itemId });
          group.sourceRevisions[entry.source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          if (validateLabelCloneOperation({ type: 'labels.clone', ...operation })) {
            throw Object.assign(new Error('The copied item label operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push({ type: 'labels.clone', ...operation });
        }
      }

      appendLabelCloneOperations();
    }

    function appendMentionCloneOperations() {
      if (hasMentionSources) {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.mentionCloneSources) {
          if (!isValidMentionCloneSource(entry.source, ownerUserId)) {
            throw Object.assign(new Error('A copied mention has invalid source information.'), { status: 403 });
          }
          const destinationBoard = boards.get(entry.boardKey);
          if (!destinationBoard || !isValidCloneEntityId(entry.itemId)) {
            throw Object.assign(new Error('The copied mention destination is unavailable.'), { status: 409 });
          }
          const target = findClonePlacement(destinationBoard.desired, entry.itemId);
          if (!target || findClonePlacement(destinationBoard.baseline, entry.itemId)
              || target.item.type === 'board') {
            throw Object.assign(new Error('The copied item is no longer available. Your edits are still in this tab.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let group = operationsByDestination.get(destinationId);
          if (!group) {
            group = { boardId: destinationId, sources: [] };
            operationsByDestination.set(destinationId, group);
          }
          group.sources.push({ sourceBoardId: entry.source.boardId, sourceItemId: entry.source.itemId,
            sourceContainerId: entry.source.containerId || null, targetItemId: entry.itemId,
            sourceRevision: entry.source.revision, contextMap: entry.source.contextMap });
        }
        for (const operation of operationsByDestination.values()) {
          const validationError = validateMentionCloneOperation({ type: 'mentions.clone', ...operation });
          if (validationError) throw Object.assign(new Error(`${validationError} Your edits are still in this tab.`), { status: 409 });
          addedOperations.push({ type: 'mentions.clone', ...operation });
        }
      }
    }

    appendMentionCloneOperations();

    function appendValidatedTaskAssignmentOperations(operationsByDestination: Map<any, any>, cutOperationsByDestination: Map<any, any>) {
      for (const operation of operationsByDestination.values()) {
        const cloneOperation = { type: 'tasks.cloneAssignments', ...operation };
        if (validateTaskAssignmentCloneOperation(cloneOperation)) {
          throw Object.assign(new Error('The copied task assignment operation is invalid. Your edits are still in this tab.'), { status: 409 });
        }
        addedOperations.push(cloneOperation);
      }
      for (const operation of cutOperationsByDestination.values()) {
        const cutPasteOperation = { type: 'tasks.pasteCutAssignments', ...operation };
        if (validateTaskCutPasteOperation(cutPasteOperation)) {
          throw Object.assign(new Error('The copied cut task reference is invalid. Your edits are still in this tab.'), { status: 409 });
        }
        addedOperations.push(cutPasteOperation);
      }
    }

    function getTaskAssignmentDestination(entry: any) {
      const destinationBoard = boards.get(entry.boardKey);
      if (!destinationBoard || entry.source.ownerUserId !== ownerUserId
          || !isValidTaskAssignmentCloneSource(entry.source, ownerUserId)) {
        throw Object.assign(new Error('The copied task assignment source is unavailable or belongs to another account.'), { status: 403 });
      }
      const destinationTasks = collectTodoTaskIds(sent.captured?.[entry.boardKey]).get(entry.itemId);
      const baselineTasks = collectTodoTaskIds(destinationBoard.baseline).get(entry.itemId);
      if (!destinationTasks || baselineTasks || entry.source.tasks.some((task: any) => !destinationTasks.has(task.targetTaskId))) {
        throw Object.assign(new Error('A copied task changed before its assignments could be saved.'), { status: 409 });
      }
      return destinationBoard;
    }

    function appendTaskAssignmentOperations() {
      if (hasTaskAssignmentSources) {
        const operationsByDestination = new Map<any, any>();
        const cutOperationsByDestination = new Map<any, any>();
        for (const entry of sent.taskAssignmentCloneSources) {
          const destinationBoard = getTaskAssignmentDestination(entry);
          const destinationId = destinationBoard.stableId;
          const isCutPaste = entry.source.tasks.some((task: any) => Object.hasOwn(task, 'cutMutationId'));
          let operation = (isCutPaste ? cutOperationsByDestination : operationsByDestination).get(destinationId);
          if (!operation) {
            operation = { boardId: destinationId, targets: [] };
            (isCutPaste ? cutOperationsByDestination : operationsByDestination).set(destinationId, operation);
          }
          for (const task of entry.source.tasks) {
            if (Object.hasOwn(task, 'cutMutationId')) operation.targets.push({
              sourceBoardId: entry.source.boardId,
              sourceNamespace: entry.source.namespace,
              sourceMutationId: task.cutMutationId,
              sourceItemId: entry.source.sourceItemId,
              sourceContainerId: entry.source.sourceContainerId,
              sourceTaskId: task.sourceTaskId,
              targetItemId: entry.itemId,
              targetContainerId: entry.source.targetContainerId,
              targetTaskId: task.targetTaskId,
              expectedContent: task.expectedContent,
              expectedCompleted: task.expectedCompleted
            });
            else operation.targets.push({
              sourceBoardId: entry.source.boardId,
              sourceItemId: entry.source.sourceItemId,
              sourceContainerId: entry.source.sourceContainerId,
              sourceTaskId: task.sourceTaskId,
              targetItemId: entry.itemId,
              targetContainerId: entry.source.targetContainerId,
              targetTaskId: task.targetTaskId,
              expectedAssigneeIds: task.expectedAssigneeIds,
              expectedShowAssignmentsPresent: task.expectedShowAssignmentsPresent,
              ...(task.expectedShowAssignmentsPresent ? { expectedShowAssignments: task.expectedShowAssignments } : {}),
              ...(Object.hasOwn(task, 'expectedContent') ? {
                expectedContent: task.expectedContent,
                expectedCompleted: task.expectedCompleted
              } : {}),
              ...(task.fallbackOnStale === true ? { fallbackOnStale: true } : {})
            });
          }
        }
        appendValidatedTaskAssignmentOperations(operationsByDestination, cutOperationsByDestination);
      }
    }

    appendTaskAssignmentOperations();

    if (hasTodoSharedCloneSources) {
      function collectSharedTodoSources() {
        const sourceBoards = new Map<any, any>();
        for (const entry of sent.todoSharedCloneSources) {
          const source = entry.source;
          if (!isValidTodoSharedCloneSource(source, ownerUserId)) {
            throw Object.assign(new Error('A copied To-do has invalid source information.'), { status: 403 });
          }
          sourceBoards.set(`${source.namespace}\u0000${source.boardId}`, source);
        }
        return sourceBoards;
      }

      const sourceBoards = collectSharedTodoSources();
      const loadedSources = new Map<any, any>();
      await Promise.all([...sourceBoards].map(async ([key, source]) => {
        const payload = await api.get(sharedBoardPath(source.boardId));
        const sourceBoardId = payload?.sharedBoardId || payload?.boardId;
        if (!payload || sourceBoardId !== source.boardId || payload.ownerUserId !== source.ownerUserId
            || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
            || !Array.isArray(payload.items)) {
          throw Object.assign(new Error('The shared To-do source is no longer available.'), { status: 403 });
        }
        loadedSources.set(key, payload);
      }));
      if (!checkCloneFlight('A board changed while preparing this To-do copy. Your pending changes are kept for recovery.')) return false;

      function appendSharedTodoOperations() {
        const operationsByDestination = new Map<any, any>();
        for (const entry of sent.todoSharedCloneSources) {
          const source = entry.source;
          const sourcePayload = loadedSources.get(`${source.namespace}\u0000${source.boardId}`);
          const destinationBoard = boards.get(entry.boardKey);
          const sourcePlacement = findTodoPlacement(sourcePayload?.items, source.sourceItemId);
          const targetPlacement = findTodoPlacement(sent.captured?.[entry.boardKey], entry.itemId);
          const baselineTarget = findTodoPlacement(destinationBoard?.baseline, entry.itemId);
          if (!destinationBoard || destinationBoard.payload?.ownerUserId !== ownerUserId
              || !sourcePayload || sourcePayload.ownerUserId === ownerUserId
              || !sourcePlacement || sourcePlacement.containerId !== (source.sourceContainerId || null)
              || !targetPlacement || baselineTarget
              || !matchesCrossOwnerTodoCopySnapshot(sourcePlacement.item, targetPlacement.item, source.tasks)) {
            throw Object.assign(new Error('The To-do source or copy changed. Copy it again.'), { status: 409 });
          }
          const destinationId = destinationBoard.stableId;
          let operation = operationsByDestination.get(destinationId);
          if (!operation) {
            operation = { boardId: destinationId, sources: [], sourceRevisions: Object.create(null) };
            operationsByDestination.set(destinationId, operation);
          }
          operation.sources.push({
            sourceBoardId: source.boardId,
            sourceItemId: source.sourceItemId,
            sourceContainerId: source.sourceContainerId,
            newItemId: entry.itemId,
            tasks: clone(source.tasks)
          });
          operation.sourceRevisions[source.boardId] = sourcePayload.revision;
        }
        for (const operation of operationsByDestination.values()) {
          const cloneOperation = { type: 'todos.cloneShared', ...operation };
          if (validateTodoSharedCloneOperation(cloneOperation)) {
            throw Object.assign(new Error('The shared To-do copy operation is invalid. Your edits are still in this tab.'), { status: 409 });
          }
          addedOperations.push(cloneOperation);
        }
      }

      appendSharedTodoOperations();
    }

    if (!checkCloneFlight()) return false;
    Object.assign(sent, buildCloneRequestBody(sent, addedOperations));
    sent.cloneManifestPending = false;
    delete sent.cloneSources;
    delete sent.commentCloneSources;
    delete sent.labelCloneSources;
    delete sent.mentionCloneSources;
    delete sent.taskAssignmentCloneSources;
    delete sent.todoSharedCloneSources;
    update();
    return true;
  };

  return {
    completeCloneManifest
  };
}

export type CoordinatorClones = ReturnType<typeof createCoordinatorClones>;
