import { useCallback, useEffect, useRef, useState } from 'react';
import { getNestedCardIds, getSelectionTargets, makeNestedSelection, makeTargetSelection } from './nestedSelection';
import { resolveNestedCommandSelection } from './nestedSelectionCommands';
import { cloneBoardItems, cloneColumnCard, keepSectionRenderableArrows } from '../../../shared/domain/boardItems';
import { canBeColumnCard, supportsAttachedComments } from '../../../shared/domain/itemTypes';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection, selectSectionItems } from '../../../shared/domain/itemSections';
import { applyPasteStyle, getItemPasteStyle, hasPasteStyleChange, isValidItemPasteStyle } from '../../../shared/domain/itemStyle';
import { getItemSize } from '../canvas/interactions/geometry';
import { api } from '../../lib/api';
import { collectBoardCardIds } from './cloneIntents';
import { pairNonemptyCommentClones } from '../comments/commentCloneIntents';
import { pairLabeledLinkClones } from '../labels/labelCloneIntents';
import { hasMentionOccurrencesInCloneTree, pairMentionCloneItems } from './mentionCloneIntents';
import { buildMentionCloneContextMap } from '../../../shared/domain/mentionClone';
import { getItemDisplayText, getItemSearchText } from '../../../shared/domain/itemText';
import { computeBoardClipboardFingerprint, createBoardClipboardDescriptor, writeBoardClipboard } from './boardClipboardTransport';
import { placeItemsAtCenter, placeItemsAtPoint } from './itemPlacement';
import { buildArrowEndpointIndex, getArrowBounds } from '../canvas/canvasBounds';
import { createId } from '../../../shared/id';
import { createNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from '../../../shared/domain/noteContent';
import { getLinkCaptionText } from '../../../shared/domain/linkContent';
import { getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry';
import { MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_ITEM_DATA_BYTES } from '../../../shared/domain/limits';
import { TODO_TASK_COPY_MIME, TODO_TASK_CUT_MIME } from '../../../shared/domain/clipboardTypes';
import { validateImportedItems, validateItemData } from '../../../shared/domain/itemValidation';
import { isSafeCrossOwnerLabelCopyItem } from '../../../shared/domain/crossOwnerLabelCopy';
import { isSafeCrossOwnerTodoCopyItem } from '../../../shared/domain/todoSharedClone';
import { isValidTodoSharedCloneSource } from './todoSharedCloneIntents';
import { isRasterImageMime } from '../files/rasterImageUtils';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from '../../tools/link/linkPreviewMetadata';
import { pairTodoAssignmentClones } from './taskAssignmentCloneIntents';
import { enumerateCommentReplyDraftScopesForItem, hasActiveCommentEditor } from '../comments/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../notes/editorDraftRecovery';
import { boardPathFor, linkPreviewPath } from '../../../shared/api/routes';

const clone = (value: any) => structuredClone(value);
const isNoteType = (type: any) => ['note', 'document'].includes(type);
type RichClipboard = typeof import('./richClipboard');
let richClipboardRuntime: RichClipboard | undefined;

const findNotePlacement = (items: any, itemId: any) => {
  for (const item of items || []) {
    if (isNoteType(item?.type) && item.id === itemId) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => isNoteType(candidate?.type) && candidate.id === itemId);
    if (card) return { item: card, containerId: item.id };
  }
  return null;
};
const mapNotePlacement = (items: any, itemId: any, update: any) => {
  let changed = false;
  const next = (items || []).map((item: any) => {
    if (isNoteType(item?.type) && item.id === itemId) {
      const replacement = update(item);
      changed ||= replacement !== item;
      return replacement;
    }
    if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
    let cardsChanged = false;
    const cards = item.data.cards.map((card: any) => {
      if (!isNoteType(card?.type) || card.id !== itemId) return card;
      const replacement = update(card);
      cardsChanged ||= replacement !== card;
      return replacement;
    });
    if (!cardsChanged) return item;
    changed = true;
    return { ...item, data: { ...item.data, cards } };
  });
  return changed ? next : items;
};
const validSyncPromptMarker = (marker: any) => marker && typeof marker === 'object' && !Array.isArray(marker)
  && Object.keys(marker).length === 3
  && ['state', 'sourceBoardId', 'sourceItemId'].every(key => Object.hasOwn(marker, key))
  && ['pending', 'dismissed'].includes(marker.state)
  && typeof marker.sourceBoardId === 'string' && marker.sourceBoardId.length > 0
  && CLIPBOARD_ID_PATTERN.test(marker.sourceItemId);
function canListSyncPrompts(current: any, enabled: boolean, readOnly: boolean, coordinator: any) {
  return current && enabled === true && !readOnly && !current.isReadOnly && current.boardLoaded
    && current.loadedBoardKey === current.boardKey && current.stableBoardId != null
    && coordinator.status === 'saved' && !coordinator.hasPending;
}

function notePlacements(item: any): { item: any; containerId: string | null }[] {
  if (isNoteType(item?.type)) return [{ item, containerId: null }];
  if (item?.type !== 'column') return [];
  return (item.data?.cards || []).filter((card: any) => isNoteType(card?.type)).map((card: any) => ({ item: card, containerId: item.id }));
}

function eligibleSyncPromptSource(current: any, target: any, marker: any) {
  if (!validSyncPromptMarker(marker) || marker.state !== 'pending'
      || marker.sourceBoardId !== current.stableBoardId || marker.sourceItemId === target.item.id
      || target.item.data?.syncedNote) return null;
  const source = findNotePlacement(getAllItems(current), marker.sourceItemId);
  if (!source || source.item.type !== target.item.type || source.item.data?.syncDuplicatePrompt?.state === 'pending') return null;
  return source;
}

const findPendingSyncPrompts = (current: any, { enabled, readOnly, operationCoordinator }: any) => {
  if (!canListSyncPrompts(current, enabled, readOnly, operationCoordinator)) return [];
  const prompts: any[] = [];
  for (const item of getAllItems(current)) {
    for (const target of notePlacements(item)) {
      const marker = target.item.data?.syncDuplicatePrompt;
      const source = eligibleSyncPromptSource(current, target, marker);
      if (source) prompts.push({ target, source, marker, current });
    }
  }
  return prompts;
};
const stripSyncedNoteMetadata = (item: any) => {
  if (!item || typeof item !== 'object') return item;
  const copy = { ...item };
  if (['note', 'document'].includes(copy.type) && copy.data && typeof copy.data === 'object') {
    copy.data = { ...copy.data };
    delete copy.data.syncedNote;
    delete copy.data.syncDuplicatePrompt;
  }
  if (Array.isArray(copy.data?.cards)) copy.data = { ...copy.data, cards: copy.data.cards.map(stripSyncedNoteMetadata) };
  return copy;
};
const restoreTodoTaskAssignments = (source: any, target: any) => {
  if (source?.type !== 'todo' || target?.type !== 'todo'
      || !Array.isArray(source.data?.tasks) || !Array.isArray(target.data?.tasks)
      || source.data.tasks.length !== target.data.tasks.length) return target;
  return { ...target, data: { ...target.data, tasks: target.data.tasks.map((task: any, index: any) => {
    const sourceTask = source.data.tasks[index];
    if (!sourceTask || !task) return task;
    const restored = { ...task };
    if (Object.hasOwn(sourceTask, 'assigneeIds')) restored.assigneeIds = clone(sourceTask.assigneeIds);
    else delete restored.assigneeIds;
    return restored;
  }) } };
};
const stripSyncedNoteMetadataFromItems = (items: any) => items.map(stripSyncedNoteMetadata);
const isSupportedCrossOwnerLabelCopy = (packet: any, destination: any) => packet?.intent === 'copy'
  && packet?.source?.namespace === 'shared'
  && destination?.namespace === 'owner'
  && typeof destination?.actorId === 'string'
  && destination.actorId === destination.ownerUserId
  && Array.isArray(packet.entries) && packet.entries.length > 0
  && packet.entries.every((entry: any) => (entry?.containerId == null || isClipboardEntityId(entry.containerId))
    && (isSafeCrossOwnerLabelCopyItem(entry.item) || isSafeCrossOwnerTodoCopyItem(entry.item)));
const comparable = (value: any) => {
  const result = clone(value);
  if (result && typeof result === 'object') delete result.revision;
  return result;
};
const same = (a: any, b: any) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));
const hasRedactedShortcut = (items: any) => (items || []).some((item: any) =>
  item?.type === 'shortcut' && (typeof item.data?.targetBoardId !== 'string' || !item.data.targetBoardId)
  || item?.type === 'column' && hasRedactedShortcut(item.data?.cards));
const requestIdFor = (source: any) => source.namespace === 'shared' ? source.stableBoardId : source.boardKey;
const loadFreshBoard = (source: any) => api.get(boardPathFor(source.namespace === 'shared', requestIdFor(source)));
const getAllItems = (state: any) => Array.isArray(state?.allItems) ? state.allItems : [];
const hasColumnTarget = (items: any, columnId: any) => Array.isArray(items)
  && items.some(item => item?.id === columnId && item.type === 'column' && !item.data?.locked);
const CLIPBOARD_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isClipboardEntityId = (value: any) => typeof value === 'string' && CLIPBOARD_ID_PATTERN.test(value);

function shouldPromptForSyncedCopy(entries: any[], forceSync: boolean, enabled: boolean) {
  return !forceSync && enabled === true && entries.length === 1 && isNoteType(entries[0].item?.type);
}

function markPendingSyncCopy(copy: any, source: any, sourceBoardId: string) {
  return { ...copy, data: { ...copy.data, syncDuplicatePrompt: {
    state: 'pending', sourceBoardId, sourceItemId: source.id
  } } };
}

function selectedDuplicateEntries(before: any) {
  if (before.nestedSelection) return topItemsWithNested(getAllItems(before), before.nestedSelection);
  return getAllItems(before).filter((item: any) => before.selectedItemIds.includes(item.id))
    .map((item: any) => ({ item, containerId: null as any }));
}

function assertDuplicateStillAllowed(before: any, current: any, operationCoordinator: any) {
  if (current.actorIdentity !== before.actorIdentity || current.boardKey !== before.boardKey
    || current.stableBoardId !== before.stableBoardId || current.isReadOnly) throw new Error('The board changed before the duplicate could be saved.');
  if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection) throw new Error('The selection changed before the duplicate could be saved. Select the items again and retry.');
  if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before duplicating.');
  if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before duplicating.');
}

function assertDuplicateSourcesCurrent(sourceEntries: any, current: any) {
  for (const entry of sourceEntries) {
    const currentItem = entry.containerId
      ? getAllItems(current).find((item: any) => item.id === entry.containerId)?.data?.cards?.find((card: any) => card.id === entry.item.id)
      : getAllItems(current).find((item: any) => item.id === entry.item.id);
    if (!currentItem || !same(currentItem, entry.item)) throw new Error('A selected item changed before the duplicate could be saved.');
  }
}

function syncedCopyIntent(copy: any, source: any, current: any, containerId: any) {
  return {
    itemId: copy.id,
    source: { boardKey: current.boardKey, boardId: current.stableBoardId, itemId: source.id, containerId },
    ...(Number.isSafeInteger(source.data?.syncedNote?.revision)
      ? { expectedGroupRevision: source.data.syncedNote.revision } : {})
  };
}

function keepUnsortedCopyPositions(sources: any, copies: any) {
  return copies.map((copy: any, index: any) => (
    itemSection(sources[index]) === SECTION_UNSORTED
      ? { ...copy, x: sources[index].x, y: sources[index].y }
      : copy
  ));
}

const failImport = (message: any): never => { throw new Error(message); };
const CLIPBOARD_FINGERPRINT_PATTERN = /^h1-[0-9a-f]{32}$/;
const isPlainRecord = (value: any) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasOnlyAllowedKeys = (value: any, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
const isClipboardFingerprint = (value: any) => typeof value === 'string' && CLIPBOARD_FINGERPRINT_PATTERN.test(value);
const isBoundedText = (value: any) => typeof value === 'string' && value.length > 0 && value.length <= 256;

function isValidClipboardDescriptorShape(descriptor: any) {
  return isPlainRecord(descriptor)
    && hasOnlyAllowedKeys(descriptor, ['version', 'intent', 'copyId', 'source', 'entries'])
    && descriptor.version === 1 && ['copy', 'cut'].includes(descriptor.intent)
    && isClipboardEntityId(descriptor.copyId) && isPlainRecord(descriptor.source)
    && hasOnlyAllowedKeys(descriptor.source, ['actorIdentity', 'ownerUserId', 'namespace', 'boardKey', 'stableBoardId'])
    && Array.isArray(descriptor.entries) && descriptor.entries.length > 0 && descriptor.entries.length <= 5000;
}

function isValidClipboardSourceBoardKey(source: any, before: any) {
  if (source.namespace === 'shared') return source.boardKey === `shared:${source.stableBoardId}`;
  return source.boardKey === source.stableBoardId
    || (source.boardKey === 'home' && source.stableBoardId === before?.actorIdentity);
}

function canCopyAcrossOwners(descriptor: any, source: any, before: any) {
  return descriptor.intent === 'copy' && source.namespace === 'shared'
    && before.namespace === 'owner' && before.actorId === before.ownerUserId;
}

function isValidClipboardSource(descriptor: any, before: any) {
  const source = descriptor.source;
  return ['owner', 'shared'].includes(source.namespace)
    && typeof source.boardKey === 'string' && isValidClipboardSourceBoardKey(source, before)
    && isClipboardEntityId(source.stableBoardId)
    && isBoundedText(source.actorIdentity) && isBoundedText(source.ownerUserId)
    && source.actorIdentity === before?.actorIdentity
    && (source.ownerUserId === before?.ownerUserId || canCopyAcrossOwners(descriptor, source, before));
}

function matchesClipboardBoard(current: any, expected: any) {
  return current && current.actorIdentity === expected.actorIdentity && current.ownerUserId === expected.ownerUserId
    && current.boardKey === expected.boardKey && current.stableBoardId === expected.stableBoardId;
}

function matchesClipboardSelection(current: any, expected: any) {
  return current.selectedItemIds === expected.selectedItemIds && current.nestedSelection === expected.nestedSelection;
}

function isLoadedClipboardBoard(current: any, key: string, readOnly: boolean) {
  return current.loadedBoardKey === key && current.boardLoaded === true && !current.isReadOnly && !readOnly;
}

function clipboardViewCanPaste(current: any, readOnly: boolean) {
  return current?.actorIdentity && current.ownerUserId && isLoadedClipboardBoard(current, current.boardKey, readOnly);
}

function clipboardStylePacketIsValid(packet: any) {
  return packet?.version === 1 && isValidItemPasteStyle(packet.style) && packet.source;
}

function matchesClipboardStyleOwner(packet: any, current: any) {
  return packet.source.actorIdentity === current.actorIdentity && packet.source.ownerUserId === current.ownerUserId;
}

function canEditCutPayload(payload: any) {
  return !payload?.readOnly && !payload?.trashed && ['owner', 'editor'].includes(payload?.accessRole || 'owner');
}

function isOwnedCutPayload(payload: any, ownerUserId: string) {
  return (payload?.accessRole || 'owner') === 'owner' && payload?.ownerUserId === ownerUserId;
}

function hasSameOwnerMoveAccess(packet: any, current: any, payload: any) {
  const role = payload?.accessRole;
  return packet.source.namespace === 'owner' && current.namespace === 'owner'
    && (!role || role === 'owner') && current.accessRole === 'owner';
}

function assertCopySourcePayload(payload: any, source: any) {
  const canonicalSourceId = payload?.sharedBoardId || payload?.boardId;
  if (!payload || canonicalSourceId !== source.stableBoardId || payload.ownerUserId !== source.ownerUserId
      || payload.trashed === true || !Number.isSafeInteger(payload.revision) || payload.revision < 0
      || !Array.isArray(payload.items)) {
    throw new Error('The shared source is no longer available. Copy the items again.');
  }
}

function assertCutEntriesCurrent(entries: any[], items: any[]) {
  const hasNestedEntries = entries.some(entry => entry.containerId);
  for (const entry of entries) {
    const found = entry.containerId
      ? items.find(item => item.id === entry.containerId)?.data?.cards?.find((card: any) => card.id === entry.item.id)
      : items.find(item => item.id === entry.item.id);
    if (!found || !same(found, entry.item)) throw new Error('A cut item changed on its source board. Copy it again before moving.');
    if (hasNestedEntries && found.data?.locked) throw new Error('Unlock the selected cards before moving.');
    if (entry.containerId) {
      const container = items.find(item => item.id === entry.containerId);
      if (found.data?.locked || container?.data?.locked) throw new Error('Unlock the selected cards and their column before moving.');
      if (!container || !same(container, entry.containerSnapshot)) {
        throw new Error('The source column changed. Copy the item again before moving.');
      }
    }
  }
}

function pasteBoardAccessIsCurrent(coordinator: any, version: number) {
  return coordinator.changeVersion === version && !coordinator.hasActiveInteraction
    && coordinator.status === 'saved' && !coordinator.hasPending;
}

function assertPastePoint(point: any) {
  if (point != null && (!Number.isFinite(point?.x) || !Number.isFinite(point?.y))) {
    throw new Error('Paste position must use finite world coordinates.');
  }
}

function assertPasteSourceAccount(packet: any, before: any, crossOwnerCopy: boolean) {
  if (packet.source.actorIdentity !== before.actorIdentity
      || (crossOwnerCopy && !isSupportedCrossOwnerLabelCopy(packet, before))) {
    throw new Error(crossOwnerCopy
      ? 'Cross-owner copy supports Notes, Documents, Links, and To-do cards without mentions, Board links, or attached comments. Every task assignee must have access to the destination Board.'
      : 'This clipboard belongs to another account.');
  }
}

function canRebuildCutClipboard(board: any, ownerUserId: string) {
  return board && !board.hasLocalChanges && board.payload?.ownerUserId === ownerUserId
    && !board.payload?.readOnly && !board.payload?.trashed
    && (board.accessRole || board.payload?.accessRole || 'owner') !== 'viewer';
}

function movedClipboardEntries(movedIds: Set<any>, items: any[]) {
  const entries: any[] = [];
  for (const id of movedIds) {
    const placements: any[] = [];
    for (const item of items || []) {
      if (item.id === id) placements.push({ item, containerId: null });
      if (item.type !== 'column') continue;
      for (const card of item.data?.cards || []) {
        if (card.id === id) placements.push({ item: card, containerId: item.id });
      }
    }
    if (placements.length !== 1) return [];
    entries.push(placements[0]);
  }
  return entries;
}

function taskListAssignmentSource(copySource: any, cutSource: any, targetTask: any) {
  return (copySource || cutSource) && targetTask ? {
    boardId: (cutSource || copySource).sourceBoardId,
    namespace: (cutSource || copySource).sourceNamespace,
    ownerUserId: (cutSource || copySource).sourceOwnerUserId,
    sourceItemId: (cutSource || copySource).sourceItemId,
    sourceContainerId: (cutSource || copySource).sourceContainerId,
    targetContainerId: null as any,
    tasks: [cutSource ? {
      sourceTaskId: cutSource.sourceTaskId,
      targetTaskId: targetTask.id,
      cutMutationId: cutSource.sourceMutationId,
      expectedContent: cutSource.expectedContent,
      expectedCompleted: cutSource.expectedCompleted
    } : {
      sourceTaskId: copySource.sourceTaskId,
      targetTaskId: targetTask.id,
      expectedAssigneeIds: copySource.expectedAssigneeIds,
      expectedShowAssignmentsPresent: copySource.expectedShowAssignmentsPresent,
      ...(copySource.expectedShowAssignmentsPresent ? { expectedShowAssignments: copySource.expectedShowAssignments } : {}),
      expectedContent: copySource.expectedContent,
      expectedCompleted: copySource.expectedCompleted,
      fallbackOnStale: true
    }]
  } : null;
}

function canPasteIntoBoard(before: any, readOnly: any, operationCoordinator: any) {
  return Boolean(before?.actorIdentity) && Boolean(before.ownerUserId) && before.boardLoaded === true
    && before.loadedBoardKey === before.boardKey && !before.isReadOnly && !readOnly
    && !operationCoordinator.hasActiveInteraction;
}

function hasValidEntryFingerprints(entry: any, intent: any) {
  if (intent === 'copy') return entry.itemFingerprint === undefined && entry.containerFingerprint === undefined;
  if (intent !== 'cut') return true;
  return isClipboardFingerprint(entry.itemFingerprint)
    && (entry.containerId === null ? entry.containerFingerprint === undefined : isClipboardFingerprint(entry.containerFingerprint));
}

function isValidClipboardEntry(entry: any, intent: any) {
  return isPlainRecord(entry)
    && hasOnlyAllowedKeys(entry, ['itemId', 'containerId', 'itemFingerprint', 'containerFingerprint'])
    && isClipboardEntityId(entry.itemId)
    && (entry.containerId === null || isClipboardEntityId(entry.containerId))
    && hasValidEntryFingerprints(entry, intent);
}

function validateClipboardEntries(descriptor: any) {
  const seen = new Set<any>();
  for (const entry of descriptor.entries) {
    if (!isValidClipboardEntry(entry, descriptor.intent)) failImport('The clipboard item list is invalid. Copy the items again.');
    const key = `${entry.containerId || ''}\u0000${entry.itemId}`;
    if (seen.has(key)) failImport('The clipboard item list contains a duplicate. Copy the items again.');
    seen.add(key);
  }
}

function isUsableClipboardSourcePayload(payload: any, source: any, intent: any) {
  const canonicalId = payload?.sharedBoardId || payload?.boardId;
  return Boolean(payload) && canonicalId === source.stableBoardId && payload.ownerUserId === source.ownerUserId
    && payload.trashed !== true && !(intent === 'cut' && payload.readOnly === true)
    && Number.isSafeInteger(payload.revision) && payload.revision >= 0
    && Array.isArray(payload.items);
}

function resolveClipboardImportEntry(payload: any, entry: any, intent: any) {
  const item = findClipboardEntry(payload.items, entry.itemId, entry.containerId);
  if (!item) failImport('A copied item changed or is no longer available. Copy the items again.');
  if (intent === 'cut') {
    if (computeBoardClipboardFingerprint(item) !== entry.itemFingerprint) {
      failImport('A cut item changed since it was copied. Copy it again before moving it.');
    }
    if (entry.containerId !== null) {
      const container = findClipboardContainer(payload.items, entry.containerId);
      if (!container || computeBoardClipboardFingerprint(container) !== entry.containerFingerprint) {
        failImport('The source column changed since the item was cut. Copy it again before moving it.');
      }
    }
  }
  return { item, containerId: entry.containerId };
}

const matchesSourcePayload = (board: any, payload: any) => !board.hasLocalChanges
  && board.revision === payload.revision && same(board.items, payload.items);

async function ensureCutSourceBoard(operationCoordinator: any, source: any, payload: any) {
  const registered = operationCoordinator.getBoard(source.boardKey);
  if (registered) {
    if (!matchesSourcePayload(registered, payload)) {
      failImport('The source board has unsaved or stale changes. Save or reload it before moving items.');
    }
    return;
  }
  await operationCoordinator.applyRemotePayload(source.boardKey, payload);
  const installed = operationCoordinator.getBoard(source.boardKey);
  if (!installed || !matchesSourcePayload(installed, payload)) {
    failImport('The source board could not be loaded safely. Reload it before moving items.');
  }
}

function findClipboardEntry(items: any, itemId: any, containerId: any) {
  if (containerId === null) {
    const matches = (items || []).filter((item: any) => item?.id === itemId);
    return matches.length === 1 ? matches[0] : null;
  }
  const containers = (items || []).filter((item: any) => item?.id === containerId && item.type === 'column');
  if (containers.length !== 1) return null;
  const cards = (containers[0].data?.cards || []).filter((item: any) => item?.id === itemId);
  return cards.length === 1 ? cards[0] : null;
}

function findClipboardContainer(items: any, containerId: any) {
  const matches = (items || []).filter((item: any) => item?.id === containerId && item.type === 'column');
  return matches.length === 1 ? matches[0] : null;
}

function extractClipboardHtmlText(html: any) {
  if (typeof html !== 'string' || !html || typeof DOMParser === 'undefined') return '';
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('script, style, noscript, template, iframe, object, embed, svg, math')
    .forEach(node => node.remove());
  const blocks = new Set<any>(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DIV', 'DL', 'FIELDSET', 'FIGCAPTION',
    'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'LI', 'MAIN', 'NAV', 'OL',
    'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
  let text = '';
  const appendBlockBreak = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  const visit = (node: any) => {
    if (node.nodeType === Node.TEXT_NODE) { text += node.nodeValue || ''; return; }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE
      && node.nodeType !== Node.DOCUMENT_NODE) return;
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') { text += '\n'; return; }
    const isBlock = node.nodeType === Node.ELEMENT_NODE && blocks.has(node.tagName);
    if (isBlock) appendBlockBreak();
    for (const child of node.childNodes || []) visit(child);
    if (isBlock) appendBlockBreak();
  };
  visit(parsed.body);
  return text.replace(/\u00a0/g, ' ').replace(/[\t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parseExternalHttpUrl(value: any) {
  if (typeof value !== 'string' || !value) return null;
  value = value.trim();
  if (!value || /\s/u.test(value)) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname && !url.username && !url.password
      ? url.href : null;
  } catch { return null; }
}

function centeredPasteCoordinate(anchor: any, rect: DOMRect | undefined, axis: 'x' | 'y', transform: any, scale: number) {
  if (Number.isFinite(anchor)) return anchor;
  if (!rect) return 72;
  const extent = axis === 'x' ? rect.width : rect.height;
  return (extent / 2 - (transform?.[axis] || 0)) / scale;
}

function placeCanvasItems(items: any, state: any, getItemDimensions: any, anchor: any = null) {
  if (!items.length) return items;
  const rect = state.boardRef?.current?.getBoundingClientRect();
  const scale = state.transform?.scale || 1;
  const x = centeredPasteCoordinate(anchor?.x, rect, 'x', state.transform, scale);
  const y = centeredPasteCoordinate(anchor?.y, rect, 'y', state.transform, scale);
  return placeItemsAtCenter(items, x, y, state.gridSize || 24,
    (item: any) => getItemSize(item, state.gridSize || 24, getItemDimensions), state.snapToGrid);
}

function getPasteGroupBounds(items: any, contextItems: any, state: any, getItemDimensions: any) {
  const gridSize = state.gridSize || 24;
  const combined = [...(contextItems || []), ...items];
  const itemById = buildArrowEndpointIndex(combined, new Map<any, any>(), getItemDimensions);
  let bounds: any = null;
  const include: any = (point: any) => {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    bounds = bounds ? {
      minX: Math.min(bounds.minX, point.x), minY: Math.min(bounds.minY, point.y),
      maxX: Math.max(bounds.maxX, point.x), maxY: Math.max(bounds.maxY, point.y)
    } : { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
  };
  items.forEach((item: any, index: any) => {
    if (item.type === 'arrow') {
      const arrowBounds = getArrowBounds(item, itemById, gridSize, getItemDimensions);
      if (arrowBounds) { include({ x: arrowBounds.minX, y: arrowBounds.minY }); include({ x: arrowBounds.maxX, y: arrowBounds.maxY }); }
      else include({ x: Number.isFinite(item.x) ? item.x : index * gridSize, y: Number.isFinite(item.y) ? item.y : index * gridSize });
      return;
    }
    const x = Number.isFinite(item.x) ? item.x : index * gridSize;
    const y = Number.isFinite(item.y) ? item.y : index * gridSize;
    const { w, h } = getItemSize(item, gridSize, getItemDimensions);
    include({ x, y }); include({ x: x + w, y: y + h });
  });
  return bounds;
}

function ensureItemPositions(items: any, fallbackX = 72, fallbackY = 72, gridSize = 24) {
  return items.map((item: any, index: any) => ({
    ...item,
    x: Number.isFinite(item.x) ? item.x : fallbackX + index * gridSize,
    y: Number.isFinite(item.y) ? item.y : fallbackY + index * gridSize
  }));
}

function prependSectionItems(items: any, section: any, incomingItems: any) {
  if (!incomingItems.length) return items;
  const firstIndex = items.findIndex((item: any) => itemSection(item) === section);
  if (firstIndex < 0) return [...items, ...incomingItems];
  return [...items.slice(0, firstIndex), ...incomingItems, ...items.slice(firstIndex)];
}

function insertCopiesAfterSources(items: any, sources: any, copies: any) {
  const copiesBySourceId = new Map<any, any>(sources.map((source: any, index: any) => [source.id, copies[index]]));
  const result: any[] = [];
  for (const item of items) {
    result.push(item);
    const copy = copiesBySourceId.get(item.id);
    if (copy) result.push(copy);
  }
  return result;
}

function pairBoardCards(sources: any, copies: any, pairs: any[] = []) {
  for (let i = 0; i < Math.min(sources.length, copies.length); i += 1) {
    const source = sources[i]; const copy = copies[i];
    if (source?.type === 'board' && copy?.type === 'board') pairs.push([source, copy]);
    const sourceCards = source?.type === 'column' ? source.data?.cards || [] : [];
    const copyCards = copy?.type === 'column' ? copy.data?.cards || [] : [];
    pairBoardCards(sourceCards, copyCards, pairs);
  }
  return pairs;
}

function topItemsWithNested(items: any, selection: any) {
  const resolved = resolveNestedCommandSelection(items, selection);
  return resolved?.entries ?? [];
}

const attachmentFrom = (attachments: any, id: any) => attachments instanceof Map
  ? attachments.get(id)
  : attachments?.[id] || null;

function isCaptionTarget(item: any, attachments: any) {
  if (item?.type === 'link') return true;
  if (item?.type !== 'file') return false;
  const mimeType = attachmentFrom(attachments, item.data?.attachmentId)?.mimeType;
  return isRasterImageMime(mimeType);
}

function selectedCaptionTargets(items: any, selectedItemIds: any, nestedSelection: any, attachments: any) {
  if (nestedSelection) {
    if (getNestedCardIds(nestedSelection).length !== 1) return [];
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = column?.data?.cards?.find((item: any) => item.id === nestedSelection.cardId);
    return isCaptionTarget(card, attachments)
      ? [{ type: 'nested', columnId: column.id, itemId: card.id, item: card }]
      : [];
  }
  const byId = new Map<any, any>(items.map((item: any) => [item.id, item]));
  return (selectedItemIds || []).map((id: any) => byId.get(id)).filter((item: any) => isCaptionTarget(item, attachments))
    .map((item: any) => ({ type: 'top-level', itemId: item.id, item }));
}

function isCaptionVisible(item: any) {
  if (item.type === 'link') {
    const text = getLinkCaptionText(item.data).trim();
    return item.data?.showCaption === true
      || (item.data?.showCaption !== false && Boolean(text));
  }
  return item.data?.showCaption === true;
}

function replaceCaptionTarget(items: any, target: any, content: any, modifiedAt: any, attachments: any) {
  let changed = false;
  const update = (item: any) => {
    if (!isCaptionTarget(item, attachments) || isCaptionVisible(item)) return item;
    if (item.type !== 'link' && item.type !== 'file') return item;
    changed = true;
    return { ...item, data: { ...item.data, caption: content, showCaption: true, modifiedAt } };
  };
  const next = items.map((item: any) => {
    if (target.type === 'top-level' && item.id === target.itemId) return update(item);
    if (target.type !== 'nested' || item.id !== target.columnId || item.type !== 'column') return item;
    let cardsChanged = false;
    const cards = (Array.isArray(item.data?.cards) ? item.data.cards : []).map((card: any) => {
      if (card.id !== target.itemId) return card;
      const nextCard = update(card);
      if (nextCard !== card) cardsChanged = true;
      return nextCard;
    });
    if (!cardsChanged) return item;
    changed = true;
    return { ...item, data: { ...item.data, cards, modifiedAt } };
  });
  return changed ? next : items;
}

function styleTargets(items: any, selectedItemIds: any, nestedSelection: any) {
  if (nestedSelection) {
    if (getNestedCardIds(nestedSelection).length !== 1) return null;
    const column = items.find((item: any) => item.id === nestedSelection.columnId && item.type === 'column');
    const card = column?.data?.cards?.find((item: any) => item.id === nestedSelection.cardId);
    return card ? [{ item: card, columnId: column.id }] : null;
  }
  if (!Array.isArray(selectedItemIds) || selectedItemIds.length === 0
    || new Set<any>(selectedItemIds).size !== selectedItemIds.length) return null;
  const byId = new Map<any, any>(items.map((item: any) => [item.id, item]));
  const targets = selectedItemIds.map(id => byId.get(id));
  return targets.some(item => !item || (item.type !== 'note' && item.type !== 'todo'))
    ? null
    : targets.map(item => ({ item, columnId: null as any }));
}

function getExternalPasteAnchor(current: any, options: Record<string, any>) {
  const boardRect = current.boardRef?.current?.getBoundingClientRect();
  const boardScale = current.transform?.scale || 1;
  return options.placementAnchor || (boardRect ? {
    x: (boardRect.width / 2 - (current.transform?.x || 0)) / boardScale,
    y: (boardRect.height / 2 - (current.transform?.y || 0)) / boardScale
  } : { x: 72, y: 72 });
}

function readClipboardData(transfer: any, type: string) {
  try { return transfer.getData?.(type) || ''; } catch { return ''; }
}

function readClipboardFiles(transfer: any) {
  const files: any[] = [];
  try {
    for (const file of Array.from(transfer.files || [])) if (typeof File !== 'undefined' && file instanceof File) files.push(file);
    if (!files.length) {
      for (const item of Array.from<any>(transfer.items || [])) {
        if (item?.kind !== 'file') continue;
        const file = item.getAsFile?.();
        if (typeof File !== 'undefined' && file instanceof File) files.push(file);
      }
    }
  } catch { /* Use available text if the browser blocks file access. */ }
  return files;
}

function readClipboardText(plainText: string, html: string) {
  if (new TextEncoder().encode(plainText).byteLength > MAX_ITEM_DATA_BYTES) {
    throw new Error('Pasted text is larger than the item limit.');
  }
  if (new TextEncoder().encode(html).byteLength > MAX_ITEM_DATA_BYTES) {
    if (!plainText.trim()) throw new Error('Pasted HTML is larger than the supported limit.');
    html = '';
  }
  return { text: plainText.trim() ? plainText : extractClipboardHtmlText(html), html };
}

function createClipboardNoteContent(text: string, html: string, sizeError: string, richClipboard?: RichClipboard) {
  const contentText = text.replace(/\r\n?/g, '\n');
  if (!isPlainTextNoteWithinLimits(contentText)) throw new Error(sizeError);
  const hasUnconvertedHtmlTable = /<table\b/i.test(html);
  const parsedContent = html && !hasUnconvertedHtmlTable ? richClipboard?.parsePastedNoteHTML(html) : null;
  const richContent = parsedContent && !validateNoteContent(parsedContent)
    && getNoteText({ content: parsedContent }).trim() ? parsedContent : null;
  const content = richContent || createNoteContent(contentText);
  const contentError = validateNoteContent(content);
  if (contentError) throw new Error(contentError);
  return content;
}

export function useBoardCopyCommands({ stateRef, promptState, clipboardRef, uploadFilesRef, setAllItems, setSelectedItemIds, setNestedSelection, setIsUnsortedOpen, closeContextMenu, operationCoordinator, readOnly, getItemDimensions, renderState, syncDuplicateNotes = true }: any) {
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const [commandError, setCommandError] = useState('');
  const [clipboardRevision, setClipboardRevision] = useState(0);
  const pasteExternalClipboardRef = useRef<any>(null);
  const fail = useCallback((error: any) => { setCommandError(error?.message || String(error)); }, []);
  const snapshot = useCallback(() => stateRef.current, [stateRef]);
  const commentScopesForEntry = useCallback((entry: any, boardScope: any, destinationContainerId = entry.containerId) => {
    const scopes = enumerateCommentReplyDraftScopesForItem(entry.item, {
      boardScope,
      rootItemId: destinationContainerId || entry.item.id,
      container: destinationContainerId || null
    });
    if (!scopes) return null;
    // Standalone comment cards use their containing Column in the recovery key.
    return scopes.map(scope => scope.scopeKind === 'standalone' && destinationContainerId
      ? { ...scope, rootItemId: destinationContainerId, container: destinationContainerId }
      : scope);
  }, []);
  const commentMoveIsSafe = useCallback((state: any, entries: any, sourceBoardScope: any, destinationBoardScope: any, destinationContainerId: any) => {
    const sourceScopes = entries.flatMap((entry: any) => commentScopesForEntry(entry, sourceBoardScope, entry.containerId) || []);
    if (entries.some((entry: any) => !commentScopesForEntry(entry, sourceBoardScope, entry.containerId))) return false;
    const destinationScopes = entries.flatMap((entry: any) => commentScopesForEntry(entry, destinationBoardScope, destinationContainerId) || []);
    if (entries.some((entry: any) => !commentScopesForEntry(entry, destinationBoardScope, destinationContainerId))) return false;
    const key = (scope: any) => JSON.stringify(scope);
    const sourceKeys = sourceScopes.map(key).sort();
    const destinationKeys = destinationScopes.map(key).sort();
    const changesScope = sourceKeys.length !== destinationKeys.length
      || sourceKeys.some((scope: any, index: any) => scope !== destinationKeys[index]);
    if (!changesScope) return true;
    if (hasActiveCommentEditor(state)) return false;
    if (!editorDraftRecovery?.actor || typeof editorDraftRecovery.hasUnresolvedCommentReplyDraft !== 'function') return false;
    return [...sourceScopes, ...destinationScopes].every(scope => !editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope));
  }, [commentScopesForEntry, editorDraftRecovery]);
  const getPendingSyncPrompts = useCallback((current = snapshot()) => findPendingSyncPrompts(current, {
    enabled: syncDuplicateNotes, readOnly, operationCoordinator
  }), [operationCoordinator, readOnly, snapshot, syncDuplicateNotes]);
  const pendingSyncPrompts = findPendingSyncPrompts(promptState, {
    enabled: syncDuplicateNotes, readOnly, operationCoordinator
  });
  const syncPromptTargetIds = pendingSyncPrompts.map(prompt => prompt.target.item.id);
  const syncPromptOpen = pendingSyncPrompts.length > 0;
  const resolveSyncPreference = useCallback(async (shouldSync: any, targetItemId: any) => {
    const prompt = getPendingSyncPrompts().find(candidate => candidate.target.item.id === targetItemId);
    if (!prompt) return;
    const { current, source, target, marker } = prompt;
    const isCurrent = () => {
      const latest = snapshot();
      return latest?.actorIdentity === current.actorIdentity && latest?.boardKey === current.boardKey
        && latest?.stableBoardId === current.stableBoardId && latest?.loadedBoardKey === current.loadedBoardKey
        && latest?.boardLoaded === true && !latest?.isReadOnly && readOnly !== true
        && syncDuplicateNotes === true;
    };
    if (!isCurrent()) return;
    try {
      if (shouldSync === true) {
        await operationCoordinator.runNoteSync(current.boardKey,
          { itemId: source.item.id, containerId: source.containerId },
          { itemId: target.item.id, containerId: target.containerId },
          { expectedSourceData: clone(source.item.data), expectedTargetData: clone(target.item.data), isCurrent });
        return;
      }
      const expectedTargetData = clone(target.item.data);
      const nextMarker = { ...marker, state: 'dismissed' };
      const updated = setAllItems((previous: any) => {
        if (!isCurrent()) return previous;
        const liveTarget = findNotePlacement(previous, target.item.id);
        if (!liveTarget || JSON.stringify(liveTarget.item.data) !== JSON.stringify(expectedTargetData)
            || liveTarget.item.data?.syncDuplicatePrompt?.state !== 'pending') return previous;
        return mapNotePlacement(previous, target.item.id, (item: any) => ({
          ...item,
          data: { ...item.data, syncDuplicatePrompt: nextMarker, modifiedAt: Date.now() }
        }));
      });
      if (updated === false) throw new Error('The copied note changed before the choice could be saved.');
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        throw new Error(operationCoordinator.error || 'The choice is still waiting for the server.');
      }
    } catch (error: any) {
      fail(error);
    }
  }, [fail, getPendingSyncPrompts, operationCoordinator, readOnly, setAllItems, snapshot, syncDuplicateNotes]);

  const registerClones = useCallback((sourceItems: any, cloneItems: any, sourceState: any, sourceContainerId: any = null) => {
    const taskAssignmentEntries = pairTodoAssignmentClones(sourceItems, cloneItems, {
      sourceBoardId: sourceState.stableBoardId, namespace: sourceState.namespace,
      ownerUserId: sourceState.ownerUserId, sourceContainerId, targetContainerId: sourceContainerId
    });
    if (taskAssignmentEntries.length) operationCoordinator.registerTaskAssignmentCloneSources(sourceState.boardKey, taskAssignmentEntries);
    const mentionEntries = pairMentionCloneItems(sourceItems, cloneItems, sourceContainerId).flatMap(([source, copy, containerId]) => {
      if (source?.type === 'board' || !hasMentionOccurrencesInCloneTree(source)) return [];
      if (!Number.isSafeInteger(sourceState.revision)) return [];
      return [{ itemId: copy.id, source: {
        boardId: sourceState.stableBoardId, itemId: source.id, containerId,
        ownerUserId: sourceState.ownerUserId, revision: sourceState.revision,
        contextMap: buildMentionCloneContextMap(source, copy)
      } }];
    });
    if (mentionEntries.length) operationCoordinator.registerMentionCloneSources(sourceState.boardKey, mentionEntries);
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
        namespace: sourceState.namespace, ownerUserId: sourceState.ownerUserId,
        containerId: sourceContainerId
      } };
    });
    if (labelEntries.length) operationCoordinator.registerLabelCloneSources(sourceState.boardKey, labelEntries);
  }, [operationCoordinator]);

  const cloneForDrag = useCallback((sources: any) => {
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
    catch (error: any) { fail(error); return null; }
    return copies;
  }, [fail, operationCoordinator, registerClones, snapshot]);

  const makeClipboard = useCallback((entries: any, intent: any, sourceState = snapshot(), copyId = crypto.randomUUID()) => {
    const current = sourceState;
    const containerSnapshots = new Map<string, any>();
    const items = entries.map((entry: any) => {
      const { containerId } = entry;
      if (containerId && !containerSnapshots.has(containerId)) {
        const container = getAllItems(current).find((item: any) => item.id === containerId)
          || current.items?.find((item: any) => item.id === containerId);
        containerSnapshots.set(containerId, clone(container));
      }
      return { item: clone(entry.item), containerId, containerSnapshot: containerId ? containerSnapshots.get(containerId) : null };
    });
    const boardSources = Object.create(null);
    const commentSources = Object.create(null);
    const labelSources = Object.create(null);
    const mentionSources = Object.create(null);
    for (const entry of entries) {
      const trackMentions = (item: any, containerId: any) => {
        if (item?.type !== 'board' && hasMentionOccurrencesInCloneTree(item)) {
          if (Number.isSafeInteger(current.revision)) {
            mentionSources[item.id] = { boardId: current.stableBoardId, itemId: item.id, containerId,
              ownerUserId: current.ownerUserId, revision: current.revision,
              contextMap: buildMentionCloneContextMap(item, item) };
          }
        }
      };
      const trackBoardCommentAndLabelSources = (item: any, containerId: any) => {
        if (item?.type === 'board') boardSources[item.id] = operationCoordinator.getBoardCloneSource(current.boardKey, item.id)
          || { boardId: item.id, namespace: current.namespace, ownerUserId: current.ownerUserId };
        if (item?.type === 'comment' && Array.isArray(item.data?.messages) && item.data.messages.length > 0) {
          commentSources[item.id] = operationCoordinator.getCommentCloneSource(current.boardKey, item.id)
            || { boardId: current.stableBoardId, threadId: item.id, namespace: current.namespace, ownerUserId: current.ownerUserId };
        }
        if (isLabelableItemType(item) && Array.isArray(item.data?.labels) && item.data.labels.length > 0) {
          labelSources[item.id] = { boardId: current.stableBoardId, itemId: item.id,
            namespace: current.namespace, ownerUserId: current.ownerUserId, containerId };
        }
      };
      const visit = (item: any, containerId: any = null) => {
        trackMentions(item, containerId);
        trackBoardCommentAndLabelSources(item, containerId);
        if (item?.type === 'column') (item.data?.cards || []).forEach((card: any) => visit(card, item.id));
        if (supportsAttachedComments(item)) (item.data?.attachedComments || []).forEach(visit);
      };
      visit(entry.item, entry.containerId);
    }
    clipboardRef.current = { version: 1, copyId, intent, style: getItemPasteStyle(items[0]?.item), source: {
      actorIdentity: current.actorIdentity, boardKey: current.boardKey,
      stableBoardId: current.stableBoardId, ownerUserId: current.ownerUserId,
      namespace: current.namespace
    }, entries: items, boardSources, commentSources, labelSources, mentionSources };
    setClipboardRevision(value => value + 1);
  }, [clipboardRef, operationCoordinator, snapshot]);

  const importClipboardDescriptor = useCallback(async (descriptor: any) => {
    const before = snapshot();
    const clipboardBeforeImport = clipboardRef.current;
    if (!isValidClipboardDescriptorShape(descriptor)) failImport('The clipboard data is invalid. Copy the items again.');
    const source = descriptor.source;
    if (!isValidClipboardSource(descriptor, before)) {
      failImport('This clipboard belongs to another account or has invalid source information.');
    }
    if (!canPasteIntoBoard(before, readOnly, operationCoordinator)) failImport('Load an editable board before pasting.');
    validateClipboardEntries(descriptor);
    const scope = {
      actorIdentity: before.actorIdentity, actorId: before.actorId, ownerUserId: before.ownerUserId,
      namespace: before.namespace,
      boardKey: before.boardKey, stableBoardId: before.stableBoardId,
      loadedBoardKey: before.loadedBoardKey, selectedItemIds: before.selectedItemIds,
      nestedSelection: before.nestedSelection
    };
    const scopeIsCurrent = () => {
      const current = snapshot();
      return current?.actorIdentity === scope.actorIdentity && current.ownerUserId === scope.ownerUserId
        && current.actorId === scope.actorId && current.namespace === scope.namespace
        && current.boardKey === scope.boardKey && current.stableBoardId === scope.stableBoardId
        && current.loadedBoardKey === scope.loadedBoardKey && current.boardLoaded === true
        && current.selectedItemIds === scope.selectedItemIds && current.nestedSelection === scope.nestedSelection
        && clipboardRef.current === clipboardBeforeImport
        && !current.isReadOnly && !readOnly && !operationCoordinator.hasActiveInteraction;
    };
    if (!scopeIsCurrent()) failImport('The board changed before clipboard access. Retry paste.');
    const payload = await loadFreshBoard(source);
    if (!isUsableClipboardSourcePayload(payload, source, descriptor.intent)) {
      failImport('The source board is no longer available. Copy the items again.');
    }
    if (!scopeIsCurrent()) failImport('The board changed while clipboard access was checked. Retry paste.');
    const entries = descriptor.entries.map((entry: any) => resolveClipboardImportEntry(payload, entry, descriptor.intent));
    if (payload.ownerUserId !== before.ownerUserId
        && !isSupportedCrossOwnerLabelCopy({ intent: descriptor.intent, source, entries }, before)) {
      failImport('Cross-owner copy supports Notes, Documents, Links, and To-do cards without mentions, Board links, or attached comments. Every task assignee must have access to the destination Board.');
    }
    if (hasRedactedShortcut(entries.map((entry: any) => entry.item))) {
      failImport('A shortcut target is hidden. It cannot be copied.');
    }
    if (descriptor.intent === 'cut') {
      await ensureCutSourceBoard(operationCoordinator, source, payload);
      if (!scopeIsCurrent()) failImport('The board changed while source access was checked. Retry paste.');
    }
    const sourceState = {
      actorIdentity: source.actorIdentity, ownerUserId: source.ownerUserId,
      boardKey: source.boardKey, stableBoardId: source.stableBoardId,
      namespace: source.namespace, items: payload.items, allItems: payload.items, revision: payload.revision
    };
    makeClipboard(entries, descriptor.intent, sourceState, descriptor.copyId);
    return true;
  }, [clipboardRef, makeClipboard, operationCoordinator, readOnly, snapshot]);

  const writeClipboardToSystem = useCallback(async () => {
    const packet = clipboardRef.current;
    const descriptor = createBoardClipboardDescriptor(packet);
    if (!descriptor) return false;
    const sourceBoard = operationCoordinator.getBoard(packet.source.boardKey);
    const attachments = sourceBoard?.payload?.attachments;
    const plainText = packet.entries.map(({ item }: any) =>
      getItemDisplayText(item, { attachments }) || getItemSearchText(item, { attachments }) || item?.type || 'Item'
    ).join('\n');
    return writeBoardClipboard(descriptor, plainText);
  }, [clipboardRef, operationCoordinator]);

  const loadPastedLinkPreview = useCallback(async (itemId: any, originalUrl: any, scope: any) => {
    try {
      const result = await api.post(linkPreviewPath, { url: originalUrl });
      const live = snapshot();
      if (!result || !live?.boardLoaded || live.loadedBoardKey !== scope.boardKey
        || live.actorIdentity !== scope.actorIdentity || live.ownerUserId !== scope.ownerUserId
        || live.boardKey !== scope.boardKey || live.stableBoardId !== scope.stableBoardId || live.isReadOnly || readOnly) return;
      const metadata = normalizeLinkPreviewResult(result);
      setAllItems((previous: any) => previous.map((item: any) => {
        if (item.id !== itemId || item.type !== 'link' || item.data?.url !== originalUrl) return item;
        return { ...item, data: applyLinkPreviewMetadata(item.data, metadata) };
      }));
    } catch { /* Keep the pasted URL as a usable link when preview lookup fails. */ }
  }, [readOnly, setAllItems, snapshot]);

  const pasteExternalClipboard = useCallback((transfer: any, options: Record<string, any> = {}, richClipboard = richClipboardRuntime) => {
    const current = snapshot();
    const matchesRenderState = () => !renderState || !(current.actorIdentity !== renderState.actorIdentity
      || current.ownerUserId !== renderState.ownerUserId || current.boardKey !== renderState.boardKey
      || current.stableBoardId !== renderState.stableBoardId || current.loadedBoardKey !== renderState.loadedBoardKey
      || current.boardLoaded !== renderState.boardLoaded || current.isReadOnly !== renderState.isReadOnly);
    const canPasteExternal = () => !(!transfer || !current?.actorIdentity || !current.ownerUserId || !current.boardLoaded
      || current.loadedBoardKey !== current.boardKey || current.isReadOnly || readOnly
      || operationCoordinator.hasActiveInteraction);
    if (!canPasteExternal() || !matchesRenderState()) return false;
    const section = options.section === SECTION_UNSORTED ? SECTION_UNSORTED : SECTION_CANVAS;
    const pasteAnchor = getExternalPasteAnchor(current, options);
    const plainText = readClipboardData(transfer, 'text/plain');
    const html = readClipboardData(transfer, 'text/html');
    const todoTaskCopyPayload = readClipboardData(transfer, TODO_TASK_COPY_MIME);
    const todoTaskCutPayload = readClipboardData(transfer, TODO_TASK_CUT_MIME);
    const files = readClipboardFiles(transfer);
    if (html.trim() && !richClipboard) {
      // Clipboard event data is only readable during the event.
      const capturedData = {
        'text/plain': plainText,
        'text/html': html,
        [TODO_TASK_COPY_MIME]: todoTaskCopyPayload,
        [TODO_TASK_CUT_MIME]: todoTaskCutPayload
      };
      const capturedTransfer = { getData: (type: keyof typeof capturedData) => capturedData[type], files };
      void import('./richClipboard').then(parsers => {
        richClipboardRuntime = parsers;
        const latest = snapshot();
        if (latest.actorIdentity !== current.actorIdentity || latest.ownerUserId !== current.ownerUserId
          || latest.boardKey !== current.boardKey || latest.stableBoardId !== current.stableBoardId) return;
        pasteExternalClipboardRef.current?.(capturedTransfer, { ...options, placementAnchor: pasteAnchor }, parsers);
      }).catch(fail);
      return true;
    }


    const insertItem = (sourceItem: any, url: any = null, taskAssignmentCloneSource: any = null) => {
      const item = section === SECTION_UNSORTED
        ? { ...sourceItem, section, x: 0, y: 0 }
        : placeCanvasItems([sourceItem], current, getItemDimensions, pasteAnchor)[0];
      const allItems = getAllItems(current);
      const addToItems = (items: any) => section === SECTION_UNSORTED
        ? prependSectionItems(items, SECTION_UNSORTED, [item]) : [...items, item];
      const validateNextItems = (nextItems: any) => {
        if (nextItems.length > MAX_BOARD_ITEMS) return `A board may contain at most ${MAX_BOARD_ITEMS} items.`;
        const error = validateImportedItems(nextItems);
        if (error) return error;
        if (new TextEncoder().encode(JSON.stringify(nextItems)).byteLength > MAX_BOARD_REQUEST_BYTES) {
          return 'The board is too large to accept this paste.';
        }
        return null;
      };
      const validationError = validateNextItems(addToItems(allItems));
      if (validationError) throw new Error(validationError);
      if (taskAssignmentCloneSource) {
        try {
          operationCoordinator.registerTaskAssignmentCloneSources(current.boardKey, [{ itemId: item.id, source: taskAssignmentCloneSource }]);
        } catch { /* Keep a usable text and chip paste when private provenance is stale or unavailable. */ }
      }
      setAllItems((previous: any) => {
        const nextItems = addToItems(Array.isArray(previous) ? previous : []);
        return validateNextItems(nextItems) ? previous : nextItems;
      });
      if (url) void loadPastedLinkPreview(item.id, url, {
        actorIdentity: current.actorIdentity, ownerUserId: current.ownerUserId,
        boardKey: current.boardKey, stableBoardId: current.stableBoardId
      });
      if (section === SECTION_CANVAS) setSelectedItemIds([item.id]);
      setNestedSelection?.(null);
      return true;
    };

    const uploadClipboardFiles = (files: File[]) => {
      const upload = uploadFilesRef?.current;
      if (typeof upload !== 'function') return false;
      const placement = section === SECTION_CANVAS ? placeCanvasItems([
        { id: 'clipboard-placement', type: 'file', data: getDefaultItemDimensions('file') }
      ], current, getItemDimensions)[0] : null;
      upload(files, {
        section,
        ...(placement ? { x: placement.x + getItemDimensions({ type: 'file', data: getDefaultItemDimensions('file') }).width / 2,
          y: placement.y + getItemDimensions({ type: 'file', data: getDefaultItemDimensions('file') }).height / 2 } : {})
      });
      return true;
    };

    const pasteCaptions = (captionTargets: any[]) => {
      const { text, html: noteHtml } = readClipboardText(plainText, html);
      if (!text.trim()) return true;
      const content = createClipboardNoteContent(text, noteHtml, 'Pasted text exceeds the caption size limit.', richClipboard);

      const expected = {
        actorIdentity: current.actorIdentity,
        ownerUserId: current.ownerUserId,
        boardKey: current.boardKey,
        stableBoardId: current.stableBoardId,
        selectedItemIds: current.selectedItemIds,
        nestedSelection: current.nestedSelection
      };
      setAllItems((previous: any) => {
        const live = snapshot();
        if (!matchesClipboardBoard(live, expected) || !isLoadedClipboardBoard(live, expected.boardKey, readOnly)
          || !matchesClipboardSelection(live, expected) || operationCoordinator.hasActiveInteraction) return previous;

        let next = Array.isArray(previous) ? previous : [];
        for (const target of captionTargets) {
          const candidate = replaceCaptionTarget(next, target, content, Date.now(), live.attachments);
          if (candidate === next || validateImportedItems(candidate)
            || new TextEncoder().encode(JSON.stringify(candidate)).byteLength > MAX_BOARD_REQUEST_BYTES) continue;
          next = candidate;
        }
        return next;
      });
      return true;
    };

    const pasteTaskList = (taskListData: NonNullable<ReturnType<RichClipboard['parseExternalHtmlTaskList']>>) => {
      const cutSource = richClipboard?.parseInternalTodoTaskCut(html, todoTaskCutPayload, taskListData);
      const pendingCut = cutSource && operationCoordinator.waitForTaskCut?.(cutSource.sourceMutationId);
      if (pendingCut) {
        const captured = {
          actorIdentity: current.actorIdentity,
          ownerUserId: current.ownerUserId,
          boardKey: current.boardKey,
          stableBoardId: current.stableBoardId,
          loadedBoardKey: current.loadedBoardKey,
          section,
          pasteAnchor,
          plainText,
          html,
          cutPayload: todoTaskCutPayload
        };
        void pendingCut.then((committed: any) => {
          if (committed === 'conflict') {
            setCommandError('The cut paste was not applied. Resolve the board conflict, then paste again from the clipboard.');
            return;
          }
          const live = snapshot();
          if (!matchesClipboardBoard(live, captured) || live.loadedBoardKey !== captured.loadedBoardKey
            || !live.boardLoaded || live.isReadOnly || readOnly) return;
          const replayTransfer = {
            getData(type: any) {
              if (type === 'text/plain') return captured.plainText;
              if (type === 'text/html') return captured.html;
              if (type === TODO_TASK_CUT_MIME) return committed ? captured.cutPayload : '';
              return '';
            },
            files: [] as any,
            items: [] as any
          };
          pasteExternalClipboardRef.current?.(replayTransfer, { section: captured.section, placementAnchor: captured.pasteAnchor }, richClipboard);
        }).catch(() => { /* Leave the captured clipboard contents available for normal paste. */ });
        return true;
      }
      const copySource: any = cutSource ? null : richClipboard?.parseInternalTodoTaskCopy(html, todoTaskCopyPayload, taskListData);
      const targetTask = taskListData.tasks.length === 1 ? taskListData.tasks[0] : null;
      const taskAssignmentCloneSource = taskListAssignmentSource(copySource, cutSource, targetTask);
      return insertItem({ id: createId(), type: 'todo', data: {
        ...taskListData, ...getDefaultItemDimensions('todo')
      } }, null, taskAssignmentCloneSource);
    };

    const pasteText = () => {
      const { text, html: noteHtml } = readClipboardText(plainText, html);
      if (!text.trim()) return false;
      const url = parseExternalHttpUrl(text);
      if (url) return insertItem({ id: createId(), type: 'link', data: { url, ...getDefaultItemDimensions('link') } }, url);
      const content = createClipboardNoteContent(text, noteHtml, 'Pasted text exceeds the note size limit.', richClipboard);
      return insertItem({ id: createId(), type: 'note', data: {
        ...getDefaultItemDimensions('note'), width: 338, widthGU: NOTE_DEFAULT_WIDTH_GU,
        autoHeight: true, content
      } }, url);
    };

    const tableData = richClipboard?.parseExternalHtmlTable(html);
    if (tableData) return insertItem({ id: createId(), type: 'table', data: tableData });

    if (files.length) return uploadClipboardFiles(files);

    if (!plainText.trim() && !html.trim()) return false;
    const captionTargets = selectedCaptionTargets(getAllItems(current), current.selectedItemIds,
      current.nestedSelection, current.attachments).filter(({ item }: any) => !isCaptionVisible(item));
    if (captionTargets.length) return pasteCaptions(captionTargets);

    const taskListData = richClipboard?.parseExternalHtmlTaskList(html);
    return taskListData ? pasteTaskList(taskListData) : pasteText();
  }, [fail, getItemDimensions, loadPastedLinkPreview, operationCoordinator, readOnly, renderState, setAllItems, setNestedSelection, setSelectedItemIds, snapshot, uploadFilesRef]);

  useEffect(() => { pasteExternalClipboardRef.current = pasteExternalClipboard; }, [pasteExternalClipboard]);

  const canPasteStyles = useCallback((stateOverride: any = null) => {
    const current = stateOverride || snapshot();
    const packet = clipboardRef.current;
    const allItems = getAllItems(current);
    if (!clipboardStylePacketIsValid(packet) || !clipboardViewCanPaste(current, readOnly)
      || !matchesClipboardStyleOwner(packet, current) || operationCoordinator.hasActiveInteraction) return false;
    const targets = styleTargets(allItems, current.selectedItemIds, current.nestedSelection);
    return Boolean(targets?.some(({ item }: any) => hasPasteStyleChange(item, packet.style)));
  }, [clipboardRef, operationCoordinator, readOnly, snapshot]);

  const canPasteItems = useCallback((stateOverride: any = null, section?: typeof SECTION_UNSORTED) => {
    const current = stateOverride || snapshot();
    const packet = clipboardRef.current;
    if (packet?.version !== 1 || !packet.entries?.length || !packet.source || !clipboardViewCanPaste(current, readOnly)) return false;
    if (packet.source.actorIdentity !== current.actorIdentity
      || (packet.source.ownerUserId !== current.ownerUserId && !isSupportedCrossOwnerLabelCopy(packet, current))
      || operationCoordinator.hasActiveInteraction) return false;
    return section !== SECTION_UNSORTED || packet.entries.every((entry: any) => entry.item.type !== 'arrow');
  }, [clipboardRef, operationCoordinator, readOnly, snapshot]);

  const pasteStyles = useCallback(() => {
    const before = snapshot();
    const packet = clipboardRef.current;
    if (!clipboardStylePacketIsValid(packet)) return false;
    if (renderState && (!matchesClipboardBoard(before, renderState)
      || before.loadedBoardKey !== renderState.loadedBoardKey || before.boardLoaded !== renderState.boardLoaded
      || before.isReadOnly !== renderState.isReadOnly || !matchesClipboardSelection(before, renderState))) return false;
    if (!clipboardViewCanPaste(before, readOnly) || !matchesClipboardStyleOwner(packet, before)) return false;
    if (operationCoordinator.hasActiveInteraction) return false;
    const targets = styleTargets(getAllItems(before), before.selectedItemIds, before.nestedSelection);
    if (!targets?.some(({ item }: any) => hasPasteStyleChange(item, packet.style))) return false;

    const expected = {
      actorIdentity: before.actorIdentity,
      ownerUserId: before.ownerUserId,
      boardKey: before.boardKey,
      stableBoardId: before.stableBoardId,
      selectedItemIds: before.selectedItemIds,
      nestedSelection: before.nestedSelection
    };
    const now = Date.now();
    setAllItems((previous: any) => {
      const current = stateRef.current;
      if (!matchesClipboardBoard(current, expected) || !isLoadedClipboardBoard(current, expected.boardKey, readOnly)
        || !matchesClipboardSelection(current, expected) || clipboardRef.current !== packet
        || operationCoordinator.hasActiveInteraction) return previous;

      const currentTargets = styleTargets(previous, current.selectedItemIds, current.nestedSelection);
      if (!currentTargets) return previous;
      if (!currentTargets.some(({ item }: any) => hasPasteStyleChange(item, packet.style))) return previous;

      if (currentTargets[0]?.columnId) {
        const { columnId } = currentTargets[0];
        const nestedCardId = currentTargets[0].item.id;
        return previous.map((column: any) => {
          if (column.id !== columnId || column.type !== 'column') return column;
          let changed = false;
          const cards = (column.data?.cards || []).map((card: any) => {
            if (card.id !== nestedCardId) return card;
            const updated = applyPasteStyle(card, packet.style, now);
            if (updated !== card) changed = true;
            return updated;
          });
          return changed ? { ...column, data: { ...column.data, cards, modifiedAt: now } } : column;
        });
      }

      const targetIds = new Set<any>(currentTargets.map(({ item }: any) => item.id));
      return previous.map((item: any) => targetIds.has(item.id) ? applyPasteStyle(item, packet.style, now) : item);
    });
    return true;
  }, [clipboardRef, operationCoordinator, readOnly, renderState, setAllItems, snapshot, stateRef]);

  const copy = useCallback((entries: any = null) => {
    const current = snapshot();
    const selectedEntries = entries || (current.nestedSelection
      ? topItemsWithNested(getAllItems(current), current.nestedSelection)
      : (current.selectedItemIds || []).length
        ? getAllItems(current).filter((item: any) => current.selectedItemIds.includes(item.id)).map((item: any) => ({ item, containerId: null as any }))
        : []);
    if (!selectedEntries.length) return false;
    makeClipboard(selectedEntries, 'copy'); closeContextMenu?.(); return true;
  }, [closeContextMenu, makeClipboard, snapshot]);

  const cut = useCallback((entries: any = null) => {
    const current = snapshot();
    const selectedEntries = entries || (current.nestedSelection
      ? topItemsWithNested(getAllItems(current), current.nestedSelection)
      : (current.selectedItemIds || []).length
        ? getAllItems(current).filter((item: any) => current.selectedItemIds.includes(item.id)).map((item: any) => ({ item, containerId: null as any }))
        : []);
    if (readOnly || current.isReadOnly || !selectedEntries.length) return false;
    if (selectedEntries.some((entry: any) => entry.containerId) && selectedEntries.some((entry: any) => entry.item.data?.locked
      || (entry.containerId && getAllItems(current).find((item: any) => item.id === entry.containerId)?.data?.locked))) {
      fail(new Error('Unlock the selected cards and their column before cutting.'));
      return false;
    }
    makeClipboard(selectedEntries, 'cut'); closeContextMenu?.(); return true;
  }, [closeContextMenu, fail, makeClipboard, readOnly, snapshot]);

  const duplicate = useCallback(async (entries: any = null, { forceSync = false }: any = {}) => {
    const before = snapshot();
    if (readOnly) throw new Error('This board is read only.');
    const sourceEntries = entries || selectedDuplicateEntries(before);
    if (!sourceEntries.length) return;
    await operationCoordinator.flush();
    const current = snapshot();
    assertDuplicateStillAllowed(before, current, operationCoordinator);
    assertDuplicateSourcesCurrent(sourceEntries, current);
    if (hasRedactedShortcut(sourceEntries.map((entry: any) => entry.item))) throw new Error('This shortcut target is hidden. It cannot be copied.');
    const eligibleSyncPrompt = shouldPromptForSyncedCopy(sourceEntries, forceSync, syncDuplicateNotes);
    if (eligibleSyncPrompt && getPendingSyncPrompts(current).length > 0) throw new Error('Finish the open sync prompt before duplicating another item.');
    const addSyncPromptMarker = (copy: any, source: any) => eligibleSyncPrompt
      ? markPendingSyncCopy(copy, source, current.stableBoardId)
      : copy;
    const duplicateNested = () => {
      if (forceSync && sourceEntries.length !== 1) throw new Error('Select one item to make a synced copy.');
      const sources = sourceEntries.map((entry: any) => entry.item);
      const placements = sourceEntries.map(({ item, containerId }: any) => ({ columnId: containerId, cardId: item.id }));
      const selection = makeTargetSelection(placements);
      if (!selection || getNestedCardIds(selection).length !== sources.length) throw new Error('The selected cards overlap.');
      const singleNested = sources.length === 1;
      const clones = singleNested ? [cloneColumnCard(sources[0])] : cloneBoardItems(sources, current.gridSize || 24);
      const copies = keepUnsortedCopyPositions(sources, stripSyncedNoteMetadataFromItems(clones))
        .map((copy: any, index: number) => {
          if (placements[index].columnId === null) return addSyncPromptMarker(copy, sources[index]);
          const { x: _x, y: _y, section: _section, ...child } = copy;
          return addSyncPromptMarker(child, sources[index]);
        });
      const copiesBySource = new Map(placements.map(({ cardId }: any, index: number) => [cardId, copies[index]]));
      const updated = setAllItems((previous: any[]) => {
        const resolved = resolveNestedCommandSelection(previous, selection);
        const sourcesById = new Map(sources.map((source: any) => [source.id, source]));
        if (!resolved || resolved.entries.some(({ item }) => !same(item, sourcesById.get(item.id)))) return previous;
        const topSources = resolved.entries.filter(entry => entry.containerId === null).map(entry => entry.item);
        const unsortedSources = topSources.filter(item => itemSection(item) === SECTION_UNSORTED);
        const canvasCopies = topSources.filter(item => itemSection(item) === SECTION_CANVAS).map(item => copiesBySource.get(item.id));
        if (previous.length + topSources.length > MAX_BOARD_ITEMS) {
          throw new Error(`A board may contain at most ${MAX_BOARD_ITEMS} items.`);
        }
        const next = previous.map(item => {
          const ids = resolved.childrenByColumn.get(item.id);
          if (!ids) return item;
          const column = { ...item, data: { ...item.data, cards: item.data.cards.flatMap((card: any) =>
            ids.has(card.id) ? [card, copiesBySource.get(card.id)] : [card])
          } };
          const error = validateItemData(column, { allowRedactedShortcut: true });
          if (error) throw new Error(error);
          return column;
        });
        const byContainer = new Map<string | null, typeof resolved.entries>();
        for (const entry of resolved.entries) {
          const entries = byContainer.get(entry.containerId) ?? [];
          entries.push(entry);
          byContainer.set(entry.containerId, entries);
        }
        for (const [containerId, entries] of byContainer) {
          registerClones(entries.map(entry => entry.item), entries.map(entry => copiesBySource.get(entry.item.id)), current, containerId);
        }
        return keepSectionRenderableArrows(insertCopiesAfterSources([...next, ...canvasCopies],
          unsortedSources, unsortedSources.map(item => copiesBySource.get(item.id))));
      });
      if (!updated) throw new Error('The source cards or board changed before the copies could be added.');
      const source = sources[0];
      if (forceSync && isNoteType(source.type)) {
        operationCoordinator.registerSyncedNoteCopies(current.boardKey, [syncedCopyIntent(copies[0], source, current, placements[0].columnId)]);
      }
      setSelectedItemIds([]);
      setNestedSelection?.(makeTargetSelection(placements.map(({ columnId }: any, index: number) => ({
        columnId, cardId: copies[index].id
      }))));
    };
    const duplicateTopLevel = () => {
      const sources = sourceEntries.map((entry: any) => entry.item);
      const singleNote = sources.length === 1 && isNoteType(sources[0].type);
      const copyOffset = forceSync && singleNote && itemSection(sources[0]) !== SECTION_UNSORTED
        ? 20
        : current.gridSize || 24;
      const copies = keepUnsortedCopyPositions(sources, stripSyncedNoteMetadataFromItems(cloneBoardItems(sources, copyOffset)))
        .map((copy: any, index: any) => addSyncPromptMarker(copy, sources[index]));
      registerClones(sources, copies, current);
      const unsortedSources = sources.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
      const unsortedCopies = copies.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
      const canvasCopies = copies.filter((item: any) => itemSection(item) === SECTION_CANVAS);
      const updated = setAllItems((previous: any) => keepSectionRenderableArrows(insertCopiesAfterSources([...previous, ...canvasCopies], unsortedSources, unsortedCopies)));
      if (forceSync && !updated) throw new Error('The board changed before the synced copy could be prepared.');
      if (forceSync && singleNote) {
        operationCoordinator.registerSyncedNoteCopies(current.boardKey, [syncedCopyIntent(copies[0], sources[0], current, null)]);
      }
      setSelectedItemIds(copies.map((item: any) => item.id));
    };
    if (sourceEntries.some((entry: any) => entry.containerId)) duplicateNested();
    else duplicateTopLevel();
    closeContextMenu?.();
    await operationCoordinator.flush();
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      throw new Error(operationCoordinator.error || 'The copy is still waiting for the server.');
    }
  }, [closeContextMenu, getPendingSyncPrompts, operationCoordinator, readOnly, registerClones, setAllItems, setNestedSelection, setSelectedItemIds, snapshot, syncDuplicateNotes]);

  const createSyncedCopy = useCallback((item: any, containerId: any = null) => {
    if (!['note', 'document'].includes(item?.type)) return Promise.reject(new Error('Only notes and documents can have a synced copy.'));
    return duplicate([{ item, containerId }], { forceSync: true });
  }, [duplicate]);

  const paste = useCallback(async (options: Record<string, any> = {}) => {
    const requestedSection = options.section;
    const forceCanvas = options.forceCanvas === true;
    assertPastePoint(options.point);
    const before = snapshot(); const packet = clipboardRef.current;
    if (!packet?.entries?.length || packet.version !== 1) return;
    if (readOnly) throw new Error('This board is read only.');
    const crossOwnerCopy = packet.source.ownerUserId !== before.ownerUserId;
    assertPasteSourceAccount(packet, before, crossOwnerCopy);
    await operationCoordinator.flush();
    const current = snapshot();
    function verifyPasteAfterFlush() {
      if (current.actorIdentity !== before.actorIdentity || current.actorId !== before.actorId
          || current.ownerUserId !== before.ownerUserId || current.namespace !== before.namespace
          || current.boardKey !== before.boardKey || current.stableBoardId !== before.stableBoardId
          || current.isReadOnly) throw new Error('The board changed before paste could finish.');
      if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection || clipboardRef.current !== packet) throw new Error('The selection or clipboard changed before paste could finish. Retry paste.');
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before paste.');
      if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before pasting.');
    }

    verifyPasteAfterFlush();
    const accessCheckVersion = operationCoordinator.changeVersion;
    const selectionAtAccessCheck = current.selectedItemIds;
    const nestedAtAccessCheck = current.nestedSelection;
    const itemsAtAccessCheck = getAllItems(current);
    if (requestedSection != null && requestedSection !== SECTION_CANVAS && requestedSection !== SECTION_UNSORTED) throw new Error('This paste destination is not available.');
    const freshSourceContainerSnapshots = new Map<any, any>();
    if (crossOwnerCopy) {
      if (packet.source.namespace !== 'shared') throw new Error('Cross-owner copy requires a readable shared source Board.');
      const sourcePayload = await loadFreshBoard(packet.source);
      function verifyCopyDestination() {
        const afterSourceCheck = snapshot();
        if (!matchesClipboardBoard(afterSourceCheck, current) || afterSourceCheck.actorId !== current.actorId
            || afterSourceCheck.namespace !== 'owner' || !isLoadedClipboardBoard(afterSourceCheck, current.boardKey, readOnly)
            || clipboardRef.current !== packet || !pasteBoardAccessIsCurrent(operationCoordinator, accessCheckVersion)
            || getAllItems(afterSourceCheck) !== itemsAtAccessCheck || afterSourceCheck.selectedItemIds !== selectionAtAccessCheck
            || afterSourceCheck.nestedSelection !== nestedAtAccessCheck) {
          throw new Error('The source or destination changed while copy access was checked. Retry paste.');
        }
      }
      function verifyCrossOwnerSource() {
        assertCopySourcePayload(sourcePayload, packet.source);
        for (const entry of packet.entries) {
          const sourceItem = findClipboardEntry(sourcePayload.items, entry.item.id, entry.containerId);
          if (!sourceItem || !same(sourceItem, entry.item)) {
            throw new Error('A copied Note, Document, or Link changed on its source. Copy it again.');
          }
          if (entry.containerId !== null) {
            const container = findClipboardContainer(sourcePayload.items, entry.containerId);
            if (!container) throw new Error('The source Column changed. Copy the item again.');
            freshSourceContainerSnapshots.set(entry.containerId, container);
          }
        }
        verifyCopyDestination();

      }

      verifyCrossOwnerSource();
    }
    function getPasteDestination() {
      const destinationItems = getAllItems(current);
      const selectedColumn = current.selectedItemIds.length === 1
        ? destinationItems.find((item: any) => item.id === current.selectedItemIds[0] && item.type === 'column') : null;
      const selectedColumnCanReceive = selectedColumn && packet.entries.every((entry: any) => canBeColumnCard(entry.item));
      const defaultPaste = !options.fromContextMenu && !options.point && !forceCanvas
        && (requestedSection == null || options.keyboard === true);
      const allNested = packet.entries.every((entry: any) => entry.containerId !== null);
      const allUnsorted = packet.entries.every((entry: any) => entry.containerId === null && itemSection(entry.item) === SECTION_UNSORTED);
      const prependToColumn = Boolean(defaultPaste && !current.nestedSelection && selectedColumnCanReceive);
      const explicitUnsorted = !prependToColumn && (defaultPaste ? allNested || allUnsorted : requestedSection === SECTION_UNSORTED);
      const defaultCanvas = defaultPaste && !explicitUnsorted && !prependToColumn;
      const nestedTargets = getSelectionTargets(current.nestedSelection);
      const selectedNestedColumn = nestedTargets.length && nestedTargets.every(target => target.columnId === nestedTargets[0].columnId)
        ? nestedTargets[0].columnId : null;
      const targetColumnId = forceCanvas || explicitUnsorted ? null
        : (defaultPaste ? null : options.columnId ?? selectedNestedColumn) || (selectedColumnCanReceive ? selectedColumn.id : null);
      if (targetColumnId) {
        const targetColumn = destinationItems.find((item: any) => item.id === targetColumnId && item.type === 'column');
        if (!targetColumn || targetColumn.data?.locked) throw new Error('The selected column is unavailable or locked.');
        if (packet.entries.some((entry: any) => !canBeColumnCard(entry.item))) {
          throw new Error('This selection contains items that cannot be placed in a column.');
        }
      }
      return { explicitUnsorted, defaultCanvas, destinationItems, targetColumnId, prependToColumn };
    }

    const { explicitUnsorted, defaultCanvas, destinationItems, targetColumnId, prependToColumn } = getPasteDestination();
    const placementSection = explicitUnsorted ? SECTION_UNSORTED : defaultCanvas || requestedSection === SECTION_CANVAS ? SECTION_CANVAS : undefined;
    const insertCards = (items: any[], cards: any[]) => items.map(item => {
      if (item.id !== targetColumnId) return item;
      const existing = item.data.cards || [];
      const next = { ...item, data: { ...item.data, cards: prependToColumn ? [...cards, ...existing] : [...existing, ...cards] } };
      const error = validateItemData(next, { allowRedactedShortcut: true });
      if (error) throw new Error(error);
      return next;
    });
    const selectPasted = (ids: string[]) => {
      if (prependToColumn) return;
      if (targetColumnId) {
        setSelectedItemIds([]);
        setNestedSelection?.(makeNestedSelection(targetColumnId, ids));
      } else {
        setSelectedItemIds(ids);
        setNestedSelection?.(null);
        if (explicitUnsorted) setIsUnsortedOpen?.(true);
      }
    };
    if (packet.intent === 'cut') {
      function getCutSource() {
        if (packet.source.ownerUserId !== current.ownerUserId) throw new Error('This clipboard belongs to another account.');
        const source = operationCoordinator.getBoard(packet.source.boardKey);
        if (!source || !canEditCutPayload(source.payload)) throw new Error('The source board is no longer editable. Reload the source board before moving items.');
        const sameBoard = packet.source.stableBoardId === current.stableBoardId && packet.source.namespace === current.namespace;
        if (!sameBoard && !hasSameOwnerMoveAccess(packet, current, source.payload)) throw new Error('Move between boards is available only for boards owned by the same account.');
        const destinationDescriptor = { namespace: current.namespace, stableBoardId: current.stableBoardId, boardKey: current.boardKey };
        return { source, sameBoard, destinationDescriptor };
      }

      const { source, sameBoard, destinationDescriptor } = getCutSource();
      const freshPayloads = sameBoard ? [await loadFreshBoard(destinationDescriptor)] : await Promise.all([loadFreshBoard(packet.source), loadFreshBoard(destinationDescriptor)]);
      function verifyCutBoardAccess(freshSource: any, freshDestination: any) {
        const sourceRevision = source.revision;
        const destinationBoard = operationCoordinator.getBoard(current.boardKey);
        if (!freshSource || !freshDestination || freshSource.revision !== sourceRevision || freshDestination.revision !== destinationBoard?.revision) {
          throw new Error('A source board changed. Reload it before moving these items.');
        }
        if (!canEditCutPayload(freshSource)) throw new Error('The source board is no longer editable. Reload the source board before moving items.');
        if (!canEditCutPayload(freshDestination)) throw new Error('The destination board is no longer editable. Reload it before moving items.');
        if (!sameBoard && (!isOwnedCutPayload(freshSource, current.ownerUserId) || !isOwnedCutPayload(freshDestination, current.ownerUserId))) {
          throw new Error('Move between boards is available only for boards owned by the same account.');
        }
      }

      function verifyCutBoards() {
        const freshSource = freshPayloads[0];
        const freshDestination = sameBoard ? freshPayloads[0] : freshPayloads[1];
        if (targetColumnId && !explicitUnsorted && !hasColumnTarget(freshDestination?.items, targetColumnId)) {
          throw new Error('The selected Column is no longer available. Select a destination and try again.');
        }
        verifyCutBoardAccess(freshSource, freshDestination);
        const sourceItems = freshSource.items || [];
        assertCutEntriesCurrent(packet.entries, sourceItems);
        return sourceItems;
      }

      const sourceItems = verifyCutBoards();
      function verifyCutDestination() {
        const afterAccessCheck = snapshot();
        if (current.actorIdentity !== afterAccessCheck.actorIdentity || current.ownerUserId !== afterAccessCheck.ownerUserId
          || current.boardKey !== afterAccessCheck.boardKey || current.stableBoardId !== afterAccessCheck.stableBoardId || afterAccessCheck.isReadOnly
          || clipboardRef.current !== packet || operationCoordinator.changeVersion !== accessCheckVersion
          || operationCoordinator.hasActiveInteraction || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending
          || getAllItems(afterAccessCheck) !== itemsAtAccessCheck || afterAccessCheck.selectedItemIds !== selectionAtAccessCheck
          || afterAccessCheck.nestedSelection !== nestedAtAccessCheck) {
          throw new Error('The board changed while move access was checked.');
        }
      }

      verifyCutDestination();
      function prepareCutPlacement() {
        const moved = packet.entries.map((entry: any, index: any) => {
          const item = entry.item;
          if (!options.point) return item;
          const container = entry.containerId && sourceItems.find((candidate: any) => candidate.id === entry.containerId);
          const staged = (index + 1) * (current.gridSize || 24);
          return {
            ...item,
            x: Number.isFinite(item.x) ? item.x : (Number.isFinite(container?.x) ? container.x : 72) + staged,
            y: Number.isFinite(item.y) ? item.y : (Number.isFinite(container?.y) ? container.y : 72) + staged
          };
        });
        if (explicitUnsorted && moved.some((item: any) => item.type === 'arrow')) throw new Error('Arrows cannot be moved into Unsorted.');
        const movedForDestination = (placementSection || forceCanvas)
          ? moved.map((item: any) => ({ ...item, section: placementSection || SECTION_CANVAS }))
          : moved;
        const dest = destinationItems;
        const canvasDestinationIds = new Set<any>(selectSectionItems(dest, SECTION_CANVAS).map(item => item.id));
        if (moved.some((item: any) => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !moved.some((candidate: any) => candidate.id === id) && !canvasDestinationIds.has(id)))) {
          throw new Error('This arrow points to an item that is not available on the destination board.');
        }
        const toColumn = targetColumnId && !explicitUnsorted;
        const toCards = () => movedForDestination.map((item: any) => {
          const card = clone(item);
          delete card.x;
          delete card.y;
          delete card.section;
          return card;
        });
        const placeOnBoard = (items: any[]) => {
          const canvas = movedForDestination.filter((item: any) => itemSection(item) === SECTION_CANVAS);
          const unsorted = movedForDestination.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
          const placedCanvas = options.point
            ? placeItemsAtPoint(canvas, options.point, current.snapToGrid, current.gridSize || 24,
              getPasteGroupBounds(moved, sourceItems, current, getItemDimensions))
            : placeCanvasItems(canvas, current, getItemDimensions);
          return keepSectionRenderableArrows(prependSectionItems(
            [...items, ...placedCanvas], SECTION_UNSORTED, ensureItemPositions(unsorted, 72, 72, current.gridSize || 24)
          ));
        };
        const nextSource = sourceItems.map((item: any) => {
          if (entryContainerIdSet(packet.entries).has(item.id)) return { ...item, data: { ...item.data, cards: (item.data.cards || []).filter((card: any) => !packet.entries.some((entry: any) => entry.containerId === item.id && entry.item.id === card.id)) } };
          return item;
        });
        const topIds = new Set<any>(packet.entries.filter((entry: any) => !entry.containerId).map((entry: any) => entry.item.id));
        const sourceWithoutMoved = nextSource.filter((item: any) => !topIds.has(item.id));
        const filteredSource = keepSectionRenderableArrows(sourceWithoutMoved);
        const destination = sameBoard ? filteredSource : dest;
        const nextDest = toColumn ? keepSectionRenderableArrows(insertCards(destination, toCards())) : placeOnBoard(destination);
        return { nextDest, filteredSource };
      }

      const { nextDest, filteredSource } = prepareCutPlacement();
      function applyCutMove() {
        const sourceCommentBoardScope = `${packet.source.namespace === 'shared' ? 'shared:' : ''}${packet.source.stableBoardId || ''}`;
        const destinationCommentBoardScope = `${current.namespace === 'shared' ? 'shared:' : ''}${current.stableBoardId || ''}`;
        const commentScopesSafe = () => commentMoveIsSafe(snapshot(), packet.entries,
          sourceCommentBoardScope, destinationCommentBoardScope, targetColumnId && !explicitUnsorted ? targetColumnId : null);
        let ownedInteractionVersion: any = null;
        const canMoveCutBetweenBoards = (liveSource: any, liveDestination: any) => (
          liveSource && canEditCutPayload(liveSource.payload)
          && liveDestination && canEditCutPayload(liveDestination.payload)
          && (sameBoard || (isOwnedCutPayload(liveSource.payload, current.ownerUserId)
            && isOwnedCutPayload(liveDestination.payload, current.ownerUserId)))
        );
        const cutInteractionIsCurrent = (allowOwnedInteraction: boolean) =>
          operationCoordinator.changeVersion === (allowOwnedInteraction ? ownedInteractionVersion : accessCheckVersion)
          && (allowOwnedInteraction || (!operationCoordinator.hasActiveInteraction && !operationCoordinator.hasPending))
          && operationCoordinator.status === 'saved';
        const liveMoveAllowed: any = (allowOwnedInteraction = false) => {
          const live = snapshot();
          const liveSource = operationCoordinator.getBoard(packet.source.boardKey);
          const liveDestination = operationCoordinator.getBoard(current.boardKey);
          return matchesClipboardBoard(live, current) && isLoadedClipboardBoard(live, current.boardKey, readOnly)
            && canMoveCutBetweenBoards(liveSource, liveDestination)
            && cutInteractionIsCurrent(allowOwnedInteraction) && clipboardRef.current === packet
            && getAllItems(live) === itemsAtAccessCheck
            && live.selectedItemIds === selectionAtAccessCheck && live.nestedSelection === nestedAtAccessCheck
            && commentScopesSafe();
        };
        if (!commentScopesSafe()) {
          throw new Error('Resolve comment reply drafts and close the active comment editor before moving threads to a new scope.');
        }
        if (!liveMoveAllowed()) throw new Error('Board access or comment reply drafts changed before the move could be applied.');
        const token = operationCoordinator.beginInteraction();
        ownedInteractionVersion = operationCoordinator.changeVersion;
        try {
          let destinationApplied = false;
          setAllItems((previous: any) => {
            if (!liveMoveAllowed(true)) return previous;
            destinationApplied = true;
            return nextDest;
          });
          if (!destinationApplied) throw new Error('Board access or comment reply drafts changed before the move could be applied.');
          if (!sameBoard) operationCoordinator.observeBoard(packet.source.boardKey, filteredSource);
        } finally { operationCoordinator.endInteraction(token); }
      }

      applyCutMove();
      selectPasted(packet.entries.map((entry: any) => entry.item.id));
      await operationCoordinator.flush();
      function updateClipboardAfterCut() {
        if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'The move is still waiting for the server. The cut items remain in the clipboard.');
        if (clipboardRef.current === packet) {
          const consumedCutDescriptor = createBoardClipboardDescriptor(packet);
          const movedIds = new Set<any>(packet.entries.map((entry: any) => entry.item.id));
          const afterMove = snapshot();
          const savedDestination = operationCoordinator.getBoard(current.boardKey);
          const canRebuild = matchesClipboardBoard(afterMove, current)
            && isLoadedClipboardBoard(afterMove, current.boardKey, readOnly)
            && canRebuildCutClipboard(savedDestination, current.ownerUserId);
          const rebuiltEntries = canRebuild ? movedClipboardEntries(movedIds, savedDestination.items) : [];
          if (canRebuild && rebuiltEntries.length === movedIds.size) {
            const destinationState = { ...afterMove, items: savedDestination.items, allItems: savedDestination.items };
            makeClipboard(rebuiltEntries, 'copy', destinationState, packet.copyId);
            if (clipboardRef.current && consumedCutDescriptor) clipboardRef.current.consumedCutDescriptor = consumedCutDescriptor;
          } else {
            clipboardRef.current = consumedCutDescriptor ? { version: 0, consumedCutDescriptor } : null;
            setClipboardRevision(value => value + 1);
          }
        }
      }

      updateClipboardAfterCut();
      closeContextMenu?.(); return;
    }
    function assertCopyPlacement(copies: any[]) {
      if (explicitUnsorted && copies.some((item: any) => item.type === 'arrow')) throw new Error('Arrows cannot be pasted into Unsorted.');
      const destinationIds = new Set<any>(selectSectionItems(destinationItems, SECTION_CANVAS).map(item => item.id));
      const copiedIds = new Set<any>(copies.map((item: any) => item.id));
      if (!targetColumnId && copies.some((item: any) => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !destinationIds.has(id) && !copiedIds.has(id)))) {
        throw new Error('This arrow points to an item that is not available on the destination board.');
      }
    }

    function pasteCopies() {
      function clonePasteItems() {
        const sources = packet.entries.map((entry: any, index: any) => {
          const item = entry.item;
          if (!options.point || (Number.isFinite(item.x) && Number.isFinite(item.y))) return item;
          const container = freshSourceContainerSnapshots.get(entry.containerId) || entry.containerSnapshot;
          const staged = (index + 1) * (current.gridSize || 24);
          return { ...item, x: (Number.isFinite(container?.x) ? container.x : 72) + staged,
            y: (Number.isFinite(container?.y) ? container.y : 72) + staged };
        });
        if (hasRedactedShortcut(sources)) throw new Error('This shortcut target is hidden. It cannot be copied.');
        const clonedCopies = stripSyncedNoteMetadataFromItems(cloneBoardItems(sources, options.point ? 0 : current.gridSize || 24));
        const copies = crossOwnerCopy
          ? clonedCopies.map((copy: any, index: any) => restoreTodoTaskAssignments(sources[index], copy))
          : clonedCopies;
        return { sources, copies };
      }

      const { sources, copies: cloned } = clonePasteItems();
      const source = packet.entries[0].item;
      const canPrompt = (targetColumnId || explicitUnsorted)
        && shouldPromptForSyncedCopy(packet.entries, false, syncDuplicateNotes)
        && packet.source.boardKey === current.boardKey && packet.source.ownerUserId === current.ownerUserId
        && packet.source.stableBoardId === current.stableBoardId && packet.source.namespace === current.namespace;
      const liveSource = canPrompt ? findNotePlacement(getAllItems(current), source.id)?.item : null;
      const copies = liveSource && liveSource.type === source.type
        && liveSource.data?.syncDuplicatePrompt?.state !== 'pending' && same(liveSource.data, source.data)
        ? [markPendingSyncCopy(cloned[0], source, current.stableBoardId)] : cloned;
      function getBoardCommentAndMentionSources() {
        const clonePairs = pairBoardCards(sources, copies);
        if (clonePairs.some(([source]) => !packet.boardSources?.[source.id])) throw new Error('A copied board is missing its source. Copy it again before pasting.');
        const commentClonePairs = pairNonemptyCommentClones(sources, copies);
        if (commentClonePairs.some(([source]) => !packet.commentSources?.[source.id])) {
          throw new Error('A copied comment is missing its source. Copy it again before pasting.');
        }
        const boardCloneEntries = clonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.boardSources?.[source.id] }));
        const commentCloneEntries = commentClonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.commentSources?.[source.id] }));
        const mentionClonePairs = pairMentionCloneItems(sources, copies);
        if (mentionClonePairs.some(([source]) => source?.type !== 'board'
            && hasMentionOccurrencesInCloneTree(source) && !packet.mentionSources?.[source.id])) {
          throw new Error('A copied mention is missing its source. Copy the item again before pasting.');
        }
        const mentionCloneEntries = mentionClonePairs.filter(([source]) => source?.type !== 'board'
          && hasMentionOccurrencesInCloneTree(source))
          .map(([source, copy, containerId]) => {
            const descriptor = packet.mentionSources?.[source.id];
            return { itemId: copy.id, source: descriptor && {
              ...descriptor, containerId: containerId || descriptor.containerId || null,
              contextMap: buildMentionCloneContextMap(source, copy)
            } };
          });
        return { boardCloneEntries, commentCloneEntries, mentionCloneEntries };
      }

      const { boardCloneEntries, commentCloneEntries, mentionCloneEntries } = getBoardCommentAndMentionSources();
      function getLabelSources() {
        const labelClonePairs = pairLabeledLinkClones(sources, copies);
        if (labelClonePairs.some(([source]) => !packet.labelSources?.[source.id])) {
          throw new Error('A copied item is missing its label source. Copy it again before pasting.');
        }
        const labelCloneEntries = labelClonePairs.map(([source, copy]) => ({ itemId: copy.id, source: packet.labelSources?.[source.id] }));
        if (packet.source.ownerUserId !== current.ownerUserId) {
          const tracked = new Set<any>(labelCloneEntries.map(entry => entry.itemId));
          sources.forEach((source: any, index: any) => {
            if (!['note', 'document', 'link'].includes(source?.type) || tracked.has(copies[index]?.id)
                || !isSafeCrossOwnerLabelCopyItem(source)) return;
            labelCloneEntries.push({ itemId: copies[index].id, source: {
              boardId: packet.source.stableBoardId,
              itemId: source.id,
              namespace: packet.source.namespace,
              ownerUserId: packet.source.ownerUserId,
              containerId: packet.entries[index]?.containerId || null
            } });
          });
        }
        return { labelCloneEntries };
      }

      const { labelCloneEntries } = getLabelSources();
      function getSharedTodoSources() {
        const todoSharedCloneEntries = crossOwnerCopy ? sources.flatMap((source: any, index: any) => {
          if (source?.type !== 'todo') return [];
          const copy = copies[index];
          if (!isSafeCrossOwnerTodoCopyItem(source) || !isSafeCrossOwnerTodoCopyItem(copy)
              || !Array.isArray(source.data?.tasks) || !Array.isArray(copy.data?.tasks)
              || source.data.tasks.length !== copy.data.tasks.length) {
            throw new Error('The To-do changed while its copy was being prepared. Copy it again.');
          }
          const intent = {
            boardId: packet.source.stableBoardId,
            namespace: packet.source.namespace,
            ownerUserId: packet.source.ownerUserId,
            sourceItemId: source.id,
            sourceContainerId: packet.entries[index]?.containerId || null,
            tasks: source.data.tasks.map((task: any, taskIndex: any) => ({
              sourceTaskId: task.id, targetTaskId: copy.data.tasks[taskIndex]?.id
            }))
          };
          if (!isValidTodoSharedCloneSource(intent, current.ownerUserId)) {
            throw new Error('The To-do source information is invalid. Copy it again.');
          }
          return [{ itemId: copy.id, source: intent }];
        }) : [];
        return { todoSharedCloneEntries };
      }

      const { todoSharedCloneEntries } = getSharedTodoSources();
      assertCopyPlacement(copies);
      const taskAssignmentCloneEntries = crossOwnerCopy ? [] : sources.flatMap((source: any, index: any) => pairTodoAssignmentClones([source], [copies[index]], {
        sourceBoardId: packet.source.stableBoardId,
        namespace: packet.source.namespace,
        ownerUserId: packet.source.ownerUserId,
        sourceContainerId: packet.entries[index]?.containerId || null,
        targetContainerId: targetColumnId && !explicitUnsorted ? targetColumnId : null
      }));
      if (taskAssignmentCloneEntries.length) operationCoordinator.registerTaskAssignmentCloneSources(current.boardKey, taskAssignmentCloneEntries);
      if (todoSharedCloneEntries.length) operationCoordinator.registerTodoSharedCloneSources(current.boardKey, todoSharedCloneEntries);
      function registerCloneSources() {
        if (boardCloneEntries.length) operationCoordinator.registerBoardCloneSources(current.boardKey, boardCloneEntries);
        if (commentCloneEntries.length) operationCoordinator.registerCommentCloneSources(current.boardKey, commentCloneEntries);
        if (labelCloneEntries.length) operationCoordinator.registerLabelCloneSources(current.boardKey, labelCloneEntries);
        if (mentionCloneEntries.length) operationCoordinator.registerMentionCloneSources(current.boardKey, mentionCloneEntries);
      }

      function pasteIntoColumn() {
        const cards = copies;
        if (cards.some((item: any) => !canBeColumnCard(item))) throw new Error('This selection contains items that cannot be placed in a column.');
        cards.forEach((item: any) => { delete item.x; delete item.y; delete item.section; });
        const updated = setAllItems((previous: any) => {
          const column = previous.find((item: any) => item.id === targetColumnId && item.type === 'column');
          if (!column || column.data?.locked) return previous;
          const next = insertCards(previous, cards);
          registerCloneSources();
          return next;
        });
        if (!updated) throw new Error('The destination column changed before the cards could be pasted.');
        selectPasted(cards.map((card: any) => card.id));
      }
      function pasteOnBoard() {
        registerCloneSources();
        const copiesBySection = copies.map((item: any, index: any) => {
          const entry = packet.entries[index];
          const container = freshSourceContainerSnapshots.get(entry?.containerId) || entry?.containerSnapshot;
          return {
            ...item,
            section: (placementSection || forceCanvas) ? (placementSection || SECTION_CANVAS) : itemSection(item),
            ...(!Number.isFinite(item.x) || !Number.isFinite(item.y) ? {
              x: Number.isFinite(container?.x) ? container.x : 72,
              y: Number.isFinite(container?.y) ? container.y : 72
            } : {})
          };
        });
        const canvasCopies = copiesBySection.filter((item: any) => itemSection(item) === SECTION_CANVAS);
        const unsortedCopies = copiesBySection.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
        const positionedCanvas = options.point
          ? placeItemsAtPoint(canvasCopies, options.point, current.snapToGrid, current.gridSize || 24,
            getPasteGroupBounds(canvasCopies, current.allItems || current.items || [], current, getItemDimensions))
          : placeCanvasItems(canvasCopies, current, getItemDimensions);
        const positionedUnsorted = ensureItemPositions(unsortedCopies, 72, 72, current.gridSize || 24);
        const positioned = [...positionedCanvas, ...positionedUnsorted];
        const updated = setAllItems((previous: any) => {
          const next = [...previous, ...positionedCanvas];
          return positionedUnsorted.length
            ? keepSectionRenderableArrows(prependSectionItems(next, SECTION_UNSORTED, positionedUnsorted))
            : keepSectionRenderableArrows([...next, ...positionedUnsorted]);
        });
        if (!updated) throw new Error('The board changed before the cards could be pasted.');
        selectPasted(positioned.map(item => item.id));
      }
      if (targetColumnId && !explicitUnsorted) pasteIntoColumn();
      else pasteOnBoard();
      closeContextMenu?.();
    }

    pasteCopies();
  }, [clipboardRef, closeContextMenu, commentMoveIsSafe, getItemDimensions, makeClipboard, operationCoordinator, readOnly, setAllItems, setIsUnsortedOpen, setNestedSelection, setSelectedItemIds, snapshot, syncDuplicateNotes]);

  const run = useCallback((promise: any) => Promise.resolve(promise).catch(fail), [fail]);
  return {
    copy, cut, duplicate, createSyncedCopy, paste, importClipboardDescriptor, writeClipboardToSystem,
    pasteExternalClipboard, pasteStyles, canPasteStyles, canPasteItems, clipboardRevision,
    syncPromptOpen, syncPromptTargetIds, resolveSyncPreference,
    cloneForDrag, run, commandError, clearCommandError: () => setCommandError('')
  };
}

function entryContainerIdSet(entries: any) { return new Set<any>(entries.map((entry: any) => entry.containerId).filter(Boolean)); }
