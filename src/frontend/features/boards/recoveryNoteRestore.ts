import { itemSection } from '../../../shared/domain/itemSections';
import { normalizeItemContent } from '../../../shared/domain/itemContent';
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { normalizeDocumentData } from '../../../shared/domain/documentContent';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { validateTodoTasks } from '../../../shared/domain/todoContent';

const equal = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
const canEditRestoreBoard = (context: any, role: any) => context.canEdit
  && !context.isReadOnly && ['owner', 'editor'].includes(role)
  && !context.boardTrashed && !context.board?.payload?.trashed && !context.board?.payload?.readOnly;

const hasRecoveryWarning = (coordinator: any) => coordinator?.protocolBlocked
  || coordinator?.recoveryInvalid || coordinator?.recoveryUnavailable;

const hasUnsavedChanges = (context: any) => context.coordinator?.status !== 'saved'
  || context.coordinator?.hasPending || context.board?.hasLocalChanges;

export const restoreBlockReason = (context: any) => {
  if (!context?.actorId || !context.boardLoaded || context.loadedBoardKey !== context.boardKey) return 'Open the archived board in this account before restoring content.';
  const role = context.namespace === 'shared' ? context.board?.payload?.accessRole : context.accessRole;
  if (!canEditRestoreBoard(context, role)) {
    return 'This board is not currently editable. The archive was kept unchanged.';
  }
  if (context.editingItemId || context.activeEditor) return 'Finish editing the current item before restoring archived text.';
  if (hasRecoveryWarning(context.coordinator)) {
    return 'Resolve the current recovery or app-version warning before restoring archived text.';
  }
  if (hasUnsavedChanges(context)) {
    return 'Save or resolve current board changes before restoring archived text.';
  }
  if (!context.board || !Number.isSafeInteger(context.board.revision)) return 'The current board state is unavailable. Reload it and try again.';
  return '';
};
const isSimpleNote = (item: any) => item?.type === 'note' && typeof item.id === 'string'
  && item.data && typeof item.data === 'object' && !Array.isArray(item.data)
  && !item.data.syncedNote && !validateNoteContent(item.data.content);

const isSimpleDocument = (item: any) => item?.type === 'document' && typeof item.id === 'string'
  && item.data && typeof item.data === 'object' && !Array.isArray(item.data)
  && !item.data.syncedNote && !item.data.syncDuplicatePrompt && normalizeDocumentData(item.data);

const dataWithoutContent = (data: any) => {
  const result = { ...data };
  delete result.content;
  delete result.modifiedAt;
  delete result.height;
  return result;
};

const documentDataWithoutContent = (data: any) => {
  const result = { ...data };
  delete result.content;
  delete result.modifiedAt;
  return result;
};

const sameNoteHeight = (baseline: any, desired: any) => {
  const before = baseline.data;
  const after = desired.data;
  return before?.height === after?.height || (before?.autoHeight === true && after?.autoHeight === true
    && before.width === after.width && before.widthGU === after.widthGU);
};

const sameBoardPosition = (baseline: any, desired: any) => baseline.x === desired.x && baseline.y === desired.y
  && itemSection(baseline) === itemSection(desired);

const sameArchivedShell = (baseline: any, desired: any) => baseline.id === desired.id
  && baseline.type === desired.type
  && sameBoardPosition(baseline, desired)
  && sameNoteHeight(baseline, desired)
  && equal(dataWithoutContent(baseline.data), dataWithoutContent(desired.data));

const allItems = (items: any) => {
  const result: any[] = [];
  const visit = (item: any) => {
    if (!item || typeof item !== 'object') return;
    result.push(item);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(visit);
    if (Array.isArray(item.data?.attachedComments)) item.data.attachedComments.forEach(visit);
  };
  (Array.isArray(items) ? items : []).forEach(visit);
  return result;
};

const hasTargetEntry = (value: any, id: any) => value && typeof value === 'object'
  && !Array.isArray(value) && Object.hasOwn(value, id);

const CLONE_SOURCE_KEYS = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources'];

const hasCloneSourceDependency = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (CLONE_SOURCE_KEYS.some(key => hasTargetEntry(archivedBoard[key], item.id))) return true;
  return Boolean(flight) && CLONE_SOURCE_KEYS.some(key => flight[key]?.some((entry: any) => entry?.itemId === item.id
    && (!entry.boardKey || entry.boardKey === boardKey)));
};

const hasNonEmptyList = (value: any) => (Array.isArray(value) && value.length > 0) || (value !== undefined && !Array.isArray(value));

const hasOwnNoteDependencies = (item: any, archivedBoard: any) => hasNonEmptyList(item.data.labels)
  || hasNonEmptyList(item.data.attachedComments)
  || item.data.syncedNote || item.data.syncDuplicatePrompt
  || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id);

const operationReferencesNote = (operation: any, id: any) => operation?.itemId === id || operation?.cardId === id
  || operation?.targetId === id
  || (Array.isArray(operation?.targets) && operation.targets.some((target: any) => target?.itemId === id));

const hasNoteDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (hasOwnNoteDependencies(item, archivedBoard)) return true;
  if (hasCloneSourceDependency(item, archivedBoard, flight, boardKey)) return true;
  if (!flight) return false;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return false;
  let matchingCreates = 0;
  for (const operation of operations) {
    if (!operationReferencesNote(operation, item.id)) continue;
    if (operation.type !== 'item.create' || operation.boardId !== archivedBoard.stableId
        || operation.itemId !== item.id || !equal(normalizedItem(operation.item), normalizedItem(item))) return true;
    matchingCreates += 1;
  }
  return matchingCreates > 1;
};

const normalizedItem = (item: any) => {
  const normalized = normalizeItemContent(item);
  if (!normalized) return null;
  return {
    id: normalized.id, type: normalized.type, x: normalized.x, y: normalized.y,
    section: itemSection(normalized), data: normalized.data
  };
};

const sameCompleteNote = (left: any, right: any) => {
  const normalizedLeft = normalizedItem(left);
  const normalizedRight = normalizedItem(right);
  return Boolean(normalizedLeft && normalizedRight && equal(normalizedLeft, normalizedRight));
};

const isSimpleTodo = (item: any) => item?.type === 'todo' && typeof item.id === 'string'
  && item.data && typeof item.data === 'object' && !Array.isArray(item.data)
  && !item.data.syncedNote && !validateTodoTasks(item.data.tasks);

const todoDataWithoutTasks = (data: any) => {
  const result = { ...data };
  delete result.tasks;
  delete result.modifiedAt;
  return result;
};

const taskWithoutContent = (task: any) => {
  const result = { ...task };
  delete result.content;
  return result;
};

const containsMention = (value: any) => {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(containsMention);
  if (value.type === 'mention') return true;
  return Object.values<any>(value).some(containsMention);
};

const operationReferencesItem = (operation: any, id: any) => {
  const targetReferences = [operation?.targets, operation?.sources].some(entries => Array.isArray(entries)
    && entries.some(entry => entry?.itemId === id || entry?.targetItemId === id));
  return operation?.itemId === id || operation?.id === id
    || operation?.cardId === id || operation?.targetId === id || targetReferences;
};

const listHas = (entries: any, matches: (entry: any) => boolean) => Array.isArray(entries) && entries.some(matches);

const operationReferencesTodo = (operation: any, id: any) => operation?.itemId === id || operation?.id === id
  || operation?.cardId === id || operation?.targetId === id
  || listHas(operation?.targets, entry => entry?.targetItemId === id || entry?.itemId === id)
  || listHas(operation?.sources, entry => entry?.targetItemId === id);

const isDataOnlyPatch = (operation: any, archivedBoard: any, id: any) => operation.type === 'item.patch'
  && operation.boardId === archivedBoard.stableId
  && operation.itemId === id && Boolean(operation.changes)
  && !Object.keys(operation.changes).some(key => key !== 'data');

const hasTodoDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (item.data.syncedNote || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id)) return true;
  if (hasCloneSourceDependency(item, archivedBoard, flight, boardKey)) return true;
  if (!flight) return false;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return Boolean(flight.body);
  let matchingPatches = 0;
  for (const operation of operations) {
    if (!operationReferencesTodo(operation, item.id)) continue;
    if (['boards.clone', 'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments', 'tasks.pasteCutAssignments'].includes(operation.type)) return true;
    if (!isDataOnlyPatch(operation, archivedBoard, item.id)
        || !operation.changes.data || typeof operation.changes.data !== 'object') return true;
    matchingPatches += 1;
  }
  return matchingPatches > 1;
};

const hasDocumentDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (item.data.syncedNote || item.data.syncDuplicatePrompt
      || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id)) return true;
  if (hasCloneSourceDependency(item, archivedBoard, flight, boardKey)) return true;
  if (!flight) return false;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return Boolean(flight.body);
  let matchingPatches = 0;
  for (const operation of operations) {
    if (!operationReferencesItem(operation, item.id)) continue;
    if (!isDataOnlyPatch(operation, archivedBoard, item.id)
        || !equal(operation.changes.data, item.data)) return true;
    matchingPatches += 1;
  }
  return matchingPatches > 1;
};

const findRecoverableTodoChanges = (archivedBoard: any, currentById: any, flight: any, boardKey: any) => {
  const baselineById = new Map<any, any>(archivedBoard.baseline.map((item: any) => [item.id, item]));
  const desiredById = new Map<any, any>(archivedBoard.desired.map((item: any) => [item.id, item]));
  const changes: any[] = [];
  for (const [id, baseline] of baselineById) {
    const desired = desiredById.get(id);
    if (!isSimpleTodo(baseline) || !isSimpleTodo(desired)
        || !sameBoardPosition(baseline, desired)
        || !equal(todoDataWithoutTasks(baseline.data), todoDataWithoutTasks(desired.data))
        || !equal(baseline.data.tasks.map(taskWithoutContent), desired.data.tasks.map(taskWithoutContent))
        || hasTodoDependencies(desired, archivedBoard, flight, boardKey)) continue;
    const current = currentById.get(id);
    if (!isSimpleTodo(current) || !sameBoardPosition(current, baseline)
        || !equal(todoDataWithoutTasks(current.data), todoDataWithoutTasks(baseline.data))
        || !equal(current.data.tasks.map(taskWithoutContent), baseline.data.tasks.map(taskWithoutContent))) continue;
    baseline.data.tasks.forEach((baselineTask: any, index: any) => {
      const desiredTask = desired.data.tasks[index];
      if (equal(baselineTask.content, desiredTask.content) || containsMention(desiredTask.content)) return;
      const currentTask = current.data.tasks[index];
      const state = equal(currentTask.content, desiredTask.content) ? 'already-saved'
        : equal(currentTask.content, baselineTask.content) ? 'safe' : 'conflict';
      changes.push({
        id, kind: 'todo-task', taskId: baselineTask.id,
        title: typeof desired.data.title === 'string' && desired.data.title.trim() ? desired.data.title.trim() : 'To-do',
        baselineContent: baselineTask.content,
        desiredContent: desiredTask.content,
        currentContent: currentTask.content,
        state
      });
    });
  }
  return changes;
};

const documentContentState = (current: any, desired: any, baseline: any) => equal(current, desired) ? 'already-saved'
  : equal(current, baseline) ? 'safe' : 'conflict';

const findRecoverableDocumentChanges = (archivedBoard: any, currentById: any, flight: any, boardKey: any) => {
  const baselineById = new Map<any, any>(archivedBoard.baseline.map((item: any) => [item.id, item]));
  const desiredById = new Map<any, any>(archivedBoard.desired.map((item: any) => [item.id, item]));
  const changes: any[] = [];
  for (const [id, baseline] of baselineById) {
    const desired = desiredById.get(id);
    if (!isSimpleDocument(baseline) || !isSimpleDocument(desired)
        || !sameBoardPosition(baseline, desired)
        || !equal(documentDataWithoutContent(baseline.data), documentDataWithoutContent(desired.data))
        || equal(baseline.data.content, desired.data.content)
        || containsMention(desired.data.content)
        || hasDocumentDependencies(desired, archivedBoard, flight, boardKey)) continue;
    const current = currentById.get(id);
    if (!isSimpleDocument(current) || !sameBoardPosition(current, baseline)
        || !equal(documentDataWithoutContent(current.data), documentDataWithoutContent(baseline.data))) continue;
    const state = documentContentState(current.data.content, desired.data.content, baseline.data.content);
    changes.push({
      id, kind: 'document-body',
      title: typeof desired.data.title === 'string' && desired.data.title.trim() ? desired.data.title.trim() : 'Document',
      baselineContent: baseline.data.content,
      desiredContent: desired.data.content,
      currentContent: current.data.content,
      state
    });
  }
  return changes;
};

/** Find safe content-only changes for existing top-level Notes. */
export const findRecoverableNoteChanges = (archivedBoard: any, currentItems: any, flight: any = null, boardKey: any = null) => {
  if (!archivedBoard || !Array.isArray(archivedBoard.baseline)
      || !Array.isArray(archivedBoard.desired) || !Array.isArray(currentItems)) return [];
  const currentById = new Map<any, any>(currentItems.map(item => [item.id, item]));
  const changes: any[] = [
    ...findRecoverableExistingNoteChanges(archivedBoard, currentById),
    ...findRecoverableNewNoteChanges(archivedBoard, currentItems, flight, boardKey)
  ];
  changes.push(...findRecoverableTodoChanges(archivedBoard, currentById, flight, boardKey));
  changes.push(...findRecoverableDocumentChanges(archivedBoard, currentById, flight, boardKey));
  return changes;
};

const existingNoteState = (current: any, baseline: any, desired: any) => {
  if (!isSimpleNote(current)) return 'conflict';
  if (equal(current.data.content, desired.data.content)) return 'already-saved';
  if (equal(current.data.content, baseline.data.content)) return 'safe';
  return 'conflict';
};

const noteTitle = (data: any, fallback: string) => (
  typeof data.title === 'string' && data.title.trim() ? data.title.trim() : fallback
);

const findRecoverableExistingNoteChanges = (archivedBoard: any, currentById: any) => {
  const baselineById = new Map<any, any>(archivedBoard.baseline.map((item: any) => [item.id, item]));
  const desiredById = new Map<any, any>(archivedBoard.desired.map((item: any) => [item.id, item]));
  const changes: any[] = [];
  for (const [id, baseline] of baselineById) {
    const desired = desiredById.get(id);
    if (!isSimpleNote(baseline) || !isSimpleNote(desired) || !sameArchivedShell(baseline, desired)
        || equal(baseline.data.content, desired.data.content)) continue;
    const current = currentById.get(id);
    const state = existingNoteState(current, baseline, desired);
    changes.push({
      id,
      title: noteTitle(desired.data, 'Note'),
      baselineContent: baseline.data.content,
      desiredContent: desired.data.content,
      currentContent: isSimpleNote(current) ? current.data.content : null,
      currentRevision: current?.revision,
      state
    });
  }
  return changes;
};

const isRecoverableNewNote = (item: any, archivedBoard: any, flight: any, boardKey: any) => item.type === 'note'
  && Boolean(item.data) && !item.data.syncedNote
  && !validateNoteContent(item.data.content) && !validateImportedItems([item])
  && !hasNoteDependencies(item, archivedBoard, flight, boardKey);

const findRecoverableNewNoteChanges = (archivedBoard: any, currentItems: any, flight: any, boardKey: any) => {
  const changes: any[] = [];
  const baselineAllIds = new Set<any>(allItems(archivedBoard.baseline).map(item => item.id));
  const desiredAll = allItems(archivedBoard.desired);
  const currentByAnyId = new Map<any, any>(allItems(currentItems).map(item => [item.id, item]));
  for (const item of archivedBoard.desired) {
    if (baselineAllIds.has(item.id) || !isRecoverableNewNote(item, archivedBoard, flight, boardKey)) continue;
    const sameArchiveIdCount = desiredAll.filter(entry => entry.id === item.id).length;
    if (sameArchiveIdCount !== 1) continue;
    const current = currentByAnyId.get(item.id);
    let state = 'safe';
    if (current) state = current.type === 'note' && sameCompleteNote(current, item) ? 'already-saved' : 'conflict';
    changes.push({
      id: item.id,
      kind: 'new',
      title: noteTitle(item.data, 'New Note'),
      desiredContent: item.data.content,
      currentContent: current?.type === 'note' && !validateNoteContent(current.data?.content) ? current.data.content : null,
      desiredItem: structuredClone(item),
      currentItem: current ? structuredClone(current) : null,
      state
    });
  }
  return changes;
};

export const canApplyRecoveredNote = ({ currentItems, change }: any) => {
  if (!Array.isArray(currentItems) || !change || change.state !== 'safe') return false;
  const current = currentItems.find(item => item?.id === change.id);
  return isSimpleNote(current) && equal(current.data.content, change.currentContent)
    && !equal(current.data.content, change.desiredContent);
};

/** Merge only the archived Note body into the current item. */
export const applyRecoveredNoteContent = (currentItems: any, change: any, modifiedAt: any) => {
  if (!canApplyRecoveredNote({ currentItems, change })) return null;
  return currentItems.map((item: any) => item.id === change.id
    ? { ...item, data: { ...item.data, content: structuredClone(change.desiredContent), modifiedAt } }
    : item);
};

export const canApplyRecoveredDocument = ({ currentItems, change }: any) => {
  if (!Array.isArray(currentItems) || change?.kind !== 'document-body' || change.state !== 'safe') return false;
  const current = currentItems.find(item => item?.id === change.id);
  return isSimpleDocument(current) && equal(current.data.content, change.currentContent)
    && !equal(current.data.content, change.desiredContent) && !containsMention(change.desiredContent);
};

/** Merge only the archived body into the current top-level Document. */
export const applyRecoveredDocumentContent = (currentItems: any, change: any, modifiedAt: any) => {
  if (!canApplyRecoveredDocument({ currentItems, change })) return null;
  return currentItems.map((item: any) => item.id === change.id
    ? { ...item, data: { ...item.data, content: structuredClone(change.desiredContent), modifiedAt } }
    : item);
};

export const canApplyRecoveredTodoTask = ({ currentItems, change }: any) => {
  if (!Array.isArray(currentItems) || change?.kind !== 'todo-task' || change.state !== 'safe') return false;
  const current = currentItems.find(item => item?.id === change.id);
  const task = current?.type === 'todo' && current.data?.tasks?.find((entry: any) => entry?.id === change.taskId);
  return Boolean(task && equal(task.content, change.currentContent)
    && !equal(task.content, change.desiredContent) && !containsMention(change.desiredContent));
};

/** Merge only one archived To-do task body into the current item. */
export const applyRecoveredTodoTaskContent = (currentItems: any, change: any) => {
  if (!canApplyRecoveredTodoTask({ currentItems, change })) return null;
  return currentItems.map((item: any) => item.id !== change.id ? item : {
    ...item,
    data: {
      ...item.data,
      tasks: item.data.tasks.map((task: any) => task.id === change.taskId
        ? { ...task, content: structuredClone(change.desiredContent) }
        : task)
    }
  });
};

const containsId = (items: any, id: any) => allItems(items).some(item => item.id === id);

export const canApplyRecoveredNewNote = ({ currentItems, change }: any) => Array.isArray(currentItems)
  && change?.kind === 'new' && change.state === 'safe' && !containsId(currentItems, change.id)
  && change.desiredItem?.id === change.id && change.desiredItem.type === 'note'
  && !validateImportedItems([change.desiredItem]);

/** Append one validated, dependency-free archived Note to the live board. */
export const applyRecoveredNewNote = (currentItems: any, change: any) => {
  if (!canApplyRecoveredNewNote({ currentItems, change })) return null;
  return [...currentItems, structuredClone(change.desiredItem)];
};
