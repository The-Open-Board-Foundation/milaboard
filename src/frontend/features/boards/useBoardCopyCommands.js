import { useCallback, useEffect, useRef, useState } from 'react';
import { cloneBoardItems, cloneColumnCard, keepSectionRenderableArrows } from '../../../shared/domain/boardItems.js';
import { canBeColumnCard, supportsAttachedComments } from '../../../shared/domain/itemTypes.js';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection, selectSectionItems } from '../../../shared/domain/itemSections.js';
import { applyPasteStyle, getItemPasteStyle, hasPasteStyleChange, isValidItemPasteStyle } from '../../../shared/domain/itemStyle.js';
import { getItemSize } from '../canvas/interactions/geometry.js';
import { api } from '../../lib/api.js';
import { collectBoardCardIds } from './cloneIntents.js';
import { pairNonemptyCommentClones } from '../comments/commentCloneIntents.js';
import { pairLabeledLinkClones } from '../labels/labelCloneIntents.js';
import { placeItemsAtCenter } from './itemPlacement.js';

const clone = value => structuredClone(value);
const stripSyncedNoteMetadata = item => {
  if (!item || typeof item !== 'object') return item;
  const copy = { ...item };
  if (['note', 'document'].includes(copy.type) && copy.data && typeof copy.data === 'object') {
    copy.data = { ...copy.data };
    delete copy.data.syncedNote;
  }
  if (Array.isArray(copy.data?.cards)) copy.data = { ...copy.data, cards: copy.data.cards.map(stripSyncedNoteMetadata) };
  return copy;
};
const stripSyncedNoteMetadataFromItems = items => items.map(stripSyncedNoteMetadata);
const comparable = value => {
  const result = clone(value);
  if (result && typeof result === 'object') delete result.revision;
  return result;
};
const same = (a, b) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));
const hasRedactedShortcut = items => (items || []).some(item =>
  item?.type === 'shortcut' && (typeof item.data?.targetBoardId !== 'string' || !item.data.targetBoardId)
  || item?.type === 'column' && hasRedactedShortcut(item.data?.cards));
const requestIdFor = source => source.namespace === 'shared' ? source.stableBoardId : source.boardKey;
const loadFreshBoard = source => api.get(`/api/${source.namespace === 'shared' ? 'shared-boards' : 'boards'}/${encodeURIComponent(requestIdFor(source))}`);
const getAllItems = state => Array.isArray(state?.allItems) ? state.allItems : [];

function placeCanvasItems(items, state, getItemDimensions) {
  if (!items.length) return items;
  const rect = state.boardRef?.current?.getBoundingClientRect();
  const scale = state.transform?.scale || 1;
  const x = rect ? (rect.width / 2 - (state.transform?.x || 0)) / scale : 72;
  const y = rect ? (rect.height / 2 - (state.transform?.y || 0)) / scale : 72;
  return placeItemsAtCenter(items, x, y, state.gridSize || 24,
    item => getItemSize(item, state.gridSize || 24, getItemDimensions), state.snapToGrid);
}

function ensureItemPositions(items, fallbackX = 72, fallbackY = 72, gridSize = 24) {
  return items.map((item, index) => ({
    ...item,
    x: Number.isFinite(item.x) ? item.x : fallbackX + index * gridSize,
    y: Number.isFinite(item.y) ? item.y : fallbackY + index * gridSize
  }));
}

function prependSectionItems(items, section, incomingItems) {
  if (!incomingItems.length) return items;
  const firstIndex = items.findIndex(item => itemSection(item) === section);
  if (firstIndex < 0) return [...items, ...incomingItems];
  return [...items.slice(0, firstIndex), ...incomingItems, ...items.slice(firstIndex)];
}

function insertCopiesAfterSources(items, sources, copies) {
  const copiesBySourceId = new Map(sources.map((source, index) => [source.id, copies[index]]));
  const result = [];
  for (const item of items) {
    result.push(item);
    const copy = copiesBySourceId.get(item.id);
    if (copy) result.push(copy);
  }
  return result;
}

function pairBoardCards(sources, copies, pairs = []) {
  for (let i = 0; i < Math.min(sources.length, copies.length); i += 1) {
    const source = sources[i]; const copy = copies[i];
    if (source?.type === 'board' && copy?.type === 'board') pairs.push([source, copy]);
    const sourceCards = source?.type === 'column' ? source.data?.cards || [] : [];
    const copyCards = copy?.type === 'column' ? copy.data?.cards || [] : [];
    pairBoardCards(sourceCards, copyCards, pairs);
  }
  return pairs;
}

function topItemsWithNested(items, selection) {
  const column = items.find(item => item.id === selection?.columnId && item.type === 'column');
  const card = column?.data?.cards?.find(item => item.id === selection?.cardId);
  return card ? [{ item: card, containerId: column.id }] : [];
}

function styleTargets(items, selectedItemIds, nestedSelection) {
  if (nestedSelection) {
    const column = items.find(item => item.id === nestedSelection.columnId && item.type === 'column');
    const card = column?.data?.cards?.find(item => item.id === nestedSelection.cardId);
    return card ? [{ item: card, columnId: column.id }] : null;
  }
  if (!Array.isArray(selectedItemIds) || selectedItemIds.length === 0
    || new Set(selectedItemIds).size !== selectedItemIds.length) return null;
  const byId = new Map(items.map(item => [item.id, item]));
  const targets = selectedItemIds.map(id => byId.get(id));
  return targets.some(item => !item || (item.type !== 'note' && item.type !== 'todo'))
    ? null
    : targets.map(item => ({ item, columnId: null }));
}

export function useBoardCopyCommands({ stateRef, clipboardRef, setAllItems, setSelectedItemIds, setNestedSelection, closeContextMenu, operationCoordinator, readOnly, getItemDimensions, renderState, syncDuplicateNotes = true }) {
  const [commandError, setCommandError] = useState('');
  const [clipboardRevision, setClipboardRevision] = useState(0);
  const [syncPromptOpen, setSyncPromptOpen] = useState(false);
  const [syncPromptTargetId, setSyncPromptTargetId] = useState(null);
  const syncPromptResolver = useRef(null);
  const fail = useCallback(error => { setCommandError(error?.message || String(error)); }, []);
  const snapshot = useCallback(() => stateRef.current, [stateRef]);
  const askSyncPreference = useCallback(targetId => new Promise(resolve => {
    if (syncPromptResolver.current) {
      throw new Error('Finish the open sync prompt before duplicating another item.');
    }
    syncPromptResolver.current = resolve;
    setSyncPromptTargetId(targetId);
    setSyncPromptOpen(true);
  }), []);
  const resolveSyncPreference = useCallback(value => {
    const resolve = syncPromptResolver.current;
    syncPromptResolver.current = null;
    setSyncPromptTargetId(null);
    setSyncPromptOpen(false);
    resolve?.(value);
  }, []);
  const dismissSyncPrompt = useCallback(() => resolveSyncPreference(false), [resolveSyncPreference]);
  useEffect(() => () => resolveSyncPreference(false), [resolveSyncPreference]);

  const registerClones = useCallback((sourceItems, cloneItems, sourceState) => {
    const boardPairs = pairBoardCards(sourceItems, cloneItems);
    const boardEntries = boardPairs.map(([source, copy]) => {
      const inherited = operationCoordinator.getBoardCloneSource(sourceState.boardKey, source.id);
      return { itemId: copy.id, source: inherited || { boardId: source.id, namespace: sourceState.namespace, ownerUserId: sourceState.ownerUserId } };
    });
    if (boardEntries.length) operationCoordinator.registerBoardCloneSources(sourceState.boardKey, boardEntries);
    const commentPairs = pairNonemptyCommentClones(sourceItems, cloneItems);
    const commentEntries = commentPairs.map(([source, copy]) => {
      const inherited = operationCoordinator.getCommentCloneSource(sourceState.boardKey, source.id);
      return { itemId: copy.id, source: inherited || {
        boardId: sourceState.stableBoardId, threadId: source.id,
        namespace: sourceState.namespace, ownerUserId: sourceState.ownerUserId
      } };
    });
    if (commentEntries.length) operationCoordinator.registerCommentCloneSources(sourceState.boardKey, commentEntries);
    const labelPairs = pairLabeledLinkClones(sourceItems, cloneItems);
    const labelEntries = labelPairs.map(([source, copy]) => {
      const inherited = operationCoordinator.getLabelCloneSource(sourceState.boardKey, source.id);
      return { itemId: copy.id, source: inherited || {
        boardId: sourceState.stableBoardId, itemId: source.id,
        namespace: sourceState.namespace, ownerUserId: sourceState.ownerUserId
      } };
    });
    if (labelEntries.length) operationCoordinator.registerLabelCloneSources(sourceState.boardKey, labelEntries);
  }, [operationCoordinator]);

  const cloneForDrag = useCallback((sources) => {
    const current = snapshot();
    if (hasRedactedShortcut(sources)) {
      fail(new Error('This shortcut target is hidden. It cannot be copied.'));
      return null;
    }
    const confirmed = collectBoardCardIds(current.confirmedAllItems || current.confirmedItems || []);
    for (const boardId of collectBoardCardIds(sources)) {
      if (!confirmed.has(boardId) && !operationCoordinator.getBoardCloneSource(current.boardKey, boardId)) {
        fail(new Error('Wait for this board to save before copying it.'));
        return null;
      }
    }
    const copies = stripSyncedNoteMetadataFromItems(cloneBoardItems(sources));
    try { registerClones(sources, copies, current); }
    catch (error) { fail(error); return null; }
    return copies;
  }, [fail, operationCoordinator, registerClones, snapshot]);

  const makeClipboard = useCallback((entries, intent) => {
    const current = snapshot();
    const items = entries.map(entry => ({ item: clone(entry.item), containerId: entry.containerId,
      containerSnapshot: entry.containerId ? clone(getAllItems(current).find(item => item.id === entry.containerId)) : null }));
    const boardSources = Object.create(null);
    const commentSources = Object.create(null);
    const labelSources = Object.create(null);
    for (const entry of entries) {
      const visit = item => {
        if (item?.type === 'board') boardSources[item.id] = operationCoordinator.getBoardCloneSource(current.boardKey, item.id)
          || { boardId: item.id, namespace: current.namespace, ownerUserId: current.ownerUserId };
        if (item?.type === 'comment' && Array.isArray(item.data?.messages) && item.data.messages.length > 0) {
          commentSources[item.id] = operationCoordinator.getCommentCloneSource(current.boardKey, item.id)
            || { boardId: current.stableBoardId, threadId: item.id, namespace: current.namespace, ownerUserId: current.ownerUserId };
        }
        if (item?.type === 'link' && Array.isArray(item.data?.labels) && item.data.labels.length > 0) {
          labelSources[item.id] = operationCoordinator.getLabelCloneSource(current.boardKey, item.id)
            || { boardId: current.stableBoardId, itemId: item.id, namespace: current.namespace, ownerUserId: current.ownerUserId };
        }
        if (item?.type === 'column') (item.data?.cards || []).forEach(visit);
        if (supportsAttachedComments(item)) (item.data?.attachedComments || []).forEach(visit);
      };
      visit(entry.item);
    }
    clipboardRef.current = { version: 1, intent, style: getItemPasteStyle(items[0]?.item), source: {
      actorIdentity: current.actorIdentity, boardKey: current.boardKey,
      stableBoardId: current.stableBoardId, ownerUserId: current.ownerUserId,
      namespace: current.namespace
    }, entries: items, boardSources, commentSources, labelSources };
    setClipboardRevision(value => value + 1);
  }, [clipboardRef, operationCoordinator, snapshot]);

  const canPasteStyles = useCallback((stateOverride = null) => {
    const current = stateOverride || snapshot();
    const packet = clipboardRef.current;
    const boardKey = current?.boardKey;
    const loadedBoardKey = current?.loadedBoardKey;
    const actorIdentity = current?.actorIdentity;
    const ownerUserId = current?.ownerUserId;
    const allItems = getAllItems(current);
    if (packet?.version !== 1 || !isValidItemPasteStyle(packet.style) || !packet.source
      || !actorIdentity || !ownerUserId || current?.isReadOnly || readOnly
      || current?.boardLoaded !== true || loadedBoardKey !== boardKey
      || packet.source.actorIdentity !== actorIdentity
      || operationCoordinator.hasActiveInteraction) return false;
    const targets = styleTargets(allItems, current.selectedItemIds, current.nestedSelection);
    return Boolean(targets?.some(({ item }) => hasPasteStyleChange(item, packet.style)));
  }, [clipboardRef, operationCoordinator, readOnly, snapshot]);

  const pasteStyles = useCallback(() => {
    const before = snapshot();
    const packet = clipboardRef.current;
    if (packet?.version !== 1 || !isValidItemPasteStyle(packet.style) || !packet.source) return false;
    if (renderState && (before.actorIdentity !== renderState.actorIdentity
      || before.ownerUserId !== renderState.ownerUserId
      || before.boardKey !== renderState.boardKey || before.stableBoardId !== renderState.stableBoardId
      || before.loadedBoardKey !== renderState.loadedBoardKey || before.boardLoaded !== renderState.boardLoaded
      || before.isReadOnly !== renderState.isReadOnly
      || before.selectedItemIds !== renderState.selectedItemIds
      || before.nestedSelection !== renderState.nestedSelection)) return false;
    if (readOnly || before.isReadOnly || before.boardLoaded !== true
      || before.loadedBoardKey !== before.boardKey || !before.actorIdentity || !before.ownerUserId
      || packet.source.actorIdentity !== before.actorIdentity) {
      return false;
    }
    if (operationCoordinator.hasActiveInteraction) return false;
    const targets = styleTargets(getAllItems(before), before.selectedItemIds, before.nestedSelection);
    if (!targets?.some(({ item }) => hasPasteStyleChange(item, packet.style))) return false;

    const expected = {
      actorIdentity: before.actorIdentity,
      ownerUserId: before.ownerUserId,
      boardKey: before.boardKey,
      stableBoardId: before.stableBoardId,
      selectedItemIds: before.selectedItemIds,
      nestedSelection: before.nestedSelection
    };
    const now = Date.now();
    setAllItems(previous => {
      const current = stateRef.current;
      if (!current || current.actorIdentity !== expected.actorIdentity
        || current.ownerUserId !== expected.ownerUserId || current.boardKey !== expected.boardKey
        || current.loadedBoardKey !== expected.boardKey || current.stableBoardId !== expected.stableBoardId
        || current.boardLoaded !== true || current.isReadOnly || readOnly
        || current.selectedItemIds !== expected.selectedItemIds
        || current.nestedSelection !== expected.nestedSelection
        || clipboardRef.current !== packet || operationCoordinator.hasActiveInteraction) return previous;

      const currentTargets = styleTargets(previous, current.selectedItemIds, current.nestedSelection);
      if (!currentTargets) return previous;
      if (!currentTargets.some(({ item }) => hasPasteStyleChange(item, packet.style))) return previous;

      if (currentTargets[0]?.columnId) {
        const { columnId } = currentTargets[0];
        const nestedCardId = currentTargets[0].item.id;
        return previous.map(column => {
          if (column.id !== columnId || column.type !== 'column') return column;
          let changed = false;
          const cards = (column.data?.cards || []).map(card => {
            if (card.id !== nestedCardId) return card;
            const updated = applyPasteStyle(card, packet.style, now);
            if (updated !== card) changed = true;
            return updated;
          });
          return changed ? { ...column, data: { ...column.data, cards, modifiedAt: now } } : column;
        });
      }

      const targetIds = new Set(currentTargets.map(({ item }) => item.id));
      return previous.map(item => targetIds.has(item.id) ? applyPasteStyle(item, packet.style, now) : item);
    });
    return true;
  }, [clipboardRef, operationCoordinator, readOnly, renderState, setAllItems, snapshot, stateRef]);

  const copy = useCallback((entries = null) => {
    const current = snapshot();
    const selectedEntries = entries || (current.nestedSelection
      ? topItemsWithNested(getAllItems(current), current.nestedSelection)
      : (current.selectedItemIds || []).length
        ? getAllItems(current).filter(item => current.selectedItemIds.includes(item.id)).map(item => ({ item, containerId: null }))
        : []);
    if (!selectedEntries.length) return false;
    makeClipboard(selectedEntries, 'copy'); closeContextMenu?.(); return true;
  }, [closeContextMenu, makeClipboard, snapshot]);

  const cut = useCallback((entries = null) => {
    const current = snapshot();
    const selectedEntries = entries || (current.nestedSelection
      ? topItemsWithNested(getAllItems(current), current.nestedSelection)
      : (current.selectedItemIds || []).length
        ? getAllItems(current).filter(item => current.selectedItemIds.includes(item.id)).map(item => ({ item, containerId: null }))
        : []);
    if (!selectedEntries.length) return false;
    makeClipboard(selectedEntries, 'cut'); closeContextMenu?.(); return true;
  }, [closeContextMenu, makeClipboard, snapshot]);

  const duplicate = useCallback(async (entries = null, { forceSync = false } = {}) => {
    const before = snapshot();
    if (readOnly) throw new Error('This board is read only.');
    const sourceEntries = entries || (before.nestedSelection
      ? topItemsWithNested(getAllItems(before), before.nestedSelection)
      : getAllItems(before).filter(item => before.selectedItemIds.includes(item.id)).map(item => ({ item, containerId: null })));
    if (!sourceEntries.length) return;
    await operationCoordinator.flush();
    const current = snapshot();
    if (current.actorIdentity !== before.actorIdentity || current.boardKey !== before.boardKey || current.stableBoardId !== before.stableBoardId || current.isReadOnly) throw new Error('The board changed before the duplicate could be saved.');
    if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection) throw new Error('The selection changed before the duplicate could be saved. Select the items again and retry.');
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before duplicating.');
    if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before duplicating.');
    for (const entry of sourceEntries) {
      const currentItem = entry.containerId
        ? getAllItems(current).find(item => item.id === entry.containerId)?.data?.cards?.find(card => card.id === entry.item.id)
        : getAllItems(current).find(item => item.id === entry.item.id);
      if (!currentItem || !same(currentItem, entry.item)) throw new Error('A selected item changed before the duplicate could be saved.');
    }
    if (hasRedactedShortcut(sourceEntries.map(entry => entry.item))) throw new Error('This shortcut target is hidden. It cannot be copied.');
    const eligibleSyncPrompt = !forceSync && syncDuplicateNotes === true && sourceEntries.length === 1
      && ['note', 'document'].includes(sourceEntries[0].item?.type);
    if (eligibleSyncPrompt && syncPromptResolver.current) throw new Error('Finish the open sync prompt before duplicating another item.');
    let copiedNoteId = null;
    if (sourceEntries.some(entry => entry.containerId)) {
      if (sourceEntries.length !== 1) throw new Error('Duplicate nested cards one at a time.');
      const { item: source, containerId } = sourceEntries[0];
      const copy = stripSyncedNoteMetadata(cloneColumnCard(source));
      if (['note', 'document'].includes(source.type)) copiedNoteId = copy.id;
      registerClones([source], [copy], current);
      if (forceSync && ['note', 'document'].includes(source.type)) operationCoordinator.registerSyncedNoteCopies(current.boardKey, [{
        itemId: copy.id,
        source: { boardKey: current.boardKey, boardId: current.stableBoardId, itemId: source.id, containerId },
        ...(Number.isSafeInteger(source.data?.syncedNote?.revision)
          ? { expectedGroupRevision: source.data.syncedNote.revision } : {})
      }]);
      setAllItems(previous => previous.map(item => item.id === containerId && item.type === 'column'
        ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), copy] } } : item));
      setNestedSelection?.({ columnId: containerId, cardId: copy.id });
    } else {
      const sources = sourceEntries.map(entry => entry.item);
      const copyOffset = forceSync && sources.length === 1 && ['note', 'document'].includes(sources[0].type)
        && itemSection(sources[0]) !== SECTION_UNSORTED
        ? 20
        : current.gridSize || 24;
      const copies = stripSyncedNoteMetadataFromItems(cloneBoardItems(sources, copyOffset)).map((copy, index) => (
        itemSection(sources[index]) === SECTION_UNSORTED
          ? { ...copy, x: sources[index].x, y: sources[index].y }
          : copy
      ));
      if (sources.length === 1 && ['note', 'document'].includes(sources[0].type)) copiedNoteId = copies[0].id;
      registerClones(sources, copies, current);
      if (forceSync && sources.length === 1 && ['note', 'document'].includes(sources[0].type)) operationCoordinator.registerSyncedNoteCopies(current.boardKey, [{
        itemId: copies[0].id,
        source: { boardKey: current.boardKey, boardId: current.stableBoardId, itemId: sources[0].id, containerId: null },
        ...(Number.isSafeInteger(sources[0].data?.syncedNote?.revision)
          ? { expectedGroupRevision: sources[0].data.syncedNote.revision } : {})
      }]);
      const unsortedSources = sources.filter(item => itemSection(item) === SECTION_UNSORTED);
      const unsortedCopies = copies.filter(item => itemSection(item) === SECTION_UNSORTED);
      const canvasCopies = copies.filter(item => itemSection(item) === SECTION_CANVAS);
      setAllItems(previous => keepSectionRenderableArrows(insertCopiesAfterSources([...previous, ...canvasCopies], unsortedSources, unsortedCopies)));
      setSelectedItemIds(copies.map(item => item.id));
    }
    closeContextMenu?.();
    await operationCoordinator.flush();
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      throw new Error(operationCoordinator.error || 'The copy is still waiting for the server.');
    }
    if (eligibleSyncPrompt) {
      const promptState = snapshot();
      if (promptState.actorIdentity !== current.actorIdentity || promptState.boardKey !== current.boardKey
          || promptState.stableBoardId !== current.stableBoardId || promptState.isReadOnly) return;
      const source = sourceEntries[0];
      const liveSource = source.containerId
        ? getAllItems(promptState).find(item => item.id === source.containerId)?.data?.cards?.find(card => card.id === source.item.id)
        : getAllItems(promptState).find(item => item.id === source.item.id);
      const copy = source.containerId
        ? getAllItems(promptState).find(item => item.id === source.containerId)?.data?.cards?.find(card => card.id === copiedNoteId)
        : getAllItems(promptState).find(item => item.id === copiedNoteId);
      if (!liveSource || !copy) throw new Error('The copied item is no longer available.');
      const shouldSync = await askSyncPreference(copy.id);
      if (!shouldSync) return;
      const isCurrent = () => {
        const latest = snapshot();
        return latest.actorIdentity === promptState.actorIdentity && latest.boardKey === promptState.boardKey
          && latest.stableBoardId === promptState.stableBoardId && latest.loadedBoardKey === promptState.loadedBoardKey
          && !latest.isReadOnly && latest.boardLoaded === true;
      };
      await operationCoordinator.runNoteSync(current.boardKey,
        { itemId: liveSource.id, containerId: source.containerId || null },
        { itemId: copy.id, containerId: source.containerId || null },
        { expectedSourceData: clone(liveSource.data), expectedTargetData: clone(copy.data), isCurrent });
    }
  }, [askSyncPreference, closeContextMenu, operationCoordinator, readOnly, registerClones, setAllItems, setNestedSelection, setSelectedItemIds, snapshot, syncDuplicateNotes]);

  const createSyncedCopy = useCallback((item, containerId = null) => {
    if (!['note', 'document'].includes(item?.type)) return Promise.reject(new Error('Only notes and documents can have a synced copy.'));
    return duplicate([{ item, containerId }], { forceSync: true });
  }, [duplicate]);

  /** @param {{ section?: 'canvas'|'unsorted' }} [options] */
  const paste = useCallback(async (options = {}) => {
    const requestedSection = options.section;
    const before = snapshot(); const packet = clipboardRef.current;
    if (!packet?.entries?.length || packet.version !== 1) return;
    if (readOnly) throw new Error('This board is read only.');
    if (packet.source.actorIdentity !== before.actorIdentity || packet.source.ownerUserId !== before.ownerUserId) throw new Error('This clipboard belongs to another account.');
    await operationCoordinator.flush();
    const current = snapshot();
    if (current.actorIdentity !== before.actorIdentity || current.boardKey !== before.boardKey || current.stableBoardId !== before.stableBoardId || current.isReadOnly) throw new Error('The board changed before paste could finish.');
    if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection || clipboardRef.current !== packet) throw new Error('The selection or clipboard changed before paste could finish. Retry paste.');
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before paste.');
    if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before pasting.');
    const accessCheckVersion = operationCoordinator.changeVersion;
    const selectionAtAccessCheck = current.selectedItemIds;
    const nestedAtAccessCheck = current.nestedSelection;
    const itemsAtAccessCheck = getAllItems(current);
    if (requestedSection != null && requestedSection !== SECTION_CANVAS && requestedSection !== SECTION_UNSORTED) throw new Error('This paste destination is not available.');
    const explicitUnsorted = requestedSection === SECTION_UNSORTED;
    const destinationItems = getAllItems(current);
    const targetColumnId = current.nestedSelection?.columnId || (current.selectedItemIds.length === 1 && getAllItems(current).find(item => item.id === current.selectedItemIds[0])?.type === 'column' ? current.selectedItemIds[0] : null);
    if (targetColumnId && !explicitUnsorted && packet.entries.some(entry => !canBeColumnCard(entry.item))) throw new Error('This selection contains items that cannot be placed in a column.');
    if (packet.intent === 'cut') {
      if (packet.source.ownerUserId !== current.ownerUserId) throw new Error('This clipboard belongs to another account.');
      const source = operationCoordinator.getBoard(packet.source.boardKey);
      if (!source || source.payload?.readOnly || source.payload?.trashed || !['owner', 'editor'].includes(source.payload?.accessRole || 'owner')) throw new Error('The source board is no longer editable. Reload the source board before moving items.');
      const sameBoard = packet.source.stableBoardId === current.stableBoardId && packet.source.namespace === current.namespace;
      if (!sameBoard && (packet.source.namespace !== 'owner' || current.namespace !== 'owner' || source.payload?.accessRole && source.payload.accessRole !== 'owner' || current.accessRole !== 'owner')) throw new Error('Move between boards is available only for boards owned by the same account.');
      const destinationDescriptor = { namespace: current.namespace, stableBoardId: current.stableBoardId, boardKey: current.boardKey };
      const freshPayloads = sameBoard ? [await loadFreshBoard(destinationDescriptor)] : await Promise.all([loadFreshBoard(packet.source), loadFreshBoard(destinationDescriptor)]);
      const freshSource = freshPayloads[0];
      const freshDestination = sameBoard ? freshPayloads[0] : freshPayloads[1];
      const sourceRevision = source.revision;
      const destinationBoard = operationCoordinator.getBoard(current.boardKey);
      if (!freshSource || !freshDestination || freshSource.revision !== sourceRevision || freshDestination.revision !== destinationBoard?.revision) throw new Error('A source board changed. Reload it before moving these items.');
      if (freshSource.readOnly || freshSource.trashed || !['owner', 'editor'].includes(freshSource.accessRole || 'owner')) throw new Error('The source board is no longer editable. Reload the source board before moving items.');
      if (freshDestination.readOnly || freshDestination.trashed || !['owner', 'editor'].includes(freshDestination.accessRole || 'owner')) throw new Error('The destination board is no longer editable. Reload it before moving items.');
      if (!sameBoard && ((freshSource.accessRole || 'owner') !== 'owner' || (freshDestination.accessRole || 'owner') !== 'owner'
        || freshSource.ownerUserId !== current.ownerUserId || freshDestination.ownerUserId !== current.ownerUserId)) throw new Error('Move between boards is available only for boards owned by the same account.');
      const sourceItems = freshSource.items || [];
      for (const entry of packet.entries) {
        const found = entry.containerId
          ? sourceItems.find(item => item.id === entry.containerId)?.data?.cards?.find(card => card.id === entry.item.id)
          : sourceItems.find(item => item.id === entry.item.id);
        if (!found || !same(found, entry.item)) throw new Error('A cut item changed on its source board. Copy it again before moving.');
        if (entry.containerId) {
          const container = sourceItems.find(item => item.id === entry.containerId);
          if (!container || !same(container, entry.containerSnapshot)) throw new Error('The source column changed. Copy the item again before moving.');
        }
      }
      const afterAccessCheck = snapshot();
      if (current.actorIdentity !== afterAccessCheck.actorIdentity || current.ownerUserId !== afterAccessCheck.ownerUserId
        || current.boardKey !== afterAccessCheck.boardKey || current.stableBoardId !== afterAccessCheck.stableBoardId || afterAccessCheck.isReadOnly
        || clipboardRef.current !== packet || operationCoordinator.changeVersion !== accessCheckVersion
        || operationCoordinator.hasActiveInteraction || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending
        || getAllItems(afterAccessCheck) !== itemsAtAccessCheck || afterAccessCheck.selectedItemIds !== selectionAtAccessCheck
        || afterAccessCheck.nestedSelection !== nestedAtAccessCheck) {
        throw new Error('The board changed while move access was checked.');
      }
      const moved = packet.entries.map(entry => entry.item);
      if (explicitUnsorted && moved.some(item => item.type === 'arrow')) throw new Error('Arrows cannot be moved into Unsorted.');
      const movedForDestination = requestedSection
        ? moved.map(item => ({ ...item, section: requestedSection }))
        : moved;
      const dest = destinationItems;
      const canvasDestinationIds = new Set(selectSectionItems(dest, SECTION_CANVAS).map(item => item.id));
      if (moved.some(item => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !moved.some(candidate => candidate.id === id) && !canvasDestinationIds.has(id)))) {
        throw new Error('This arrow points to an item that is not available on the destination board.');
      }
      let nextDest;
      if (targetColumnId && !explicitUnsorted) {
        const cards = movedForDestination.map(item => { const card = clone(item); delete card.x; delete card.y; delete card.section; return card; });
        nextDest = dest.map(item => item.id === targetColumnId ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item);
        setNestedSelection?.({ columnId: targetColumnId, cardId: cards[cards.length - 1]?.id });
      } else {
        const movedToCanvas = movedForDestination.filter(item => itemSection(item) === SECTION_CANVAS);
        const movedToUnsorted = movedForDestination.filter(item => itemSection(item) === SECTION_UNSORTED);
        const withCanvas = [...dest, ...placeCanvasItems(movedToCanvas, current, getItemDimensions)];
        nextDest = keepSectionRenderableArrows(prependSectionItems(
          withCanvas, SECTION_UNSORTED, ensureItemPositions(movedToUnsorted, 72, 72, current.gridSize || 24)
        ));
        setSelectedItemIds(moved.map(item => item.id)); setNestedSelection?.(null);
      }
      const nextSource = sourceItems.map(item => {
        if (entryContainerIdSet(packet.entries).has(item.id)) return { ...item, data: { ...item.data, cards: (item.data.cards || []).filter(card => !packet.entries.some(entry => entry.containerId === item.id && entry.item.id === card.id)) } };
        return item;
      });
      const topIds = new Set(packet.entries.filter(entry => !entry.containerId).map(entry => entry.item.id));
      const sourceWithoutMoved = nextSource.filter(item => !topIds.has(item.id));
      const filteredSource = keepSectionRenderableArrows(sourceWithoutMoved);
      if (sameBoard) {
        if (targetColumnId && !explicitUnsorted) {
          const cards = movedForDestination.map(item => { const card = clone(item); delete card.x; delete card.y; delete card.section; return card; });
          nextDest = keepSectionRenderableArrows(filteredSource.map(item => item.id === targetColumnId
            ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item));
        } else {
          const canvasMoved = movedForDestination.filter(item => itemSection(item) === SECTION_CANVAS);
          const unsortedMoved = movedForDestination.filter(item => itemSection(item) === SECTION_UNSORTED);
          const withCanvas = [...filteredSource, ...placeCanvasItems(canvasMoved, current, getItemDimensions)];
          nextDest = keepSectionRenderableArrows(prependSectionItems(
            withCanvas, SECTION_UNSORTED, ensureItemPositions(unsortedMoved, 72, 72, current.gridSize || 24)
          ));
        }
      }
      const token = operationCoordinator.beginInteraction();
      try {
        if (!sameBoard) operationCoordinator.observeBoard(packet.source.boardKey, filteredSource);
        setAllItems(() => nextDest);
      } finally { operationCoordinator.endInteraction(token); }
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'The move is still waiting for the server. The cut items remain in the clipboard.');
      if (clipboardRef.current === packet) {
        clipboardRef.current = null;
        setClipboardRevision(value => value + 1);
      }
      closeContextMenu?.(); return;
    }
    const sources = packet.entries.map(entry => entry.item);
    if (hasRedactedShortcut(sources)) throw new Error('This shortcut target is hidden. It cannot be copied.');
    const copies = stripSyncedNoteMetadataFromItems(cloneBoardItems(sources, current.gridSize || 24));
    const clonePairs = pairBoardCards(sources, copies);
    if (clonePairs.some(([source]) => !packet.boardSources?.[source.id])) throw new Error('A copied board is missing its source. Copy it again before pasting.');
    const commentClonePairs = pairNonemptyCommentClones(sources, copies);
    if (commentClonePairs.some(([source]) => !packet.commentSources?.[source.id])) {
      throw new Error('A copied comment is missing its source. Copy it again before pasting.');
    }
    const boardCloneEntries = clonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.boardSources?.[source.id] }));
    const commentCloneEntries = commentClonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.commentSources?.[source.id] }));
    const labelClonePairs = pairLabeledLinkClones(sources, copies);
    if (labelClonePairs.some(([source]) => !packet.labelSources?.[source.id])) {
      throw new Error('A copied Link is missing its label source. Copy it again before pasting.');
    }
    const labelCloneEntries = labelClonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.labelSources?.[source.id] }));
    if (explicitUnsorted && copies.some(item => item.type === 'arrow')) throw new Error('Arrows cannot be pasted into Unsorted.');
    const destinationIds = new Set(selectSectionItems(destinationItems, SECTION_CANVAS).map(item => item.id));
    const copiedIds = new Set(copies.map(item => item.id));
    if (!targetColumnId && copies.some(item => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !destinationIds.has(id) && !copiedIds.has(id)))) {
      throw new Error('This arrow points to an item that is not available on the destination board.');
    }
    if (targetColumnId && !explicitUnsorted) {
      const cards = copies;
      if (cards.some(item => !canBeColumnCard(item))) throw new Error('This selection contains items that cannot be placed in a column.');
      cards.forEach(item => { delete item.x; delete item.y; delete item.section; });
      if (boardCloneEntries.length) operationCoordinator.registerBoardCloneSources(current.boardKey, boardCloneEntries);
      if (commentCloneEntries.length) operationCoordinator.registerCommentCloneSources(current.boardKey, commentCloneEntries);
      if (labelCloneEntries.length) operationCoordinator.registerLabelCloneSources(current.boardKey, labelCloneEntries);
      setAllItems(previous => previous.map(item => item.id === targetColumnId ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item));
      setNestedSelection?.({ columnId: targetColumnId, cardId: cards[cards.length - 1]?.id });
    } else {
      if (boardCloneEntries.length) operationCoordinator.registerBoardCloneSources(current.boardKey, boardCloneEntries);
      if (commentCloneEntries.length) operationCoordinator.registerCommentCloneSources(current.boardKey, commentCloneEntries);
      if (labelCloneEntries.length) operationCoordinator.registerLabelCloneSources(current.boardKey, labelCloneEntries);
      const copiesBySection = copies.map((item, index) => ({
        ...item,
        section: requestedSection || itemSection(item),
        ...(!Number.isFinite(item.x) || !Number.isFinite(item.y) ? {
          x: Number.isFinite(packet.entries[index]?.containerSnapshot?.x) ? packet.entries[index].containerSnapshot.x : 72,
          y: Number.isFinite(packet.entries[index]?.containerSnapshot?.y) ? packet.entries[index].containerSnapshot.y : 72
        } : {})
      }));
      const canvasCopies = copiesBySection.filter(item => itemSection(item) === SECTION_CANVAS);
      const unsortedCopies = copiesBySection.filter(item => itemSection(item) === SECTION_UNSORTED);
      const positionedCanvas = placeCanvasItems(canvasCopies, current, getItemDimensions);
      const positionedUnsorted = ensureItemPositions(unsortedCopies, 72, 72, current.gridSize || 24);
      const positioned = [...positionedCanvas, ...positionedUnsorted];
      setAllItems(previous => {
        const next = [...previous, ...positionedCanvas];
        return positionedUnsorted.length
          ? keepSectionRenderableArrows(prependSectionItems(next, SECTION_UNSORTED, positionedUnsorted))
          : keepSectionRenderableArrows([...next, ...positionedUnsorted]);
      });
      setSelectedItemIds(positioned.map(item => item.id)); setNestedSelection?.(null);
    }
    closeContextMenu?.();
  }, [clipboardRef, closeContextMenu, getItemDimensions, operationCoordinator, readOnly, setAllItems, setNestedSelection, setSelectedItemIds, snapshot]);

  const run = useCallback(promise => Promise.resolve(promise).catch(fail), [fail]);
  return {
    copy, cut, duplicate, createSyncedCopy, paste, pasteStyles, canPasteStyles, clipboardRevision,
    syncPromptOpen, syncPromptTargetId, resolveSyncPreference, dismissSyncPrompt,
    cloneForDrag, run, commandError, clearCommandError: () => setCommandError('')
  };
}

function entryContainerIdSet(entries) { return new Set(entries.map(entry => entry.containerId).filter(Boolean)); }
