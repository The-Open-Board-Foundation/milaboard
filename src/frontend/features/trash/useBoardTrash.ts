import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { parseRecoveryEnvelope } from '../boards/recovery';
import { getOwnerPreviewTrashDraftInventory, ownerPreviewRecordAffectedByPurge } from '../public-sharing/ownerPreviewTrashRecovery';
import { createdItemIdsFromRequest, listOwnerPreviewFeedbackArchives, parseArchivedRaw } from '../public-sharing/ownerPreviewFeedbackArchive';
import { itemSection } from '../../../shared/domain/itemSections';
import { boardPathFor, boardTrashPath, trashPath } from '../../../shared/api/routes';

const GLOBAL_MINE = 'mine';
const CURRENT_OTHERS = 'others';
const recoveryItemContent = (item: any) => ({
  id: item.id,
  type: item.type,
  x: item.x,
  y: item.y,
  section: itemSection({ section: item.section }),
  data: item.data
});
const recoveryBoardHasPendingChanges = (envelope: any, boardKey: any, board: any) => {
  if (JSON.stringify(board.baseline.map(recoveryItemContent))
      !== JSON.stringify(board.desired.map(recoveryItemContent))) return true;
  const flight = envelope.flight;
  return Boolean(flight && (Object.hasOwn(flight.captured, boardKey)
    || Object.hasOwn(flight.body?.boardRevisions || {}, board.stableId)));
};
const archiveTouchesPurgeTargets = (envelope: any, affectedBoardIds: any) => envelope.boards.some(([boardKey, board]: any) => (
  affectedBoardIds.has(board.stableId) && recoveryBoardHasPendingChanges(envelope, boardKey, board)
));
const recoveryArchiveBlockMessage = 'Saved board recovery could not be checked safely. Review or export the recovery archive before emptying Trash.';
const stableBoardIdForScope = (scope: any) => {
  const stableBoardId = scope.startsWith('shared:') ? scope.slice('shared:'.length) : scope;
  return /^[0-9A-Za-z_-]{1,128}$/.test(stableBoardId) ? stableBoardId : null;
};
const PREVIEW_ARCHIVE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const PREVIEW_ARCHIVE_KINDS = new Set<any>(['comment', 'draw', 'reply', 'reaction', 'edit']);
const validPurgeArchiveRecord = (record: any, actorId: any) => Boolean(record) && record.invalid === false
  && record.actorId === actorId
  && PREVIEW_ARCHIVE_ID_PATTERN.test(record.rootId || '') && PREVIEW_ARCHIVE_ID_PATTERN.test(record.boardId || '')
  && PREVIEW_ARCHIVE_KINDS.has(record.kind) && typeof record.raw === 'string'
  && typeof record.runtimeId === 'string' && Boolean(record.runtimeId)
  && Number.isSafeInteger(record.generation) && record.generation >= 1;
const purgeArchiveTarget = (record: any, parsed: any) => {
  if (record.kind === 'reply') {
    return typeof record.scopeId === 'string' ? { itemId: parsed.draft?.threadId || record.scopeId } : record.scopeId;
  }
  if (record.kind === 'reaction') return record.scopeId;
  if (record.kind === 'edit') return record.scopeId || { itemId: record.threadId };
  return null;
};
const readPurgeArchiveRecord = (record: any, actorId: any) => {
  if (!validPurgeArchiveRecord(record, actorId)) return null;
  const parsed = parseArchivedRaw(record.raw, actorId, record.rootId, record.boardId, record.kind,
    record.kind === 'edit' ? record.scopeId : record.scopeId ?? null, record.threadId, record.messageId);
  if (parsed.invalid) return null;
  const createdItemIds = createdItemIdsFromRequest(parsed.request);
  if (createdItemIds.some((id: any) => !PREVIEW_ARCHIVE_ID_PATTERN.test(id || ''))) return null;
  return { rootId: record.rootId, boardId: record.boardId, kind: record.kind,
    target: purgeArchiveTarget(record, parsed), createdItemIds };
};
const getOwnerPreviewArchivePurgeRecords = (records: any, actorId: any) => {
  if (!Array.isArray(records)) return null;
  const output: any[] = [];
  for (const record of records) {
    const entry = readPurgeArchiveRecord(record, actorId);
    if (!entry) return null;
    output.push(entry);
  }
  return output;
};
const trashPageQuery = (requestTab: any, cursor: any) => {
  const params = new URLSearchParams();
  if (requestTab === CURRENT_OTHERS) params.set('deletedBy', 'others');
  if (cursor) params.set('cursor', cursor);
  return params.size ? `?${params.toString()}` : '';
};
const appendTrashPage = (current: any[], page: any[]) => {
  const seen = new Set<any>(current.map((entry: any) => entry?.id).filter((id): boolean => typeof id === 'string'));
  return [...current, ...page.filter((entry: any) => typeof entry?.id !== 'string' || !seen.has(entry.id) && seen.add(entry.id))];
};

const COMMENT_DRAFTS_UNREADABLE = 'Saved comment reply drafts could not be checked. Restore browser storage before emptying Trash.';
const COMMENT_DRAFTS_UNSAFE = 'Saved comment reply drafts could not be checked safely. Restore browser storage before emptying Trash.';
const COMMENT_DRAFTS_INVALID = 'Saved comment reply drafts could not be checked safely. Restore browser storage or resolve the invalid draft before emptying Trash.';
const PREVIEW_ACTOR_MISSING = 'Saved Preview feedback could not be checked because the authenticated user ID is unavailable.';
const PREVIEW_DRAFTS_INVALID = 'Saved Preview feedback could not be checked safely. Restore browser storage or resolve the invalid feedback record before emptying Trash.';
const PREVIEW_ARCHIVE_UNREADABLE = 'Saved Preview feedback archive could not be checked safely. Restore browser storage before emptying Trash.';
const PREVIEW_ARCHIVE_INVALID = 'Saved Preview feedback archive could not be checked safely. Restore browser storage or resolve the invalid feedback record before emptying Trash.';
const RECOVERY_COPY_BLOCK = 'Empty Trash is blocked because a board recovery copy may contain changes for an entry selected for deletion. Open Board recovery archives, inspect the copy, and compare it with the current board. The check covers supported text changes only. Download the copy if you are unsure. Delete it only after you confirm you do not need its contents.';

const commentEditorBusy = (isCommentEditorActive: any) => typeof isCommentEditorActive !== 'function' || isCommentEditorActive();
const commentDraftReaderAvailable = (commentDraftActor: any, editorDraftRecovery: any) => Boolean(commentDraftActor)
  && editorDraftRecovery?.actor === commentDraftActor
  && typeof editorDraftRecovery?.canReadCommentReplyDraftStorage === 'function'
  && typeof editorDraftRecovery?.getCommentReplyDraftInventory === 'function'
  && editorDraftRecovery.canReadCommentReplyDraftStorage();
const readCommentDraftInventory = (editorDraftRecovery: any, readFailure: string): any => {
  let inventory;
  try { inventory = editorDraftRecovery.getCommentReplyDraftInventory(); }
  catch { return { block: readFailure }; }
  if (!inventory || inventory.complete !== true || !Array.isArray(inventory.scopes)) return { block: COMMENT_DRAFTS_INVALID };
  return { inventory };
};
const recheckCommentDraftInventory = (isCommentEditorActive: any, editorDraftRecovery: any) => {
  if (commentEditorBusy(isCommentEditorActive) || !editorDraftRecovery.canReadCommentReplyDraftStorage()) {
    return { block: COMMENT_DRAFTS_UNSAFE };
  }
  return readCommentDraftInventory(editorDraftRecovery, COMMENT_DRAFTS_UNSAFE);
};
const readPreviewDraftInventory = (previewActorId: any) => {
  const inventory = getOwnerPreviewTrashDraftInventory(previewActorId);
  return inventory.complete && Array.isArray(inventory.records) ? inventory : null;
};
const readPreviewArchiveRecords = async (previewActorId: any): Promise<any> => {
  let previewArchives;
  try { previewArchives = await listOwnerPreviewFeedbackArchives(previewActorId); }
  catch { return { block: PREVIEW_ARCHIVE_UNREADABLE }; }
  const records = getOwnerPreviewArchivePurgeRecords(previewArchives, previewActorId);
  return records ? { records } : { block: PREVIEW_ARCHIVE_INVALID };
};
const readRecoveryArchiveList = async (operationCoordinator: any) => {
  if (typeof operationCoordinator?.listRecoveryArchives !== 'function') return null;
  let recoveryArchives;
  try { recoveryArchives = await operationCoordinator.listRecoveryArchives(); }
  catch { return null; }
  return Array.isArray(recoveryArchives) ? recoveryArchives : null;
};
const readInitialPurgeDraftSources = async ({ commentDraftActor, editorDraftRecovery, isCommentEditorActive, previewActorId }: any): Promise<any> => {
  if (commentEditorBusy(isCommentEditorActive)) return { block: 'Finish or save the active comment reply before emptying Trash.' };
  if (!commentDraftReaderAvailable(commentDraftActor, editorDraftRecovery)) return { block: COMMENT_DRAFTS_UNREADABLE };
  const comments = readCommentDraftInventory(editorDraftRecovery, COMMENT_DRAFTS_UNREADABLE);
  if (comments.block) return comments;
  if (typeof previewActorId !== 'string' || !previewActorId) return { block: PREVIEW_ACTOR_MISSING };
  if (!readPreviewDraftInventory(previewActorId)) return { block: PREVIEW_DRAFTS_INVALID };
  const archives = await readPreviewArchiveRecords(previewActorId);
  return archives.block ? archives : {};
};
/** Read every saved draft source twice around the async archive reads so late writes still block the purge. */
const readPurgeDraftSources = async (context: any): Promise<any> => {
  const { editorDraftRecovery, isCommentEditorActive, operationCoordinator, previewActorId } = context;
  const initial = await readInitialPurgeDraftSources(context);
  if (initial.block) return initial;
  const recoveryArchives = await readRecoveryArchiveList(operationCoordinator);
  if (!recoveryArchives) return { block: recoveryArchiveBlockMessage };
  const freshComments = recheckCommentDraftInventory(isCommentEditorActive, editorDraftRecovery);
  if (freshComments.block) return freshComments;
  if (!readPreviewDraftInventory(previewActorId)) return { block: PREVIEW_DRAFTS_INVALID };
  const archives = await readPreviewArchiveRecords(previewActorId);
  if (archives.block) return archives;
  const latestComments = recheckCommentDraftInventory(isCommentEditorActive, editorDraftRecovery);
  if (latestComments.block) return latestComments;
  const previewInventory = readPreviewDraftInventory(previewActorId);
  if (!previewInventory) return { block: PREVIEW_DRAFTS_INVALID };
  return { recoveryArchives, inventory: latestComments.inventory, previewRecords: previewInventory.records,
    previewArchiveRecords: archives.records };
};
const validPurgeRoot = (root: any) => Boolean(root) && typeof root.boardScope === 'string' && Boolean(root.boardScope)
  && typeof root.itemId === 'string' && Boolean(root.itemId)
  && (root.containerId === null || typeof root.containerId === 'string' && Boolean(root.containerId));
const validPurgeDraftTargets = (targets: any) => Boolean(targets) && targets.complete === true
  && Array.isArray(targets.roots) && Array.isArray(targets.boardScopes)
  && targets.roots.every(validPurgeRoot)
  && targets.boardScopes.every((scope: any) => typeof scope === 'string' && Boolean(scope));
const purgeAffectedBoardIds = (targets: any) => {
  const affectedBoardIds = new Set<any>();
  for (const scope of [...targets.boardScopes, ...targets.roots.map((root: any) => root.boardScope)]) {
    const stableBoardId = stableBoardIdForScope(scope);
    if (!stableBoardId) return null;
    affectedBoardIds.add(stableBoardId);
  }
  return affectedBoardIds;
};
const validRecoveryArchiveRecord = (record: any, commentDraftActor: any) => Boolean(record)
  && record.actorId === commentDraftActor && typeof record.runtimeId === 'string'
  && Boolean(record.runtimeId) && Number.isSafeInteger(record.generation) && record.generation >= 1
  && record.id === JSON.stringify([record.actorId, record.runtimeId])
  && typeof record.updatedAt === 'string' && typeof record.raw === 'string';
const recoveryArchivesBlock = (recoveryArchives: any[], commentDraftActor: any, affectedBoardIds: any) => {
  for (const record of recoveryArchives) {
    if (!validRecoveryArchiveRecord(record, commentDraftActor)) return recoveryArchiveBlockMessage;
    const parsed = parseRecoveryEnvelope(record.raw);
    if (parsed.error || !parsed.envelope) return recoveryArchiveBlockMessage;
    if (archiveTouchesPurgeTargets(parsed.envelope, affectedBoardIds)) return RECOVERY_COPY_BLOCK;
  }
  return '';
};
const affectedCommentDraftScopes = (inventory: any, targets: any) => {
  const rootKey = (root: any) => `${root.boardScope}\u0000${root.itemId}`;
  const topLevelRootKeys = new Set<any>(targets.roots.filter((root: any) => root.containerId === null).map(rootKey));
  const nestedHostKeys = new Set<any>(targets.roots.filter((root: any) => root.containerId !== null).map(rootKey));
  const removedBoards = new Set<any>(targets.boardScopes);
  return inventory.scopes.filter((scope: any) => removedBoards.has(scope.boardScope)
    || topLevelRootKeys.has(`${scope.boardScope}\u0000${scope.rootItemId}`)
    || nestedHostKeys.has(`${scope.boardScope}\u0000${scope.hostItemId}`));
};
const purgeTargetDraftBlock = (targets: any, sources: any, commentDraftActor: any) => {
  const { recoveryArchives, inventory, previewRecords, previewArchiveRecords } = sources;
  if (!validPurgeDraftTargets(targets)) {
    const hasSavedWork = recoveryArchives.length || inventory.scopes.length || previewRecords.length
      || previewArchiveRecords.length;
    return hasSavedWork ? recoveryArchiveBlockMessage : '';
  }
  const affectedBoardIds = purgeAffectedBoardIds(targets);
  if (!affectedBoardIds) return recoveryArchiveBlockMessage;
  const recoveryBlock = recoveryArchivesBlock(recoveryArchives, commentDraftActor, affectedBoardIds);
  if (recoveryBlock) return recoveryBlock;
  const affected = affectedCommentDraftScopes(inventory, targets);
  const affectsPreviewPurge = (record: any) => ownerPreviewRecordAffectedByPurge(record, targets)
    || targets.boardScopes.includes(record.rootId);
  const affectedPreview = [...previewRecords.filter(affectsPreviewPurge), ...previewArchiveRecords.filter(affectsPreviewPurge)];
  if (affected.length) {
    return `Empty Trash is blocked because ${affected.length} saved comment reply ${affected.length === 1 ? 'draft belongs' : 'drafts belong'} to an entry selected for permanent deletion. Cancel, restore each affected entry or board, open it, and resolve the draft. The saved drafts are unchanged.`;
  }
  if (affectedPreview.length) {
    return `Empty Trash is blocked because ${affectedPreview.length} saved Preview feedback ${affectedPreview.length === 1 ? 'draft or request affects' : 'drafts or requests affect'} an entry selected for permanent deletion. Cancel, restore the item or board, return to Preview, and resolve its saved feedback. The saved records are unchanged.`;
  }
  return '';
};

const readablePurgePlan = (plan: any) => typeof plan?.fingerprint === 'string'
  && Number.isSafeInteger(plan.count) && Number.isSafeInteger(plan.blockedCount);
const purgePlanMatches = (latest: any, shownPlan: any, coordinator: any) => latest?.fingerprint === shownPlan.fingerprint
  && latest?.count === shownPlan.count && latest?.blockedCount === shownPlan.blockedCount
  && !shownPlan.stale
  && !(typeof coordinator?.changeVersion === 'number' && coordinator.changeVersion !== shownPlan.version);
const purgeBlockedMessage = (blockedCount: any) => (blockedCount
  ? `${blockedCount} item${blockedCount === 1 ? '' : 's'} could not be permanently deleted because they are read-only.`
  : '');
const stringIds = (value: any) => (Array.isArray(value) ? value.filter((id: any) => typeof id === 'string' && id) : []);
const TRASHED_BOARD_ACCESS = { readOnly: true, trashed: true };
const getTrashRequestError = (cause: any, fallback: string, onUnauthorized: any) => {
  if (cause.status === 401) onUnauthorized?.();
  return cause?.message || fallback;
};

const validInitialPurgePlan = (plan: any) => readablePurgePlan(plan) && !(plan.count < 0 || plan.blockedCount < 0);

const shouldIgnoreTrashRequestError = (cause: any, signal: AbortSignal, isCurrent: () => boolean) =>
  !isCurrent() || signal.aborted || cause?.name === 'AbortError';

const isRefreshedBoardCurrent = (board: any, namespace: string, id: string) => {
  const returnedId = namespace === 'shared' ? board?.sharedBoardId || board?.boardId : board?.boardId;
  return returnedId === id && !board?.trashed;
};

const refreshPurgedBoard = async (coordinator: any, key: string, id: string, { isPurgeCurrent, onUnauthorized }: any) => {
  const namespace = key.startsWith('shared:') ? 'shared' : 'owner';
  try {
    const fresh = await api.get(boardPathFor(namespace === 'shared', id), { cache: 'no-store' });
    if (isRefreshedBoardCurrent(fresh, namespace, id)) await coordinator.applyRemotePayload?.(key, fresh);
    else coordinator.setBoardAccess?.(key, null, TRASHED_BOARD_ACCESS);
  } catch (cause: any) {
    if (cause.status === 401 && isPurgeCurrent()) onUnauthorized?.();
    if (cause.status === 403 || cause.status === 404) coordinator.setBoardAccess?.(key, null, TRASHED_BOARD_ACCESS);
  }
};
const refreshBoardsAfterPurge = async (result: any, coordinator: any, context: any) => {
  const affected = stringIds(result?.affectedBoardIds);
  const removed = new Set<any>(stringIds(result?.removedBoardIds));
  const invalidated = [...new Set<any>([...affected, ...removed])];
  coordinator?.invalidateHistoryForBoards?.(invalidated);
  for (const id of invalidated) {
    for (const key of [id, `shared:${id}`]) {
      if (removed.has(id)) {
        coordinator?.setBoardAccess?.(key, null, TRASHED_BOARD_ACCESS);
        continue;
      }
      if (context.isIdentityCurrent() && affected.includes(id) && coordinator?.getBoard?.(key)) {
        await refreshPurgedBoard(coordinator, key, id, context);
      }
    }
  }
};

const findRestorableEntry = (entries: any[], trashItemId: string, destination: any) => {
  const selected: any = entries.find((entry: any) => entry?.id === trashItemId
    && (destination ? entry.canDragRestore === true : entry.canRestore === true));
  if (!selected || typeof selected.boardId !== 'string' || !selected.boardId
    || (selected.namespace !== 'owner' && selected.namespace !== 'shared')) return null;
  return selected;
};
const validRestoreDestination = (destination: any, namespace: string, boardId: any) => destination.namespace === namespace
  && destination.boardId === boardId
  && ['canvas', 'unsorted'].includes(destination.section)
  && Number.isFinite(destination.x) && Number.isFinite(destination.y)
  && (destination.containerId === undefined || (typeof destination.containerId === 'string' && Boolean(destination.containerId)))
  && (destination.position === undefined || (Number.isSafeInteger(destination.position) && destination.position >= 0));
const restoreDestinationOption = (destination: any, key: string, boardId: any, namespace: string) => ({
  key,
  boardId,
  namespace,
  section: destination.section,
  x: destination.x,
  y: destination.y,
  ...(destination.containerId ? { containerId: destination.containerId } : {}),
  ...(destination.position !== undefined ? { position: destination.position } : {})
});
const assertRestorableBoard = (fresh: any, namespace: any, boardId: any) => {
  const returnedId = namespace === 'shared' ? fresh?.sharedBoardId || fresh?.boardId : fresh?.boardId;
  if (returnedId !== boardId) throw new Error('The original board changed. Reload the trash list.');
  if (fresh?.readOnly || fresh?.trashed
      || (namespace === 'shared' && !['owner', 'editor'].includes(fresh?.accessRole))) {
    throw new Error('The board is no longer available for restore. Reload the trash list.');
  }
};
const loadRestoreBoard = async (operationCoordinator: any, namespace: any, boardId: any, { signal, isRestoreCurrent }: any) => {
  if (!isRestoreCurrent()) return null;
  const fresh = await api.get(boardPathFor(namespace === 'shared', boardId), {
    signal,
    cache: 'no-store'
  });
  if (!isRestoreCurrent()) return null;
  assertRestorableBoard(fresh, namespace, boardId);
  const key = namespace === 'shared' ? `shared:${boardId}` : boardId;
  if (typeof operationCoordinator.getBoard !== 'function' || !operationCoordinator.getBoard(key)) {
    operationCoordinator.registerBoard(key, fresh);
  } else {
    if (typeof operationCoordinator.applyRemotePayload !== 'function') {
      throw new Error('The board cannot be refreshed for restore.');
    }
    await operationCoordinator.applyRemotePayload(key, fresh);
  }
  if (!isRestoreCurrent()) return null;
  return { key, fresh };
};

export function useBoardTrash({ identityKey, boardId, stableBoardId, shared = false, enabled = false, operationCoordinator,
  editorDraftRecovery, commentDraftActor, previewActorId, isCommentEditorActive, onUnauthorized }: any) {
  const [tab, setTab] = useState(GLOBAL_MINE);
  const [entries, setEntries] = useState([]);
  const [totalCount, setTotalCount] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<any>(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [purgePlan, setPurgePlan] = useState<any>(null);
  const [isPurging, setIsPurging] = useState(false);
  const [purgeError, setPurgeError] = useState('');
  const generationRef = useRef(0);
  const currentIdentityRef = useRef(identityKey);
  const enabledRef = useRef(enabled);
  const tabRef = useRef(tab);
  const cursorRef = useRef(null);
  const busyIdRef = useRef<any>(null);
  const loadMorePendingRef = useRef(false);
  const restoreTokenRef = useRef(0);
  const busyTokenRef = useRef<any>(null);
  const requestControllerRef = useRef<any>(null);
  const restoreControllerRef = useRef<any>(null);
  const purgeControllerRef = useRef<any>(null);
  const purgeTokenRef = useRef(0);
  const purgingRef = useRef(false);
  const purgeCommitDispatchedRef = useRef(false);
  const purgeInteractionRef = useRef(null);
  const purgePlanRef = useRef<any>(null);
  const boardRouteId = shared ? stableBoardId || boardId : boardId;
  const currentBoardEndpoint = boardTrashPath(shared, boardRouteId);

  useLayoutEffect(() => {
    currentIdentityRef.current = identityKey;
    enabledRef.current = enabled;
    tabRef.current = tab;
  }, [identityKey, enabled, tab]);

  const isCurrent = useCallback((generation: any, identity: any, requestTab: any) =>
    generationRef.current === generation
      && currentIdentityRef.current === identity
      && tabRef.current === requestTab
      && enabledRef.current,
  []);

  const applyTrashPage = useCallback((payload: any, append: boolean) => {
    const page = Array.isArray(payload?.entries) ? payload.entries : [];
    setEntries(current => (append ? appendTrashPage(current, page) : page));
    setTotalCount(Number.isSafeInteger(payload?.totalCount) ? payload.totalCount : null);
    cursorRef.current = typeof payload?.nextCursor === 'string' && payload.nextCursor ? payload.nextCursor : null;
    setNextCursor(cursorRef.current);
  }, []);

  const fetchPage = useCallback(async ({ generation, identity, requestTab, cursor = null, append = false }: any) => {
    const setPageLoading = append ? setIsLoadingMore : setIsLoading;
    setPageLoading(true);
    setError('');
    const controller = new AbortController();
    requestControllerRef.current?.abort();
    restoreControllerRef.current?.abort();
    requestControllerRef.current = controller;
    try {
      const base = requestTab === GLOBAL_MINE ? trashPath : currentBoardEndpoint;
      const query = trashPageQuery(requestTab, cursor);
      const payload = await api.get(`${base}${query}`, { signal: controller.signal, cache: 'no-store' });
      if (!isCurrent(generation, identity, requestTab)) return false;
      applyTrashPage(payload, append);
      return true;
    } catch (cause: any) {
      if (shouldIgnoreTrashRequestError(cause, controller.signal, () => isCurrent(generation, identity, requestTab))) return false;
      setError(getTrashRequestError(cause, 'Trash could not be loaded.', onUnauthorized));
      return false;
    } finally {
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      if (isCurrent(generation, identity, requestTab)) setPageLoading(false);
    }
  }, [applyTrashPage, currentBoardEndpoint, isCurrent, onUnauthorized]);

  useEffect(() => {
    const generation = ++generationRef.current;
    const identity = identityKey;
    const requestTab = tab;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    cursorRef.current = null;
    loadMorePendingRef.current = false;
    // Clear the old tab before its replacement request can finish.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEntries([]);
    setTotalCount(null);
    setNextCursor(null);
    setError('');
    setBusyId(null);
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    busyIdRef.current = null;
    busyTokenRef.current = null;
    restoreTokenRef.current += 1;
    setIsLoadingMore(false);
    if (!enabled) {
      setIsLoading(false);
      purgeTokenRef.current += 1;
      if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
      purgePlanRef.current = null;
      setPurgePlan(null);
      return () => {
        if (generationRef.current === generation) generationRef.current += 1;
      };
    }
    void fetchPage({ generation, identity, requestTab });
    return () => {
      requestControllerRef.current?.abort();
      restoreControllerRef.current?.abort();
      purgeTokenRef.current += 1;
      if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
      purgePlanRef.current = null;
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [enabled, fetchPage, identityKey, tab]);

  const onSelectTab = useCallback((nextTab: any) => {
    if (nextTab !== GLOBAL_MINE && nextTab !== CURRENT_OTHERS || nextTab === tabRef.current) return;
    generationRef.current += 1;
    tabRef.current = nextTab;
    requestControllerRef.current?.abort();
    restoreControllerRef.current?.abort();
    purgeTokenRef.current += 1;
    if (!purgeCommitDispatchedRef.current) {
      purgeControllerRef.current?.abort();
      purgeControllerRef.current = null;
    }
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    // Invalidate restore work that has not yet submitted a coordinator write.
    restoreTokenRef.current += 1;
    busyTokenRef.current = null;
    busyIdRef.current = null;
    setBusyId(null);
    setTab(nextTab);
  }, []);

  const onReload = useCallback(() => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current) return Promise.resolve(false);
    const generation = ++generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    requestControllerRef.current?.abort();
    cursorRef.current = null;
    loadMorePendingRef.current = false;
    setIsLoadingMore(false);
    setEntries([]);
    setTotalCount(null);
    setNextCursor(null);
    return fetchPage({ generation, identity, requestTab });
  }, [fetchPage]);

  const purgePath = useCallback((requestTab: any, action: any) => {
    const base = requestTab === GLOBAL_MINE ? trashPath : currentBoardEndpoint;
    return `${base}/${action}${trashPageQuery(requestTab, null)}`;
  }, [currentBoardEndpoint]);

  const canStartPurge = useCallback(async (coordinator: any) => {
    if (!coordinator || typeof coordinator.flush !== 'function') throw new Error('Trash cannot be emptied while board changes are unavailable.');
    if (coordinator.status === 'conflict') throw new Error(coordinator.error || 'Resolve the board conflict before emptying trash.');
    if (coordinator.status !== 'saved' || coordinator.hasPending) await coordinator.flush();
    if (coordinator.status !== 'saved' || coordinator.hasPending || coordinator.status === 'conflict') {
      throw new Error(coordinator.error || 'Wait for board changes to save before emptying trash.');
    }
  }, []);

  const getPurgeDraftBlock = useCallback(async (targets: any) => {
    const sources = await readPurgeDraftSources({ commentDraftActor, editorDraftRecovery, isCommentEditorActive,
      operationCoordinator, previewActorId });
    if (sources.block) return sources.block;
    return purgeTargetDraftBlock(targets, sources, commentDraftActor);
  }, [commentDraftActor, editorDraftRecovery, isCommentEditorActive, operationCoordinator, previewActorId]);

  const requestPurgePlan = useCallback(async () => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current) return false;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const token = ++purgeTokenRef.current;
    const isPlanCurrent = () => isCurrent(generation, identity, requestTab) && purgeTokenRef.current === token;
    const controller = new AbortController();
    if (!purgeCommitDispatchedRef.current) purgeControllerRef.current?.abort();
    purgeControllerRef.current = controller;
    purgingRef.current = true;
    setIsPurging(true);
    setPurgeError('');
    try {
      await canStartPurge(operationCoordinator);
      if (!isPlanCurrent()) return false;
      const result = await api.get(purgePath(requestTab, 'purge-plan'), { signal: controller.signal, cache: 'no-store' });
      if (!isPlanCurrent()) return false;
      if (!validInitialPurgePlan(result)) throw new Error('The trash plan could not be read. Reload trash and try again.');
      const plan = { ...result, stale: false, version: operationCoordinator?.changeVersion };
      purgePlanRef.current = plan;
      setPurgePlan(plan);
      return true;
    } catch (cause: any) {
      if (shouldIgnoreTrashRequestError(cause, controller.signal, isPlanCurrent)) return false;
      setPurgeError(getTrashRequestError(cause, 'The trash plan could not be read.', onUnauthorized));
      return false;
    } finally {
      if (purgeControllerRef.current === controller) purgeControllerRef.current = null;
      purgingRef.current = false;
      setIsPurging(false);
    }
  }, [canStartPurge, isCurrent, onUnauthorized, operationCoordinator, purgePath]);

  const cancelPurge = useCallback(() => {
    if (purgeCommitDispatchedRef.current) return;
    purgeTokenRef.current += 1;
    purgeControllerRef.current?.abort();
    purgeControllerRef.current = null;
    purgePlanRef.current = null;
    setPurgePlan(null);
    setPurgeError('');
    void onReload();
  }, [onReload]);

  const showPurgePlan = useCallback((plan: any) => {
    purgePlanRef.current = plan;
    setPurgePlan(plan);
  }, []);

  const blockPurge = useCallback((message: string, plan: any = undefined) => {
    if (plan) showPurgePlan(plan);
    setPurgeError(message);
    return false;
  }, [showPurgePlan]);

  const draftsAllowPurge = useCallback(async (latest: any, isPurgeCurrent: () => boolean) => {
    const draftBlock = await getPurgeDraftBlock(latest.draftScopeTargets);
    if (!isPurgeCurrent()) return false;
    return draftBlock ? blockPurge(draftBlock) : true;
  }, [blockPurge, getPurgeDraftBlock]);

  const preparePurge = useCallback(async (shownPlan: any, { capturedCoordinator, isPurgeCurrent, controller, requestTab }: any) => {
    const boardVersionUnchanged = (latest: any) => capturedCoordinator?.changeVersion === shownPlan.version
      || blockPurge('The board changed. Review the trash plan again before you continue.',
        { ...latest, stale: true, version: capturedCoordinator?.changeVersion });
    await canStartPurge(capturedCoordinator);
    if (!isPurgeCurrent()) return null;
    const latest = await api.get(purgePath(requestTab, 'purge-plan'), { signal: controller.signal, cache: 'no-store' });
    if (!isPurgeCurrent()) return null;
    if (!purgePlanMatches(latest, shownPlan, capturedCoordinator)) {
      return blockPurge('The trash changed. Review the updated count before you continue.',
        readablePurgePlan(latest) ? { ...latest, stale: false, version: capturedCoordinator?.changeVersion } : undefined) || null;
    }
    if (!await draftsAllowPurge(latest, isPurgeCurrent)) return null;
    await canStartPurge(capturedCoordinator);
    if (!isPurgeCurrent() || !boardVersionUnchanged(latest) || !isPurgeCurrent()) return null;
    if (!await draftsAllowPurge(latest, isPurgeCurrent)) return null;
    return boardVersionUnchanged(latest) ? latest : null;
  }, [blockPurge, canStartPurge, draftsAllowPurge, purgePath]);

  const reportPurgeFailure = useCallback((cause: any) => {
    if (cause.status === 401) onUnauthorized?.();
    if (cause.status === 409) {
      showPurgePlan(null);
      setPurgeError('The trash changed before it could be emptied. Review the new plan and try again.');
    } else setPurgeError(cause?.message || 'Trash could not be emptied.');
  }, [onUnauthorized, showPurgePlan]);

  const settlePurge = useCallback((controller: AbortController, capturedCoordinator: any) => {
    if (purgeControllerRef.current === controller) purgeControllerRef.current = null;
    purgingRef.current = false;
    setIsPurging(false);
    if (purgeCommitDispatchedRef.current) {
      if (purgeInteractionRef.current) capturedCoordinator?.endInteraction?.(purgeInteractionRef.current);
      purgeInteractionRef.current = null;
      purgeCommitDispatchedRef.current = false;
    }
  }, []);

  const confirmPurge = useCallback(async () => {
    const shownPlan: any = purgePlanRef.current;
    if (!shownPlan || !enabledRef.current || busyIdRef.current || purgingRef.current) return false;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const token = purgeTokenRef.current;
    const capturedCoordinator = operationCoordinator;
    const isPurgeCurrent = () => isCurrent(generation, identity, requestTab) && purgeTokenRef.current === token;
    const controller = new AbortController();
    purgeControllerRef.current?.abort();
    purgeControllerRef.current = controller;
    purgingRef.current = true;
    purgeCommitDispatchedRef.current = false;
    setIsPurging(true);
    setPurgeError('');
    try {
      if (!await preparePurge(shownPlan, { capturedCoordinator, isPurgeCurrent, controller, requestTab })) return false;
      // The server may commit after this request is sent, even if the popup closes.
      if (typeof capturedCoordinator?.beginInteraction === 'function') {
        purgeInteractionRef.current = capturedCoordinator.beginInteraction();
      }
      purgeCommitDispatchedRef.current = true;
      const result = await api.post(purgePath(requestTab, 'empty'), { fingerprint: shownPlan.fingerprint }, { signal: controller.signal });
      await refreshBoardsAfterPurge(result, capturedCoordinator, {
        isIdentityCurrent: () => currentIdentityRef.current === identity, isPurgeCurrent, onUnauthorized });
      if (!isPurgeCurrent()) return true;
      showPurgePlan(null);
      setPurgeError(purgeBlockedMessage(result?.blockedCount));
      purgingRef.current = false;
      setIsPurging(false);
      return await onReload();
    } catch (cause: any) {
      if (shouldIgnoreTrashRequestError(cause, controller.signal, isPurgeCurrent)) return false;
      reportPurgeFailure(cause);
      return false;
    } finally {
      settlePurge(controller, capturedCoordinator);
    }
  }, [isCurrent, onReload, onUnauthorized, operationCoordinator, preparePurge, purgePath, reportPurgeFailure, settlePurge, showPurgePlan]);

  useEffect(() => {
    if (!purgePlan || typeof operationCoordinator?.subscribe !== 'function') return undefined;
    const version = purgePlan.version;
    return operationCoordinator.subscribe(() => {
      if (purgeCommitDispatchedRef.current) return;
      if (operationCoordinator.changeVersion !== version && purgePlanRef.current && !purgePlanRef.current.stale) {
        const stale = { ...purgePlanRef.current, stale: true };
        purgePlanRef.current = stale;
        setPurgePlan(stale);
      }
    });
  }, [operationCoordinator, purgePlan]);

  const onLoadMore = useCallback(() => {
    if (!enabledRef.current || !cursorRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current || loadMorePendingRef.current) return Promise.resolve(false);
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    loadMorePendingRef.current = true;
    return fetchPage({ generation, identity, requestTab, cursor: cursorRef.current, append: true })
      .finally(() => {
        if (generationRef.current === generation && currentIdentityRef.current === identity && tabRef.current === requestTab) {
          loadMorePendingRef.current = false;
        }
      });
  }, [fetchPage]);

  useEffect(() => {
    if (!enabled || typeof operationCoordinator?.subscribe !== 'function'
        || typeof operationCoordinator?.changeVersion !== 'number') return undefined;
    let previousVersion = operationCoordinator.changeVersion;
    return operationCoordinator.subscribe(() => {
      const nextVersion = operationCoordinator.changeVersion;
      if (nextVersion === previousVersion) return;
      previousVersion = nextVersion;
      if (enabledRef.current && !busyIdRef.current && !purgingRef.current && !purgePlanRef.current && !purgeCommitDispatchedRef.current
          && operationCoordinator.status === 'saved' && !operationCoordinator.hasPending) {
        void onReload();
      }
    });
  }, [enabled, identityKey, onReload, operationCoordinator, tab]);

  const releaseRestoreBusy = useCallback(() => {
    busyTokenRef.current = null;
    busyIdRef.current = null;
    setBusyId(null);
  }, []);

  const runRestore = useCallback(async (selected: any, trashItemId: string, destination: any, context: any) => {
    const { isRestoreCurrent, controller, restoreToken, destinationNamespace, destinationBoardId } = context;
    if (typeof operationCoordinator?.restoreTrash !== 'function') throw new Error('Trash restore is not available.');
    const loadOptions = { signal: controller.signal, isRestoreCurrent };
    const origin = await loadRestoreBoard(operationCoordinator, selected.namespace, selected.boardId, loadOptions);
    if (!origin || !isRestoreCurrent()) return false;
    const restoreOptions: any = { isCurrent: isRestoreCurrent };
    if (destination) {
      const destinationBoard = await loadRestoreBoard(operationCoordinator, destinationNamespace, destinationBoardId, loadOptions);
      if (!destinationBoard || !isRestoreCurrent()) return false;
      restoreOptions.destination = restoreDestinationOption(destination, destinationBoard.key, destinationBoardId,
        destinationNamespace);
    }
    if (!isRestoreCurrent()) return false;
    await operationCoordinator.restoreTrash(origin.key, trashItemId, restoreOptions);
    if (!isRestoreCurrent()) return false;
    if (busyTokenRef.current === restoreToken) releaseRestoreBusy();
    return await onReload();
  }, [onReload, operationCoordinator, releaseRestoreBusy]);

  const prepareRestoreTarget = useCallback((trashItemId: any, destination: any) => {
    if (!enabledRef.current || busyIdRef.current || purgingRef.current || purgePlanRef.current || typeof trashItemId !== 'string') return null;
    const selected: any = findRestorableEntry(entries, trashItemId, destination);
    if (!selected) return null;
    const destinationNamespace = shared ? 'shared' : 'owner';
    const destinationBoardId = stableBoardId || boardRouteId;
    if (destination && !validRestoreDestination(destination, destinationNamespace, destinationBoardId)) return null;
    return { selected, destinationNamespace, destinationBoardId };
  }, [boardRouteId, entries, shared, stableBoardId]);

  const restoreEntry = useCallback(async (trashItemId: any, destination: any = null) => {
    const target = prepareRestoreTarget(trashItemId, destination);
    if (!target) return false;
    const { selected, destinationNamespace, destinationBoardId } = target;
    const generation = generationRef.current;
    const identity = currentIdentityRef.current;
    const requestTab = tabRef.current;
    const restoreToken = ++restoreTokenRef.current;
    busyTokenRef.current = restoreToken;
    busyIdRef.current = trashItemId;
    setBusyId(trashItemId);
    setError('');
    const isRestoreCurrent = () => isCurrent(generation, identity, requestTab) && restoreTokenRef.current === restoreToken;
    const controller = new AbortController();
    restoreControllerRef.current?.abort();
    restoreControllerRef.current = controller;
    try {
      return await runRestore(selected, trashItemId, destination,
        { isRestoreCurrent, controller, restoreToken, destinationNamespace, destinationBoardId });
    } catch (cause: any) {
      if (shouldIgnoreTrashRequestError(cause, controller.signal, isRestoreCurrent)) return false;
      setError(getTrashRequestError(cause, 'The item could not be restored.', onUnauthorized));
      return false;
    } finally {
      if (restoreControllerRef.current === controller) restoreControllerRef.current = null;
      if (currentIdentityRef.current === identity && tabRef.current === requestTab
          && enabledRef.current && busyTokenRef.current === restoreToken) releaseRestoreBusy();
    }
  }, [isCurrent, onUnauthorized, prepareRestoreTarget, releaseRestoreBusy, runRestore]);

  const onRestore = useCallback((trashItemId: any) => restoreEntry(trashItemId), [restoreEntry]);
  const onRestoreAt = useCallback((trashItemId: any, destination: any) => restoreEntry(trashItemId, destination), [restoreEntry]);

  return {
    tab, onSelectTab, entries, totalCount, isLoading, error, busyId, onRestore, onRestoreAt, onReload,
    hasMore: Boolean(nextCursor), isLoadingMore, onLoadMore,
    purgePlan, isPurging, purgeError, onRequestPurgePlan: requestPurgePlan,
    onCancelPurge: cancelPurge, onConfirmPurge: confirmPurge,
    purgeLocked: Boolean(purgePlan || isPurging)
  };
}
