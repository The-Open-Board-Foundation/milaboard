import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, Menu, Trash2 } from 'lucide-react';
import { createId } from '../../../shared/id';
import { createCommentContent } from '../../../shared/domain/commentContent';
import { createTodoTask, getTodoTaskContent, getTodoTaskShowAssignments, getTodoTaskShowDueDate, getTodoTaskText, normalizeTodoDepths, normalizeTodoTasks } from '../../../shared/domain/todoContent';
import { getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry';
import NoteContentView from '../notes/NoteContentView';
import AttachedComments from '../comments/AttachedComments';
import ItemReactionControl from '../items/ItemReactionControl';
import OwnerPreviewItemReactionControl from '../public-sharing/OwnerPreviewItemReactionControl';
import TaskAssignmentControl from './TaskAssignmentControl';
import { LinkButton } from '../../tools/shared';
import { formatTaskDue, getTaskDueStatus, isValidTaskDue } from '../../../shared/domain/taskDueDate';
import { NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent';
import { useTaskDueClock } from './useTaskDueClock';
import TaskListTitleEditor from './TaskListTitleEditor';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext';
import { areItemColorsEqual, getItemAccentColor } from '../../../shared/domain/itemColor';
import { ICON_SIZE } from '../../lib/uiScale';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));
const TaskDueDatePicker = lazy(() => import('./TaskDueDatePicker'));

function TaskCheckbox({ checked, onChange }: any) {
  return (
    <button type="button" aria-label={checked ? 'Mark task incomplete' : 'Mark task complete'} aria-pressed={checked}
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-ui-xs border transition-colors"
      style={{ borderColor: checked ? 'var(--mila-card-text)' : 'var(--mila-card-border)', backgroundColor: checked ? 'var(--mila-card-text)' : 'transparent' }}
      onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onChange(!checked); }}>
      {checked && <svg width="11" height="9" viewBox="0 0 11 9" fill="none" aria-hidden="true"><path d="M1.5 4.5 4.2 7 9.5 1.5" stroke="var(--mila-card-bg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </button>
  );
}

const contentFor = (task: any) => getTodoTaskContent(task) || { type: 'doc', content: [{ type: 'paragraph' }] };
const textFor = (task: any) => getTodoTaskText(task);
const taskCutSnapshot = (task: any) => ({
  content: contentFor(task),
  completed: task.completed === true,
  ...(Object.hasOwn(task, 'due') ? { due: task.due } : {}),
  ...(Object.hasOwn(task, 'assigneeIds') ? { assigneeIds: task.assigneeIds } : {}),
  ...(Object.hasOwn(task, 'showAssignments') ? { showAssignments: task.showAssignments } : {}),
  ...(Object.hasOwn(task, 'showDueDate') ? { showDueDate: task.showDueDate } : {})
});

export function TodoCard({ item, ctx }: any) {
  const {
    isSelected, isEditing, setEditing, isBeingDragged, isOverValidDropTarget,
    updateItemData, onLinkStart, onCardDragStart, readOnly
  } = ctx;
  const dimensions = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const [activeTaskId, setActiveTaskId] = useState<any>(null);
  const [assignmentPickerRequest, setAssignmentPickerRequest] = useState<any>(null);
  const [assignmentVisibilityError, setAssignmentVisibilityError] = useState<any>(null);
  const [taskCutError, setTaskCutError] = useState<any>(null);
  const [taskCutPending, setTaskCutPending] = useState(false);
  const [duePicker, setDuePicker] = useState<any>(null);
  const [duePickerRequest, setDuePickerRequest] = useState<any>(null);
  const [deleteCompletedSuggestionState, setDeleteCompletedSuggestionState] = useState(() => ({ itemId: item.id, tasks: null as any, suggested: false }));
  const [taskDeleteError, setTaskDeleteError] = useState('');
  const [titleSuggestionState, setTitleSuggestionState] = useState(() => ({ itemId: item.id, visible: false }));
  const [emptyTaskId] = useState(() => createId());
  const titleInputRef = useRef<any>(null);
  const todoRootRef = useRef<any>(null);
  const assignmentSelectionRef = useRef({ itemId: item.id, taskId: null });
  const taskCutSelectionRef = useRef({ itemId: item.id, taskId: null });
  const titleVisibilityRef = useRef(item.data.showTitle === true);
  const titleFocusRequestRef = useRef(false);
  const titleSuggestionPreviousRef = useRef({ itemId: item.id, count: null });
  const titleSuggestionPendingRef = useRef(false);
  const titleSuggestionVisibleRef = useRef(false);
  const titleSuggestionTimerRef = useRef<any>(null);
  const itemPresentationActions: any = useOptionalItemPresentationActions();
  const itemPresentationCallbacksRef = useRef<any>(null);
  const taskCommentInFlightRef = useRef(false);
  const tasks = useMemo(() => {
    const normalized = normalizeTodoTasks(item.data.tasks);
    if (normalized?.length) return normalized;
    return [createTodoTask({ id: emptyTaskId })];
  }, [emptyTaskId, item.data.tasks]);
  const selectedTaskId = isSelected && !isEditing && tasks.some(task => task.id === activeTaskId) ? activeTaskId : null;
  useLayoutEffect(() => {
    assignmentSelectionRef.current = { itemId: item.id, taskId: selectedTaskId };
  }, [item.id, selectedTaskId]);
  useLayoutEffect(() => {
    taskCutSelectionRef.current = { itemId: item.id, taskId: isEditing ? activeTaskId : null };
  }, [activeTaskId, isEditing, item.id]);
  const deleteCompletedEnabled = ctx.deleteCompletedTasks !== false;
  const deleteCompletedDismissed = item.data.deleteTasksDismissed === true;
  const completedTaskCount = tasks.reduce((count, task) => count + Number(task.completed === true), 0);
  const topLevelTaskCount = tasks.reduce((count, task) => count + Number(task.depth === 0), 0);
  const hasTaskTitle = item.data.showTitle === true || Boolean(String(item.data.title || '').trim());
  if (deleteCompletedSuggestionState.itemId !== item.id || deleteCompletedSuggestionState.tasks !== tasks
      || (completedTaskCount >= 2 && !deleteCompletedDismissed && !deleteCompletedSuggestionState.suggested)
      || (completedTaskCount === 0 && deleteCompletedSuggestionState.suggested)) {
    const wasSuggestedForItem = deleteCompletedSuggestionState.itemId === item.id && deleteCompletedSuggestionState.suggested;
    setDeleteCompletedSuggestionState({ itemId: item.id, tasks, suggested: completedTaskCount > 0
      && (completedTaskCount >= 2 ? !deleteCompletedDismissed : wasSuggestedForItem) });
  }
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
    if (hasTaskTitle || item.data.titlePromptDismissed === true || ctx.titleTodoLists === false || readOnly) {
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
  }, [ctx.titleTodoLists, hasTaskTitle, item.data.titlePromptDismissed, item.id, readOnly, tasks, titleSuggestionState.itemId, titleSuggestionState.visible, topLevelTaskCount]);
  useEffect(() => () => {
    if (titleSuggestionTimerRef.current) clearTimeout(titleSuggestionTimerRef.current);
  }, []);
  const dueClock = useTaskDueClock(tasks.some(task => Boolean(task.due)));
  const activeTask = tasks.find(task => task.id === activeTaskId) || tasks[0];
  const pickerTask: any = duePicker && tasks.find(task => task.id === duePicker.taskId);
  const save = useCallback((transform: any) => {
    if (readOnly || taskCutPending || typeof updateItemData !== 'function') return;
    updateItemData(item.id, (currentData: any) => {
      const currentTasks = normalizeTodoTasks(currentData?.tasks);
      const baseTasks = currentTasks?.length ? currentTasks : [createTodoTask({ id: emptyTaskId })];
      const transformed = transform(baseTasks);
      if (transformed === baseTasks) return currentData;
      const nextTasks = normalizeTodoDepths(transformed);
      const taskIds = new Set<any>(nextTasks.map(task => task.id));
      const attachedComments = Array.isArray(currentData.attachedComments)
        ? currentData.attachedComments.filter((thread: any) => !thread?.taskId || taskIds.has(thread.taskId)) : undefined;
      return { ...currentData, tasks: nextTasks, ...(attachedComments ? { attachedComments } : {}) };
    });
  }, [emptyTaskId, item.id, readOnly, taskCutPending, updateItemData]);
  const updateTask = useCallback((taskId: any, transform: any) => {
    save((current: any) => {
      const index = current.findIndex((task: any) => task.id === taskId);
      if (index < 0) return current;
      const updatedTask = transform(current[index], current, index);
      if (updatedTask === current[index]) return current;
      return current.map((task: any, taskIndex: any) => taskIndex === index ? updatedTask : task);
    });
  }, [save]);
  const openDueDatePicker = useCallback((taskId: any, anchor: any, source = 'inline') => {
    if (readOnly || taskCutPending || !anchor) return;
    setDuePicker({ taskId, anchor, source });
  }, [readOnly, taskCutPending]);
  const toggleSelectedTaskDueDate = useCallback((showDueDate: any) => {
    const taskId = selectedTaskId;
    const actions = ctx.commentActions;
    if (readOnly || !taskId || typeof showDueDate !== 'boolean' || actions?.canWriteItems !== true
        || !actions.isCurrent?.() || !tasks.some(task => task.id === taskId)) return false;
    const current = assignmentSelectionRef.current;
    if (current.itemId !== item.id || current.taskId !== taskId) return false;
    updateTask(taskId, (task: any) => {
      const next = { ...task, showDueDate };
      delete next.due;
      return next;
    });
    setDuePicker(null);
    setDuePickerRequest(showDueDate ? { taskId, token: createId() } : null);
    return true;
  }, [ctx.commentActions, item.id, readOnly, selectedTaskId, tasks, updateTask]);
  useEffect(() => {
    if (!duePickerRequest) return undefined;
    const { taskId, token } = duePickerRequest;
    if (assignmentSelectionRef.current.itemId !== item.id || assignmentSelectionRef.current.taskId !== taskId) {
      setDuePickerRequest((current: any) => current?.token === token ? null : current);
      return undefined;
    }
    const task = tasks.find(entry => entry.id === taskId);
    if (!getTodoTaskShowDueDate(task)) return undefined;
    const frame = requestAnimationFrame(() => {
      const current = assignmentSelectionRef.current;
      if (current.itemId !== item.id || current.taskId !== taskId) {
        setDuePickerRequest((request: any) => request?.token === token ? null : request);
        return;
      }
      const row = [...(todoRootRef.current?.querySelectorAll('[data-todo-task-id]') || [])]
        .find(entry => entry.dataset.todoTaskId === taskId);
      const anchor = row?.querySelector('[data-task-due-trigger]');
      if (anchor?.isConnected) setDuePicker({ taskId, anchor, source: 'toolbar' });
      setDuePickerRequest((request: any) => request?.token === token ? null : request);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTaskId, duePickerRequest, isEditing, isSelected, item.id, tasks]);
  const openTaskDueDatePicker = useCallback((taskId: any, anchor: any) => {
    if (readOnly || taskCutPending || !anchor) return;
    setActiveTaskId(taskId);
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    openDueDatePicker(taskId, anchor, isSelected && !isEditing ? 'toolbar' : 'inline');
  }, [ctx.itemPresentationKey, isEditing, isSelected, itemPresentationActions, openDueDatePicker, readOnly, taskCutPending]);
  const toggleSelectedTaskAssignments = useCallback(async (showAssignments: any) => {
    const taskId = selectedTaskId;
    const actions = ctx.commentActions;
    if (readOnly || taskCutPending || !taskId || typeof showAssignments !== 'boolean' || actions?.canWriteItems !== true
        || typeof actions.sendTaskAssignment !== 'function' || !actions.isCurrent?.()) return false;
    const isCurrentSelection = () => {
      const current = assignmentSelectionRef.current;
      return actions.isCurrent?.() === true && current.itemId === item.id && current.taskId === taskId;
    };
    setAssignmentVisibilityError(null);
    setAssignmentPickerRequest(null);
    try {
      const accepted = await actions.sendTaskAssignment({
        itemId: ctx.columnId || item.id,
        ...(ctx.columnId ? { cardId: item.id } : {}),
        taskId,
        assigneeIds: [],
        showAssignments
      });
      if (!accepted && isCurrentSelection()) {
        setAssignmentVisibilityError({ taskId, message: 'The assignment setting was not confirmed. Try again.' });
      }
      if (accepted && showAssignments && isCurrentSelection()) {
        setAssignmentPickerRequest({ taskId, token: createId() });
      }
      return accepted;
    } catch (error: any) {
      if (isCurrentSelection()) setAssignmentVisibilityError({ taskId, message: error?.message || 'The assignment setting could not be saved.' });
      return false;
    }
  }, [ctx.columnId, ctx.commentActions, item.id, readOnly, selectedTaskId, taskCutPending]);
  const cutTaskRow = useCallback(async ({ taskId, expectedTask, mutationId, isCurrentEditor }: any) => {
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
        itemId: ctx.columnId || item.id,
        ...(ctx.columnId ? { cardId: item.id } : {}),
        taskId,
        expectedTask,
        ...(mutationId ? { mutationId } : {}),
        isCurrent: isCurrentTask
      });
      if (!accepted && todoRootRef.current?.isConnected) setTaskCutError({ taskId, message: 'The task cut was not confirmed. The row is unchanged.' });
      return accepted;
    } catch (error: any) {
      if (todoRootRef.current?.isConnected) setTaskCutError({ taskId, message: error?.message || 'The task cut could not be saved. The row is unchanged.' });
      return false;
    } finally {
      setTaskCutPending(false);
    }
  }, [ctx.columnId, ctx.commentActions, item.id, readOnly]);
  useEffect(() => {
    if (!assignmentPickerRequest) return undefined;
    const { taskId, token } = assignmentPickerRequest;
    if (assignmentSelectionRef.current.itemId !== item.id || assignmentSelectionRef.current.taskId !== taskId) {
      setAssignmentPickerRequest((current: any) => current?.token === token ? null : current);
      return undefined;
    }
    const task = tasks.find(entry => entry.id === taskId);
    if (!getTodoTaskShowAssignments(task)) return undefined;
    const frame = requestAnimationFrame(() => {
      const current = assignmentSelectionRef.current;
      if (current.itemId !== item.id || current.taskId !== taskId) {
        setAssignmentPickerRequest((request: any) => request?.token === token ? null : request);
        return;
      }
      const row = [...(todoRootRef.current?.querySelectorAll('[data-todo-task-id]') || [])]
        .find(entry => entry.dataset.todoTaskId === taskId);
      row?.querySelector('[data-task-assignment-trigger]')?.click();
      setAssignmentPickerRequest((request: any) => request?.token === token ? null : request);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTaskId, assignmentPickerRequest, isEditing, isSelected, item.id, tasks]);
  const setTaskTitleVisible = useCallback(({ acknowledge = false }: any = {}) => {
    if (readOnly) return;
    const wasVisible = titleVisibilityRef.current;
    titleVisibilityRef.current = true;
    titleFocusRequestRef.current = true;
    updateItemData(item.id, (currentData: any) => ({ ...currentData, showTitle: true, ...(acknowledge ? { titlePromptDismissed: true } : {}) }));
    if (wasVisible) titleInputRef.current?.focus();
  }, [item.id, readOnly, updateItemData]);

  const setTaskAccent = useCallback((color: any) => {
    if (readOnly) return;
    updateItemData(item.id, (currentData: any) => {
      if (areItemColorsEqual(currentData.color, color)) return currentData;
      return { ...currentData, color };
    });
  }, [item.id, readOnly, updateItemData]);

  const toggleTaskTitle = useCallback(() => {
    if (readOnly) return;
    const nextVisible = !titleVisibilityRef.current;
    titleVisibilityRef.current = nextVisible;
    titleFocusRequestRef.current = nextVisible;
    updateItemData(item.id, (currentData: any) => ({ ...currentData, showTitle: !currentData.showTitle }));
    if (!nextVisible) itemPresentationActions?.setActiveItemPresentation(null);
    setEditing(false);
  }, [item.id, readOnly, setEditing, itemPresentationActions, updateItemData]);

  const itemPresentationEntry = useMemo(() => ({
    type: 'todo',
    itemId: item.id,
    containerId: ctx.columnId || null,
    selectedTaskId,
    selectedTaskAssigneeIds: tasks.find(task => task.id === activeTaskId)?.assigneeIds || [],
    selectedTaskShowAssignments: getTodoTaskShowAssignments(tasks.find(task => task.id === activeTaskId)),
    selectedTaskShowDueDate: getTodoTaskShowDueDate(tasks.find(task => task.id === activeTaskId)),
    commentOnTask: () => itemPresentationCallbacksRef.current?.commentOnTask?.(),
    toggleTaskDueDate: (showDueDate: any) => itemPresentationCallbacksRef.current?.toggleTaskDueDate?.(showDueDate),
    toggleAssignments: (showAssignments: any) => itemPresentationCallbacksRef.current?.toggleAssignments?.(showAssignments),
    toggleTitle: () => itemPresentationCallbacksRef.current?.toggleTitle?.(),
    setAccent: (color: any) => itemPresentationCallbacksRef.current?.setAccent?.(color)
  }), [activeTaskId, ctx.columnId, item.id, selectedTaskId, tasks]);

  const commentOnTask = useCallback(() => {
    const actions = ctx.commentActions;
    if (readOnly || !isSelected || isEditing || !activeTaskId || actions?.canWrite !== true
        || taskCommentInFlightRef.current || !actions.isCurrent?.() || !tasks.some(task => task.id === activeTaskId)) return;
    taskCommentInFlightRef.current = true;
    requestAnimationFrame(() => { taskCommentInFlightRef.current = false; });
    const existing = (Array.isArray(item.data.attachedComments) ? item.data.attachedComments : [])
      .find((thread: any) => thread?.type === 'comment' && thread.taskId === activeTaskId);
    const thread = existing || { id: createId(), type: 'comment', taskId: activeTaskId,
      data: { ...createCommentContent(), ...getDefaultItemDimensions('comment'), creatorId: actions.actorId } };
    if (!existing) updateItemData(item.id, (current: any) => {
      if (!actions.isCurrent?.() || !current.tasks?.some((task: any) => task.id === activeTaskId)) return current;
      const comments = Array.isArray(current.attachedComments) ? current.attachedComments : [];
      if (comments.some((entry: any) => entry?.type === 'comment' && entry.taskId === activeTaskId)) return current;
      return { ...current, attachedComments: [...comments, thread] };
    });
    actions.requestAttachedThread?.({ rootItemId: ctx.columnId || item.id,
      ...(ctx.columnId ? { cardId: item.id } : {}), hostItemId: item.id, taskId: activeTaskId, threadId: thread.id });
  }, [activeTaskId, ctx.columnId, ctx.commentActions, isEditing, isSelected, item.data.attachedComments, item.id, readOnly, tasks, updateItemData]);

  useLayoutEffect(() => {
    itemPresentationCallbacksRef.current = {
      toggleTitle: toggleTaskTitle,
      toggleAssignments: toggleSelectedTaskAssignments,
      toggleTaskDueDate: toggleSelectedTaskDueDate,
      setAccent: setTaskAccent,
      commentOnTask,
    };
  }, [commentOnTask, setTaskAccent, toggleSelectedTaskAssignments, toggleSelectedTaskDueDate, toggleTaskTitle]);

  useLayoutEffect(() => {
    if (!itemPresentationActions || readOnly || !ctx.itemPresentationKey) return undefined;
    itemPresentationActions.registerItemPresentation(ctx.itemPresentationKey, itemPresentationEntry);
    return () => itemPresentationActions.unregisterItemPresentation(ctx.itemPresentationKey, itemPresentationEntry);
  }, [ctx.itemPresentationKey, readOnly, itemPresentationActions, itemPresentationEntry]);

  useLayoutEffect(() => {
    const visible = item.data.showTitle === true;
    titleVisibilityRef.current = visible;
    if (!titleFocusRequestRef.current) return;
    titleFocusRequestRef.current = false;
    if (visible) titleInputRef.current?.focus();
  }, [item.data.showTitle]);

  useEffect(() => {
    if (!readOnly && (!duePicker || tasks.some(task => task.id === duePicker.taskId))) return undefined;
    const frame = requestAnimationFrame(() => setDuePicker(null));
    return () => cancelAnimationFrame(frame);
  }, [duePicker, readOnly, tasks]);

  useEffect(() => {
    if (duePicker?.source !== 'toolbar' || (isSelected && !isEditing && activeTaskId === duePicker.taskId)) return undefined;
    const frame = requestAnimationFrame(() => setDuePicker((current: any) => current?.source === 'toolbar' ? null : current));
    return () => cancelAnimationFrame(frame);
  }, [activeTaskId, duePicker, isEditing, isSelected]);

  const updateTitle = (value: any) => {
    if (!readOnly) updateItemData(item.id, (currentData: any) => ({ ...currentData, title: value }));
  };
  const focusTask = (taskId: any) => {
    if (readOnly) return;
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setActiveTaskId(taskId);
    setEditing(true);
  };
  const finishTaskEditor = (taskId: any) => {
    if (!activeTaskId || activeTaskId === taskId) {
      setEditing(false);
      if (itemPresentationActions?.getActiveItemPresentationKey() === ctx.itemPresentationKey) itemPresentationActions.setActiveItemPresentation(null);
    }
  };
  const closeDueDatePicker = useCallback((restoreFocus: any) => {
    const anchor = duePicker?.anchor;
    setDuePicker(null);
    if (restoreFocus) requestAnimationFrame(() => anchor?.focus?.({ preventScroll: true }));
  }, [duePicker]);
  const setTaskDue = (taskId: any, due: any) => {
    updateTask(taskId, (current: any) => {
      if (due == null) {
        if (!current.due && current.showDueDate === true) return current;
        const next = { ...current, showDueDate: true };
        delete next.due;
        return next;
      }
      return JSON.stringify(current.due) === JSON.stringify(due) && current.showDueDate === true
        ? current : { ...current, due, showDueDate: true };
    });
  };
  const requestTaskDeletion = async (taskIds: string[], { fallbackTask, showTitle = false }: any = {}) => {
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
    } catch (error: any) {
      setTaskDeleteError(error?.message || 'The task could not be deleted.');
      return false;
    }
  };
  const removeTask = async (taskId: any) => {
    const index = tasks.findIndex(task => task.id === taskId);
    if (index < 0) return;
    const fallback = tasks.length === 1 ? createTodoTask({ id: createId() }) : undefined;
    if (!await requestTaskDeletion([taskId], { fallbackTask: fallback })) return;
    const next = tasks.filter(task => task.id !== taskId);
    setActiveTaskId(next[Math.max(0, index - 1)]?.id || fallback?.id || null);
  };
  const removeFirstTaskAndFocusTitle = async (taskId: any) => {
    if (readOnly || typeof updateItemData !== 'function') return;
    if (!await requestTaskDeletion([taskId], { showTitle: true })) return;
    titleVisibilityRef.current = true;
    titleFocusRequestRef.current = true;
    setActiveTaskId(null);
    setEditing(false);
    requestAnimationFrame(() => {
      const titleInput: any = titleInputRef.current;
      if (!titleInput) return;
      titleInput.focus();
      const end = titleInput.value.length;
      titleInput.setSelectionRange(end, end);
    });
  };
  const handleTaskCompletionChange = (task: any, completed: any) => {
    if (readOnly) return;
    updateTask(task.id, (current: any) => ({ ...current, completed }));
  };
  const deleteCompletedTasks = async () => {
    if (readOnly || !deleteCompletedEnabled) {
      return;
    }
    const completedTaskIds = new Set<any>(tasks.filter(task => task.completed).map(task => task.id));
    const emptyTask = createTodoTask({ id: createId() });
    const fallbackTask = tasks.every(task => task.completed) ? emptyTask : undefined;
    if (!await requestTaskDeletion([...completedTaskIds], { fallbackTask })) return;
    if (activeTaskId && completedTaskIds.has(activeTaskId)) {
      setActiveTaskId(null);
      setEditing(false);
      if (itemPresentationActions?.getActiveItemPresentationKey() === ctx.itemPresentationKey) {
        itemPresentationActions.setActiveItemPresentation(null);
      }
    }
    if (duePicker && completedTaskIds.has(duePicker.taskId)) setDuePicker(null);
  };
  const addTaskAfter = (taskId: any, content: any = null) => {
    const newTask = createTodoTask({ id: createId() });
    const insertedTask = content ? { ...newTask, content } : newTask;
    save((current: any) => {
      const index = current.findIndex((task: any) => task.id === taskId);
      if (index < 0) return current;
      const previous = current[index];
      const next = [...current];
      next.splice(index + 1, 0, { ...insertedTask, depth: previous?.depth || 0 });
      return next;
    });
    setActiveTaskId(newTask.id);
    setEditing(true);
  };
  const splitTask = (taskId: any, leftContent: any, rightContent: any) => {
    const newTask = createTodoTask({ id: createId() });
    save((current: any) => {
      const index = current.findIndex((task: any) => task.id === taskId);
      if (index < 0) return current;
      const next = [...current];
      next[index] = { ...next[index], content: leftContent };
      next.splice(index + 1, 0, { ...newTask, depth: current[index]?.depth || 0, content: rightContent });
      return next;
    });
    setActiveTaskId(newTask.id);
    setEditing(true);
  };
  const changeDepth = (taskId: any, delta: any) => {
    updateTask(taskId, (task: any, current: any, index: any) => {
      const depth = task.depth || 0;
      const maxDepth = index === 0 ? 0 : (current[index - 1].depth || 0) + 1;
      if ((delta > 0 && depth >= maxDepth) || (delta < 0 && depth === 0)) return task;
      return { ...task, depth: Math.max(0, Math.min(maxDepth, depth + delta)) };
    });
  };
  const handleEmptyEnter = (task: any) => {
    if ((task.depth || 0) > 0) changeDepth(task.id, -1);
    else addTaskAfter(task.id);
  };
  const handleEmptyBackspace = (task: any) => {
    const index = tasks.findIndex(entry => entry.id === task.id);
    if (index < 0 || textFor(task).trim()) return;
    const depth = task.depth || 0;
    const hasChildren = (tasks[index + 1]?.depth || 0) > depth;
    let hasPreviousSibling = false;
    for (let previousIndex = index - 1; previousIndex >= 0; previousIndex -= 1) {
      const previousDepth = tasks[previousIndex].depth || 0;
      if (previousDepth < depth) break;
      if (previousDepth === depth) {
        hasPreviousSibling = true;
        break;
      }
    }
    let hasFollowingSibling = false;
    for (let nextIndex = index + 1; nextIndex < tasks.length; nextIndex += 1) {
      const nextDepth = tasks[nextIndex].depth || 0;
      if (nextDepth < depth) break;
      if (nextDepth === depth) {
        hasFollowingSibling = true;
        break;
      }
    }

    if (depth > 0 && !hasPreviousSibling && (hasChildren || !hasFollowingSibling)) {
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
  const classes = `relative border transition-[border-color,box-shadow] ${isBeingDragged && isOverValidDropTarget ? 'border-[var(--mila-card-border)] shadow-xl' : isSelected ? 'border-[var(--mila-card-border)] outline outline-2 outline-white shadow-lg' : 'border-[var(--mila-card-border)] shadow-sm'}`;

  return (
    <div ref={todoRootRef} className={classes} data-item-presentation-owner-id={item.id}
      onPointerDown={event => {
        if (event.target instanceof Element && !event.target.closest('[data-todo-task-id]')) setActiveTaskId(null);
      }}
      style={{ width: dimensions.width, minHeight: getDefaultItemDimensions('todo').height, backgroundColor: 'var(--mila-card-bg)' }}>
      {getItemAccentColor(item.data.color) && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: getItemAccentColor(item.data.color) }} />}
      {item.data.showTitle && (readOnly
        ? <div className="min-h-[46px] w-full whitespace-pre-wrap break-words px-6 pb-2 pt-[18px] text-ui-lg font-semibold leading-5" style={{ color: 'var(--mila-card-text)' }}>{item.data.title || ''}<span aria-hidden="true" className="inline-block w-0" /></div>
        : <TaskListTitleEditor ref={titleInputRef} value={item.data.title} ownerId={item.id}
          onChange={updateTitle}
          onEnter={() => focusTask(tasks[0]?.id)}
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
          }} />)}

      <div className={`${item.data.showTitle ? 'px-[22px] pb-[15px] pt-1' : 'px-[22px] py-[20px]'} flex flex-col gap-[7px]`}>
        {tasks.map(task => {
          const editing = !readOnly && isEditing && task.id === activeTask?.id;
          const style = { paddingInlineStart: `${(task.depth || 0) * 18}px` };
          return (
            <div key={task.id} data-todo-task-id={task.id} data-todo-owner-id={item.id}
              className="group/task todo-task-row relative flex min-h-5 items-start gap-[10px] rounded-ui-xs transition-all"
              style={style}>
              {readOnly ? <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-ui-xs border" style={{ borderColor: task.completed ? 'var(--mila-card-text)' : 'var(--mila-card-border)', backgroundColor: task.completed ? 'var(--mila-card-text)' : 'transparent', color: 'var(--mila-card-bg)' }} role="img" aria-label={task.completed ? 'Task complete' : 'Task incomplete'}>{task.completed && <span aria-hidden="true">✓</span>}</span>
                : <div className="mt-0.5"><TaskCheckbox checked={task.completed} onChange={(completed: any) => handleTaskCompletionChange(task, completed)} /></div>}
              <div className="min-w-0 flex-1" onPointerDown={event => { if (editing) event.stopPropagation(); }} onClick={() => {
                if (readOnly || editing) return;
                if (isSelected && activeTaskId === task.id) focusTask(task.id);
                else { setActiveTaskId(task.id); itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey); }
              }} onDoubleClick={event => event.stopPropagation()}>
                {editing ? <Suspense fallback={<div className="min-h-5" />}>
                  <NoteRichEditor mode="todo" itemPresentationKey={ctx.itemPresentationKey} recoveryTaskId={task.id} recoverySourceData={item.data} titleVisible={item.data.showTitle === true}
                    todoTaskClipboard={{ id: task.id, completed: task.completed === true, due: task.due,
                      showDueDate: getTodoTaskShowDueDate(task), showAssignments: getTodoTaskShowAssignments(task),
                      assignmentCopySource: ctx.taskAssignmentCopySource && Array.isArray(task.assigneeIds) && task.assigneeIds.length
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
                      } : null,
                      expectedTask: taskCutSnapshot(task) }}
                    todoTaskCutPending={taskCutPending}
                    createTodoTaskCutReference={({ content, completed }: any) => {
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
                    const current = tasks.find(entry => entry.id === task.id);
                    if (!current || JSON.stringify(contentFor(current)) === JSON.stringify(content)) return;
                    updateTask(task.id, (entry: any) => ({ ...entry, content }));
                  }} onSplit={(leftContent, rightContent) => splitTask(task.id, leftContent, rightContent)} onEmptyEnter={() => handleEmptyEnter(task)}
                  onIndent={() => changeDepth(task.id, 1)} onOutdent={() => changeDepth(task.id, -1)}
                  onEmptyBackspace={() => handleEmptyBackspace(task)} onFinish={() => finishTaskEditor(task.id)} onSetTitle={toggleTaskTitle}
                  onSetDueDate={anchor => openDueDatePicker(task.id, anchor)}
                  onTodoTaskCutFailure={(taskId, message) => setTaskCutError({ taskId, message })} />
                </Suspense> : <div role={readOnly ? undefined : 'button'} tabIndex={readOnly ? undefined : 0} className={`block min-h-5 w-full bg-transparent text-left text-sm leading-5 ${readOnly ? '' : 'cursor-text'}`}
                  style={{ color: task.completed || !textFor(task) ? 'var(--mila-card-placeholder)' : 'var(--mila-card-text)', textDecoration: task.completed ? 'line-through' : undefined }}
                  aria-label={textFor(task) || 'Empty task'}
                  onKeyDown={event => { if (!readOnly && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); focusTask(task.id); } }}>
                  {textFor(task) ? <NoteContentView data={{ content: contentFor(task) }} className="todo-task-content" /> : <span>Add a task...</span>}
                </div>}
                {taskCutError?.taskId === task.id && <div role="alert" className="mt-1 text-xs text-danger-text">{taskCutError.message}</div>}
                {getTodoTaskShowDueDate(task) && (task.due ? (() => {
                  const now = new Date(dueClock.minute);
                  const status = getTaskDueStatus(task.due, now, dueClock.timeZone);
                  const use24HourTime = ctx.use24HourTime === true;
                  const dueInstant = isValidTaskDue(task.due) && 'at' in task.due ? task.due.at : null;
                  const hasReminder = isValidTaskDue(task.due)
                    && task.due.reminder?.type !== undefined && task.due.reminder.type !== 'none';
                  const label = formatTaskDue(task.due, now, dueClock.timeZone, use24HourTime)
                    || (dueInstant
                      ? `Due ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', hourCycle: use24HourTime ? 'h23' : 'h12', timeZone: 'UTC' }).format(new Date(dueInstant))} UTC`
                      : 'Due date unavailable');
                  const colorName = status === 'due-past' ? 'red' : status === 'due-today' ? 'orange' : 'green';
                  return readOnly
                    ? <span className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-ui-xs leading-4" style={{ color: task.completed || status == null ? 'var(--mila-column-subtitle)' : NOTE_TEXT_COLORS[colorName] }}>{label}{hasReminder && <Bell size={11} aria-label="Reminder set" />}</span>
                    : <button type="button" data-task-due-trigger className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-ui-xs leading-4 focus-visible:outline focus-visible:outline-2" style={{ color: task.completed || status == null ? 'var(--mila-column-subtitle)' : NOTE_TEXT_COLORS[colorName] }} aria-label={`Change due date, ${label}${hasReminder ? ', reminder set' : ''}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openTaskDueDatePicker(task.id, event.currentTarget); }}>{label}{hasReminder && <Bell size={11} aria-hidden="true" />}</button>;
                })() : readOnly
                  ? <span className="mt-1 inline-flex rounded px-1 py-0.5 text-ui-xs leading-4" style={{ color: 'var(--mila-column-subtitle)' }}>Due date</span>
                  : <button type="button" data-task-due-trigger className="mt-1 inline-flex rounded px-1 py-0.5 text-ui-xs leading-4 focus-visible:outline focus-visible:outline-2" style={{ color: 'var(--mila-column-subtitle)' }} aria-label="Set due date" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openTaskDueDatePicker(task.id, event.currentTarget); }}>Due date</button>)}
                {getTodoTaskShowAssignments(task) && <TaskAssignmentControl
                  key={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}:${task.id}`}
                  taskId={task.id}
                  assigneeIds={task.assigneeIds}
                  showAssignments={getTodoTaskShowAssignments(task)}
                  onActivate={() => {
                    setActiveTaskId(task.id);
                    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
                  }}
                  canAssign={!taskCutPending && !isEditing && !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true
                    && typeof ctx.commentActions?.sendTaskAssignment === 'function'}
                  pending={taskCutPending || ctx.commentActions?.hasPending === true}
                  scopeKey={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}:${task.id}`}
                  onSetAssignees={(assigneeIds: any, showAssignments: any) => taskCutPending ? false : ctx.commentActions?.sendTaskAssignment?.({
                    itemId: ctx.columnId || item.id,
                    cardId: ctx.columnId ? item.id : undefined,
                    taskId: task.id,
                    assigneeIds,
                    ...(showAssignments !== undefined ? { showAssignments } : {})
                  })} />}
              </div>
              {!readOnly && <div className="mt-0.5 flex shrink-0 items-start gap-2 opacity-0 transition-opacity group-hover/task:opacity-100 group-focus-within/task:opacity-100" style={{ color: 'var(--mila-column-subtitle)' }}>
                <button type="button" aria-label={task.due ? 'Change due date' : 'Add due date'} title={task.due ? 'Change due date' : 'Add due date'} className="rounded focus-visible:outline focus-visible:outline-2" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openTaskDueDatePicker(task.id, event.currentTarget); }}><CalendarDays size={ICON_SIZE.sm} /></button>
                {task.completed && <button type="button" aria-label="Delete task" className="hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); removeTask(task.id); }}><Trash2 size={ICON_SIZE.md} strokeWidth={1.35} /></button>}
                {!taskCutPending && tasks.length > 1 && onCardDragStart && <button type="button" aria-label="Drag to reorder task" title="Drag to reorder" className="cursor-grab active:cursor-grabbing hover:opacity-100" style={{ touchAction: 'none' }} onPointerDown={event => { if (event.button === 0) onCardDragStart(event, item, task); }}><Menu size={ICON_SIZE.md} strokeWidth={1.35} /></button>}
              </div>}
              <AttachedComments item={item} ctx={{ ...ctx, taskCommentId: task.id }} />
            </div>
          );
        })}

        {taskDeleteError && <p role="alert" className="mt-2 text-xs text-danger-text">{taskDeleteError}</p>}

        {assignmentVisibilityError?.taskId === activeTaskId && isSelected && <p role="alert" className="mt-2 text-xs text-danger-text">
          {assignmentVisibilityError.message}
        </p>}

        {!readOnly && deleteCompletedEnabled && completedTaskCount > 0
          && (completedTaskCount >= 2 || (deleteCompletedSuggestionState.itemId === item.id && deleteCompletedSuggestionState.suggested))
          && !deleteCompletedDismissed && (
          <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
            Delete completed tasks?{' '}
            <button type="button" aria-label="Delete completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); deleteCompletedTasks(); }}>Yes</button>{' '}
            <button type="button" aria-label="Keep completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); updateItemData(item.id, (currentData: any) => currentData.deleteTasksDismissed === true ? currentData : { ...currentData, deleteTasksDismissed: true }); }}>No thanks</button>
          </div>
        )}

        {!readOnly && ctx.titleTodoLists !== false && (topLevelTaskCount > 1 || titleSuggestionState.visible)
          && titleSuggestionState.itemId === item.id && titleSuggestionState.visible
          && !hasTaskTitle && !item.data.titlePromptDismissed && (
          <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
            Add a title to this list?{' '}
            <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setTaskTitleVisible({ acknowledge: true }); }}>Yes</button>{' '}
            <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); updateItemData(item.id, (currentData: any) => ({ ...currentData, titlePromptDismissed: true })); }}>No thanks</button>
          </div>
        )}
      </div>

      {pickerTask && !readOnly && <Suspense fallback={null}><TaskDueDatePicker due={pickerTask.due} anchor={duePicker.anchor} use24HourTime={ctx.use24HourTime === true}
        onSave={(due: any) => setTaskDue(pickerTask.id, due)} onClose={closeDueDatePicker} /></Suspense>}

      {ctx.ownerPreviewReaction ? <OwnerPreviewItemReactionControl key={`owner-preview:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} /> : <ItemReactionControl key={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        itemId={item.id} containerId={ctx.columnId || null} reactions={item.data?.reactions}
        actorId={ctx.commentActions?.actorId}
        canReact={!readOnly && !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
        pending={ctx.commentActions?.hasPending === true}
        scopeKey={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        showAdd={false}
        onToggleReaction={(emoji: any) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />}
      <AttachedComments item={item} ctx={ctx} />
      {isSelected && onLinkStart && !readOnly && !(isBeingDragged && isOverValidDropTarget) && <LinkButton onPointerDown={onLinkStart} item={item} />}
    </div>
  );
}
