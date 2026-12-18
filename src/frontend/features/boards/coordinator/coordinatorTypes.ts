import { readCoordinatorRecovery } from '../coordinatorRecoveryStore';
import { restoredCoordinatorState, ensureBoardSourceMaps, initialCoordinatorStatus } from './coordinatorBoardCache';
import { createOperationTransport } from '../operationTransport';
import { COLUMN_CONVERSION_OPERATION } from '../../../../shared/domain/columnConversion';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../../shared/domain/operationTypes';

// Calls that can cross back into the store after initialization.
export interface CoordinatorStore {
  flush(): Promise<void>;
  registerBoard(id: string, payload: any, viewed?: boolean): void;
  applyReferenceAccessProjection(id: string, payload: any): unknown;
  readonly canRetryPending: boolean;
}

export function createCoordinatorRuntime(actor: string, onUnauthorized: () => void) {
  const deltaItemArrays = new WeakSet<any[]>();
  const { storageKey, recoveryRuntimeId, legacyRecoveryRecords, legacyStorageReadError, parsedSaved, saved, invalidRecoveryRaw, recoveryInvalid, storageReadable } = readCoordinatorRecovery(actor);
  const savedState = restoredCoordinatorState(saved);
  const protocolBlocked = savedState.protocolBlocked;
  const operationTransport = createOperationTransport();
  const boards = new Map<any, any>(savedState.boards);
  const recentBoards = new Set(boards.keys());
  for (const board of boards.values()) ensureBoardSourceMaps(board);
  const dirtyBoardIds = new Set<any>();
  const listeners = new Set<any>();
  const interactionTokens = new Set<any>();
  const interactionOwners = new Map<any, any>();
  const { past, future } = savedState;
  // Proof is intentionally coordinator-local. Old or recovered history entries
  // have no proof and use the conservative board-wide guard.
  const historyCommentScopeProofs = new WeakMap();
  const MAX_HISTORY_REPLY_SCOPES = 20000;
  const pendingTaskCutSettlements = new Map<any, any>();
  // Async operations share these fields. Read them again after each await.
  const state = {
    protocolBlocked,
    viewedBoardKey: null as string | null,
    flight: savedState.flight,
    ...initialCoordinatorStatus(parsedSaved, saved, protocolBlocked),
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    retryAt: 0,
    attempts: 0,
    running: null as Promise<void> | null,
    active: false,
    activation: 0,
    version: 0,
    historyActionVersion: 0,
    lastHistoryAction: null as { version: number; sourceMutationId: string; mutationId: string } | null,
    quickNotesVersion: 0,
    labelCatalogVersion: 0,
    historyBusy: false,
    historyDraftGuard: null as ((request: any) => unknown) | null,
    historyBlockMessage: '',
    historyActionBusy: false,
    preparingConversion: false,
    recovering: false,
    discardingForReload: false,
    protocolCheckGeneration: 0,
    checkpointTimer: null as ReturnType<typeof setTimeout> | null,
    lastCheckpointAt: 0,
    itemRecovery: null as { board: any; index: number; prefix: string; suffix: string } | null
  };
  const conversionPending = () => state.preparingConversion || Boolean(state.flight?.body?.operations?.some((operation: any) => [COLUMN_CONVERSION_OPERATION, NOTE_CONVERT_TYPE_OPERATION].includes(operation.type)));
  return {
    pendingTaskCutSettlements, past, state, actor, boards, dirtyBoardIds, recoveryInvalid,
    storageReadable, interactionTokens, listeners, storageKey, recoveryRuntimeId, future,
    interactionOwners, recentBoards, deltaItemArrays, MAX_HISTORY_REPLY_SCOPES,
    historyCommentScopeProofs, operationTransport, onUnauthorized, legacyRecoveryRecords,
    invalidRecoveryRaw, legacyStorageReadError, conversionPending,
    saved
  };
}

export type CoordinatorRuntime = ReturnType<typeof createCoordinatorRuntime>;
