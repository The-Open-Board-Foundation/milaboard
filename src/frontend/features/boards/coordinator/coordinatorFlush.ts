import { isCommentOperationType } from '../../../../shared/domain/commentOperations';
import { isItemReactionOperationType } from '../../../../shared/domain/itemReactions';
import { isTaskAssignmentOperationType, isTaskCutOperationType } from '../../../../shared/domain/taskAssignments';
import { COLUMN_CONVERSION_OPERATION } from '../../../../shared/domain/columnConversion';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../../shared/domain/operationTypes';
import { SAFE_ENTITY_ID } from './coordinatorBoardCache';
import { BOARD_OPERATION_PROTOCOL_MISMATCH, STALE_BOARD_REVISION } from '../../../../shared/config/boardProtocol';
import { quickNoteTransferPath, boardOperationsPath, boardPathFor } from '../../../../shared/api/routes';
import { api } from '../../../lib/api';
import { retryableSave, retryDelay } from '../../../lib/saveRetry';
import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';
import type { CoordinatorCache } from './coordinatorCache';
import type { CoordinatorPersistence } from './coordinatorPersistence';
import type { CoordinatorScheduler } from './coordinatorScheduler';
import type { CoordinatorAccess } from './coordinatorAccess';
import type { CoordinatorFlights } from './coordinatorFlights';
import type { CoordinatorClones } from './coordinatorClones';
import type { CoordinatorRemote } from './coordinatorRemote';
import type { CoordinatorAcceptance } from './coordinatorAcceptance';

const requiresDurableOperationStorage = (operation: any) => isCommentOperationType(operation?.type)
  || isItemReactionOperationType(operation?.type)
  || isTaskAssignmentOperationType(operation?.type)
  || isTaskCutOperationType(operation?.type)
  || [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION, 'note.sync', 'labels.createAndAssign',
    'board.background', 'board.template', 'board.applyTemplate', 'table.paste', 'boards.clone',
    'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments',
    'tasks.pasteCutAssignments'].includes(operation?.type);

const flightRequiresDurableRequest = (sent: any, operations: any[]) => sent.kind === 'quick-note-transfer'
  || sent.cloneManifestPending === true
  || Boolean(sent.positionFollowup)
  || Boolean(sent.deferredPositionFollowup) || sent.durablePositionOnly === true
  || sent.durableRequest === 'todo-task-delete'
  || operations.some(requiresDurableOperationStorage);
const mutationIdMatchesEpoch = (mutationId: string, epoch: any) => mutationId.startsWith(`${epoch}:`)
  && mutationId.length > String(epoch || '').length + 1;
const quickNoteTransferBodyIsValid = (sent: any, requestBoard: any) => typeof sent.quickNoteSourceId === 'string'
  && SAFE_ENTITY_ID.test(sent.quickNoteSourceId)
  && Number.isSafeInteger(sent.body.sourceRevision) && sent.body.sourceRevision >= 1
  && sent.body.targetBoardId === requestBoard?.stableId
  && Number.isSafeInteger(sent.body.baseRevision) && sent.body.baseRevision >= 0
  && mutationIdMatchesEpoch(sent.body.mutationId, requestBoard?.epoch);

export function createCoordinatorFlush(
  runtime: CoordinatorRuntime,
  cache: CoordinatorCache,
  persistence: CoordinatorPersistence,
  scheduler: CoordinatorScheduler,
  access: CoordinatorAccess,
  flights: CoordinatorFlights,
  clones: CoordinatorClones,
  remote: CoordinatorRemote,
  acceptance: CoordinatorAcceptance,
  getStore: () => CoordinatorStore
) {
  const {
    state, operationTransport, boards, interactionTokens, onUnauthorized, actor, storageReadable,
    recoveryInvalid, dirtyBoardIds
  } = runtime;
  const { dirty, clearRemotePayload } = cache;
  const { update, recoveryWriter, persist, emit, trimBoardCache } = persistence;
  const { schedule } = scheduler;
  const { boardRole, boardAllowed, getPendingAccess, markAccess } = access;
  const { notePatchRequest, makeFlight } = flights;
  const { completeCloneManifest } = clones;
  const { collaborationConflict, remoteCanRebase, remoteMatchesBoard, preflightRemoteEdits, drainRemote } = remote;
  const { expandNotePatch, acceptNotePatch, accept, checkAcceptedAccess } = acceptance;

  const recheckBlockedProtocol = async () => {
    const generation = ++state.protocolCheckGeneration;
    try {
      await operationTransport.check({ force: true });
      if (generation !== state.protocolCheckGeneration || !state.protocolBlocked) return;
      state.protocolBlocked = false;
      state.status = 'saving';
      state.error = '';
      schedule();
      update();
    } catch (cause: any) {
      if (generation !== state.protocolCheckGeneration || !state.protocolBlocked) return;
      state.status = 'conflict';
      state.error = cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH
        ? cause.message
        : 'Could not check whether this app can save. Your unsaved work is kept for recovery.';
      update();
    }
  };

  const affectedEntryAccessIsCurrent = (sent: any, access: any, entry: any) => {
    if (!entry) return false;
    const [key, board] = entry;
    if (sent.accessGenerations?.[key] !== undefined
        && sent.accessGenerations[key] !== (board.accessGeneration || 0)) return false;
    if (access.allowCrossNamespace && board.payload?.ownerUserId !== access.rootOwnerId) return false;
    return sent.kind !== 'edit' && board !== access.requestBoard
      ? ['owner', 'editor'].includes(boardRole(board)) : boardAllowed(board);
  };
  const quickNoteTransferFlightIsCurrent = (sent: any, requestBoard: any) => requestBoard === boards.get(sent.root)
    && quickNoteTransferBodyIsValid(sent, requestBoard);
  const flightSendGuard = (sent: any, access: any, requiresDurableRequest: boolean) => async () => {
    await recoveryWriter.waitForRecoveryArchive();
    if (!state.active || state.flight !== sent || state.status !== 'saving' || interactionTokens.size > 0) return false;
    if (requiresDurableRequest && !recoveryWriter.latestIsDurable) {
      throw Object.assign(new Error('Browser storage is full. Free space, then retry this change.'), {
        status: 409,
        code: 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED'
      });
    }
    if (!access.affectedEntries.every((entry: any) => affectedEntryAccessIsCurrent(sent, access, entry))) {
      throw Object.assign(new Error('Board access changed while preparing this save. Your edits are still in this tab.'), { status: 403 });
    }
    if (sent.kind === 'quick-note-transfer' && !quickNoteTransferFlightIsCurrent(sent, access.requestBoard)) {
      throw Object.assign(new Error('The board changed before the Quick Note transfer could be sent. Retry from the current board.'), { status: 409 });
    }
    return true;
  };
  const canContinueFlush = () => state.active && interactionTokens.size === 0 && state.status !== 'conflict';
  // Sends one flight. The result tells the flush loop whether to continue,
  // stop, or stop and reschedule.
  async function sendFlight(sent: any) {
    if (sent.cloneManifestPending) {
      const complete = await completeCloneManifest(sent);
      if (!complete) return canContinueFlush() ? 'continue' : 'break';
    }
    if (state.flight !== sent) return canContinueFlush() ? 'continue' : 'break';
    const requestId = boards.get(sent.root)?.requestId || sent.root;
    const access = getPendingAccess(sent);
    if (access.accessDenied) throw Object.assign(new Error('Board access changed. Your edits are still in this tab.'), { status: 403 });
    const canSend = flightSendGuard(sent, access, flightRequiresDurableRequest(sent, access.operations)
      || access.requestBoard.rejectedBaseRevision !== undefined);
    const path = sent.kind === 'quick-note-transfer'
      ? quickNoteTransferPath(sent.quickNoteSourceId)
      : boardOperationsPath(Boolean(access.requestBoard?.shared), requestId);
    const request = notePatchRequest(sent, access.requestBoard);
    let result = await operationTransport.post(path, sent.body, canSend, Boolean(request), sent.serializedBody);
    if (!result) return 'reschedule';
    if (result.notePatch) {
      const expanded = expandNotePatch(result, sent, access.requestBoard, request);
      // A retry gets the original complete result from mutation deduplication.
      result = expanded || await operationTransport.post(path, sent.body, canSend, false, sent.serializedBody);
      if (!result) return 'reschedule';
    }
    if (!result.notePatch || !acceptNotePatch(result, sent, access.requestBoard, request)) accept(result, sent);
    delete access.requestBoard.rejectedBaseRevision;
    checkAcceptedAccess();
    if (!state.flight && !dirty() && state.status !== 'conflict') state.status = 'saved';
    update();
    return 'sent';
  }
  const staleEditBoard = (sent: any, cause: any) => {
    if (cause.status !== 409 || cause.code !== STALE_BOARD_REVISION || state.flight !== sent
        || sent.kind !== 'edit' || sent.body.source || sent.positionFollowup || sent.deferredPositionFollowup
        || Object.keys(sent.captured).length !== 1
        || !sent.body.operations.length || sent.body.operations.some((operation: any) => operation.type !== 'item.patch')) return null;
    return boards.get(sent.root);
  };
  async function fetchRejectedEditBase(id: string, board: any, recoveryOnly = false) {
    await recoveryWriter.waitForRecoveryArchive();
    if (!state.active || state.recovering || (!recoveryOnly && state.status === 'conflict')) return;
    if (!recoveryWriter.latestIsDurable || !boardAllowed(board)) throw collaborationConflict();
    if (remoteCanRebase(board, board.remotePayload)) return;
    const generation = board.accessGeneration || 0;
    const currentActivation = state.activation;
    const path = boardPathFor(board.shared, board.requestId);
    let payload;
    try {
      payload = await api.get(path, { cache: 'no-store' });
    } catch (cause: any) {
      if (state.active && state.activation === currentActivation && boards.get(id) === board
          && generation === (board.accessGeneration || 0) && [403, 404].includes(cause.status)) markAccess(id, null);
      if (cause.status === 401) onUnauthorized?.();
      if (!recoveryOnly && retryableSave(cause.status)) {
        handleFlushFailure(cause);
        return false;
      }
      throw collaborationConflict();
    }
    if (!state.active || state.activation !== currentActivation || state.recovering || boards.get(id) !== board
        || generation !== (board.accessGeneration || 0) || (!recoveryOnly && state.status === 'conflict')) return;
    if (!remoteMatchesBoard(board, payload)) throw collaborationConflict();
    getStore().registerBoard(id, payload);
    if (state.status !== 'conflict' && !remoteCanRebase(board, board.remotePayload)) throw collaborationConflict();
  }

  const handleFlushFailure = (cause: any) => {
    if (cause.status === 401) onUnauthorized?.();
    if (cause.code === 'ITEM_COMMAND_RECOVERY_STORAGE_BLOCKED') {
      state.status = 'conflict';
      state.error = cause.message;
      update();
      return;
    }
    if (cause.code === BOARD_OPERATION_PROTOCOL_MISMATCH) {
      state.protocolBlocked = true;
      state.status = 'conflict';
      state.error = cause.message || 'The app and server versions do not match. Your edits are still in this tab.';
      update();
      return;
    }
    const retryable = cause.status == null || retryableSave(cause.status);
    state.status = retryable ? 'error' : 'conflict';
    state.error = retryable ? 'Waiting to save. We’ll try again automatically.' : cause.message || 'The board could not be saved.';
    update();
    if (retryable && state.active) {
      state.retryAt = Date.now() + retryDelay(state.attempts++);
      schedule();
    }
  };

  return {
    recheckBlockedProtocol,
    actions: {
      flush() {
        if (state.running) return state.running;
        if (!state.active || !actor || !storageReadable || recoveryInvalid || state.recovering || interactionTokens.size > 0 || state.status === 'conflict') return Promise.resolve();
        clearTimeout(state.timer);
        let rescheduleAfterFlight = false;
        let replacedStaleEdit = false;
        state.running = (async () => {
          await Promise.resolve();
          while (state.active && !state.recovering && interactionTokens.size === 0 && state.status !== 'conflict') {
            if (!state.flight) {
              const rejected = [...boards].find(([id, board]) => dirtyBoardIds.has(id) && board.rejectedBaseRevision === board.revision);
              if (rejected && await fetchRejectedEditBase(...rejected) === false) break;
              if (!canContinueFlush() || state.recovering) break;
              preflightRemoteEdits();
              state.flight = makeFlight();
            }
            if (!state.flight) {
              for (const board of boards.values()) delete board.rejectedBaseRevision;
              if (state.status !== 'saved' || recoveryWriter.storageWriteWarning || state.checkpointTimer !== null) {
                state.status = 'saved';
                update();
              }
              break;
            }
            state.status = 'saving'; update();
            let outcome;
            const sent = state.flight;
            try {
              outcome = await sendFlight(sent);
              if (outcome === 'sent') state.attempts = state.retryAt = 0;
            } catch (cause: any) {
              const rejected = staleEditBoard(sent, cause);
              if (rejected) {
                const exhausted = replacedStaleEdit || rejected.rejectedBaseRevision !== undefined;
                replacedStaleEdit = true;
                state.flight = null;
                rejected.rejectedBaseRevision = rejected.revision;
                if (exhausted && state.status !== 'conflict') {
                  state.status = 'conflict';
                  state.error = collaborationConflict().message;
                }
                persist(true);
                emit();
                if (canContinueFlush()) continue;
                if (exhausted && state.active && boardAllowed(rejected)) await fetchRejectedEditBase(sent.root, rejected, true);
                break;
              }
              if (cause.status === 403 && sent.kind === 'edit') {
                for (const id of Object.keys(sent.captured)) {
                  const board = boards.get(id);
                  if (board) clearRemotePayload(board);
                }
              }
              handleFlushFailure(cause);
              break;
            }
            if (outcome === 'continue' || outcome === 'sent') continue;
            if (outcome === 'reschedule') rescheduleAfterFlight = true;
            break;
          }
        })().catch(cause => { state.status = 'conflict'; state.error = cause.message; update(); })
          .finally(() => {
            state.running = null;
            if (!state.flight && state.status === 'saving') state.status = dirty() ? 'saving' : 'saved';
            drainRemote();
            trimBoardCache();
            emit();
            if (rescheduleAfterFlight && state.active && state.status !== 'conflict' && interactionTokens.size === 0 && (state.flight || dirty())) schedule();
          });
        return state.running;
      },
      retryPending() {
        if (!getStore().canRetryPending || state.protocolBlocked) return Promise.resolve(false);
        const sent = state.flight;
        const { affectedEntries } = getPendingAccess(sent);
        sent.accessGenerations = {
          ...sent.accessGenerations,
          ...Object.fromEntries(affectedEntries.map(([key, board]: any) => [key, board.accessGeneration || 0]))
        };
        clearTimeout(state.timer);
        state.status = 'saving';
        state.error = '';
        update();
        // Retry the persisted flight exactly as stored. Do not rebuild its
        // operations or change its mutation ID and revision checks.
        return getStore().flush().then(() => state.status === 'saved');
      },
      resumeSave() {
        if (!state.active || state.running) return;
        if (state.protocolBlocked) void recheckBlockedProtocol();
        else if (state.retryAt && (state.flight || dirty())) {
          clearTimeout(state.timer);
          state.retryAt = 0;
          void getStore().flush();
        }
      },
    }
  };
}

export type CoordinatorFlush = ReturnType<typeof createCoordinatorFlush>;
