import { useCallback, useEffect, useRef, useState } from 'react';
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
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { isSafeCrossOwnerLabelCopyItem } from '../../../shared/domain/crossOwnerLabelCopy';
import { isSafeCrossOwnerTodoCopyItem } from '../../../shared/domain/todoSharedClone';
import { isValidTodoSharedCloneSource } from './todoSharedCloneIntents';
import { isRasterImageMime } from '../files/rasterImageUtils';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from '../../tools/link/linkPreviewMetadata';
import { parsePastedNoteHTML } from '../notes/noteEditorSchema';
import { parseExternalHtmlTable } from '../tables/externalTablePaste';
import { parseExternalHtmlTaskList, parseInternalTodoTaskCopy, parseInternalTodoTaskCut } from '../todos/externalTaskListPaste';
import { pairTodoAssignmentClones } from './taskAssignmentCloneIntents';
import { enumerateCommentReplyDraftScopesForItem, hasActiveCommentEditor } from '../comments/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../notes/editorDraftRecovery';
import { boardPathFor, linkPreviewPath } from '../../../shared/api/routes';

const clone = (value: any) => structuredClone(value);
const isNoteType = (type: any) => ['note', 'document'].includes(type);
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
const findPendingSyncPrompts = (current: any, { enabled, readOnly, operationCoordinator }: any) => {
  if (!current || enabled !== true || readOnly || current.isReadOnly || !current.boardLoaded
      || current.loadedBoardKey !== current.boardKey || current.stableBoardId == null
      || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) return [];
  const prompts: any[] = [];
  for (const item of getAllItems(current)) {
    const placements = isNoteType(item?.type)
      ? [{ item, containerId: null }]
      : item?.type === 'column'
        ? (item.data?.cards || []).filter((card: any) => isNoteType(card?.type)).map((card: any) => ({ item: card, containerId: item.id }))
        : [];
    for (const target of placements) {
      const marker = target.item.data?.syncDuplicatePrompt;
      if (!validSyncPromptMarker(marker) || marker.state !== 'pending'
          || marker.sourceBoardId !== current.stableBoardId || marker.sourceItemId === target.item.id
          || target.item.data?.syncedNote) continue;
      const source = findNotePlacement(getAllItems(current), marker.sourceItemId);
      if (!source || source.item.type !== target.item.type
          || source.item.data?.syncDuplicatePrompt?.state === 'pending') continue;
      prompts.push({ target, source, marker, current });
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
  && items.some(item => item?.id === columnId && item.type === 'column');
const CLIPBOARD_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isClipboardEntityId = (value: any) => typeof value === 'string' && CLIPBOARD_ID_PATTERN.test(value);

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
  const visit = (node: any) => {
    if (node.nodeType === Node.TEXT_NODE) { text += node.nodeValue || ''; return; }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE
      && node.nodeType !== Node.DOCUMENT_NODE) return;
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') { text += '\n'; return; }
    const isBlock = node.nodeType === Node.ELEMENT_NODE && blocks.has(node.tagName);
    if (isBlock && text && !text.endsWith('\n')) text += '\n';
    for (const child of node.childNodes || []) visit(child);
    if (isBlock && text && !text.endsWith('\n')) text += '\n';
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

function placeCanvasItems(items: any, state: any, getItemDimensions: any, anchor: any = null) {
  if (!items.length) return items;
  const rect = state.boardRef?.current?.getBoundingClientRect();
  const scale = state.transform?.scale || 1;
  const x = Number.isFinite(anchor?.x) ? anchor.x : rect ? (rect.width / 2 - (state.transform?.x || 0)) / scale : 72;
  const y = Number.isFinite(anchor?.y) ? anchor.y : rect ? (rect.height / 2 - (state.transform?.y || 0)) / scale : 72;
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
  const column = items.find((item: any) => item.id === selection?.columnId && item.type === 'column');
  const card = column?.data?.cards?.find((item: any) => item.id === selection?.cardId);
  return card ? [{ item: card, containerId: column.id }] : [];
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

export function useBoardCopyCommands({ stateRef, promptState, clipboardRef, uploadFilesRef, setAllItems, setSelectedItemIds, setNestedSelection, closeContextMenu, operationCoordinator, readOnly, getItemDimensions, renderState, syncDuplicateNotes = true }: any) {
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
    const items = entries.map((entry: any) => ({ item: clone(entry.item), containerId: entry.containerId,
      containerSnapshot: entry.containerId ? clone(getAllItems(current).find((item: any) => item.id === entry.containerId)
        || current.items?.find((item: any) => item.id === entry.containerId)) : null }));
    const boardSources = Object.create(null);
    const commentSources = Object.create(null);
    const labelSources = Object.create(null);
    const mentionSources = Object.create(null);
    for (const entry of entries) {
      const visit = (item: any, containerId: any = null) => {
        if (item?.type !== 'board' && hasMentionOccurrencesInCloneTree(item)) {
          if (Number.isSafeInteger(current.revision)) {
            mentionSources[item.id] = { boardId: current.stableBoardId, itemId: item.id, containerId,
              ownerUserId: current.ownerUserId, revision: current.revision,
              contextMap: buildMentionCloneContextMap(item, item) };
          }
        }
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
    const failImport = (message: any) => { throw new Error(message); };
    if (!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)
      || Object.keys(descriptor).some(key => !['version', 'intent', 'copyId', 'source', 'entries'].includes(key))
      || descriptor.version !== 1 || !['copy', 'cut'].includes(descriptor.intent)
      || !isClipboardEntityId(descriptor.copyId) || !descriptor.source || typeof descriptor.source !== 'object'
      || Array.isArray(descriptor.source)
      || Object.keys(descriptor.source).some(key => !['actorIdentity', 'ownerUserId', 'namespace', 'boardKey', 'stableBoardId'].includes(key))
      || !Array.isArray(descriptor.entries) || descriptor.entries.length === 0 || descriptor.entries.length > 5000) {
      failImport('The clipboard data is invalid. Copy the items again.');
    }
    const source = descriptor.source;
    const expectedBoardKey = source.namespace === 'shared' ? `shared:${source.stableBoardId}` : source.stableBoardId;
    const validSourceBoardKey = source.namespace === 'shared'
      ? source.boardKey === expectedBoardKey
      : source.boardKey === source.stableBoardId
        || (source.boardKey === 'home' && source.stableBoardId === before?.actorIdentity);
    if (!['owner', 'shared'].includes(source.namespace)
      || typeof source.boardKey !== 'string' || !validSourceBoardKey
      || !isClipboardEntityId(source.stableBoardId)
      || typeof source.actorIdentity !== 'string' || source.actorIdentity.length === 0 || source.actorIdentity.length > 256
      || typeof source.ownerUserId !== 'string' || source.ownerUserId.length === 0 || source.ownerUserId.length > 256
      || source.actorIdentity !== before?.actorIdentity
      || (source.ownerUserId !== before?.ownerUserId
        && !(descriptor.intent === 'copy' && source.namespace === 'shared'
          && before.namespace === 'owner' && before.actorId === before.ownerUserId))) {
      failImport('This clipboard belongs to another account or has invalid source information.');
    }
    if (!before?.actorIdentity || !before.ownerUserId || before.boardLoaded !== true
      || before.loadedBoardKey !== before.boardKey || before.isReadOnly || readOnly
      || operationCoordinator.hasActiveInteraction) {
      failImport('Load an editable board before pasting.');
    }
    const seen = new Set<any>();
    for (const entry of descriptor.entries) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)
        || Object.keys(entry).some(key => !['itemId', 'containerId', 'itemFingerprint', 'containerFingerprint'].includes(key))
        || !isClipboardEntityId(entry.itemId)
        || !(entry.containerId === null || isClipboardEntityId(entry.containerId))
        || (descriptor.intent === 'copy' && (entry.itemFingerprint !== undefined || entry.containerFingerprint !== undefined))
        || (descriptor.intent === 'cut' && (typeof entry.itemFingerprint !== 'string'
          || !/^h1-[0-9a-f]{32}$/.test(entry.itemFingerprint)
          || (entry.containerId === null ? entry.containerFingerprint !== undefined
            : typeof entry.containerFingerprint !== 'string' || !/^h1-[0-9a-f]{32}$/.test(entry.containerFingerprint))))) {
        failImport('The clipboard item list is invalid. Copy the items again.');
      }
      const key = `${entry.containerId || ''}\u0000${entry.itemId}`;
      if (seen.has(key)) failImport('The clipboard item list contains a duplicate. Copy the items again.');
      seen.add(key);
    }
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
    const canonicalId = payload?.sharedBoardId || payload?.boardId;
    if (!payload || canonicalId !== source.stableBoardId || payload.ownerUserId !== source.ownerUserId
      || payload.trashed === true || (descriptor.intent === 'cut' && payload.readOnly === true)
      || !Number.isSafeInteger(payload.revision) || payload.revision < 0
      || !Array.isArray(payload.items)) {
      failImport('The source board is no longer available. Copy the items again.');
    }
    if (!scopeIsCurrent()) failImport('The board changed while clipboard access was checked. Retry paste.');
    const entries = descriptor.entries.map((entry: any) => {
      const item = findClipboardEntry(payload.items, entry.itemId, entry.containerId);
      if (!item) failImport('A copied item changed or is no longer available. Copy the items again.');
      if (descriptor.intent === 'cut') {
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
    });
    if (payload.ownerUserId !== before.ownerUserId
        && !isSupportedCrossOwnerLabelCopy({ intent: descriptor.intent, source, entries }, before)) {
      failImport('Cross-owner copy supports Notes, Documents, Links, and To-do cards without mentions, Board links, or attached comments. Every task assignee must have access to the destination Board.');
    }
    if (hasRedactedShortcut(entries.map((entry: any) => entry.item))) {
      failImport('A shortcut target is hidden. It cannot be copied.');
    }
    if (descriptor.intent === 'cut') {
      const registered = operationCoordinator.getBoard(source.boardKey);
      if (registered) {
        if (registered.hasLocalChanges || registered.revision !== payload.revision
          || !same(registered.items, payload.items)) {
          failImport('The source board has unsaved or stale changes. Save or reload it before moving items.');
        }
      } else {
        await operationCoordinator.applyRemotePayload(source.boardKey, payload);
        const installed = operationCoordinator.getBoard(source.boardKey);
        if (!installed || installed.hasLocalChanges || installed.revision !== payload.revision
          || !same(installed.items, payload.items)) {
          failImport('The source board could not be loaded safely. Reload it before moving items.');
        }
      }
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

  const pasteExternalClipboard = useCallback((transfer: any, options: Record<string, any> = {}) => {
    const current = snapshot();
    if (!transfer || !current?.actorIdentity || !current.ownerUserId || !current.boardLoaded
      || current.loadedBoardKey !== current.boardKey || current.isReadOnly || readOnly
      || operationCoordinator.hasActiveInteraction) return false;
    if (renderState && (current.actorIdentity !== renderState.actorIdentity
      || current.ownerUserId !== renderState.ownerUserId || current.boardKey !== renderState.boardKey
      || current.stableBoardId !== renderState.stableBoardId || current.loadedBoardKey !== renderState.loadedBoardKey
      || current.boardLoaded !== renderState.boardLoaded || current.isReadOnly !== renderState.isReadOnly)) return false;
    const section = options.section === SECTION_UNSORTED ? SECTION_UNSORTED : SECTION_CANVAS;
    const boardRect = current.boardRef?.current?.getBoundingClientRect();
    const boardScale = current.transform?.scale || 1;
    const pasteAnchor = options.placementAnchor || (boardRect ? {
      x: (boardRect.width / 2 - (current.transform?.x || 0)) / boardScale,
      y: (boardRect.height / 2 - (current.transform?.y || 0)) / boardScale
    } : { x: 72, y: 72 });
    let plainText = '';
    let html = '';
    let todoTaskCopyPayload = '';
    let todoTaskCutPayload = '';
    try { plainText = transfer.getData?.('text/plain') || ''; } catch { /* Ignore unavailable text/plain. */ }
    try { html = transfer.getData?.('text/html') || ''; } catch { /* Ignore unavailable text/html. */ }
    try { todoTaskCopyPayload = transfer.getData?.(TODO_TASK_COPY_MIME) || ''; } catch { /* Use the task HTML without assignment provenance. */ }
    try { todoTaskCutPayload = transfer.getData?.(TODO_TASK_CUT_MIME) || ''; } catch { /* Use the task HTML without cut provenance. */ }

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

    const tableData = parseExternalHtmlTable(html);
    if (tableData) return insertItem({ id: createId(), type: 'table', data: tableData });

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
    if (files.length) {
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
    }

    if (!plainText.trim() && !html.trim()) return false;
    const captionTargets = selectedCaptionTargets(getAllItems(current), current.selectedItemIds,
      current.nestedSelection, current.attachments).filter(({ item }: any) => !isCaptionVisible(item));
    if (captionTargets.length) {
      if (new TextEncoder().encode(plainText).byteLength > MAX_ITEM_DATA_BYTES) {
        throw new Error('Pasted text is larger than the item limit.');
      }
      if (new TextEncoder().encode(html).byteLength > MAX_ITEM_DATA_BYTES) {
        if (!plainText.trim()) throw new Error('Pasted HTML is larger than the supported limit.');
        html = '';
      }
      const text = plainText.trim() ? plainText : extractClipboardHtmlText(html);
      if (!text.trim()) return true;
      const contentText = text.replace(/\r\n?/g, '\n');
      if (!isPlainTextNoteWithinLimits(contentText)) throw new Error('Pasted text exceeds the caption size limit.');
      const hasUnconvertedHtmlTable = /<table\b/i.test(html);
      const parsedContent = html && !hasUnconvertedHtmlTable ? parsePastedNoteHTML(html) : null;
      const richContent = parsedContent && !validateNoteContent(parsedContent)
        && getNoteText({ content: parsedContent }).trim() ? parsedContent : null;
      const content = richContent || createNoteContent(contentText);
      const contentError = validateNoteContent(content);
      if (contentError) throw new Error(contentError);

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
        if (!live || live.actorIdentity !== expected.actorIdentity
          || live.ownerUserId !== expected.ownerUserId || live.boardKey !== expected.boardKey
          || live.loadedBoardKey !== expected.boardKey || live.stableBoardId !== expected.stableBoardId
          || live.boardLoaded !== true || live.isReadOnly || readOnly
          || live.selectedItemIds !== expected.selectedItemIds
          || live.nestedSelection !== expected.nestedSelection
          || operationCoordinator.hasActiveInteraction) return previous;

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
    }

    const taskListData = parseExternalHtmlTaskList(html);
    if (taskListData) {
      const cutSource = parseInternalTodoTaskCut(html, todoTaskCutPayload, taskListData);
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
          if (!live || live.actorIdentity !== captured.actorIdentity || live.ownerUserId !== captured.ownerUserId
            || live.boardKey !== captured.boardKey || live.stableBoardId !== captured.stableBoardId
            || live.loadedBoardKey !== captured.loadedBoardKey || !live.boardLoaded || live.isReadOnly || readOnly) return;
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
          pasteExternalClipboardRef.current?.(replayTransfer, { section: captured.section, placementAnchor: captured.pasteAnchor });
        }).catch(() => { /* Leave the captured clipboard contents available for normal paste. */ });
        return true;
      }
      const copySource: any = cutSource ? null : parseInternalTodoTaskCopy(html, todoTaskCopyPayload, taskListData);
      const targetTask = taskListData.tasks.length === 1 ? taskListData.tasks[0] : null;
      const taskAssignmentCloneSource = (copySource || cutSource) && targetTask ? {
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
      return insertItem({ id: createId(), type: 'todo', data: {
        ...taskListData, ...getDefaultItemDimensions('todo')
      } }, null, taskAssignmentCloneSource);
    }
    if (new TextEncoder().encode(plainText).byteLength > MAX_ITEM_DATA_BYTES) {
      throw new Error('Pasted text is larger than the item limit.');
    }
    if (new TextEncoder().encode(html).byteLength > MAX_ITEM_DATA_BYTES) {
      if (!plainText.trim()) throw new Error('Pasted HTML is larger than the supported limit.');
      html = '';
    }
    const text = plainText.trim() ? plainText : extractClipboardHtmlText(html);
    if (!text.trim()) return false;
    const url = parseExternalHttpUrl(text);
    let item;
    if (url) {
      item = { id: createId(), type: 'link', data: { url, ...getDefaultItemDimensions('link') } };
    } else {
      const contentText = text.replace(/\r\n?/g, '\n');
      if (!isPlainTextNoteWithinLimits(contentText)) throw new Error('Pasted text exceeds the note size limit.');
      const hasUnconvertedHtmlTable = /<table\b/i.test(html);
      const parsedContent = html && !hasUnconvertedHtmlTable ? parsePastedNoteHTML(html) : null;
      const richContent = parsedContent && !validateNoteContent(parsedContent)
        && getNoteText({ content: parsedContent }).trim() ? parsedContent : null;
      const content = richContent || createNoteContent(contentText);
      const contentError = validateNoteContent(content);
      if (contentError) throw new Error(contentError);
      item = { id: createId(), type: 'note', data: {
        ...getDefaultItemDimensions('note'), width: 338, widthGU: NOTE_DEFAULT_WIDTH_GU,
        autoHeight: true, content
      } };
    }
    return insertItem(item, url);
  }, [getItemDimensions, loadPastedLinkPreview, operationCoordinator, readOnly, renderState, setAllItems, setNestedSelection, setSelectedItemIds, snapshot, uploadFilesRef]);

  useEffect(() => { pasteExternalClipboardRef.current = pasteExternalClipboard; }, [pasteExternalClipboard]);

  const canPasteStyles = useCallback((stateOverride: any = null) => {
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
      || packet.source.ownerUserId !== ownerUserId
      || operationCoordinator.hasActiveInteraction) return false;
    const targets = styleTargets(allItems, current.selectedItemIds, current.nestedSelection);
    return Boolean(targets?.some(({ item }: any) => hasPasteStyleChange(item, packet.style)));
  }, [clipboardRef, operationCoordinator, readOnly, snapshot]);

  const canPasteItems = useCallback((stateOverride: any = null) => {
    const current = stateOverride || snapshot();
    const packet = clipboardRef.current;
    if (packet?.version !== 1 || !packet.entries?.length || !packet.source
      || !current?.actorIdentity || !current?.ownerUserId
      || current.isReadOnly || readOnly
      || current.boardLoaded !== true || current.loadedBoardKey !== current.boardKey
      || packet.source.actorIdentity !== current.actorIdentity
      || (packet.source.ownerUserId !== current.ownerUserId && !isSupportedCrossOwnerLabelCopy(packet, current))
      || operationCoordinator.hasActiveInteraction) return false;
    return true;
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
      || packet.source.actorIdentity !== before.actorIdentity
      || packet.source.ownerUserId !== before.ownerUserId) {
      return false;
    }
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
      if (!current || current.actorIdentity !== expected.actorIdentity
        || current.ownerUserId !== expected.ownerUserId || current.boardKey !== expected.boardKey
        || current.loadedBoardKey !== expected.boardKey || current.stableBoardId !== expected.stableBoardId
        || current.boardLoaded !== true || current.isReadOnly || readOnly
        || current.selectedItemIds !== expected.selectedItemIds
        || current.nestedSelection !== expected.nestedSelection
        || clipboardRef.current !== packet || operationCoordinator.hasActiveInteraction) return previous;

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
    if (!selectedEntries.length) return false;
    makeClipboard(selectedEntries, 'cut'); closeContextMenu?.(); return true;
  }, [closeContextMenu, makeClipboard, snapshot]);

  const duplicate = useCallback(async (entries: any = null, { forceSync = false }: any = {}) => {
    const before = snapshot();
    if (readOnly) throw new Error('This board is read only.');
    const sourceEntries = entries || (before.nestedSelection
      ? topItemsWithNested(getAllItems(before), before.nestedSelection)
      : getAllItems(before).filter((item: any) => before.selectedItemIds.includes(item.id)).map((item: any) => ({ item, containerId: null as any })));
    if (!sourceEntries.length) return;
    await operationCoordinator.flush();
    const current = snapshot();
    if (current.actorIdentity !== before.actorIdentity || current.boardKey !== before.boardKey || current.stableBoardId !== before.stableBoardId || current.isReadOnly) throw new Error('The board changed before the duplicate could be saved.');
    if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection) throw new Error('The selection changed before the duplicate could be saved. Select the items again and retry.');
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before duplicating.');
    if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before duplicating.');
    for (const entry of sourceEntries) {
      const currentItem = entry.containerId
        ? getAllItems(current).find((item: any) => item.id === entry.containerId)?.data?.cards?.find((card: any) => card.id === entry.item.id)
        : getAllItems(current).find((item: any) => item.id === entry.item.id);
      if (!currentItem || !same(currentItem, entry.item)) throw new Error('A selected item changed before the duplicate could be saved.');
    }
    if (hasRedactedShortcut(sourceEntries.map((entry: any) => entry.item))) throw new Error('This shortcut target is hidden. It cannot be copied.');
    const eligibleSyncPrompt = !forceSync && syncDuplicateNotes === true && sourceEntries.length === 1
      && isNoteType(sourceEntries[0].item?.type);
    if (eligibleSyncPrompt && getPendingSyncPrompts(current).length > 0) throw new Error('Finish the open sync prompt before duplicating another item.');
    const addSyncPromptMarker = (copy: any, source: any) => eligibleSyncPrompt && isNoteType(source?.type)
      ? { ...copy, data: { ...copy.data, syncDuplicatePrompt: {
        state: 'pending', sourceBoardId: current.stableBoardId, sourceItemId: source.id
      } } }
      : copy;
    if (sourceEntries.some((entry: any) => entry.containerId)) {
      if (sourceEntries.length !== 1) throw new Error('Duplicate nested cards one at a time.');
      const { item: source, containerId } = sourceEntries[0];
      const copy = addSyncPromptMarker(stripSyncedNoteMetadata(cloneColumnCard(source)), source);
      registerClones([source], [copy], current, containerId);
      const updated = setAllItems((previous: any) => previous.map((item: any) => item.id === containerId && item.type === 'column'
        ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), copy] } } : item));
      if (forceSync && !updated) throw new Error('The board changed before the synced copy could be prepared.');
      if (forceSync && ['note', 'document'].includes(source.type)) operationCoordinator.registerSyncedNoteCopies(current.boardKey, [{
        itemId: copy.id,
        source: { boardKey: current.boardKey, boardId: current.stableBoardId, itemId: source.id, containerId },
        ...(Number.isSafeInteger(source.data?.syncedNote?.revision)
          ? { expectedGroupRevision: source.data.syncedNote.revision } : {})
      }]);
      setNestedSelection?.({ columnId: containerId, cardId: copy.id });
    } else {
      const sources = sourceEntries.map((entry: any) => entry.item);
      const copyOffset = forceSync && sources.length === 1 && ['note', 'document'].includes(sources[0].type)
        && itemSection(sources[0]) !== SECTION_UNSORTED
        ? 20
        : current.gridSize || 24;
      const copies = stripSyncedNoteMetadataFromItems(cloneBoardItems(sources, copyOffset)).map((copy: any, index: any) => (
        itemSection(sources[index]) === SECTION_UNSORTED
          ? { ...copy, x: sources[index].x, y: sources[index].y }
          : copy
      )).map((copy: any, index: any) => addSyncPromptMarker(copy, sources[index]));
      registerClones(sources, copies, current);
      const unsortedSources = sources.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
      const unsortedCopies = copies.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
      const canvasCopies = copies.filter((item: any) => itemSection(item) === SECTION_CANVAS);
      const updated = setAllItems((previous: any) => keepSectionRenderableArrows(insertCopiesAfterSources([...previous, ...canvasCopies], unsortedSources, unsortedCopies)));
      if (forceSync && !updated) throw new Error('The board changed before the synced copy could be prepared.');
      if (forceSync && sources.length === 1 && ['note', 'document'].includes(sources[0].type)) operationCoordinator.registerSyncedNoteCopies(current.boardKey, [{
        itemId: copies[0].id,
        source: { boardKey: current.boardKey, boardId: current.stableBoardId, itemId: sources[0].id, containerId: null },
        ...(Number.isSafeInteger(sources[0].data?.syncedNote?.revision)
          ? { expectedGroupRevision: sources[0].data.syncedNote.revision } : {})
      }]);
      setSelectedItemIds(copies.map((item: any) => item.id));
    }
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
    if (options.point != null && (!Number.isFinite(options.point?.x) || !Number.isFinite(options.point?.y))) {
      throw new Error('Paste position must use finite world coordinates.');
    }
    const before = snapshot(); const packet = clipboardRef.current;
    if (!packet?.entries?.length || packet.version !== 1) return;
    if (readOnly) throw new Error('This board is read only.');
    const crossOwnerCopy = packet.source.ownerUserId !== before.ownerUserId;
    if (packet.source.actorIdentity !== before.actorIdentity
        || (crossOwnerCopy && !isSupportedCrossOwnerLabelCopy(packet, before))) {
      throw new Error(crossOwnerCopy
        ? 'Cross-owner copy supports Notes, Documents, Links, and To-do cards without mentions, Board links, or attached comments. Every task assignee must have access to the destination Board.'
        : 'This clipboard belongs to another account.');
    }
    await operationCoordinator.flush();
    const current = snapshot();
    if (current.actorIdentity !== before.actorIdentity || current.actorId !== before.actorId
        || current.ownerUserId !== before.ownerUserId || current.namespace !== before.namespace
        || current.boardKey !== before.boardKey || current.stableBoardId !== before.stableBoardId
        || current.isReadOnly) throw new Error('The board changed before paste could finish.');
    if (current.selectedItemIds !== before.selectedItemIds || current.nestedSelection !== before.nestedSelection || clipboardRef.current !== packet) throw new Error('The selection or clipboard changed before paste could finish. Retry paste.');
    if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'Save pending board changes before paste.');
    if (operationCoordinator.hasActiveInteraction) throw new Error('Finish the current board action before pasting.');
    const accessCheckVersion = operationCoordinator.changeVersion;
    const selectionAtAccessCheck = current.selectedItemIds;
    const nestedAtAccessCheck = current.nestedSelection;
    const itemsAtAccessCheck = getAllItems(current);
    if (requestedSection != null && requestedSection !== SECTION_CANVAS && requestedSection !== SECTION_UNSORTED) throw new Error('This paste destination is not available.');
    const freshSourceContainerSnapshots = new Map<any, any>();
    if (crossOwnerCopy) {
      if (packet.source.namespace !== 'shared') throw new Error('Cross-owner copy requires a readable shared source Board.');
      const sourcePayload = await loadFreshBoard(packet.source);
      const canonicalSourceId = sourcePayload?.sharedBoardId || sourcePayload?.boardId;
      if (!sourcePayload || canonicalSourceId !== packet.source.stableBoardId
          || sourcePayload.ownerUserId !== packet.source.ownerUserId || sourcePayload.trashed === true
          || !Number.isSafeInteger(sourcePayload.revision) || sourcePayload.revision < 0
          || !Array.isArray(sourcePayload.items)) {
        throw new Error('The shared source is no longer available. Copy the items again.');
      }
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
      const afterSourceCheck = snapshot();
      if (afterSourceCheck.actorIdentity !== current.actorIdentity
          || afterSourceCheck.actorId !== current.actorId || afterSourceCheck.namespace !== 'owner'
          || afterSourceCheck.ownerUserId !== current.ownerUserId
          || afterSourceCheck.boardKey !== current.boardKey
          || afterSourceCheck.stableBoardId !== current.stableBoardId
          || afterSourceCheck.loadedBoardKey !== current.boardKey || afterSourceCheck.boardLoaded !== true
          || afterSourceCheck.isReadOnly || readOnly || clipboardRef.current !== packet
          || operationCoordinator.changeVersion !== accessCheckVersion
          || operationCoordinator.hasActiveInteraction || operationCoordinator.status !== 'saved'
          || operationCoordinator.hasPending || getAllItems(afterSourceCheck) !== itemsAtAccessCheck
          || afterSourceCheck.selectedItemIds !== selectionAtAccessCheck
          || afterSourceCheck.nestedSelection !== nestedAtAccessCheck) {
        throw new Error('The source or destination changed while copy access was checked. Retry paste.');
      }
    }
    const explicitUnsorted = requestedSection === SECTION_UNSORTED;
    const destinationItems = getAllItems(current);
    const selectedColumnId = current.selectedItemIds.length === 1
      && getAllItems(current).find((item: any) => item.id === current.selectedItemIds[0])?.type === 'column'
      ? current.selectedItemIds[0] : null;
    const selectedColumnCanReceive = selectedColumnId
      && packet.entries.every((entry: any) => canBeColumnCard(entry.item));
    const targetColumnId = forceCanvas ? null : current.nestedSelection?.columnId
      || (selectedColumnCanReceive ? selectedColumnId : null);
    if (targetColumnId && !explicitUnsorted && !hasColumnTarget(destinationItems, targetColumnId)) {
      throw new Error('The selected Column is no longer available. Select a destination and try again.');
    }
    if (targetColumnId && !explicitUnsorted && packet.entries.some((entry: any) => !canBeColumnCard(entry.item))) throw new Error('This selection contains items that cannot be placed in a column.');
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
      if (targetColumnId && !explicitUnsorted && !hasColumnTarget(freshDestination?.items, targetColumnId)) {
        throw new Error('The selected Column is no longer available. Select a destination and try again.');
      }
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
          ? sourceItems.find((item: any) => item.id === entry.containerId)?.data?.cards?.find((card: any) => card.id === entry.item.id)
          : sourceItems.find((item: any) => item.id === entry.item.id);
        if (!found || !same(found, entry.item)) throw new Error('A cut item changed on its source board. Copy it again before moving.');
        if (entry.containerId) {
          const container = sourceItems.find((item: any) => item.id === entry.containerId);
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
      const movedForDestination = (requestedSection || forceCanvas)
        ? moved.map((item: any) => ({ ...item, section: requestedSection || SECTION_CANVAS }))
        : moved;
      const dest = destinationItems;
      const canvasDestinationIds = new Set<any>(selectSectionItems(dest, SECTION_CANVAS).map(item => item.id));
      if (moved.some((item: any) => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !moved.some((candidate: any) => candidate.id === id) && !canvasDestinationIds.has(id)))) {
        throw new Error('This arrow points to an item that is not available on the destination board.');
      }
      let nextDest;
      if (targetColumnId && !explicitUnsorted) {
        const cards = movedForDestination.map((item: any) => { const card = clone(item); delete card.x; delete card.y; delete card.section; return card; });
        nextDest = dest.map((item: any) => item.id === targetColumnId ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item);
        setNestedSelection?.({ columnId: targetColumnId, cardId: cards[cards.length - 1]?.id });
      } else {
        const movedToCanvas = movedForDestination.filter((item: any) => itemSection(item) === SECTION_CANVAS);
        const movedToUnsorted = movedForDestination.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
        const placedCanvas = options.point
          ? placeItemsAtPoint(movedToCanvas, options.point, current.snapToGrid, current.gridSize || 24,
            getPasteGroupBounds(moved, sourceItems, current, getItemDimensions))
          : placeCanvasItems(movedToCanvas, current, getItemDimensions);
        const withCanvas = [...dest, ...placedCanvas];
        nextDest = keepSectionRenderableArrows(prependSectionItems(
          withCanvas, SECTION_UNSORTED, ensureItemPositions(movedToUnsorted, 72, 72, current.gridSize || 24)
        ));
        setSelectedItemIds(moved.map((item: any) => item.id)); setNestedSelection?.(null);
      }
      const nextSource = sourceItems.map((item: any) => {
        if (entryContainerIdSet(packet.entries).has(item.id)) return { ...item, data: { ...item.data, cards: (item.data.cards || []).filter((card: any) => !packet.entries.some((entry: any) => entry.containerId === item.id && entry.item.id === card.id)) } };
        return item;
      });
      const topIds = new Set<any>(packet.entries.filter((entry: any) => !entry.containerId).map((entry: any) => entry.item.id));
      const sourceWithoutMoved = nextSource.filter((item: any) => !topIds.has(item.id));
      const filteredSource = keepSectionRenderableArrows(sourceWithoutMoved);
      if (sameBoard) {
        if (targetColumnId && !explicitUnsorted) {
          const cards = movedForDestination.map((item: any) => { const card = clone(item); delete card.x; delete card.y; delete card.section; return card; });
          nextDest = keepSectionRenderableArrows(filteredSource.map((item: any) => item.id === targetColumnId
            ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item));
        } else {
          const canvasMoved = movedForDestination.filter((item: any) => itemSection(item) === SECTION_CANVAS);
          const unsortedMoved = movedForDestination.filter((item: any) => itemSection(item) === SECTION_UNSORTED);
          const placedCanvas = options.point
            ? placeItemsAtPoint(canvasMoved, options.point, current.snapToGrid, current.gridSize || 24,
              getPasteGroupBounds(moved, sourceItems, current, getItemDimensions))
            : placeCanvasItems(canvasMoved, current, getItemDimensions);
          const withCanvas = [...filteredSource, ...placedCanvas];
          nextDest = keepSectionRenderableArrows(prependSectionItems(
            withCanvas, SECTION_UNSORTED, ensureItemPositions(unsortedMoved, 72, 72, current.gridSize || 24)
          ));
        }
      }
      const sourceCommentBoardScope = `${packet.source.namespace === 'shared' ? 'shared:' : ''}${packet.source.stableBoardId || ''}`;
      const destinationCommentBoardScope = `${current.namespace === 'shared' ? 'shared:' : ''}${current.stableBoardId || ''}`;
      const commentScopesSafe = () => commentMoveIsSafe(snapshot(), packet.entries,
        sourceCommentBoardScope, destinationCommentBoardScope, targetColumnId && !explicitUnsorted ? targetColumnId : null);
      let ownedInteractionVersion: any = null;
      const liveMoveAllowed: any = (allowOwnedInteraction = false) => {
        const live = snapshot();
        const liveSource = operationCoordinator.getBoard(packet.source.boardKey);
        const liveDestination = operationCoordinator.getBoard(current.boardKey);
        return live?.actorIdentity === current.actorIdentity && live?.ownerUserId === current.ownerUserId
          && live?.boardKey === current.boardKey && live?.stableBoardId === current.stableBoardId
          && live?.loadedBoardKey === current.boardKey && live?.boardLoaded === true && !live?.isReadOnly && !readOnly
          && liveSource && !liveSource.payload?.readOnly && !liveSource.payload?.trashed
          && ['owner', 'editor'].includes(liveSource.payload?.accessRole || 'owner')
          && liveDestination && !liveDestination.payload?.readOnly && !liveDestination.payload?.trashed
          && ['owner', 'editor'].includes(liveDestination.payload?.accessRole || 'owner')
          && (sameBoard || ((liveSource.payload?.accessRole || 'owner') === 'owner'
            && (liveDestination.payload?.accessRole || 'owner') === 'owner'
            && liveSource.payload?.ownerUserId === current.ownerUserId
            && liveDestination.payload?.ownerUserId === current.ownerUserId))
          && clipboardRef.current === packet
          && operationCoordinator.changeVersion === (allowOwnedInteraction ? ownedInteractionVersion : accessCheckVersion)
          && (allowOwnedInteraction || (!operationCoordinator.hasActiveInteraction && !operationCoordinator.hasPending))
          && operationCoordinator.status === 'saved' && getAllItems(live) === itemsAtAccessCheck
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
      await operationCoordinator.flush();
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) throw new Error(operationCoordinator.error || 'The move is still waiting for the server. The cut items remain in the clipboard.');
      if (clipboardRef.current === packet) {
        const consumedCutDescriptor = createBoardClipboardDescriptor(packet);
        const movedIds = new Set<any>(packet.entries.map((entry: any) => entry.item.id));
        const afterMove = snapshot();
        const savedDestination = operationCoordinator.getBoard(current.boardKey);
        const canRebuild = afterMove?.actorIdentity === current.actorIdentity
          && afterMove.ownerUserId === current.ownerUserId && afterMove.boardKey === current.boardKey
          && afterMove.stableBoardId === current.stableBoardId && afterMove.loadedBoardKey === current.boardKey
          && afterMove.boardLoaded === true && !afterMove.isReadOnly && !readOnly
          && savedDestination && !savedDestination.hasLocalChanges
          && savedDestination.payload?.ownerUserId === current.ownerUserId
          && !savedDestination.payload?.readOnly && !savedDestination.payload?.trashed
          && (savedDestination.accessRole || savedDestination.payload?.accessRole || 'owner') !== 'viewer';
        const rebuiltEntries: any[] = [];
        if (canRebuild) {
          for (const id of movedIds) {
            const placements: any[] = [];
            for (const item of savedDestination.items || []) {
              if (item.id === id) placements.push({ item, containerId: null });
              if (item.type === 'column') {
                for (const card of item.data?.cards || []) {
                  if (card.id === id) placements.push({ item: card, containerId: item.id });
                }
              }
            }
            if (placements.length !== 1) { rebuiltEntries.length = 0; break; }
            rebuiltEntries.push(placements[0]);
          }
        }
        if (canRebuild && rebuiltEntries.length === movedIds.size) {
          const destinationState = { ...afterMove, items: savedDestination.items, allItems: savedDestination.items };
          makeClipboard(rebuiltEntries, 'copy', destinationState, packet.copyId);
          if (clipboardRef.current && consumedCutDescriptor) clipboardRef.current.consumedCutDescriptor = consumedCutDescriptor;
        } else {
          clipboardRef.current = consumedCutDescriptor ? { version: 0, consumedCutDescriptor } : null;
          setClipboardRevision(value => value + 1);
        }
      }
      closeContextMenu?.(); return;
    }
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
    if (explicitUnsorted && copies.some((item: any) => item.type === 'arrow')) throw new Error('Arrows cannot be pasted into Unsorted.');
    const destinationIds = new Set<any>(selectSectionItems(destinationItems, SECTION_CANVAS).map(item => item.id));
    const copiedIds = new Set<any>(copies.map((item: any) => item.id));
    if (!targetColumnId && copies.some((item: any) => item.type === 'arrow' && [item.data?.startId, item.data?.endId].some(id => id && !destinationIds.has(id) && !copiedIds.has(id)))) {
      throw new Error('This arrow points to an item that is not available on the destination board.');
    }
    const taskAssignmentCloneEntries = crossOwnerCopy ? [] : sources.flatMap((source: any, index: any) => pairTodoAssignmentClones([source], [copies[index]], {
      sourceBoardId: packet.source.stableBoardId,
      namespace: packet.source.namespace,
      ownerUserId: packet.source.ownerUserId,
      sourceContainerId: packet.entries[index]?.containerId || null,
      targetContainerId: targetColumnId && !explicitUnsorted ? targetColumnId : null
    }));
    if (taskAssignmentCloneEntries.length) operationCoordinator.registerTaskAssignmentCloneSources(current.boardKey, taskAssignmentCloneEntries);
    if (todoSharedCloneEntries.length) operationCoordinator.registerTodoSharedCloneSources(current.boardKey, todoSharedCloneEntries);
    if (targetColumnId && !explicitUnsorted) {
      const cards = copies;
      if (cards.some((item: any) => !canBeColumnCard(item))) throw new Error('This selection contains items that cannot be placed in a column.');
      cards.forEach((item: any) => { delete item.x; delete item.y; delete item.section; });
      if (boardCloneEntries.length) operationCoordinator.registerBoardCloneSources(current.boardKey, boardCloneEntries);
      if (commentCloneEntries.length) operationCoordinator.registerCommentCloneSources(current.boardKey, commentCloneEntries);
      if (labelCloneEntries.length) operationCoordinator.registerLabelCloneSources(current.boardKey, labelCloneEntries);
      if (mentionCloneEntries.length) operationCoordinator.registerMentionCloneSources(current.boardKey, mentionCloneEntries);
      setAllItems((previous: any) => previous.map((item: any) => item.id === targetColumnId ? { ...item, data: { ...item.data, cards: [...(item.data.cards || []), ...cards] } } : item));
      setNestedSelection?.({ columnId: targetColumnId, cardId: cards[cards.length - 1]?.id });
    } else {
      if (boardCloneEntries.length) operationCoordinator.registerBoardCloneSources(current.boardKey, boardCloneEntries);
      if (commentCloneEntries.length) operationCoordinator.registerCommentCloneSources(current.boardKey, commentCloneEntries);
      if (labelCloneEntries.length) operationCoordinator.registerLabelCloneSources(current.boardKey, labelCloneEntries);
      if (mentionCloneEntries.length) operationCoordinator.registerMentionCloneSources(current.boardKey, mentionCloneEntries);
      const copiesBySection = copies.map((item: any, index: any) => {
        const entry = packet.entries[index];
        const container = freshSourceContainerSnapshots.get(entry?.containerId) || entry?.containerSnapshot;
        return {
          ...item,
          section: (requestedSection || forceCanvas) ? (requestedSection || SECTION_CANVAS) : itemSection(item),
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
      setAllItems((previous: any) => {
        const next = [...previous, ...positionedCanvas];
        return positionedUnsorted.length
          ? keepSectionRenderableArrows(prependSectionItems(next, SECTION_UNSORTED, positionedUnsorted))
          : keepSectionRenderableArrows([...next, ...positionedUnsorted]);
      });
      setSelectedItemIds(positioned.map(item => item.id)); setNestedSelection?.(null);
    }
    closeContextMenu?.();
  }, [clipboardRef, closeContextMenu, commentMoveIsSafe, getItemDimensions, makeClipboard, operationCoordinator, readOnly, setAllItems, setNestedSelection, setSelectedItemIds, snapshot]);

  const run = useCallback((promise: any) => Promise.resolve(promise).catch(fail), [fail]);
  return {
    copy, cut, duplicate, createSyncedCopy, paste, importClipboardDescriptor, writeClipboardToSystem,
    pasteExternalClipboard, pasteStyles, canPasteStyles, canPasteItems, clipboardRevision,
    syncPromptOpen, syncPromptTargetIds, resolveSyncPreference,
    cloneForDrag, run, commandError, clearCommandError: () => setCommandError('')
  };
}

function entryContainerIdSet(entries: any) { return new Set<any>(entries.map((entry: any) => entry.containerId).filter(Boolean)); }
