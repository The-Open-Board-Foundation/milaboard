import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api } from '../lib/api.js';

const clone = (value) => structuredClone(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const content = ({ id, type, x, y, data }) => ({ id, type, x, y, data });
const sameItems = (a, b) => equal(a.map(content), b.map(content));
const revision = (item) => item.revision;

// Apply only the fields changed after a request was sent. Server fields that
// the user did not change remain intact. Arrays (including cards) are atomic.
function overlay(base, desired, confirmed) {
  if (equal(base, desired)) return clone(confirmed);
  if (!base || !desired || !confirmed || Array.isArray(desired)
      || typeof desired !== 'object' || typeof confirmed !== 'object') return clone(desired);
  const result = { ...confirmed };
  for (const key of new Set([...Object.keys(base), ...Object.keys(desired)])) {
    if (key === 'revision' || equal(base[key], desired[key])) continue;
    if (!(key in desired)) delete result[key];
    else result[key] = overlay(base[key], desired[key], confirmed[key]);
  }
  return result;
}

function rebaseItems(captured, desired, confirmed) {
  const old = new Map(captured.map(item => [item.id, item]));
  const local = new Map(desired.map(item => [item.id, item]));
  const result = new Map(confirmed.map(item => [item.id, clone(item)]));
  for (const [id, previous] of old) {
    if (!local.has(id)) result.delete(id);
    else if (!equal(content(previous), content(local.get(id)))) {
      if (!result.has(id)) throw new Error('An edited item was deleted. Download your unsaved work.');
      result.set(id, overlay(previous, local.get(id), result.get(id)));
    }
  }
  for (const [id, item] of local) if (!old.has(id)) result.set(id, clone(item));
  const oldOrder = captured.map(item => item.id).filter(id => local.has(id));
  const newOrder = desired.map(item => item.id).filter(id => old.has(id));
  const order = equal(oldOrder, newOrder) ? confirmed.map(item => item.id) : desired.map(item => item.id);
  return [...new Set([...order, ...desired.map(item => item.id), ...result.keys()])]
    .filter(id => result.has(id)).map(id => result.get(id));
}

function diffBoard(boardId, board) {
  const old = new Map(board.baseline.map(item => [item.id, item]));
  const next = new Map(board.desired.map(item => [item.id, item]));
  const operations = [];
  board.desired.forEach((item, position) => {
    const previous = old.get(item.id);
    if (!previous) {
      operations.push({ type: 'item.create', boardId, itemId: item.id, item: content(item), position });
      return;
    }
    const changes = {};
    for (const key of ['type', 'x', 'y', 'data']) {
      if (!equal(previous[key], item[key])) changes[key] = clone(item[key]);
    }
    if (Object.keys(changes).length) operations.push({
      type: 'item.patch', boardId, itemId: item.id, changes, expectedItemRevision: revision(previous)
    });
  });
  for (const item of board.baseline) if (!next.has(item.id)) operations.push({
    type: 'item.delete', boardId, itemId: item.id, expectedItemRevision: revision(item)
  });
  if (!equal(board.baseline.map(item => item.id), board.desired.map(item => item.id))) operations.push({
    type: 'item.reorder', boardId, itemIds: board.desired.map(item => item.id), expectedBoardRevision: board.revision
  });
  return operations;
}

function compactMoves(operations, boards) {
  const deletes = new Map(operations.filter(op => op.type === 'item.delete').map(op => [op.itemId, op]));
  const consumed = new Set();
  const moves = new Map();
  for (const op of operations) {
    const source = deletes.get(op.itemId);
    if (op.type !== 'item.create' || !source || source.boardId === op.boardId) continue;
    consumed.add(source);
    moves.set(op, {
      type: 'item.move', boardId: source.boardId, toBoardId: op.boardId, itemId: op.itemId,
      expectedItemRevision: source.expectedItemRevision,
      expectedDestinationRevision: boards.get(op.boardId).revision,
      position: op.position, changes: { x: op.item.x, y: op.item.y, data: op.item.data }
    });
  }
  return operations.filter(op => !consumed.has(op)).map(op => moves.get(op) || op)
    .sort((a, b) => Number(a.type === 'item.reorder') - Number(b.type === 'item.reorder'));
}

function createCoordinator(actor, onUnauthorized) {
  const storageKey = `milaboard.operations.v2:${actor}`;
  let saved;
  try { saved = actor && JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { /* preserve in-memory work */ }
  const boards = new Map((saved?.boards || []).map(([id, board]) => [id, {
    ...board,
    shared: board.shared ?? String(id).startsWith('shared:'),
    requestId: board.requestId || (String(id).startsWith('shared:') ? (board.stableId || id) : id)
  }]));
  const listeners = new Set();
  let flight = saved?.flight || null;
  let status = saved?.status === 'conflict' ? 'conflict' : 'saved';
  let error = saved?.error || '';
  let timer;
  let running = null;
  let active = false;
  let version = 0;
  let historyBusy = false;
  let recovering = false;
  const past = saved?.past || [];
  const future = saved?.future || [];

  // Owner Home has two public aliases: `home` and the account home-board ID.
  // Keep both routes on one coordinator record for new work. Existing
  // recovery entries are left untouched so pending mutation envelopes are not
  // rewritten or silently merged.
  const boardKey = (id) => {
    if (!actor || String(id).startsWith('shared:')) return id;
    if (id !== 'home' && id !== actor) return id;
    // Reuse a single restored alias when only one exists. If both exist,
    // retain both records for recovery and keep saving paused below.
    if (boards.has(actor)) return actor;
    if (boards.has('home')) return 'home';
    return actor;
  };
  if (actor && boards.has('home') && boards.has(actor)) {
    status = 'conflict';
    error = 'Duplicate Home recovery entries were found. Download your unsaved work, then discard it and reload.';
  }

  const dirty = () => [...boards.values()].some(board => !sameItems(board.baseline, board.desired));
  const persist = () => {
    if (!actor) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ boards: [...boards], flight, status, error, past, future }));
    } catch {
      error = 'Browser storage is full. Keep this tab open or download your unsaved work.';
    }
  };
  const emit = () => { version += 1; for (const listener of listeners) listener(); };
  const update = () => { persist(); emit(); };
  const byStableId = (id, shared) => [...boards.entries()].find(([, board]) => board.stableId === id && (shared === undefined || board.shared === shared));
  const boardRole = (board) => {
    if (!board) return null;
    if (Object.prototype.hasOwnProperty.call(board, 'accessRole')) return board.accessRole;
    if (Object.prototype.hasOwnProperty.call(board.payload || {}, 'accessRole')) return board.payload.accessRole;
    return board.shared ? null : 'owner';
  };
  const boardAllowed = (board) => ['owner', 'editor'].includes(boardRole(board));
  const setAccess = (board, role) => {
    board.accessRole = role || null;
    board.payload = { ...board.payload, accessRole: board.accessRole };
  };
  const markAccess = (id, role) => {
    const key = boardKey(id);
    const board = boards.get(key);
    if (!board) return;
    const wasAllowed = boardAllowed(board);
    setAccess(board, role === undefined ? (board.shared ? null : 'owner') : role);
    if (wasAllowed && !boardAllowed(board) && (flight?.captured?.[key] || !sameItems(board.baseline, board.desired))) {
      status = 'conflict';
      error = 'Board access changed. Your pending edits are kept for recovery.';
    }
    update();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (active && actor && !recovering && status !== 'conflict') timer = setTimeout(() => store.flush(), 350);
  };
  const makeFlight = () => {
    const pending = [...boards.entries()].filter(([, board]) => !sameItems(board.baseline, board.desired));
    const allChanged = pending;
    if (!allChanged.length) return null;
    if (allChanged.some(([, board]) => !boardAllowed(board))) {
      throw Object.assign(new Error('You can no longer edit this board. Your pending edits are kept for recovery.'), { status: 403 });
    }
    // A single request must stay within one authorization namespace. This
    // avoids combining an owner board with a shared board (or boards from
    // different owners) into one atomic batch.
    const [, firstBoard] = allChanged[0];
    const ownerScope = firstBoard.shared
      ? (firstBoard.payload?.ownerUserId || firstBoard.payload?.ownerId || firstBoard.stableId)
      : actor;
    const changed = allChanged.filter(([, board]) => board.shared === firstBoard.shared
      && (board.shared
        ? (board.payload?.ownerUserId || board.payload?.ownerId || board.stableId)
        : actor) === ownerScope);
    const [root, rootBoard] = changed[0];
    if (!rootBoard.epoch) throw new Error('Versioned saves are unavailable. Keep your unsaved work.');
    const operations = compactMoves(changed.flatMap(([id, board]) => diffBoard(id, board)), boards)
      .map((operation) => {
        const next = { ...operation };
        const source = boards.get(operation.boardId);
        if (source) next.boardId = source.requestId || operation.boardId;
        if (operation.toBoardId) {
          const destination = boards.get(operation.toBoardId);
          next.toBoardId = destination?.requestId || operation.toBoardId;
        }
        return next;
      });
    return {
      root, kind: 'edit', captured: Object.fromEntries(changed.map(([id, board]) => [id, clone(board.desired)])),
      body: {
        mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: rootBoard.revision,
        boardRevisions: Object.fromEntries(changed.map(([, board]) => [board.stableId, board.revision])), operations: clone(operations)
      }
    };
  };

  const accept = (result, sent) => {
    // Calculate all overlays before changing any baseline. A failed overlay
    // must leave the complete local recovery state intact.
    const updates = [];
    for (const payload of result.boards || []) {
      const entry = byStableId(payload.boardId, boards.get(sent.root)?.shared);
      if (!entry) continue;
      const [alias, board] = entry;
      const captured = sent.captured[alias] || board.baseline;
      updates.push([board, payload, rebaseItems(captured, board.desired, payload.items)]);
    }
    for (const [board, payload, desired] of updates) {
      board.baseline = clone(payload.items);
      board.desired = desired;
      board.revision = payload.revision;
      board.payload = { ...board.payload, ...payload, accessRole: boardRole(board) };
    }
    // Keep newer socket snapshots deferred. Reapplying them here would merge
    // same-field edits without server conflict checks.
    const history = { result: clone(result), root: sent.root };
    if (sent.kind === 'undo') { past.pop(); future.push(history); }
    else if (sent.kind === 'redo') { future.pop(); past.push(history); }
    else { past.push(history); future.length = 0; }
    if (past.length > 100) past.shift();
    flight = null;
    error = '';
  };

  const drainRemote = () => {
    if (flight || running || historyBusy || recovering || dirty() || status === 'conflict') return false;
    let changed = false;
    for (const board of boards.values()) {
      const latest = board.remotePayload;
      if (!latest || !Number.isSafeInteger(latest.revision)) continue;
      if (latest.revision <= board.revision) {
        delete board.remotePayload;
        continue;
      }
      board.baseline = clone(latest.items || []);
      board.desired = clone(latest.items || []);
      board.revision = latest.revision;
      board.payload = { ...board.payload, ...latest, accessRole: boardRole(board) };
      delete board.remotePayload;
      changed = true;
    }
    if (changed) update();
    return changed;
  };

  const startHistory = (kind) => {
    if (historyBusy || status === 'conflict' || !(kind === 'undo' ? past.length || dirty() : future.length)) return false;
    historyBusy = true;
    (async () => {
      await store.flush();
      if (flight || dirty() || status === 'conflict' || !active) return;
      const entry = (kind === 'undo' ? past : future).at(-1);
      if (!entry?.result.inverseOperations?.length) return;
      const rootBoard = boards.get(entry.root);
      flight = {
        root: entry.root, kind,
        captured: Object.fromEntries([...boards].map(([alias, board]) => [alias, clone(board.desired)])),
        body: {
          mutationId: `${rootBoard.epoch}:${crypto.randomUUID()}`, baseRevision: entry.result.revision,
          boardRevisions: Object.fromEntries(entry.result.boards.map(board => [board.boardId, board.revision])),
          operations: clone(entry.result.inverseOperations)
        }
      };
      status = 'saving'; update();
      await store.flush();
    })().catch(cause => { status = 'conflict'; error = cause.message; update(); })
      .finally(() => { historyBusy = false; drainRemote(); emit(); });
    return true;
  };

  const store = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => version,
    get status() { return status; },
    get error() { return error; },
    get hasPending() { return Boolean(flight || running || historyBusy || recovering || dirty()); },
    get changeVersion() { return version; },
    get canUndo() { return !historyBusy && status !== 'conflict' && (past.length > 0 || dirty()); },
    get canRedo() { return !historyBusy && status !== 'conflict' && future.length > 0 && !dirty(); },
    setBoardAccess(id, role) { markAccess(id, role); },
    getBoard(id) {
      const board = boards.get(boardKey(id));
      return board ? { items: board.desired, revision: board.revision, payload: board.payload } : null;
    },
    // Queue remote state behind local durable work. This prevents a socket
    // snapshot from replacing edits that are still waiting for confirmation.
    async applyRemotePayload(id, payload) {
      const key = boardKey(id);
      const board = boards.get(key);
      if (!board) { store.registerBoard(key, payload); return; }
      if (payload?.accessRole !== undefined) markAccess(id, payload.accessRole);
      const needsFlush = flight || running || dirty() || historyBusy || recovering || status === 'conflict';
      if (!Number.isSafeInteger(payload?.revision) || payload.revision <= board.revision) {
        if (flight && needsFlush && status !== 'conflict') await store.flush();
        return;
      }
      if (!board.remotePayload || payload.revision > board.remotePayload.revision) board.remotePayload = clone(payload);
      update();
      if (needsFlush) {
        if (status !== 'conflict') await store.flush();
        if (flight || running || dirty() || historyBusy || recovering || status === 'conflict') return;
      }
      drainRemote();
    },
    registerBoard(id, payload) {
      const key = boardKey(id);
      const shared = key.startsWith('shared:');
      const requestId = shared ? (payload.sharedBoardId || payload.boardId || id) : key;
      const existing = boards.get(key);
      if (existing && payload.accessRole !== undefined) setAccess(existing, payload.accessRole);
      if (existing && payload.revision < existing.revision) return existing.desired;
      const pending = existing && (flight || running || historyBusy || recovering || !sameItems(existing.baseline, existing.desired));
      if (!pending) boards.set(key, {
        baseline: clone(payload.items || []), desired: clone(payload.items || []), revision: payload.revision,
        stableId: payload.sharedBoardId || payload.boardId || id, requestId, shared, accessRole: payload.accessRole ?? (shared ? null : 'owner'), epoch: payload.operationEpoch, payload
      });
      else if (payload.revision > existing.revision && (!existing.remotePayload || payload.revision > existing.remotePayload.revision)) existing.remotePayload = clone(payload);
      if (dirty() || flight) { if (status !== 'conflict') status = 'saving'; schedule(); }
      update();
      return boards.get(key).desired;
    },
    updateBoardMetadata(id, payload) {
      const board = boards.get(boardKey(id));
      if (!board) return;
      if (payload.accessRole !== undefined) markAccess(id, payload.accessRole);
    },
    observeBoard(id, items) {
      const board = boards.get(boardKey(id));
      if (!board || !actor) return;
      if (!boardAllowed(board)) return;
      board.desired = clone(items);
      if (status !== 'conflict') status = dirty() || flight ? 'saving' : 'saved';
      update(); schedule();
    },
    flush() {
      if (running) return running;
      if (!active || !actor || recovering || status === 'conflict') return Promise.resolve();
      clearTimeout(timer);
      running = (async () => {
        while (active && !recovering) {
          flight ||= makeFlight();
          if (!flight) {
            status = 'saved'; update(); break;
          }
          status = 'saving'; update();
          const sent = flight;
          try {
            const requestId = boards.get(sent.root)?.requestId || sent.root;
            const requestBoard = boards.get(sent.root);
            const revisionKeys = Object.keys(sent.body.boardRevisions || {});
            const capturedKeys = sent.kind === 'edit' ? Object.keys(sent.captured || {}) : [];
            const affected = new Set([
              sent.root,
              ...capturedKeys,
              ...revisionKeys,
              ...sent.body.operations.flatMap((operation) => [operation.boardId, operation.toBoardId].filter(Boolean))
            ]);
            const affectedBoards = [...affected].map((key) => [...boards.entries()].find(([id, board]) => {
              if (requestBoard && board.shared !== requestBoard.shared) return false;
              return id === key || board.requestId === key || board.stableId === key;
            })?.[1]);
            if (affectedBoards.some((board) => !boardAllowed(board))) throw Object.assign(new Error('Board access changed. Your pending edits are kept for recovery.'), { status: 403 });
            const namespace = requestBoard?.shared ? 'shared-boards' : 'boards';
            const result = await api.post(`/api/${namespace}/${encodeURIComponent(requestId)}/operations`, sent.body);
            accept(result, sent);
            update();
          } catch (cause) {
            if (cause.status === 401) onUnauthorized?.();
            const retryable = !cause.status || cause.status >= 500;
            status = retryable ? 'error' : 'conflict';
            error = cause.message || 'The board could not be saved.';
            update();
            if (retryable && active) timer = setTimeout(() => store.flush(), 2000);
            break;
          }
        }
      })().catch(cause => { status = 'conflict'; error = cause.message; update(); })
        .finally(() => { running = null; drainRemote(); emit(); });
      return running;
    },
    undo: () => startHistory('undo'),
    redo: () => startHistory('redo'),
    exportRecovery() {
      const blob = new Blob([JSON.stringify({ boards: [...boards], flight, error }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'milaboard-unsaved-work.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    async discardAndReload() {
      if (recovering) return;
      recovering = true;
      clearTimeout(timer);
      if (running) await running;
      try {
        const recoveryVersion = version;
        // Read every affected board before discarding the unresolved mutation.
        const payloads = [];
        const fetchedKeys = new Set();
        for (const [id, board] of boards) {
          const key = boardKey(id);
          if (fetchedKeys.has(key)) continue;
          fetchedKeys.add(key);
          try {
            const payload = await api.get(`/api/${id.startsWith('shared:') ? 'shared-boards' : 'boards'}/${encodeURIComponent(board.requestId || id)}`);
            payloads.push([key, payload]);
          } catch (cause) {
            if (id.startsWith('shared:') && (cause.status === 403 || cause.status === 404)) continue;
            throw cause;
          }
        }
        if (version !== recoveryVersion) throw new Error('New local changes were made during reload. Download your work before reloading again.');
        flight = null; past.length = 0; future.length = 0; boards.clear();
        for (const [id, payload] of payloads) boards.set(id, {
          baseline: clone(payload.items), desired: clone(payload.items), revision: payload.revision,
          stableId: payload.sharedBoardId || payload.boardId || id, requestId: id.startsWith('shared:') ? (payload.sharedBoardId || payload.boardId || id) : id, shared: id.startsWith('shared:'), accessRole: payload.accessRole ?? (id.startsWith('shared:') ? null : 'owner'), epoch: payload.operationEpoch, payload
        });
        status = 'saved'; error = ''; update();
      } catch (cause) { status = 'conflict'; error = cause.message; update(); }
      finally { recovering = false; }
    },
    start() { active = true; if (flight || dirty()) schedule(); },
    stop() { active = false; clearTimeout(timer); persist(); },
    beforeUnload(event) {
      if (!flight && !dirty()) return;
      persist(); event.preventDefault(); event.returnValue = '';
    }
  };
  return store;
}

export function useOperationCoordinator({ authState, onUnauthorized }) {
  const actor = authState?.homeBoardId || authState?.email || '';
  const coordinator = useMemo(() => createCoordinator(actor, onUnauthorized), [actor, onUnauthorized]);
  useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot, coordinator.getSnapshot);
  useEffect(() => {
    coordinator.start();
    window.addEventListener('beforeunload', coordinator.beforeUnload);
    return () => { coordinator.stop(); window.removeEventListener('beforeunload', coordinator.beforeUnload); };
  }, [coordinator]);
  return coordinator;
}
