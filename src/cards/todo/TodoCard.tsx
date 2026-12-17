import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import GitAttachmentBadges from '../../frontend/features/items/GitAttachmentBadges';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardProps, ItemData } from '../../frontend/tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import { Bell, Menu, Trash2 } from 'lucide-react';
import { createId } from '../../shared/id';
import { createCommentContent } from '../../shared/domain/commentContent';
import { createTodoTask, type TaskDue, type TodoTask, getTodoTaskContent, getTodoTaskShowAssignments, getTodoTaskShowDueDate, getTodoTaskText, normalizeTodoDepths, normalizeTodoTasks } from '../../shared/domain/todoContent';
import { getDefaultItemDimensions, getItemDimensions } from '../../shared/domain/itemGeometry';
import LinkLabelChips from '../../frontend/features/labels/LinkLabelChips';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { getCardTextSearchQuery } from '../../frontend/features/search/canvasSearchQuery';
import SearchHighlightText from '../../frontend/features/search/SearchHighlightText';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import AttachedComments from '../comment/AttachedComments';
import ItemReactionControl from '../../frontend/features/items/ItemReactionControl';
import { OwnerPreviewItemReactionControl } from '../../frontend/features/public-sharing/OwnerPreviewControls';
import TaskAssignmentControl from './TaskAssignmentControl';
import { LinkButton } from '../../frontend/tools/shared';
import { formatTaskDue, getTaskDueStatus, isValidTaskDue } from '../../shared/domain/taskDueDate';
import { NOTE_TEXT_COLORS } from '../../shared/domain/noteContent';
import { useTaskDueClock } from './useTaskDueClock';
import TaskListTitleEditor from './TaskListTitleEditor';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import { areItemColorsEqual, getItemAccentColor } from '../../shared/domain/itemColor';
import { ICON_SIZE } from '../../frontend/lib/uiScale';

import TaskDueDatePopover from './TaskDueDatePopover';
import { dismissTaskPopups } from './useTaskPopupDismiss';

const findTaskRow = (root: HTMLElement | null, taskId: string) =>
  root?.querySelector<HTMLElement>(`[data-todo-task-id="${CSS.escape(taskId)}"]:not([data-todo-task-ghost])`);

function TaskCheckmark() {
  return <svg width="11" height="9" viewBox="0 0 11 9" fill="none" aria-hidden="true"><path d="M1.5 4.5 4.2 7 9.5 1.5" stroke="var(--mila-card-bg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function TaskCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" aria-label={checked ? 'Mark task incomplete' : 'Mark task complete'} aria-pressed={checked}
      className="todo-checkbox flex size-[16px] shrink-0 items-center justify-center border transition-colors"
      data-checked={checked || undefined}
      onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onChange(!checked); }}>
      {checked && <TaskCheckmark />}
    </button>
  );
}

const contentFor = (task: TodoTask) => getTodoTaskContent(task) || { type: 'doc', content: [{ type: 'paragraph' }] };
const TodoTaskReadText = memo(function TodoTaskReadText({ content, searchQuery }: {
  content: TodoTask['content'];
  searchQuery: string | null;
}) {
  return <NoteContentView data={{ content }} searchQuery={searchQuery} className="todo-task-content" />;
});

const textFor = (task: TodoTask) => getTodoTaskText(task);
const taskCutSnapshot = (task: TodoTask) => ({
  content: contentFor(task),
  completed: task.completed === true,
  ...(Object.hasOwn(task, 'due') ? { due: task.due } : {}),
  ...(Object.hasOwn(task, 'assigneeIds') ? { assigneeIds: task.assigneeIds } : {}),
  ...(Object.hasOwn(task, 'showAssignments') ? { showAssignments: task.showAssignments } : {}),
  ...(Object.hasOwn(task, 'showDueDate') ? { showDueDate: task.showDueDate } : {})
});

/** Asks a row's due date picker or assignment picker to open. */
interface PickerRequest {
  taskId: string;
  token: string;
  showEmptyChip: boolean;
}

interface DuePickerState {
  taskId: string;
  anchor: HTMLElement;
  opener?: HTMLElement | null;
  source: string;
}

/** An error message for one task row. */
interface TaskMessage {
  taskId: string;
  message: string;
}

/** The to-do fields read from a card's saved data. */
interface TodoData {
  tasks?: unknown;
  title?: string;
  showTitle?: boolean;
  titlePromptDismissed?: boolean;
  deleteTasksDismissed?: boolean;
  color?: string | null;
}

type TaskListTransform = (tasks: TodoTask[]) => TodoTask[];

const hasTaskDueReminder = (due: TaskDue) => isValidTaskDue(due)
  && due.reminder?.type !== undefined && due.reminder.type !== 'none';

const getTaskScopeKey = (ctx: CardProps['ctx'], itemId: string) =>
  `${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${itemId}`;

const isTaskAssigningAvailable = (ctx: CardProps['ctx']) =>
  !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true
  && typeof ctx.commentActions?.sendTaskAssignment === 'function';

function taskMutationAddress(itemId: string, columnId: string | null | undefined) {
  return { itemId: columnId || itemId, ...(columnId ? { cardId: itemId } : {}) };
}

function getTaskLayout(ctx: CardProps['ctx'], itemId: string, tasks: TodoTask[]) {
  const drag = ctx.draggedTodoTask;
  const slot = drag?.todoId === itemId && drag.containerId === (ctx.columnId || itemId)
    && !tasks.some(task => task.id === drag.task.id) ? drag : null;
  const visibleTasks = slot ? tasks.filter(task => task.id !== slot.placeholderId) : tasks;
  const layoutTasks = slot
    ? [...visibleTasks.slice(0, slot.index), slot.task, ...visibleTasks.slice(slot.index)]
    : visibleTasks;
  return { slot, layoutTasks };
}

function hasTaskSibling(tasks: TodoTask[], index: number, depth: number, direction: -1 | 1) {
  for (let siblingIndex = index + direction; siblingIndex >= 0 && siblingIndex < tasks.length; siblingIndex += direction) {
    const siblingDepth = tasks[siblingIndex].depth || 0;
    if (siblingDepth < depth) break;
    if (siblingDepth === depth) return true;
  }
  return false;
}

function getCompletedTaskSuggestion(state: { itemId: string; tasks: TodoTask[] | null; suggested: boolean },
  itemId: string, tasks: TodoTask[], completedTaskCount: number, deleteCompletedDismissed: boolean) {
  if (state.itemId !== itemId || state.tasks !== tasks
      || (completedTaskCount >= 2 && !deleteCompletedDismissed && !state.suggested)
      || (completedTaskCount === 0 && state.suggested)) {
    const wasSuggestedForItem = state.itemId === itemId && state.suggested;
    return { itemId: itemId, tasks, suggested: completedTaskCount > 0
      && (completedTaskCount >= 2 ? !deleteCompletedDismissed : wasSuggestedForItem) };
  }
  return null;
}

function getTodoCardClass(dragging: unknown, overDropTarget: unknown, selected: unknown) {
  const shadow = selected ? 'mila-card-selected' : dragging && overDropTarget ? 'shadow-xl' : '';
  return `relative transition-[border-color,box-shadow] ${shadow}`;
}

export function TodoCard({ item, ctx }: CardProps) {
  const todoData: TodoData = item.data;
  const { searchContext } = useLinkLabelContext();
  const searchQuery = getCardTextSearchQuery(ctx, searchContext);
  const {
    isSelected, isEditing, isBeingDragged, isOverValidDropTarget,
    onLinkStart, onCardDragStart, readOnly
  } = ctx;
  const setEditing = getSetEditing(ctx);
  const updateItemData = getUpdateItemData(ctx);
  const dimensions = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const [targetTaskId, setTargetTaskId] = useState<string | null>(null);
  const [assignmentPickerRequest, setAssignmentPickerRequest] = useState<PickerRequest | null>(null);
  const [assignmentPopupTaskId, setAssignmentPopupTaskId] = useState<string | null>(null);
  const [pendingEmptyChip, setPendingEmptyChip] = useState<string | null>(null);
  const [taskCutError, setTaskCutError] = useState<TaskMessage | null>(null);
  const [taskCutPending, setTaskCutPending] = useState(false);
  const [duePicker, setDuePicker] = useState<DuePickerState | null>(null);
  const [deleteCompletedSuggestionState, setDeleteCompletedSuggestionState] = useState(() => ({ itemId: item.id, tasks: null as TodoTask[] | null, suggested: false }));
  const [taskDeleteError, setTaskDeleteError] = useState('');
  const [titleSuggestionState, setTitleSuggestionState] = useState(() => ({ itemId: item.id, visible: false }));
  const [emptyTaskId] = useState(() => createId());
  const titleInputRef = useRef<HTMLTextAreaElement | null>(null);
  const todoRootRef = useRef<HTMLDivElement | null>(null);
  const assignmentSelectionRef = useRef<{ itemId: string; taskId: string | null }>({ itemId: item.id, taskId: null });
  const taskCutSelectionRef = useRef<{ itemId: string; taskId: string | null }>({ itemId: item.id, taskId: null });
  const titleVisibilityRef = useRef(todoData.showTitle === true);
  const titleFocusRequestRef = useRef(false);
  const titleSuggestionPreviousRef = useRef<{ itemId: string; count: number | null }>({ itemId: item.id, count: null });
  const titleSuggestionPendingRef = useRef(false);
  const titleSuggestionVisibleRef = useRef(false);
  const titleSuggestionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemPresentationActions = useOptionalItemPresentationActions();
  const itemPresentationCallbacksRef = useRef<{
    toggleTitle: () => void;
    openAssignments: () => void;
    toggleTaskDueDate: (showDueDate: unknown) => boolean;
    setAccent: (color: unknown) => void;
    commentOnTask: (editing?: boolean) => void;
  } | null>(null);
  const taskCommentInFlightRef = useRef(false);
  const tasks = useMemo(() => {
    const normalized = normalizeTodoTasks(todoData.tasks);
    if (normalized?.length) return normalized;
    return [createTodoTask({ id: emptyTaskId })];
  }, [emptyTaskId, todoData.tasks]);
  const { slot, layoutTasks } = getTaskLayout(ctx, item.id, tasks);
  if (targetTaskId && !isSelected && !isEditing) setTargetTaskId(null);
  const activeTaskId = tasks.length === 1 && isSelected && !isEditing ? tasks[0].id : targetTaskId;
  const selectedTaskId = isSelected && !isEditing && tasks.some(task => task.id === activeTaskId) ? activeTaskId : null;
  useLayoutEffect(() => {
    assignmentSelectionRef.current = { itemId: item.id, taskId: selectedTaskId };
  }, [item.id, selectedTaskId]);
  useLayoutEffect(() => {
    taskCutSelectionRef.current = { itemId: item.id, taskId: isEditing ? activeTaskId : null };
  }, [activeTaskId, isEditing, item.id]);
  const deleteCompletedEnabled = ctx.deleteCompletedTasks !== false;
  const deleteCompletedDismissed = todoData.deleteTasksDismissed === true;
  const completedTaskCount = tasks.reduce((count, task) => count + Number(task.completed === true), 0);
  const topLevelTaskCount = tasks.reduce((count, task) => count + Number(task.depth === 0), 0);
  const hasTaskTitle = todoData.showTitle === true || Boolean(String(todoData.title || '').trim());
  const nextSuggestion = getCompletedTaskSuggestion(deleteCompletedSuggestionState, item.id, tasks, completedTaskCount, deleteCompletedDismissed);
  if (nextSuggestion) setDeleteCompletedSuggestionState(nextSuggestion);
  useEffect(() => {
    if (titleSuggestionTimerRef.current) clearTimeout(titleSuggestionTimerRef.current);
    titleSuggestionTimerRef.current = null;

    const previous = titleSuggestionPreviousRef.current;
    if (previous.itemId !== item.id) {
      titleSuggestionPreviousRef.current = { itemId: item.id, count: topLevelTaskCount };
      titleSuggestionPendingRef.current = false;
      titleSuggestionVisibleRef.current = false;
      if (titleSuggestionState.itemId !== item.id || titleSuggestionState.visible) {
        titleSuggestionTimerRef.current = setTimeout(() => {
          titleSuggestionTimerRef.current = null;
          setTitleSuggestionState({ itemId: item.id, visible: false });
        }, 0);
      }
      return undefined;
    }
    if (previous.count === null) {
      titleSuggestionPreviousRef.current = { itemId: item.id, count: topLevelTaskCount };
      return undefined;
    }

    const countIncreased = topLevelTaskCount > previous.count;
    titleSuggestionPreviousRef.current = { itemId: item.id, count: topLevelTaskCount };
    const titleSuggestionDisabled = () => hasTaskTitle || todoData.titlePromptDismissed === true || ctx.titleTodoLists === false || readOnly;
    if (titleSuggestionDisabled()) {
      titleSuggestionPendingRef.current = false;
      const hadVisibleSuggestion = titleSuggestionVisibleRef.current;
      titleSuggestionVisibleRef.current = false;
      if (hadVisibleSuggestion || (titleSuggestionState.itemId === item.id && titleSuggestionState.visible)) {
        titleSuggestionTimerRef.current = setTimeout(() => {
          titleSuggestionTimerRef.current = null;
          setTitleSuggestionState({ itemId: item.id, visible: false });
        }, 0);
      }
      return undefined;
    }
    if (topLevelTaskCount <= 1) {
      titleSuggestionPendingRef.current = false;
      return undefined;
    }
    if (countIncreased) titleSuggestionPendingRef.current = true;
    if (titleSuggestionPendingRef.current && !titleSuggestionVisibleRef.current) {
      titleSuggestionTimerRef.current = setTimeout(() => {
        titleSuggestionTimerRef.current = null;
        titleSuggestionPendingRef.current = false;
        titleSuggestionVisibleRef.current = true;
        setTitleSuggestionState({ itemId: item.id, visible: true });
      }, 1000);
    }
    return () => {
      if (titleSuggestionTimerRef.current) clearTimeout(titleSuggestionTimerRef.current);
      titleSuggestionTimerRef.current = null;
    };
  }, [ctx.titleTodoLists, hasTaskTitle, todoData.titlePromptDismissed, item.id, readOnly, tasks, titleSuggestionState.itemId, titleSuggestionState.visible, topLevelTaskCount]);
  useEffect(() => () => {
    if (titleSuggestionTimerRef.current) clearTimeout(titleSuggestionTimerRef.current);
  }, []);
  const dueClock = useTaskDueClock(tasks.some(task => Boolean(task.due)));
  const activeTask = tasks.find(task => task.id === activeTaskId) || tasks[0];
  const pickerTask = duePicker && !readOnly && !taskCutPending
    && (duePicker.source !== 'toolbar' || (isSelected && !isEditing && activeTaskId === duePicker.taskId))
    ? tasks.find(task => task.id === duePicker.taskId) : undefined;
  if (duePicker && !pickerTask) setDuePicker(null);
  const save = useCallback((transform: TaskListTransform) => {
    if (readOnly || taskCutPending) return;
    updateItemData(item.id, (currentData: ItemData) => {
      const currentTasks = currentData?.tasks === todoData.tasks ? tasks : normalizeTodoTasks(currentData?.tasks);
      const baseTasks = currentTasks?.length ? currentTasks : [createTodoTask({ id: emptyTaskId })];
      const transformed = transform(baseTasks);
      if (transformed === baseTasks) return currentData;
      const nextTasks = normalizeTodoDepths(transformed);
      const taskIds = new Set<string>(nextTasks.map(task => task.id));
      const attachedComments = Array.isArray(currentData.attachedComments)
        ? currentData.attachedComments.filter((thread: ItemData) => !thread?.taskId || taskIds.has(thread.taskId)) : undefined;
      return { ...currentData, tasks: nextTasks, ...(attachedComments ? { attachedComments } : {}) };
    });
  }, [emptyTaskId, item.id, readOnly, taskCutPending, tasks, todoData.tasks, updateItemData]);
  const updateTask = useCallback((taskId: string, transform: (task: TodoTask, tasks: TodoTask[], index: number) => TodoTask) => {
    save((current: TodoTask[]) => {
      const index = current.findIndex((task: TodoTask) => task.id === taskId);
      if (index < 0) return current;
      const updatedTask = transform(current[index], current, index);
      if (updatedTask === current[index]) return current;
      return current.map((task: TodoTask, taskIndex: number) => taskIndex === index ? updatedTask : task);
    });
  }, [save]);
  const openDueDatePicker = useCallback((taskId: string, opener?: HTMLElement | null, source = 'inline') => {
    if (readOnly || taskCutPending) return;
    const row = findTaskRow(todoRootRef.current, taskId);
    const anchor = opener?.matches('[data-task-due-trigger]') ? opener : row;
    if (!anchor) return;
    if (source !== 'inline') {
      const currentTask = tasks.find(task => task.id === taskId);
      if (!currentTask) return;
      if (!currentTask.due) {
        const showDueDate = !getTodoTaskShowDueDate(currentTask);
        updateTask(taskId, task => task.due ? task : { ...task, showDueDate });
        if (!showDueDate) {
          dismissTaskPopups();
          setDuePicker(null);
          return;
        }
      }
    }
    setDuePicker({
      taskId, anchor, source,
      opener: opener ?? row?.querySelector<HTMLElement>('[data-task-due-trigger], [role="button"]')
    });
  }, [readOnly, taskCutPending, tasks, updateTask]);
  const toggleSelectedTaskDueDate = useCallback((showDueDate: unknown) => {
    const taskId = selectedTaskId;
    const actions = ctx.commentActions;
    if (readOnly || !taskId || typeof showDueDate !== 'boolean' || actions?.canWriteItems !== true
        || !actions.isCurrent?.() || !tasks.some(task => task.id === taskId)) return false;
    const current = assignmentSelectionRef.current;
    if (current.itemId !== item.id || current.taskId !== taskId) return false;
    openDueDatePicker(taskId, null, 'toolbar');
    return true;
  }, [ctx.commentActions, item.id, openDueDatePicker, readOnly, selectedTaskId, tasks]);
  const openTaskDueDatePicker = useCallback((taskId: string, opener: HTMLElement) => {
    if (readOnly || taskCutPending) return;
    setTargetTaskId(taskId);
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setDuePicker({ taskId, anchor: opener, opener, source: 'inline' });
  }, [ctx.itemPresentationKey, itemPresentationActions, readOnly, taskCutPending]);

  const setEmptyAssignmentChip = useCallback(async (taskId: string, showAssignments: boolean) => {
    if (showAssignments) setPendingEmptyChip(taskId);
    try {
      const accepted = await ctx.commentActions?.sendTaskAssignment?.({
        ...taskMutationAddress(item.id, ctx.columnId), taskId,
        assigneeIds: [], expectedAssigneeIds: [], showAssignments
      });
      if (accepted === false) throw new Error('The task assignment could not be updated.');
    } catch (error) {
      if (ctx.commentActions?.isCurrent?.()) setTaskCutError({
        taskId, message: error instanceof Error ? error.message : 'The task assignment could not be updated.'
      });
    } finally {
      if (showAssignments) setPendingEmptyChip(current => current === taskId ? null : current);
    }
  }, [ctx.columnId, ctx.commentActions, item.id]);

  const openAssignments = useCallback((taskId: string | null = selectedTaskId) => {
    if (!taskId || readOnly || taskCutPending || !isTaskAssigningAvailable(ctx)
        || !ctx.commentActions?.isCurrent?.() || ctx.commentActions.hasPending) return false;
    const task = tasks.find(entry => entry.id === taskId);
    if (!task) return false;
    setTargetTaskId(taskId);
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setTaskCutError(null);
    const empty = !task.assigneeIds?.length;
    if (empty && getTodoTaskShowAssignments(task)) {
      dismissTaskPopups();
      setAssignmentPickerRequest(null);
      void setEmptyAssignmentChip(taskId, false);
    } else {
      setAssignmentPickerRequest({ taskId, token: createId(), showEmptyChip: empty });
    }
    return true;
  }, [ctx, itemPresentationActions, readOnly, selectedTaskId, setEmptyAssignmentChip, taskCutPending, tasks]);
  const cutTaskRow = useCallback(async ({ taskId, expectedTask, mutationId, isCurrentEditor }: { taskId: string; expectedTask: object; mutationId?: string; isCurrentEditor?: () => boolean }) => {
    const actions = ctx.commentActions;
    const isCurrentTask = () => actions?.isCurrent?.() === true
      && todoRootRef.current?.isConnected === true && isCurrentEditor?.() === true
      && taskCutSelectionRef.current.itemId === item.id
      && taskCutSelectionRef.current.taskId === taskId;
    if (readOnly) return false;
    if (typeof actions?.sendTaskCut !== 'function' || !isCurrentTask()) {
      setTaskCutError({ taskId, message: 'The task cut could not start. The row is unchanged.' });
      return false;
    }
    setTaskCutError(null);
    setTaskCutPending(true);
    try {
      const accepted = await actions.sendTaskCut({
        ...taskMutationAddress(item.id, ctx.columnId),
        taskId,
        expectedTask,
        ...(mutationId ? { mutationId } : {}),
        isCurrent: isCurrentTask
      });
      if (!accepted && todoRootRef.current?.isConnected) setTaskCutError({ taskId, message: 'The task cut was not confirmed. The row is unchanged.' });
      return accepted;
    } catch (error) {
      // A thrown value is usually an Error. The message shows only when it exists.
      if (todoRootRef.current?.isConnected) setTaskCutError({ taskId, message: (error as Error | undefined)?.message || 'The task cut could not be saved. The row is unchanged.' });
      return false;
    } finally {
      setTaskCutPending(false);
    }
  }, [ctx.columnId, ctx.commentActions, item.id, readOnly]);
  useEffect(() => {
    if (!assignmentPickerRequest) return;
    const { taskId, token, showEmptyChip } = assignmentPickerRequest;
    if (activeTaskId !== taskId || !tasks.some(task => task.id === taskId)) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const trigger = findTaskRow(todoRootRef.current, taskId)?.querySelector<HTMLButtonElement>('[data-task-assignment-trigger]');
      if (trigger && !trigger.disabled) {
        trigger.click();
        if (showEmptyChip) void setEmptyAssignmentChip(taskId, true);
      }
      setAssignmentPickerRequest((request: PickerRequest | null) => request?.token === token ? null : request);
    });
    return () => { active = false; };
  }, [activeTaskId, assignmentPickerRequest, setEmptyAssignmentChip, tasks]);
  const setTaskTitleVisible = useCallback(({ acknowledge = false }: { acknowledge?: boolean } = {}) => {
    if (readOnly) return;
    const wasVisible = titleVisibilityRef.current;
    titleVisibilityRef.current = true;
    titleFocusRequestRef.current = true;
    updateItemData(item.id, (currentData: ItemData) => ({ ...currentData, showTitle: true, ...(acknowledge ? { titlePromptDismissed: true } : {}) }));
    if (wasVisible) titleInputRef.current?.focus();
  }, [item.id, readOnly, updateItemData]);

  const setTaskAccent = useCallback((color: unknown) => {
    if (readOnly) return;
    updateItemData(item.id, (currentData: ItemData) => {
      if (areItemColorsEqual(currentData.color, color)) return currentData;
      return { ...currentData, color };
    });
  }, [item.id, readOnly, updateItemData]);

  const toggleTaskTitle = useCallback(() => {
    if (readOnly) return;
    const nextVisible = !titleVisibilityRef.current;
    titleVisibilityRef.current = nextVisible;
    titleFocusRequestRef.current = nextVisible;
    updateItemData(item.id, (currentData: ItemData) => ({ ...currentData, showTitle: !currentData.showTitle }));
    if (!nextVisible) itemPresentationActions?.setActiveItemPresentation(null);
    setEditing(false);
  }, [item.id, readOnly, setEditing, itemPresentationActions, updateItemData]);

  const itemPresentationEntry = useMemo(() => ({
    type: 'todo',
    itemId: item.id,
    containerId: ctx.columnId || null,
    selectedTaskId,
    selectedTaskAssigneeIds: tasks.find(task => task.id === activeTaskId)?.assigneeIds || [],
    selectedTaskShowDueDate: getTodoTaskShowDueDate(tasks.find(task => task.id === activeTaskId)),
    commentOnTask: () => itemPresentationCallbacksRef.current?.commentOnTask?.(),
    commentOnEditingTask: () => itemPresentationCallbacksRef.current?.commentOnTask?.(true),
    toggleTaskDueDate: (showDueDate: unknown) => itemPresentationCallbacksRef.current?.toggleTaskDueDate?.(showDueDate),
    openAssignments: () => itemPresentationCallbacksRef.current?.openAssignments?.(),
    toggleTitle: () => itemPresentationCallbacksRef.current?.toggleTitle?.(),
    setAccent: (color: unknown) => itemPresentationCallbacksRef.current?.setAccent?.(color)
  }), [activeTaskId, ctx.columnId, item.id, selectedTaskId, tasks]);

  const commentOnTask = useCallback((editing = false) => {
    const actions = ctx.commentActions;
    const isTaskSelected = () => !readOnly && isSelected && Boolean(isEditing) === editing;
    if (!isTaskSelected() || !activeTaskId || actions?.canWrite !== true
        || taskCommentInFlightRef.current || !actions.isCurrent?.() || !tasks.some(task => task.id === activeTaskId)) return;
    taskCommentInFlightRef.current = true;
    requestAnimationFrame(() => { taskCommentInFlightRef.current = false; });
    const existing = (Array.isArray(item.data.attachedComments) ? item.data.attachedComments : [])

      .find((thread: ItemData) => thread?.type === 'comment' && thread.taskId === activeTaskId);
    const thread = existing || { id: createId(), type: 'comment', taskId: activeTaskId,
      data: { ...createCommentContent(), ...getDefaultItemDimensions('comment'), creatorId: actions.actorId } };
    if (!existing) updateItemData(item.id, (current: ItemData) => {
      if (!actions.isCurrent?.() || !current.tasks?.some((task: TodoTask) => task.id === activeTaskId)) return current;
      const comments = Array.isArray(current.attachedComments) ? current.attachedComments : [];
      if (comments.some((entry: ItemData) => entry?.type === 'comment' && entry.taskId === activeTaskId)) return current;
      return { ...current, attachedComments: [...comments, thread] };
    });
    actions.requestAttachedThread?.({ rootItemId: ctx.columnId || item.id,
      ...(ctx.columnId ? { cardId: item.id } : {}), hostItemId: item.id, taskId: activeTaskId, threadId: thread.id });
  }, [activeTaskId, ctx.columnId, ctx.commentActions, isEditing, isSelected, item.data.attachedComments, item.id, readOnly, tasks, updateItemData]);

  useLayoutEffect(() => {
    itemPresentationCallbacksRef.current = {
      toggleTitle: toggleTaskTitle,
      openAssignments,
      toggleTaskDueDate: toggleSelectedTaskDueDate,
      setAccent: setTaskAccent,
      commentOnTask,
    };
  }, [commentOnTask, setTaskAccent, openAssignments, toggleSelectedTaskDueDate, toggleTaskTitle]);

  useLayoutEffect(() => {
    const key = ctx.itemPresentationKey;
    if (!itemPresentationActions || readOnly || !key) return undefined;
    itemPresentationActions.registerItemPresentation(key, itemPresentationEntry);
    return () => itemPresentationActions.unregisterItemPresentation(key, itemPresentationEntry);
  }, [ctx.itemPresentationKey, readOnly, itemPresentationActions, itemPresentationEntry]);

  useLayoutEffect(() => {
    const visible = todoData.showTitle === true;
    titleVisibilityRef.current = visible;
    if (!titleFocusRequestRef.current) return;
    titleFocusRequestRef.current = false;
    if (visible) titleInputRef.current?.focus();
  }, [todoData.showTitle]);

  const updateTitle = (value: string) => {
    if (!readOnly) updateItemData(item.id, (currentData: ItemData) => ({ ...currentData, title: value }));
  };
  const focusTask = (taskId: string | undefined) => {
    if (readOnly) return;
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setTargetTaskId(taskId ?? null);
    setEditing(true);
  };
  const handleTitleEnter = (atEnd: boolean) => {
    if (taskCutPending) return;
    const firstTask = tasks[0];
    if (!atEnd || (firstTask && !textFor(firstTask).trim())) {
      focusTask(firstTask?.id);
      return;
    }
    const newTask = createTodoTask({ id: createId() });
    save(current => [newTask, ...current]);
    focusTask(newTask.id);
  };
  const finishTaskEditor = (taskId: string) => {
    if (!activeTaskId || activeTaskId === taskId) {
      setEditing(false);
      if (itemPresentationActions && itemPresentationActions.getActiveItemPresentationKey() === (ctx.itemPresentationKey ?? null)) itemPresentationActions.setActiveItemPresentation(null);
    }
  };
  const closeDueDatePicker = useCallback((restoreFocus: boolean) => {
    const opener = duePicker?.opener;
    setDuePicker(null);
    if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
  }, [duePicker]);
  const setTaskDue = (taskId: string, due: TaskDue | null | undefined) => {
    updateTask(taskId, (current: TodoTask) => {
      if (due == null) {
        if (!current.due && current.showDueDate === true) return current;
        const next: TodoTask = { ...current, showDueDate: true };
        delete next.due;
        return next;
      }
      return JSON.stringify(current.due) === JSON.stringify(due) && current.showDueDate === true
        ? current : { ...current, due, showDueDate: true };
    });
  };
  const requestTaskDeletion = async (taskIds: string[], { fallbackTask, showTitle = false }: { fallbackTask?: TodoTask; showTitle?: boolean } = {}) => {
    setTaskDeleteError('');
    try {
      const accepted = await ctx.commentActions?.deleteTodoTasks?.({
        itemId: item.id,
        columnId: ctx.columnId || undefined,
        taskIds,
        expectedTasks: taskIds.map(taskId => tasks.find(task => task.id === taskId)),
        ...(fallbackTask ? { fallbackTask } : {}),
        ...(showTitle ? { showTitle: true } : {})
      });
      if (!accepted) throw new Error('The task could not be deleted. Retry from the current board.');
      return true;
    } catch (error) {
      // A thrown value is usually an Error. The message shows only when it exists.
      setTaskDeleteError((error as Error | undefined)?.message || 'The task could not be deleted.');
      return false;
    }
  };
  const removeTask = async (taskId: string) => {
    const index = tasks.findIndex(task => task.id === taskId);
    if (index < 0) return;
    const fallback = tasks.length === 1 ? createTodoTask({ id: createId() }) : undefined;
    if (!await requestTaskDeletion([taskId], { fallbackTask: fallback })) return;
    const next = tasks.filter(task => task.id !== taskId);
    setTargetTaskId(next[Math.max(0, index - 1)]?.id || fallback?.id || null);
  };
  const removeFirstTaskAndFocusTitle = async (taskId: string) => {
    if (readOnly || typeof updateItemData !== 'function') return;
    if (!await requestTaskDeletion([taskId], { showTitle: true })) return;
    titleVisibilityRef.current = true;
    titleFocusRequestRef.current = true;
    setTargetTaskId(null);
    setEditing(false);
    requestAnimationFrame(() => {
      const titleInput = titleInputRef.current;
      if (!titleInput) return;
      titleInput.focus();
      const end = titleInput.value.length;
      titleInput.setSelectionRange(end, end);
    });
  };
  const handleTaskCompletionChange = (task: TodoTask, completed: boolean) => {
    if (readOnly) return;
    updateTask(task.id, (current: TodoTask) => ({ ...current, completed }));
  };
  const deleteCompletedTasks = async () => {
    if (readOnly || !deleteCompletedEnabled) {
      return;
    }
    const completedTaskIds = new Set<string>(tasks.filter(task => task.completed).map(task => task.id));
    const emptyTask = createTodoTask({ id: createId() });
    const fallbackTask = tasks.every(task => task.completed) ? emptyTask : undefined;
    if (!await requestTaskDeletion([...completedTaskIds], { fallbackTask })) return;
    if (activeTaskId && completedTaskIds.has(activeTaskId)) {
      setTargetTaskId(null);
      setEditing(false);
      if (itemPresentationActions && itemPresentationActions.getActiveItemPresentationKey() === (ctx.itemPresentationKey ?? null)) {
        itemPresentationActions.setActiveItemPresentation(null);
      }
    }
    if (duePicker && completedTaskIds.has(duePicker.taskId)) setDuePicker(null);
  };
  const addTaskAfter = (taskId: string, content: TodoTask['content'] | null = null) => {
    const newTask = createTodoTask({ id: createId() });
    const insertedTask = content ? { ...newTask, content } : newTask;
    save((current: TodoTask[]) => {
      const index = current.findIndex((task: TodoTask) => task.id === taskId);
      if (index < 0) return current;
      const previous = current[index];
      const next = [...current];
      next.splice(index + 1, 0, { ...insertedTask, depth: previous?.depth || 0 });
      return next;
    });
    setTargetTaskId(newTask.id);
    setEditing(true);
  };
  const splitTask = (taskId: string, leftContent: TodoTask['content'], rightContent: TodoTask['content']) => {
    const newTask = createTodoTask({ id: createId() });
    save((current: TodoTask[]) => {
      const index = current.findIndex((task: TodoTask) => task.id === taskId);
      if (index < 0) return current;
      const next = [...current];
      next[index] = { ...next[index], content: leftContent };
      next.splice(index + 1, 0, { ...newTask, depth: current[index]?.depth || 0, content: rightContent });
      return next;
    });
    setTargetTaskId(newTask.id);
    setEditing(true);
  };
  const changeDepth = (taskId: string, delta: number) => {
    updateTask(taskId, (task: TodoTask, current: TodoTask[], index: number) => {
      const depth = task.depth || 0;
      const maxDepth = index === 0 ? 0 : (current[index - 1].depth || 0) + 1;
      if ((delta > 0 && depth >= maxDepth) || (delta < 0 && depth === 0)) return task;
      return { ...task, depth: Math.max(0, Math.min(maxDepth, depth + delta)) };
    });
  };
  const handleEmptyEnter = (task: TodoTask) => {
    if ((task.depth || 0) > 0) changeDepth(task.id, -1);
    else addTaskAfter(task.id);
  };
  const handleEmptyBackspace = (task: TodoTask) => {
    const index = tasks.findIndex(entry => entry.id === task.id);
    if (index < 0 || textFor(task).trim()) return;
    const depth = task.depth || 0;
    const hasChildren = (tasks[index + 1]?.depth || 0) > depth;
    const hasPreviousSibling = hasTaskSibling(tasks, index, depth, -1);
    const hasFollowingSibling = hasTaskSibling(tasks, index, depth, 1);

    const shouldOutdent = () => depth > 0 && !hasPreviousSibling && (hasChildren || !hasFollowingSibling);
    if (shouldOutdent()) {
      changeDepth(task.id, -1);
      return;
    }
    if (hasChildren) return;
    if (depth === 0 && index === 0 && hasFollowingSibling) {
      removeFirstTaskAndFocusTitle(task.id);
      return;
    }
    if (index > 0 || tasks.length > 1) {
      removeTask(task.id);
      return;
    }
    if (ctx.onDelete) ctx.onDelete();
    else setEditing(false);
  };
  const renderTitle = () => (
    todoData.showTitle && (readOnly
      ? <div className="min-h-[46px] w-full whitespace-pre-wrap break-words px-6 pb-2 pt-[18px] text-ui-lg font-semibold leading-5" style={{ color: 'var(--mila-card-text)' }}><SearchHighlightText value={todoData.title} query={searchQuery} mode="word" /><span aria-hidden="true" className="inline-block w-0" /></div>
      : <TaskListTitleEditor ref={titleInputRef} value={todoData.title} searchQuery={searchQuery} ownerId={item.id}
        onChange={updateTitle}
        onEnter={handleTitleEnter}
        onFocus={() => {
          itemPresentationActions?.finishActiveEditor();
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
          setEditing(false);
        }}
        onBlur={event => {
          const nextToolbar = event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-note-toolbar]');
          const nextOwner = event.relatedTarget instanceof Element
            ? event.relatedTarget.closest('[data-todo-owner-id]')?.getAttribute('data-todo-owner-id')
            : null;
          if (nextOwner !== item.id && !nextToolbar) itemPresentationActions?.setActiveItemPresentation(null);
        }} />)
  );

  const renderDeleteCompletedSuggestion = () => (
    !readOnly && deleteCompletedEnabled && completedTaskCount > 0
      && (completedTaskCount >= 2 || (deleteCompletedSuggestionState.itemId === item.id && deleteCompletedSuggestionState.suggested))
      && !deleteCompletedDismissed && (
      <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
        Delete completed tasks?{' '}
        <button type="button" aria-label="Delete completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); deleteCompletedTasks(); }}>Yes</button>{' '}
        <button type="button" aria-label="Keep completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); updateItemData(item.id, (currentData: ItemData) => currentData.deleteTasksDismissed === true ? currentData : { ...currentData, deleteTasksDismissed: true }); }}>No thanks</button>
      </div>
    )
  );

  const renderTitleSuggestion = () => (
    !readOnly && ctx.titleTodoLists !== false && (topLevelTaskCount > 1 || titleSuggestionState.visible)
      && titleSuggestionState.itemId === item.id && titleSuggestionState.visible
      && !hasTaskTitle && !todoData.titlePromptDismissed && (
      <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
        Add a title to this list?{' '}
        <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setTaskTitleVisible({ acknowledge: true }); }}>Yes</button>{' '}
        <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); updateItemData(item.id, (currentData: ItemData) => ({ ...currentData, titlePromptDismissed: true })); }}>No thanks</button>
      </div>
    )
  );

  const renderReactions = () => (
    ctx.ownerPreviewReaction ? <OwnerPreviewItemReactionControl key={`owner-preview:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
      item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} /> : <ItemReactionControl key={getTaskScopeKey(ctx, item.id)}
      itemId={item.id} containerId={ctx.columnId || null} reactions={item.data?.reactions}
      actorId={ctx.commentActions?.actorId}
      canReact={!readOnly && !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
      pending={ctx.commentActions?.hasPending === true}
      scopeKey={getTaskScopeKey(ctx, item.id)}
      showAdd={false}
      onToggleReaction={(emoji: string) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />
  );

  const renderDueDate = (task: TodoTask, taskReadOnly: boolean) => (
    getTodoTaskShowDueDate(task) && (task.due ? (() => {
      const now = new Date(dueClock.minute);
      const status = getTaskDueStatus(task.due, now, dueClock.timeZone);
      const use24HourTime = ctx.use24HourTime === true;
      const dueInstant = isValidTaskDue(task.due) && 'at' in task.due ? task.due.at : null;
      const hasReminder = hasTaskDueReminder(task.due);
      const label = formatTaskDue(task.due, now, dueClock.timeZone, use24HourTime)
        || (dueInstant
          ? `Due ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', hourCycle: use24HourTime ? 'h23' : 'h12', timeZone: 'UTC' }).format(new Date(dueInstant))} UTC`
          : 'Due date unavailable');
      const colorName = status === 'due-past' ? 'red' : status === 'due-today' ? 'orange' : 'green';
      const color = task.completed || status == null ? 'var(--mila-column-subtitle)' : NOTE_TEXT_COLORS[colorName];
      return taskReadOnly
        ? <span className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-ui-xs leading-4" style={{ color }}>{label}{hasReminder && <Bell size={11} aria-label="Reminder set" />}</span>
        : <button type="button" data-task-due-trigger className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-ui-xs leading-4 focus-visible:outline focus-visible:outline-2" style={{ color }} aria-label={`Change due date, ${label}${hasReminder ? ', reminder set' : ''}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openTaskDueDatePicker(task.id, event.currentTarget); }}>{label}{hasReminder && <Bell size={11} aria-hidden="true" />}</button>;
    })() : taskReadOnly
      ? <span className="mt-1 inline-flex rounded px-1 py-0.5 text-ui-xs leading-4" style={{ color: 'var(--mila-column-subtitle)' }}>Due date</span>
      : <button type="button" data-task-due-trigger className="mt-1 inline-flex rounded px-1 py-0.5 text-ui-xs leading-4 focus-visible:outline focus-visible:outline-2" style={{ color: 'var(--mila-column-subtitle)' }} aria-label="Set due date" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openTaskDueDatePicker(task.id, event.currentTarget); }}>Set due date</button>)
  );

  const renderAssignments = (task: TodoTask, ghost: boolean) => (
    (getTodoTaskShowAssignments(task) || (!ghost && (assignmentPickerRequest?.taskId === task.id
      || assignmentPopupTaskId === task.id || pendingEmptyChip === task.id))) && <TaskAssignmentControl
      key={`${getTaskScopeKey(ctx, item.id)}:${task.id}`}
      taskId={task.id}
      assigneeIds={task.assigneeIds}
      onActivate={() => {
        setTargetTaskId(task.id);
        itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
      }}
      onPopupChange={open => setAssignmentPopupTaskId(current => open ? task.id : current === task.id ? null : current)}
      canAssign={!ghost && !taskCutPending && isTaskAssigningAvailable(ctx)}
      pending={taskCutPending || ctx.commentActions?.hasPending === true}
      scopeKey={`${getTaskScopeKey(ctx, item.id)}:${task.id}`}
      onSetAssignees={(assigneeIds, showAssignments, expectedAssigneeIds) => taskCutPending ? false : ctx.commentActions?.sendTaskAssignment?.({
        itemId: ctx.columnId || item.id,
        cardId: ctx.columnId ? item.id : undefined,
        taskId: task.id,
        assigneeIds, expectedAssigneeIds, showAssignments
      })} />
  );

  const canDragTask = Boolean(!taskCutPending && tasks.length > 1 && onCardDragStart);
  const renderTaskActions = (task: TodoTask, taskReadOnly: boolean) => (
    !taskReadOnly && (canDragTask || task.completed) && <div
      className="absolute right-0 top-[2.5px] flex items-start opacity-0 transition-opacity group-hover/task:opacity-100 group-focus-within/task:opacity-100"
      style={{ color: 'var(--mila-column-subtitle)' }}>
      {canDragTask && <button type="button" aria-label="Drag to reorder task" title="Drag to reorder"
        className="flex h-[25px] w-[30px] cursor-grab items-center justify-center active:cursor-grabbing"
        style={{ touchAction: 'none' }}
        onPointerDown={event => { if (event.button === 0) onCardDragStart?.(event, item, task); }}
        onClick={event => event.stopPropagation()}><Menu size={ICON_SIZE.md} strokeWidth={1.35} /></button>}
      {task.completed && <button type="button" aria-label="Delete task"
        className="flex h-[25px] w-[25px] items-center justify-center hover:opacity-100"
        onPointerDown={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); removeTask(task.id); }}><Trash2 size={ICON_SIZE.md} strokeWidth={1.35} /></button>}
    </div>
  );

  const getAssignmentCopySource = (task: TodoTask) => ctx.taskAssignmentCopySource && Array.isArray(task.assigneeIds) && task.assigneeIds.length
    && getTodoTaskShowAssignments(task) ? {
    sourceBoardId: ctx.taskAssignmentCopySource.boardId,
    sourceNamespace: ctx.taskAssignmentCopySource.namespace,
    sourceOwnerUserId: ctx.taskAssignmentCopySource.ownerUserId,
    sourceContainerId: ctx.columnId || null,
    sourceItemId: item.id,
    sourceTaskId: task.id,
    expectedAssigneeIds: [...task.assigneeIds],
    expectedShowAssignmentsPresent: Object.hasOwn(task, 'showAssignments'),
    ...(Object.hasOwn(task, 'showAssignments') ? { expectedShowAssignments: task.showAssignments } : {}),
    expectedTaskContent: contentFor(task),
    expectedCompleted: task.completed === true
  } : null;

  const renderTaskContent = (task: TodoTask, editing: boolean, taskReadOnly: boolean) => {
    const text = editing ? '' : textFor(task);
    return editing ? <NoteRichEditor loading={<div className="min-h-5" />} mode="todo" searchQuery={searchQuery} searchMode="word" itemPresentationKey={ctx.itemPresentationKey} recoveryTaskId={task.id} recoverySourceData={item.data} titleVisible={todoData.showTitle === true}
        todoTaskClipboard={{ id: task.id, completed: task.completed === true, due: task.due,
          showDueDate: getTodoTaskShowDueDate(task), showAssignments: getTodoTaskShowAssignments(task),
          assignmentCopySource: getAssignmentCopySource(task),
          expectedTask: taskCutSnapshot(task) }}
        todoTaskCutPending={taskCutPending}
        createTodoTaskCutReference={({ content, completed }) => {
          const mutationId = ctx.commentActions?.createTaskCutMutationId?.();
          const source = ctx.taskAssignmentCopySource;
          if (!source || !mutationId || !Array.isArray(task.assigneeIds) || !task.assigneeIds.length
              || !getTodoTaskShowAssignments(task)) return null;
          return {
            sourceBoardId: source.boardId,
            sourceMutationId: mutationId,
            sourceNamespace: source.namespace,
            sourceOwnerUserId: source.ownerUserId,
            sourceItemId: item.id,
            sourceContainerId: ctx.columnId || null,
            sourceTaskId: task.id,
            expectedTaskContent: content,
            expectedCompleted: completed
          };
        }}
        onTodoTaskCut={cutTaskRow}
        data={{ content: contentFor(task) }} onChange={content => {
        if (typeof content === 'string') return;
        updateTask(task.id, (entry: TodoTask) => JSON.stringify(entry.content) === JSON.stringify(content) ? entry : { ...entry, content });
      }} onSplit={(leftContent, rightContent) => splitTask(task.id, leftContent, rightContent)} onEmptyEnter={() => handleEmptyEnter(task)}
      onIndent={() => changeDepth(task.id, 1)} onOutdent={() => changeDepth(task.id, -1)}
      onEmptyBackspace={() => handleEmptyBackspace(task)} onFinish={() => finishTaskEditor(task.id)} onSetTitle={toggleTaskTitle}
      onAddTitle={taskCutPending ? undefined : () => {
        finishTaskEditor(task.id);
        setTaskTitleVisible();
      }}
      onSetDueDate={anchor => openDueDatePicker(task.id, anchor, 'editor')}
      onAssignTask={isTaskAssigningAvailable(ctx) && !taskCutPending ? () => { openAssignments(task.id); } : undefined}
      onTodoTaskCutFailure={(taskId, message) => setTaskCutError({ taskId, message })} /> : <div role={taskReadOnly ? undefined : 'button'} tabIndex={taskReadOnly ? undefined : 0} className={`block min-h-5 w-full bg-transparent text-left text-sm leading-5 ${taskReadOnly ? '' : 'cursor-text'}`}
      style={{ color: task.completed ? 'var(--mila-content-muted, var(--mila-card-placeholder))' : !text ? 'var(--mila-card-placeholder)' : 'var(--mila-card-text)', textDecoration: task.completed ? 'line-through' : undefined }}
      aria-label={text || 'Empty task'}
      onKeyDown={event => { if (!taskReadOnly && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); focusTask(task.id); } }}>
      {text ? <TodoTaskReadText content={task.content} searchQuery={searchQuery} /> : <span>Add a task...</span>}
    </div>;
  };

  const renderTaskCheckbox = (task: TodoTask, taskReadOnly: boolean) => (
    <div className="mt-px grid size-[18px] shrink-0 place-items-center">
      {taskReadOnly ? <span className="todo-checkbox flex size-[16px] shrink-0 items-center justify-center border"
        data-checked={task.completed || undefined} role="img" aria-label={task.completed ? 'Task complete' : 'Task incomplete'}>
        {task.completed && <><span aria-hidden="true" className="dark:hidden">✓</span><span className="hidden dark:block"><TaskCheckmark /></span></>}
      </span>
        : <TaskCheckbox checked={task.completed} onChange={(completed: boolean) => handleTaskCompletionChange(task, completed)} />}
    </div>
  );

  const renderTask = (task: TodoTask) => {
    const ghost = task === slot?.task;
    const ghostAttribute = ghost || undefined;
    const taskReadOnly = Boolean(readOnly || ghost);
    const editing = !taskReadOnly && isEditing === true && task.id === activeTask?.id;
    const style = {
      paddingInlineStart: `${(slot?.depths.get(task.id) ?? task.depth ?? 0) * 18}px`,
      minHeight: ghost ? slot.height : undefined
    };
    return (
      <div key={task.id} data-todo-task-id={task.id} data-todo-owner-id={item.id}
        data-completed={task.completed || undefined} data-todo-task-ghost={ghostAttribute} inert={ghostAttribute}
        className={`group/task todo-task-row relative flex min-h-7.5 items-start gap-2.5 rounded-ui-xs py-1.25 transition-all ${ghost ? 'pointer-events-none select-none [&>*]:opacity-40' : ''}`}
        style={style}>
        {renderTaskCheckbox(task, taskReadOnly)}
        <div className="min-w-0 flex-1" style={{ paddingInlineEnd: taskReadOnly ? undefined : (canDragTask ? 30 : 0) + (task.completed ? 25 : 0) }}
          onPointerDown={event => { if (editing) event.stopPropagation(); }} onClick={() => {
          if (taskReadOnly || editing) return;
          if (isSelected && targetTaskId === task.id) focusTask(task.id);
          else { setTargetTaskId(task.id); itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey); }
        }} onDoubleClick={event => event.stopPropagation()}>
          {renderTaskContent(task, editing, taskReadOnly)}
          {taskCutError?.taskId === task.id && <div role="alert" className="mt-1 text-xs text-danger-text">{taskCutError.message}</div>}
          <div className="flex flex-wrap items-center gap-x-1">
            {renderDueDate(task, taskReadOnly)}
            {renderAssignments(task, ghost)}
          </div>
        </div>
        {renderTaskActions(task, taskReadOnly)}
        {!ghost && <AttachedComments item={item} ctx={{ ...ctx, taskCommentId: task.id }} />}
      </div>
    );
  };

  const renderDueDatePicker = () => (
    pickerTask && duePicker && <TaskDueDatePopover key={pickerTask.id} due={pickerTask.due} anchor={duePicker.anchor}
      opener={duePicker.opener} use24HourTime={ctx.use24HourTime === true}
      onSave={(due: TaskDue | null) => setTaskDue(pickerTask.id, due)} onClose={closeDueDatePicker} />
  );

  const renderLinkButton = () => (
    isSelected && onLinkStart && !readOnly && !(isBeingDragged && isOverValidDropTarget) && <LinkButton onPointerDown={onLinkStart} item={item} />
  );

  const renderAccent = () => (
    getItemAccentColor(todoData.color) && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: getItemAccentColor(todoData.color) ?? undefined }} />
  );

  const classes = getTodoCardClass(isBeingDragged, isOverValidDropTarget, isSelected);

  return (
    <div ref={todoRootRef} className={`${classes} ${ctx.isColumnCard ? 'mila-card-inset' : 'mila-card-framed'}`} data-item-presentation-owner-id={item.id}
      onPointerDown={event => {
        if (event.target instanceof Element && !event.target.closest('[data-todo-task-id]')) setTargetTaskId(null);
      }}
      style={{ width: dimensions.width, minHeight: getDefaultItemDimensions('todo').height, backgroundColor: 'var(--mila-card-bg)' }}>
      {renderAccent()}
      {renderTitle()}

      <div data-todo-drop-list={ctx.isPreview || ctx.isTrashPreview ? undefined : item.id}
        data-titled={todoData.showTitle || undefined} className="todo-editor flex flex-col">
        {layoutTasks.map(renderTask)}

        {taskDeleteError && <p role="alert" className="mt-2 text-xs text-danger-text">{taskDeleteError}</p>}

        {renderDeleteCompletedSuggestion()}

        {renderTitleSuggestion()}
      </div>

      <GitAttachmentBadges item={item} />
      {item.data.labels?.length > 0 && <LinkLabelChips item={item} className="px-6 pb-3" searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />}

      {renderDueDatePicker()}

      {renderReactions()}
      <AttachedComments item={item} ctx={ctx} />
      {renderLinkButton()}
    </div>
  );
}
