import { object, fail, operationBoardId, requireEditor, integer, touch, originalItem, entityIdPattern } from './operationGuards';
import {
  getSyncedNoteGroupForNote, addSyncedNoteMember, getSyncedNoteGroup, listSyncedNoteMembers,
  removeSyncedNoteMember, updateSyncedNoteGroup
} from '../synced-notes.repository';
import { isSyncedNoteMetadata, validateSyncedNoteSharedData } from '../../../shared/domain/syncedNote';
import { equal, indexGraph, boardItemPlacements, canonicalItemContent, cards, collectEntityEntries, content } from './operationGraph';
import { createSyncedNoteOperations, isBoardActive } from './synced-notes-sync';
import { createBoardHandlers } from './handlers/board.handlers';
import {
  MAX_CLONE_SUBTREE_BOARDS, MAX_CLONE_SUBTREE_DATA_BYTES, MAX_CLONE_SUBTREE_DEPTH,
  MAX_CLONE_SUBTREE_ITEMS, MAX_BOARD_ITEMS, MAX_ITEM_DATA_BYTES, MAX_OPERATION_RESULT_BYTES
} from '../../../shared/domain/limits';
import { cloneBoardSubtrees, inspectBoardSubtrees } from '../board-clone';
import { containerMode } from '../container-mode';
import { createId } from '../../../shared/id';
import { getBoardAccess } from '../access.service';
import { storedContainerTitle } from '../../../shared/domain/containerContent';
import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { createItemHandlers, createOperationHandler } from './handlers/item.handlers';
import { collectAttachmentReferences } from '../../../shared/domain/attachmentReferences';
import { db } from '../../database/connection';
import { getActiveTrashRoot } from '../trash.repository';
import { createUndoHandlers } from './undo';
import {
  applyLabelEffects, validLabelCatalogRow, applyLabelCloneOperation, applyLabelCreateAndAssign,
  applyTodoSharedCloneOperation
} from './operationLabels';
import { assertEntityIdsOwned } from '../entity-ids.repository';
import { assertHistoryRevisionAvailable, assertNoRetiredHistoryReferences } from '../history-protection';
import { isItemTranslateOperation, translateItemPosition } from '../../../shared/domain/itemTranslation';
import { isValidBoardBackground, isValidBoardBackgroundOperation } from '../../../shared/domain/boardBackground';
import { isValidMutationUndoGroup } from '../../../shared/domain/undoGroup';
import { parseBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import { recordSyncedRevisionLinks, revisionLinksReach, syncedRevisionLinksReach } from '../history-revisions';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { COLUMN_CONVERSION_OPERATION } from '../../../shared/domain/columnConversion';
import { LABEL_CREATE_AND_ASSIGN_OPERATION, validateLabelCreateAndAssignOperation } from '../../../shared/domain/labelCreateAndAssign';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../shared/domain/operationTypes';
import { applyColumnConversion } from '../column-conversion';
import { applyCommentCloneOperation } from '../comment-clone';
import { applyCommentOperation } from '../comment-operations';
import { applyItemReactionOperation } from '../item-reactions';
import { applyTablePasteOperation } from '../table-paste';
import {
  applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation,
  applyTaskCutPasteOperation
} from '../task-assignments';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { isCommentOperationType } from '../../../shared/domain/commentOperations';
import { isItemReactionOperationType } from '../../../shared/domain/itemReactions';
import { isTablePasteOperationType, validateTablePasteOperation } from '../../../shared/domain/tablePaste';
import {
  isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType, isTaskCutOperationType,
  isTaskCutPasteOperationType, validateTaskAssignmentCloneOperation, validateTaskCutOperation,
  validateTaskCutPasteOperation
} from '../../../shared/domain/taskAssignments';
import { itemSection, normalizeNewItemSection } from '../../../shared/domain/itemSections';
import { validateLabelCloneOperation } from '../../../shared/domain/labelClone';
import { validateMentionCloneOperation } from '../../../shared/domain/mentionClone';
import { validateTodoSharedCloneOperation } from '../../../shared/domain/todoSharedClone';
import { validateTrashRestoreOperation } from '../../../shared/domain/trashRestore';

function hasSyncedMetadata(item: any) {
  if (!object(item)) return false;
  const data = object(item.data) ? item.data : {};
  if (Object.hasOwn(data, 'syncedNote')) return true;
  return item.type === 'column' && Array.isArray(data.cards) && data.cards.some(hasSyncedMetadata);
}

function validatePatchSyncedMetadata(item: any) {
  if (!object(item)) return;
  const group = ['note', 'document'].includes(item.type) ? getSyncedNoteGroupForNote(item.id) : null;
  const metadata = item.data?.syncedNote;
  if (metadata !== undefined) {
    if (!group || !isSyncedNoteMetadata(metadata) || metadata.groupId !== group.id || metadata.revision > group.revision) {
      fail('Synced note metadata is read-only.', 400);
    }
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(validatePatchSyncedMetadata);
}

function validateGroupedSharedPatch(item: any) {
  if (!object(item)) return;
  const group = typeof item.id === 'string' ? getSyncedNoteGroupForNote(item.id) : null;
  if (group && item.type !== group.item_type) fail('A synced note cannot change type.');
  if (['note', 'document'].includes(item.type)) {
    const data = object(item.data) ? item.data : {};
    if (group) {
      const canonical = JSON.parse(group.shared_data);
      for (const key of ['content', 'color', 'backgroundColor', ...(item.type === 'document' ? ['title'] : [])]) {
        if (Object.hasOwn(data, key) && !equal(data[key], canonical[key])) fail('Use note.sharedPatch to edit synced note content.');
      }
      if (Object.hasOwn(data, 'text')) fail('Use note.sharedPatch to edit synced note content.');
    }
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(validateGroupedSharedPatch);
}

function patchItem(item: any, changes: any) {
  if (!object(changes) || Object.keys(changes).some(key => !['type', 'x', 'y', 'section', 'data'].includes(key))) {
    fail('Invalid item changes.', 400);
  }
  return { ...item, ...structuredClone(changes) };
}

// Shared reads redact targets outside the actor's access. Preserve that
// server-side value when an editor changes another field on the shortcut.

const { touchSyncedFanout, applySyncedSharedFields, projectReactivatedSyncedNotes, applyNoteSync, applyNoteSharedPatch, applyNoteConvertType } = createSyncedNoteOperations({
  fail, object, operationBoardId, requireEditor, indexGraph, equal, integer, touch, originalItem
});

export { projectReactivatedSyncedNotes };

const { applyBoardClone, applyBoardTemplate } = createBoardHandlers({
  MAX_CLONE_SUBTREE_BOARDS, MAX_CLONE_SUBTREE_DATA_BYTES, MAX_CLONE_SUBTREE_DEPTH,
  MAX_CLONE_SUBTREE_ITEMS, boardItemPlacements, canonicalItemContent, cloneBoardSubtrees, containerMode,
  createId, entityIdPattern, fail, getBoardAccess, indexGraph, inspectBoardSubtrees, integer, object,
  storedContainerTitle, walkBoardItemTree
});

const { preserveShortcutTarget, insertAt, loadTrashRestorePayload, trustRestoredAttachmentRefs } = createItemHandlers({
  MAX_BOARD_ITEMS, canonicalItemContent, cards, collectAttachmentReferences, collectEntityEntries,
  content, db, fail, getActiveTrashRoot, integer, object, walkBoardItemTree
});

const { applyUndo, applyUndoGroup } = createUndoHandlers({
  MAX_ITEM_DATA_BYTES, MAX_OPERATION_RESULT_BYTES, addSyncedNoteMember, applyLabelEffects,
  applySyncedSharedFields, assertEntityIdsOwned, assertHistoryRevisionAvailable,
  assertNoRetiredHistoryReferences, collectAttachmentReferences, containerMode, db, equal, fail,
  getBoardAccess, getSyncedNoteGroup, indexGraph, integer, isBoardActive, isItemTranslateOperation,
  isValidBoardBackground, isValidMutationUndoGroup, listSyncedNoteMembers, object,
  parseBoardColorPalette, recordSyncedRevisionLinks, removeSyncedNoteMember, revisionLinksReach,
  syncedRevisionLinksReach, touch, touchSyncedFanout, translateItemPosition, updateSyncedNoteGroup,
  validLabelCatalogRow, validateNoteContent, validateSyncedNoteSharedData
});

const applyOperations = createOperationHandler({
  COLUMN_CONVERSION_OPERATION, LABEL_CREATE_AND_ASSIGN_OPERATION, NOTE_CONVERT_TYPE_OPERATION,
  applyBoardClone, applyBoardTemplate, applyColumnConversion, applyCommentCloneOperation,
  applyCommentOperation, applyItemReactionOperation, applyLabelCloneOperation, applyLabelCreateAndAssign,
  applyNoteConvertType, applyNoteSharedPatch, applyNoteSync, applyTablePasteOperation,
  applyTaskAssignmentCloneOperation, applyTaskAssignmentOperation, applyTaskCutOperation,
  applyTaskCutPasteOperation, applyTodoSharedCloneOperation, canBeColumnCard, canonicalItemContent,
  cards, containerMode, content, db, fail, getBoardAccess, getSyncedNoteGroupForNote, hasSyncedMetadata,
  indexGraph, insertAt, isCommentOperationType, isItemReactionOperationType, isItemTranslateOperation,
  isTablePasteOperationType, isTaskAssignmentCloneOperationType, isTaskAssignmentOperationType,
  isTaskCutOperationType, isTaskCutPasteOperationType, isValidBoardBackgroundOperation, itemSection,
  loadTrashRestorePayload, normalizeNewItemSection, object, operationBoardId, originalItem, patchItem,
  preserveShortcutTarget, touch, translateItemPosition, trustRestoredAttachmentRefs,
  validateGroupedSharedPatch, validateLabelCloneOperation, validateLabelCreateAndAssignOperation,
  validateMentionCloneOperation, validatePatchSyncedMetadata, validateTablePasteOperation,
  validateTaskAssignmentCloneOperation, validateTaskCutOperation, validateTaskCutPasteOperation,
  validateTodoSharedCloneOperation, validateTrashRestoreOperation
});

export function applyRequestedOperations(ctx: any, body: any, shared: boolean) {
  if (body.operations[0]?.type === 'mutation.undoGroup') applyUndoGroup(ctx, body, shared);
  else if (body.operations[0]?.type === 'mutation.undo') applyUndo(ctx, body);
  else applyOperations(ctx, body);
}
