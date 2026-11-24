import { itemSection } from '../../../shared/domain/itemSections';
import { normalizeItemContent } from '../../../shared/domain/itemContent';
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { normalizeDocumentData } from '../../../shared/domain/documentContent';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { validateTodoTasks } from '../../../shared/domain/todoContent';

const equal = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);
export const restoreBlockReason = (context: any) => {
  if (!context?.actorId || !context.boardLoaded || context.loadedBoardKey !== context.boardKey) return 'Open the archived board in this account before restoring content.';
  const role = context.namespace === 'shared' ? context.board?.payload?.accessRole : context.accessRole;
  if (!context.canEdit || context.isReadOnly || !['owner', 'editor'].includes(role)
      || context.boardTrashed || context.board?.payload?.trashed || context.board?.payload?.readOnly) {
    return 'This board is not currently editable. The archive was kept unchanged.';
  }
  if (context.editingItemId || context.activeEditor) return 'Finish editing the current item before restoring archived text.';
  if (context.coordinator?.protocolBlocked || context.coordinator?.recoveryInvalid || context.coordinator?.recoveryUnavailable) {
    return 'Resolve the current recovery or app-version warning before restoring archived text.';
  }
  if (context.coordinator?.status !== 'saved' || context.coordinator?.hasPending || context.board?.hasLocalChanges) {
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

const sameArchivedShell = (baseline: any, desired: any) => baseline.id === desired.id
  && baseline.type === desired.type
  && baseline.x === desired.x && baseline.y === desired.y
  && itemSection(baseline) === itemSection(desired)
  && (baseline.data?.height === desired.data?.height
    || (baseline.data?.autoHeight === true && desired.data?.autoHeight === true
      && baseline.data?.width === desired.data?.width
      && baseline.data?.widthGU === desired.data?.widthGU))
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

const hasNoteDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  const labels = item.data.labels;
  const comments = item.data.attachedComments;
  if ((Array.isArray(labels) && labels.length > 0) || (labels !== undefined && !Array.isArray(labels))
      || (Array.isArray(comments) && comments.length > 0) || (comments !== undefined && !Array.isArray(comments))
      || item.data.syncedNote || item.data.syncDuplicatePrompt
      || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id)) return true;
  for (const key of ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources']) {
    if (hasTargetEntry(archivedBoard[key], item.id)) return true;
  }
  if (!flight) return false;
  const sourceLists = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources'];
  if (sourceLists.some(key => flight[key]?.some((entry: any) => entry?.itemId === item.id
      && (!entry.boardKey || entry.boardKey === boardKey)))) return true;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return false;
  let matchingCreates = 0;
  for (const operation of operations) {
    const referencesNote = operation?.itemId === item.id || operation?.cardId === item.id
      || operation?.targetId === item.id
      || (Array.isArray(operation?.targets) && operation.targets.some((target: any) => target?.itemId === item.id));
    if (!referencesNote) continue;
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

const hasTodoDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (item.data.syncedNote || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id)) return true;
  for (const key of ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources']) {
    if (hasTargetEntry(archivedBoard[key], item.id)) return true;
  }
  if (!flight) return false;
  const sourceLists = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources'];
  if (sourceLists.some(key => flight[key]?.some((entry: any) => entry?.itemId === item.id
      && (!entry.boardKey || entry.boardKey === boardKey)))) return true;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return Boolean(flight.body);
  let matchingPatches = 0;
  for (const operation of operations) {
    const assignmentTargets = Array.isArray(operation?.targets)
      ? operation.targets.some((target: any) => target?.targetItemId === item.id)
      : false;
    const cloneTargets = Array.isArray(operation?.sources)
      ? operation.sources.some((source: any) => source?.targetItemId === item.id)
      : false;
    const referencesTodo = operation?.itemId === item.id || operation?.id === item.id
      || operation?.cardId === item.id || operation?.targetId === item.id
      || assignmentTargets || cloneTargets
      || (Array.isArray(operation?.targets) && operation.targets.some((target: any) => target?.itemId === item.id));
    if (!referencesTodo) continue;
    if (['boards.clone', 'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments', 'tasks.pasteCutAssignments'].includes(operation.type)) return true;
    if (operation.type !== 'item.patch' || operation.boardId !== archivedBoard.stableId
        || operation.itemId !== item.id || !operation.changes || Object.keys(operation.changes).some(key => key !== 'data')
        || !operation.changes.data || typeof operation.changes.data !== 'object') return true;
    matchingPatches += 1;
  }
  return matchingPatches > 1;
};

const hasDocumentDependencies = (item: any, archivedBoard: any, flight: any, boardKey: any) => {
  if (item.data.syncedNote || item.data.syncDuplicatePrompt
      || hasTargetEntry(archivedBoard.syncedNoteCopies, item.id)) return true;
  for (const key of ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources']) {
    if (hasTargetEntry(archivedBoard[key], item.id)) return true;
  }
  if (!flight) return false;
  const sourceLists = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources'];
  if (sourceLists.some(key => flight[key]?.some((entry: any) => entry?.itemId === item.id
      && (!entry.boardKey || entry.boardKey === boardKey)))) return true;
  const operations = flight.body?.operations;
  if (!Array.isArray(operations)) return Boolean(flight.body);
  let matchingPatches = 0;
  for (const operation of operations) {
    const targetReferences = [operation?.targets, operation?.sources].some(entries => Array.isArray(entries)
      && entries.some(entry => entry?.itemId === item.id || entry?.targetItemId === item.id));
    const referencesDocument = operation?.itemId === item.id || operation?.id === item.id
      || operation?.cardId === item.id || operation?.targetId === item.id || targetReferences;
    if (!referencesDocument) continue;
    if (operation.type !== 'item.patch' || operation.boardId !== archivedBoard.stableId
        || operation.itemId !== item.id || !operation.changes
        || Object.keys(operation.changes).some(key => key !== 'data')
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
        || baseline.x !== desired.x || baseline.y !== desired.y
        || itemSection(baseline) !== itemSection(desired)
        || !equal(todoDataWithoutTasks(baseline.data), todoDataWithoutTasks(desired.data))
        || !equal(baseline.data.tasks.map(taskWithoutContent), desired.data.tasks.map(taskWithoutContent))
        || hasTodoDependencies(desired, archivedBoard, flight, boardKey)) continue;
    const current = currentById.get(id);
    if (!isSimpleTodo(current) || current.x !== baseline.x || current.y !== baseline.y
        || itemSection(current) !== itemSection(baseline)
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

const findRecoverableDocumentChanges = (archivedBoard: any, currentById: any, flight: any, boardKey: any) => {
  const baselineById = new Map<any, any>(archivedBoard.baseline.map((item: any) => [item.id, item]));
  const desiredById = new Map<any, any>(archivedBoard.desired.map((item: any) => [item.id, item]));
  const changes: any[] = [];
  for (const [id, baseline] of baselineById) {
    const desired = desiredById.get(id);
    if (!isSimpleDocument(baseline) || !isSimpleDocument(desired)
        || baseline.x !== desired.x || baseline.y !== desired.y
        || itemSection(baseline) !== itemSection(desired)
        || !equal(documentDataWithoutContent(baseline.data), documentDataWithoutContent(desired.data))
        || equal(baseline.data.content, desired.data.content)
        || containsMention(desired.data.content)
        || hasDocumentDependencies(desired, archivedBoard, flight, boardKey)) continue;
    const current = currentById.get(id);
    if (!isSimpleDocument(current) || current.x !== baseline.x || current.y !== baseline.y
        || itemSection(current) !== itemSection(baseline)
        || !equal(documentDataWithoutContent(current.data), documentDataWithoutContent(baseline.data))) continue;
    const state = equal(current.data.content, desired.data.content) ? 'already-saved'
      : equal(current.data.content, baseline.data.content) ? 'safe' : 'conflict';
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
  const baselineById = new Map<any, any>(archivedBoard.baseline.map((item: any) => [item.id, item]));
  const desiredById = new Map<any, any>(archivedBoard.desired.map((item: any) => [item.id, item]));
  const currentById = new Map<any, any>(currentItems.map(item => [item.id, item]));
  const changes: any[] = [];
  for (const [id, baseline] of baselineById) {
    const desired = desiredById.get(id);
    if (!isSimpleNote(baseline) || !isSimpleNote(desired) || !sameArchivedShell(baseline, desired)
        || equal(baseline.data.content, desired.data.content)) continue;
    const current = currentById.get(id);
    let state = 'conflict';
    if (isSimpleNote(current)) {
      if (equal(current.data.content, desired.data.content)) state = 'already-saved';
      else if (equal(current.data.content, baseline.data.content)) state = 'safe';
    }
    changes.push({
      id,
      title: typeof desired.data.title === 'string' && desired.data.title.trim() ? desired.data.title.trim() : 'Note',
      baselineContent: baseline.data.content,
      desiredContent: desired.data.content,
      currentContent: isSimpleNote(current) ? current.data.content : null,
      currentRevision: current?.revision,
      state
    });
  }
  const baselineAllIds = new Set<any>(allItems(archivedBoard.baseline).map(item => item.id));
  const desiredAll = allItems(archivedBoard.desired);
  const currentByAnyId = new Map<any, any>(allItems(currentItems).map(item => [item.id, item]));
  for (const item of archivedBoard.desired) {
    if (baselineAllIds.has(item.id) || item.type !== 'note' || !item.data || item.data.syncedNote
        || validateNoteContent(item.data.content) || validateImportedItems([item])
        || hasNoteDependencies(item, archivedBoard, flight, boardKey)) continue;
    const sameArchiveIdCount = desiredAll.filter(entry => entry.id === item.id).length;
    if (sameArchiveIdCount !== 1) continue;
    const current = currentByAnyId.get(item.id);
    let state = 'safe';
    if (current) state = current.type === 'note' && sameCompleteNote(current, item) ? 'already-saved' : 'conflict';
    changes.push({
      id: item.id,
      kind: 'new',
      title: typeof item.data.title === 'string' && item.data.title.trim() ? item.data.title.trim() : 'New Note',
      desiredContent: item.data.content,
      currentContent: current?.type === 'note' && !validateNoteContent(current.data?.content) ? current.data.content : null,
      desiredItem: structuredClone(item),
      currentItem: current ? structuredClone(current) : null,
      state
    });
  }
  changes.push(...findRecoverableTodoChanges(archivedBoard, currentById, flight, boardKey));
  changes.push(...findRecoverableDocumentChanges(archivedBoard, currentById, flight, boardKey));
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
