import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Menu, Trash2 } from 'lucide-react';
import { createId } from '../../../shared/id.js';
import { createTodoTask, getTodoTaskContent, getTodoTaskText, normalizeTodoDepths, normalizeTodoTasks } from '../../../shared/domain/todoContent.js';
import { getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry.js';
import NoteContentView from '../notes/NoteContentView.jsx';
import { LinkButton } from '../../tools/shared.jsx';
import { formatTaskDue, getTaskDueStatus, isValidTaskDue } from '../../../shared/domain/taskDueDate.js';
import { NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent.js';
import { useTaskDueClock } from './useTaskDueClock.js';
import TaskListTitleEditor from './TaskListTitleEditor.jsx';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext.js';
import { areItemColorsEqual, getItemAccentColor } from '../../../shared/domain/itemColor.js';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor.jsx'));
const TaskDueDatePicker = lazy(() => import('./TaskDueDatePicker.jsx'));

function TaskCheckbox({ checked, onChange }) {
  return (
    <button type="button" aria-label={checked ? 'Mark task incomplete' : 'Mark task complete'} aria-pressed={checked}
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[2px] border transition-colors"
      style={{ borderColor: checked ? 'var(--mila-card-text)' : 'var(--mila-card-border)', backgroundColor: checked ? 'var(--mila-card-text)' : 'transparent' }}
      onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onChange(!checked); }}>
      {checked && <svg width="11" height="9" viewBox="0 0 11 9" fill="none" aria-hidden="true"><path d="M1.5 4.5 4.2 7 9.5 1.5" stroke="var(--mila-card-bg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </button>
  );
}

const contentFor = task => getTodoTaskContent(task) || { type: 'doc', content: [{ type: 'paragraph' }] };
const textFor = task => getTodoTaskText(task);

export function TodoCard({ item, ctx }) {
  const {
    isSelected, isEditing, setEditing, isBeingDragged, isOverValidDropTarget,
    updateItemData, onLinkStart, onCardDragStart, readOnly
  } = ctx;
  const dimensions = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [duePicker, setDuePicker] = useState(null);
  const [deleteCompletedPrompt, setDeleteCompletedPrompt] = useState(null);
  const [emptyTaskId] = useState(() => createId());
  const titleInputRef = useRef(null);
  const titleVisibilityRef = useRef(item.data.showTitle === true);
  const titleFocusRequestRef = useRef(false);
  const itemPresentationActions = useOptionalItemPresentationActions();
  const itemPresentationCallbacksRef = useRef(null);
  const tasks = useMemo(() => {
    const normalized = normalizeTodoTasks(item.data.tasks);
    if (normalized?.length) return normalized;
    return [createTodoTask({ id: emptyTaskId })];
  }, [emptyTaskId, item.data.tasks]);
  const deleteCompletedEnabled = ctx.deleteCompletedTasks !== false;
  const dueClock = useTaskDueClock(tasks.some(task => Boolean(task.due)));
  const activeTask = tasks.find(task => task.id === activeTaskId) || tasks[0];
  const pickerTask = duePicker && tasks.find(task => task.id === duePicker.taskId);
  const save = useCallback((transform) => {
    if (readOnly || typeof updateItemData !== 'function') return;
    updateItemData(item.id, currentData => {
      const currentTasks = normalizeTodoTasks(currentData?.tasks);
      const baseTasks = currentTasks?.length ? currentTasks : [createTodoTask({ id: emptyTaskId })];
      const transformed = transform(baseTasks);
      if (transformed === baseTasks) return currentData;
      const nextTasks = normalizeTodoDepths(transformed);
      return { ...currentData, tasks: nextTasks };
    });
  }, [emptyTaskId, item.id, readOnly, updateItemData]);
  const updateTask = useCallback((taskId, transform) => {
    save(current => {
      const index = current.findIndex(task => task.id === taskId);
      if (index < 0) return current;
      const updatedTask = transform(current[index], current, index);
      if (updatedTask === current[index]) return current;
      return current.map((task, taskIndex) => taskIndex === index ? updatedTask : task);
    });
  }, [save]);
  const setTaskTitleVisible = useCallback(() => {
    if (readOnly) return;
    if (titleVisibilityRef.current) {
      titleInputRef.current?.focus();
      return;
    }
    titleVisibilityRef.current = true;
    titleFocusRequestRef.current = true;
    updateItemData(item.id, currentData => ({ ...currentData, showTitle: true }));
  }, [item.id, readOnly, updateItemData]);

  const setTaskAccent = useCallback(color => {
    if (readOnly) return;
    updateItemData(item.id, currentData => {
      if (areItemColorsEqual(currentData.color, color)) return currentData;
      return { ...currentData, color };
    });
  }, [item.id, readOnly, updateItemData]);

  const toggleTaskTitle = useCallback(() => {
    if (readOnly) return;
    const nextVisible = !titleVisibilityRef.current;
    titleVisibilityRef.current = nextVisible;
    titleFocusRequestRef.current = nextVisible;
    updateItemData(item.id, currentData => ({ ...currentData, showTitle: !currentData.showTitle }));
    if (!nextVisible) itemPresentationActions?.setActiveItemPresentation(null);
    setEditing(false);
  }, [item.id, readOnly, setEditing, itemPresentationActions, updateItemData]);

  const itemPresentationEntry = useMemo(() => ({
    type: 'todo',
    itemId: item.id,
    containerId: ctx.columnId || null,
    toggleTitle: () => itemPresentationCallbacksRef.current?.toggleTitle?.(),
    setAccent: color => itemPresentationCallbacksRef.current?.setAccent?.(color)
  }), [ctx.columnId, item.id]);

  useLayoutEffect(() => {
    itemPresentationCallbacksRef.current = {
      toggleTitle: toggleTaskTitle,
      setAccent: setTaskAccent
    };
  }, [setTaskAccent, toggleTaskTitle]);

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
    if (!deleteCompletedPrompt) return;
    const triggerTaskStillCompleted = deleteCompletedPrompt.itemId === item.id
      && tasks.some(task => task.id === deleteCompletedPrompt.taskId && task.completed);
    if (!readOnly && deleteCompletedEnabled && triggerTaskStillCompleted) return undefined;
    const frame = requestAnimationFrame(() => {
      setDeleteCompletedPrompt(current => current?.itemId === deleteCompletedPrompt.itemId
        && current?.taskId === deleteCompletedPrompt.taskId ? null : current);
    });
    return () => cancelAnimationFrame(frame);
  }, [deleteCompletedEnabled, deleteCompletedPrompt, item.id, readOnly, tasks]);

  const updateTitle = value => {
    if (!readOnly) updateItemData(item.id, currentData => ({ ...currentData, title: value }));
  };
  const focusTask = taskId => {
    if (readOnly) return;
    itemPresentationActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setActiveTaskId(taskId);
    setEditing(true);
  };
  const finishTaskEditor = taskId => {
    if (!activeTaskId || activeTaskId === taskId) {
      setEditing(false);
      if (itemPresentationActions?.getActiveItemPresentationKey() === ctx.itemPresentationKey) itemPresentationActions.setActiveItemPresentation(null);
    }
  };
  const openDueDatePicker = (taskId, anchor) => {
    if (readOnly || !anchor) return;
    setDuePicker({ taskId, anchor });
  };
  const closeDueDatePicker = useCallback(restoreFocus => {
    const anchor = duePicker?.anchor;
    setDuePicker(null);
    if (restoreFocus) requestAnimationFrame(() => anchor?.focus?.({ preventScroll: true }));
  }, [duePicker]);
  const setTaskDue = (taskId, due) => {
    updateTask(taskId, current => {
      if (due == null) {
        if (!current.due) return current;
        const next = { ...current };
        delete next.due;
        return next;
      }
      return JSON.stringify(current.due) === JSON.stringify(due) ? current : { ...current, due };
    });
  };
  const removeTask = taskId => {
    const index = tasks.findIndex(task => task.id === taskId);
    const fallback = createTodoTask({ id: createId() });
    save(current => {
      const currentIndex = current.findIndex(task => task.id === taskId);
      if (currentIndex < 0) return current;
      if (current.length === 1) return [fallback];
      return current.filter(task => task.id !== taskId);
    });
    const next = tasks.filter(task => task.id !== taskId);
    setActiveTaskId(next[Math.max(0, index - 1)]?.id || fallback.id);
  };
  const handleTaskCompletionChange = (task, completed) => {
    if (readOnly) return;
    if (completed && !task.completed && deleteCompletedEnabled) {
      setDeleteCompletedPrompt({ itemId: item.id, taskId: task.id });
    }
    updateTask(task.id, current => ({ ...current, completed }));
  };
  const deleteCompletedTasks = () => {
    if (readOnly || !deleteCompletedEnabled) {
      setDeleteCompletedPrompt(null);
      return;
    }
    const completedTaskIds = new Set(tasks.filter(task => task.completed).map(task => task.id));
    if (activeTaskId && completedTaskIds.has(activeTaskId)) {
      setActiveTaskId(null);
      setEditing(false);
      if (itemPresentationActions?.getActiveItemPresentationKey() === ctx.itemPresentationKey) {
        itemPresentationActions.setActiveItemPresentation(null);
      }
    }
    if (duePicker && completedTaskIds.has(duePicker.taskId)) setDuePicker(null);
    const emptyTask = createTodoTask({ id: createId() });
    save(current => {
      const remaining = current.filter(task => !task.completed);
      if (remaining.length === current.length) return current;
      return remaining.length ? remaining : [emptyTask];
    });
    setDeleteCompletedPrompt(null);
  };
  const addTaskAfter = (taskId, content = null) => {
    const newTask = createTodoTask({ id: createId() });
    const insertedTask = content ? { ...newTask, content } : newTask;
    save(current => {
      const index = current.findIndex(task => task.id === taskId);
      if (index < 0) return current;
      const previous = current[index];
      const next = [...current];
      next.splice(index + 1, 0, { ...insertedTask, depth: previous?.depth || 0 });
      return next;
    });
    setActiveTaskId(newTask.id);
    setEditing(true);
  };
  const splitTask = (taskId, leftContent, rightContent) => {
    const newTask = createTodoTask({ id: createId() });
    save(current => {
      const index = current.findIndex(task => task.id === taskId);
      if (index < 0) return current;
      const next = [...current];
      next[index] = { ...next[index], content: leftContent };
      next.splice(index + 1, 0, { ...newTask, depth: current[index]?.depth || 0, content: rightContent });
      return next;
    });
    setActiveTaskId(newTask.id);
    setEditing(true);
  };
  const changeDepth = (taskId, delta) => {
    updateTask(taskId, (task, current, index) => {
      const depth = task.depth || 0;
      const maxDepth = index === 0 ? 0 : (current[index - 1].depth || 0) + 1;
      if ((delta > 0 && depth >= maxDepth) || (delta < 0 && depth === 0)) return task;
      return { ...task, depth: Math.max(0, Math.min(maxDepth, depth + delta)) };
    });
  };
  const handleEmptyEnter = task => {
    if ((task.depth || 0) > 0) changeDepth(task.id, -1);
    else addTaskAfter(task.id);
  };
  const handleEmptyBackspace = task => {
    const index = tasks.findIndex(entry => entry.id === task.id);
    if (index > 0 || tasks.length > 1) {
      removeTask(task.id);
      return;
    }
    if (ctx.onDelete) ctx.onDelete();
    else setEditing(false);
  };
  const classes = `relative border transition-[border-color,box-shadow] ${isBeingDragged && isOverValidDropTarget ? 'border-[var(--mila-card-border)] shadow-xl' : isSelected ? 'border-[var(--mila-card-border)] outline outline-2 outline-white shadow-lg' : 'border-[var(--mila-card-border)] shadow-sm'}`;

  return (
    <div className={classes} data-item-presentation-owner-id={item.id} style={{ width: dimensions.width, minHeight: getDefaultItemDimensions('todo').height, backgroundColor: 'var(--mila-card-bg)' }}>
      {getItemAccentColor(item.data.color) && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: getItemAccentColor(item.data.color) }} />}
      {item.data.showTitle && (readOnly
        ? <div className="min-h-[46px] w-full whitespace-pre-wrap break-words px-6 pb-2 pt-[18px] text-[15px] font-semibold leading-5" style={{ color: 'var(--mila-card-text)' }}>{item.data.title || ''}<span aria-hidden="true" className="inline-block w-0" /></div>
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
              className="group/task todo-task-row relative flex min-h-5 items-start gap-[10px] rounded-[2px] transition-all"
              style={style}>
              {readOnly ? <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[2px] border" style={{ borderColor: task.completed ? 'var(--mila-card-text)' : 'var(--mila-card-border)', backgroundColor: task.completed ? 'var(--mila-card-text)' : 'transparent', color: 'var(--mila-card-bg)' }} role="img" aria-label={task.completed ? 'Task complete' : 'Task incomplete'}>{task.completed && <span aria-hidden="true">✓</span>}</span>
                : <div className="mt-0.5"><TaskCheckbox checked={task.completed} onChange={completed => handleTaskCompletionChange(task, completed)} /></div>}
              <div className="min-w-0 flex-1" onPointerDown={event => event.stopPropagation()} onClick={() => { if (!readOnly && !editing) focusTask(task.id); }} onDoubleClick={event => event.stopPropagation()}>
                {editing ? <Suspense fallback={<div className="min-h-5" />}>
                  <NoteRichEditor mode="todo" itemPresentationKey={ctx.itemPresentationKey} titleVisible={item.data.showTitle === true} data={{ content: contentFor(task) }} onChange={content => {
                    const current = tasks.find(entry => entry.id === task.id);
                    if (!current || JSON.stringify(contentFor(current)) === JSON.stringify(content)) return;
                    updateTask(task.id, entry => ({ ...entry, content }));
                  }} onSplit={(leftContent, rightContent) => splitTask(task.id, leftContent, rightContent)} onEmptyEnter={() => handleEmptyEnter(task)}
                  onIndent={() => changeDepth(task.id, 1)} onOutdent={() => changeDepth(task.id, -1)}
                  onEmptyBackspace={() => handleEmptyBackspace(task)} onFinish={() => finishTaskEditor(task.id)} onSetTitle={toggleTaskTitle}
                  onSetDueDate={anchor => openDueDatePicker(task.id, anchor)} />
                </Suspense> : <div role={readOnly ? undefined : 'button'} tabIndex={readOnly ? undefined : 0} className={`block min-h-5 w-full bg-transparent text-left text-sm leading-5 ${readOnly ? '' : 'cursor-text'}`}
                  style={{ color: task.completed || !textFor(task) ? 'var(--mila-card-placeholder)' : 'var(--mila-card-text)', textDecoration: task.completed ? 'line-through' : undefined }}
                  aria-label={textFor(task) || 'Empty task'} onClick={() => focusTask(task.id)} onPointerDown={event => event.stopPropagation()}
                  onKeyDown={event => { if (!readOnly && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); focusTask(task.id); } }}>
                  {textFor(task) ? <NoteContentView data={{ content: contentFor(task) }} className="todo-task-content" /> : <span>Add a task...</span>}
                </div>}
                {task.due && (() => {
                  const now = new Date(dueClock.minute);
                  const status = getTaskDueStatus(task.due, now, dueClock.timeZone);
                  const use24HourTime = ctx.use24HourTime === true;
                  const label = formatTaskDue(task.due, now, dueClock.timeZone, use24HourTime)
                    || (isValidTaskDue(task.due) && task.due.at
                      ? `Due ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', hourCycle: use24HourTime ? 'h23' : 'h12', timeZone: 'UTC' }).format(new Date(task.due.at))} UTC`
                      : 'Due date unavailable');
                  const colorName = status === 'due-past' ? 'red' : status === 'due-today' ? 'orange' : 'green';
                  return readOnly
                    ? <span className="mt-1 inline-flex rounded px-1 py-0.5 text-[11px] leading-4" style={{ color: task.completed || status == null ? 'var(--mila-column-subtitle)' : NOTE_TEXT_COLORS[colorName] }}>{label}</span>
                    : <button type="button" className="mt-1 inline-flex rounded px-1 py-0.5 text-[11px] leading-4 focus-visible:outline focus-visible:outline-2" style={{ color: task.completed || status == null ? 'var(--mila-column-subtitle)' : NOTE_TEXT_COLORS[colorName] }} aria-label={`Change due date, ${label}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openDueDatePicker(task.id, event.currentTarget); }}>{label}</button>;
                })()}
              </div>
              {!readOnly && <div className="mt-0.5 flex shrink-0 items-start gap-2 opacity-0 transition-opacity group-hover/task:opacity-100 group-focus-within/task:opacity-100" style={{ color: 'var(--mila-column-subtitle)' }}>
                <button type="button" aria-label={task.due ? 'Change due date' : 'Add due date'} title={task.due ? 'Change due date' : 'Add due date'} className="rounded focus-visible:outline focus-visible:outline-2" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); openDueDatePicker(task.id, event.currentTarget); }}><CalendarDays size={13} /></button>
                {task.completed && <button type="button" aria-label="Delete task" className="hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); removeTask(task.id); }}><Trash2 size={15} strokeWidth={1.35} /></button>}
                {tasks.length > 1 && onCardDragStart && <button type="button" aria-label="Drag to reorder task" title="Drag to reorder" className="cursor-grab active:cursor-grabbing hover:opacity-100" style={{ touchAction: 'none' }} onPointerDown={event => { if (event.button === 0) onCardDragStart(event, item, task); }}><Menu size={15} strokeWidth={1.35} /></button>}
              </div>}
            </div>
          );
        })}

        {!readOnly && deleteCompletedEnabled
          && deleteCompletedPrompt?.itemId === item.id
          && tasks.some(task => task.id === deleteCompletedPrompt.taskId && task.completed) && (
          <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
            Delete completed tasks?{' '}
            <button type="button" aria-label="Delete completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); deleteCompletedTasks(); }}>Yes</button>{' '}
            <button type="button" aria-label="Keep completed tasks" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setDeleteCompletedPrompt(null); }}>No thanks</button>
          </div>
        )}

        {!readOnly && ctx.titleTodoLists !== false && tasks.length > 1 && !item.data.showTitle && !String(item.data.title || '').trim() && !item.data.titlePromptDismissed && (
          <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
            Add a title to this list?{' '}
            <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setTaskTitleVisible(); }}>Yes</button>{' '}
            <button type="button" className="ml-1 underline underline-offset-2 hover:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); updateItemData(item.id, currentData => ({ ...currentData, titlePromptDismissed: true })); }}>No thanks</button>
          </div>
        )}
      </div>

      {pickerTask && !readOnly && <Suspense fallback={null}><TaskDueDatePicker due={pickerTask.due} anchor={duePicker.anchor} use24HourTime={ctx.use24HourTime === true}
        onSave={due => setTaskDue(pickerTask.id, due)} onClose={closeDueDatePicker} /></Suspense>}

      {isSelected && onLinkStart && !readOnly && !(isBeingDragged && isOverValidDropTarget) && <LinkButton onPointerDown={onLinkStart} item={item} />}
    </div>
  );
}
