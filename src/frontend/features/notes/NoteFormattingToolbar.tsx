import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AlignCenter, Bold, CalendarDays, Code2, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered, Minus, Plus, Strikethrough, Type, Underline, Users } from 'lucide-react';
import { isSafeNoteLink } from '../../../shared/domain/noteContent';
import { useEditorRevision } from './useNoteEditing';
import SidebarActionControl from '../../components/SidebarActionControl';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import TaskListTitleButton from '../../../cards/todo/TaskListTitleButton';
import TextMarkPalette from './TextMarkPalette';
import { uiPx, ICON_SIZE } from '../../lib/uiScale';
import DocumentInsertMenu from '../../../cards/document/DocumentInsertMenu';
import { usePopupPosition } from '../../hooks/usePopupPosition';

import NoteToolbarMore from './NoteToolbarMore';
import { useDismissNoteToolbarPopup, useNoteToolbarPopup } from './noteToolbarPopups';

import { NoteToolbarPopupScope } from './NoteToolbarPopupScope';

const styleOptions = [
  ['Large heading', 'heading', 1],
  ['Normal heading', 'heading', 2],
  ['Normal text', 'paragraph', 'normal'],
  ['Small text', 'small', null],
  ['Code block', 'codeBlock', null],
  ['Callout', 'callout', null],
  ['Quote block', 'blockquote', null]
];

const actions = [
  { label: 'Bold', icon: Bold, run: (editor: any) => editor.chain().focus().toggleBold().run(), active: (editor: any) => editor.isActive('bold') },
  { label: 'Italic', icon: Italic, run: (editor: any) => editor.chain().focus().toggleItalic().run(), active: (editor: any) => editor.isActive('italic') },
  { label: 'Strikethrough', icon: Strikethrough, run: (editor: any) => editor.chain().focus().toggleStrike().run(), active: (editor: any) => editor.isActive('strike') },
  { label: 'Underline', icon: Underline, run: (editor: any) => editor.chain().focus().toggleUnderline().run(), active: (editor: any) => editor.isActive('underline') },
  { label: 'Bulleted list', icon: List, run: (editor: any) => editor.chain().focus().toggleBulletList().run(), active: (editor: any) => editor.isActive('bulletList') },
  { label: 'Numbered list', icon: ListOrdered, run: (editor: any) => editor.chain().focus().toggleOrderedList().run(), active: (editor: any) => editor.isActive('orderedList') },
  { label: 'Align center', icon: AlignCenter, run: (editor: any) => editor.chain().focus().setTextAlign(editor.isActive({ textAlign: 'center' }) ? 'left' : 'center').run(), active: (editor: any) => editor.isActive({ textAlign: 'center' }) },
  { label: 'Inline code', icon: Code2, run: (editor: any) => editor.chain().focus().toggleCode().run(), active: (editor: any) => editor.isActive('code') },
  { label: 'Indent', icon: Plus, run: (editor: any) => editor.chain().focus().sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run(), active: () => false },
  { label: 'Outdent', icon: Minus, run: (editor: any) => editor.chain().focus().liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run(), active: () => false }
];

function applyStyle(editor: any, type: any, value: any) {
  const style = type === 'heading' ? `heading${value}` : type === 'paragraph' ? 'normal' : type;
  editor.chain().focus().setNoteTextStyle(style).run();
}

const STYLE_LABELS: [string, Record<string, unknown> | undefined, string][] = [
  ['heading', { level: 1 }, 'Large heading'],
  ['heading', { level: 2 }, 'Normal heading'],
  ['codeBlock', undefined, 'Code block'],
  ['callout', undefined, 'Callout'],
  ['blockquote', undefined, 'Quote block'],
  ['paragraph', { size: 'small' }, 'Small text'],
];

function getCurrentStyleLabel(editor: any) {
  const match = STYLE_LABELS.find(([name, attrs]) => (attrs ? editor.isActive(name, attrs) : editor.isActive(name)));
  return match ? match[2] : 'Normal text';
}

function applyEditorMarkColor(editor: any, mode: any, mark: any, color: any) {
  const chain = editor.chain().focus();
  const opposite = mark === 'highlight' ? 'textColor' : 'highlight';
  const activeName = editor.getAttributes(mark)?.color || null;
  const isTable = mode === 'table';
  if (isTable && mark === 'highlight' && color === activeName) chain.unsetMark(mark);
  else if (color == null) chain.unsetMark(mark);
  else chain.setMark(mark, { color });
  if (isTable && (color != null || mark === 'textColor')) chain.unsetMark(opposite);
  chain.run();
}

function StyleMenuContent({ editor, mode, onStyle, onMarkColor }: any) {
  return <>
    {mode !== 'todo' && mode !== 'table' && styleOptions.map(([label, type, value]) => <ContextMenuRow key={label} onPointerDown={(event: any) => event.preventDefault()} onClick={() => onStyle(type, value)}>{label}</ContextMenuRow>)}
    {mode !== 'table' && <ContextMenuDivider />}
    <TextMarkPalette variant={mode === 'table' ? 'table' : 'note'} textColor={editor.isActive('textColor') ? editor.getAttributes('textColor').color : null}
      highlight={editor.isActive('highlight') ? editor.getAttributes('highlight').color : null}
      onTextColor={(color: any) => onMarkColor('textColor', color)}
      onHighlight={(color: any) => onMarkColor('highlight', color)} />
  </>;
}

function LinkMenuContent({ editor, inputRef, value, error, onChange, onSave, onClose }: any) {
  return <div className="p-3" role="group" aria-label="Link address">
    <label className="mb-1 block text-xs font-semibold" htmlFor="note-link-address">Link address</label>
    <input id="note-link-address" ref={inputRef} value={value} onChange={event => onChange(event.target.value)} className="w-full rounded border px-2 py-1 text-sm" style={{ color: 'var(--mila-ctx-text)', background: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-divider)' }} />
    {error && <div className="mt-1 text-xs text-danger-text" role="alert">{error}</div>}
    <div className="mt-2 flex justify-end gap-2">
      {editor.isActive('link') && <button type="button" className="px-2 py-1 text-xs" onPointerDown={event => event.preventDefault()} onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>Remove</button>}
      <button type="button" className="rounded px-2 py-1 text-xs font-semibold" style={{ background: 'var(--mila-ctx-hover)' }} onPointerDown={event => event.preventDefault()} onClick={onSave}>Apply</button>
    </div>
  </div>;
}

export function TableEditorFormatMenu({ editor, openLink, onClose }: { editor: any; openLink: boolean; onClose: () => void }) {
  useEditorRevision(editor);
  const [editingLink, setEditingLink] = useState(openLink);
  const [value, setValue] = useState(() => editor.getAttributes('link')?.href || '');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const showLink = openLink || editingLink;
  useLayoutEffect(() => {
    if (showLink) inputRef.current?.focus();
  }, [showLink]);
  const saveLink = () => {
    const href = value.trim();
    if (href && !isSafeNoteLink(href)) {
      setError('Enter a valid http, https, or email link.');
      return;
    }
    const chain = editor.chain().focus().extendMarkRange('link');
    if (href) chain.setLink({ href }).run();
    else chain.unsetLink().run();
    onClose();
  };
  return <>
    {actions.map(({ label, icon: Icon, run, active }) => <ContextMenuRow key={label} role="menuitemcheckbox" aria-checked={active(editor)}
      onPointerDown={(event: React.PointerEvent) => event.preventDefault()} onClick={() => { run(editor); onClose(); }}>
      <Icon size={ICON_SIZE.md} aria-hidden="true" />{label}
    </ContextMenuRow>)}
    <ContextMenuRow aria-expanded={showLink} onClick={() => setEditingLink(true)}><Link2 size={ICON_SIZE.md} aria-hidden="true" />Link</ContextMenuRow>
    {showLink && <div onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Enter' && event.target === inputRef.current && !event.nativeEvent.isComposing) {
        event.preventDefault();
        saveLink();
      }
    }}>
      <LinkMenuContent editor={editor} inputRef={inputRef} value={value} error={error}
        onChange={(next: string) => { setValue(next); setError(''); }} onSave={saveLink} onClose={onClose} />
    </div>}
    <ContextMenuDivider />
    <StyleMenuContent editor={editor} mode="table" onMarkColor={(mark: string, color: string | null) => {
      applyEditorMarkColor(editor, 'table', mark, color);
      onClose();
    }} />
  </>;
}

const PRIMARY_ORDER = ['Bold', 'Italic', 'Strikethrough', 'Bulleted list', 'Numbered list', 'Align center', 'Link', 'Comment'];
const CAPTION_ORDER = ['Bold', 'Italic', 'Strikethrough', 'Underline', 'Link', 'Align center'];
const RAIL_PRIORITY = ['Bold', 'Italic', 'Bulleted list', 'Comment', 'Numbered list', 'Align center', 'Link', 'Strikethrough'];
const OVERFLOW_ORDER = ['Inline code', 'Underline', 'Strikethrough', 'Align center', 'Link', 'Numbered list', 'Bulleted list', 'Italic', 'Bold', 'Comment', 'Indent', 'Outdent'];
const TODO_ACTION_LABELS = ['Bold', 'Italic', 'Strikethrough', 'Underline', 'Inline code', 'Link'];
const SHORT_HEIGHT = 600;

type RailLayout = { compact: boolean; short: boolean; rows: number; available: number };

const TODO_LABEL_ORDER = ['Color', 'Title', 'Reactions', 'Due date', 'Assign', 'Labels', 'Insert'] as const;
type TodoLabel = typeof TODO_LABEL_ORDER[number];
type TodoRailControls = Partial<Record<TodoLabel, ReactNode>>;

function todoRailActions(layout: RailLayout, labels: readonly TodoLabel[], icons: readonly string[]) {
  const size = layout.compact ? { label: 55, icon: 40, more: 24 } : { label: 64, icon: 49, more: 33 };
  const entries = [...labels, ...icons];
  let remaining = layout.available - size.more;
  return entries.filter((label, index) => {
    remaining -= index < labels.length ? size.label - (label === 'Color' ? 3 : 0) : size.icon;
    return remaining >= -1;
  });
}

function primaryActions({ compact, short, rows }: RailLayout, hasComment: boolean, caption: boolean) {
  if (caption) return CAPTION_ORDER.slice(0, rows);
  const available = RAIL_PRIORITY.filter(label => (
    (label !== 'Comment' || hasComment)
      && (label !== 'Strikethrough' || !compact)
  ));
  const visible = new Set(available.slice(0, short ? Math.min(rows, 4) : rows));
  return PRIMARY_ORDER.filter(label => visible.has(label));
}

function useFormattingRailLayout(
  rail: RefObject<HTMLDivElement | null>,
  heading: RefObject<HTMLDivElement | null>,
  todo: boolean,
  caption: boolean,
  hasComment: boolean,
  todoLabels: readonly TodoLabel[],
  todoIcons: readonly string[]
) {
  const [layout, setLayout] = useState<RailLayout>({ compact: false, short: false, rows: PRIMARY_ORDER.length, available: Infinity });
  useLayoutEffect(() => {
    const element = rail.current;
    const header = heading.current;
    if (!element || !header) return;
    const pane = element.closest<HTMLElement>('.mila-sidebar-pane, .mila-document-editor-tools');
    const sidebar = element.closest<HTMLElement>('.mila-responsive-sidebar[data-toolbar-size]');
    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      const compact = sidebar?.dataset.toolbarSize === 'small';
      const short = compact && height <= SHORT_HEIGHT;
      const scale = Number.parseFloat(getComputedStyle(element).getPropertyValue('--mila-ui-scale')) || 1;
      const next = { compact, short, rows: PRIMARY_ORDER.length, available: 0 };
      const viewportBottom = height + (viewport?.offsetTop ?? 0);
      const paneBox = pane?.getBoundingClientRect();
      // Include controls before the rail, even when the pane is scrolled.
      const railTop = element.getBoundingClientRect().top + (pane?.scrollTop ?? 0);
      const padding = pane ? getComputedStyle(pane) : null;
      const paddingBottom = Number.parseFloat(padding?.paddingBottom || '0') || 0;
      const available = Math.min(paneBox?.bottom ?? viewportBottom, viewportBottom) - railTop - paddingBottom;
      next.available = Math.floor(available / scale);
      // Use the measured header, adjusting its two possible labeled rows if the density changes.
      const wasCompact = element.hasAttribute('data-compact');
      const labeledRows = header.querySelectorAll('.mila-editor-tool-labeled').length;
      const densityChange = compact === wasCompact ? 0 : (compact ? -9 : 9) * scale * labeledRows;
      const used = header.offsetHeight + densityChange + (compact ? 24 : 33) * scale;
      next.rows = Math.max(0, Math.floor((available - used) / ((compact ? 40 : 49) * scale)));
      const active = document.activeElement?.closest('[data-note-rail-action]');
      const action = active?.getAttribute('data-note-rail-action');
      const visibleActions = todo ? todoRailActions(next, todoLabels, todoIcons) : primaryActions(next, hasComment, caption);
      if (active && action && element.contains(active) && !visibleActions.includes(action)) {
        element.querySelector<HTMLElement>('[data-note-more-trigger]')?.focus({ preventScroll: true });
      }
      setLayout(previous => previous.compact === compact && previous.short === short && previous.rows === next.rows && (!todo || previous.available === next.available) ? previous : next);
    };
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    if (pane) observer?.observe(pane);
    observer?.observe(header);
    const densityObserver = sidebar && typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
    if (sidebar) densityObserver?.observe(sidebar, { attributes: true, attributeFilter: ['data-toolbar-size'] });
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      densityObserver?.disconnect();
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
    };
  }, [caption, rail, heading, todo, hasComment, todoLabels, todoIcons]);
  return layout;
}

function StyleTriggerButton({ isTodo, currentStyle, expanded, menuId, onOpen }: any) {
  return <button
    type="button"
    aria-label={`${isTodo ? 'Task text style' : 'Text style'}: ${currentStyle}`}
    aria-haspopup="menu"
    aria-expanded={expanded}
    aria-controls={expanded ? menuId : undefined}
    className="mila-editor-tool mila-editor-tool-labeled"
    onPointerDown={event => event.preventDefault()}
    onClick={event => onOpen('style', event)}
    title="Text style"
  ><Type size={ICON_SIZE.lg} strokeWidth={1.8} /><span>Text style</span></button>;
}

export default function NoteFormattingToolbar(props: FormattingToolbarProps) {
  const hasScope = Boolean(useDismissNoteToolbarPopup());
  return !hasScope
    ? <NoteToolbarPopupScope><FormattingControls {...props} /></NoteToolbarPopupScope>
    : <FormattingControls {...props} />;
}

type FormattingToolbarProps = {
  editor: any;
  mode?: string;
  onSetTitle?: () => void;
  titleVisible?: boolean;
  onSetDueDate?: (anchor: HTMLElement) => void;
  portalZIndex?: number;
  shortcutPriority?: boolean;
  showInsert?: boolean;
  moreActions?: ReactNode;
  commentAction?: ReactNode;
  todoControls?: TodoRailControls;
  taskActions?: {
    dueVisible?: boolean;
    onAssign?: (() => void) | null;
    onIndent?: (() => void) | null;
    onOutdent?: (() => void) | null;
    disabled?: boolean;
    assignmentPending?: boolean;
  };
};

function FormattingControls({ editor, mode = 'note', onSetTitle, titleVisible = false, onSetDueDate, portalZIndex = 100, shortcutPriority = false, showInsert = false, moreActions, commentAction, todoControls, taskActions }: FormattingToolbarProps) {
  useEditorRevision(editor);
  const menuId = useId();
  const [openMenu, setOpenMenu] = useState<'style' | 'link' | null>(null);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const dismissPopup = useDismissNoteToolbarPopup();
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState('');
  const anchorRef = useRef<any>(null);
  const menuRef = useRef<any>(null);
  const linkInputRef = useRef<any>(null);
  const restoreRef = useRef<any>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const isTodo = mode === 'todo';
  const isCaption = mode === 'link-caption';
  const hasTodoColor = Boolean(todoControls?.Color);
  const hasTodoReactions = Boolean(todoControls?.Reactions);
  const hasTodoLabels = Boolean(todoControls?.Labels);
  const hasComment = Boolean(commentAction);
  const todoLabels = useMemo(() => isTodo ? TODO_LABEL_ORDER.filter(label =>
    label === 'Title' || label === 'Due date' || label === 'Assign' || label === 'Insert'
    || (label === 'Color' && hasTodoColor)
    || (label === 'Reactions' && hasTodoReactions)
    || (label === 'Labels' && hasTodoLabels)) : [],
  [isTodo, hasTodoColor, hasTodoReactions, hasTodoLabels]);
  const todoIcons = useMemo(() => isTodo ? ['Indent', 'Outdent', ...(hasComment ? ['Comment'] : [])] : [],
    [isTodo, hasComment]);
  const layout = useFormattingRailLayout(toolbarRef, headingRef, isTodo, isCaption, hasComment, todoLabels, todoIcons);
  const todoVisible = isTodo ? todoRailActions(layout, todoLabels, todoIcons) : [];
  const primary = isTodo ? todoIcons.filter(label => todoVisible.includes(label)) : primaryActions(layout, hasComment, isCaption);

  const closeMenu = useCallback((restore = 'none') => {
    setOpenMenu(null);
    releasePopup();
    if (restore === 'trigger') restoreRef.current?.focus({ preventScroll: true });
    if (restore === 'editor' && !editor.isDestroyed && editor.view.dom.isConnected) editor.view.focus();
  }, [editor, releasePopup]);
  const openFromAnchor = useCallback((name: 'style' | 'link', anchor: HTMLElement) => {
    if (openMenu === name) {
      closeMenu('trigger');
      return;
    }
    if (!claimPopup(() => closeMenu())) return;
    restoreRef.current = anchor;
    anchorRef.current = anchor;
    if (name === 'link') {
      setLinkValue(editor.getAttributes('link')?.href || '');
      setLinkError('');
    }
    setOpenMenu(name);
  }, [claimPopup, closeMenu, editor, openMenu]);
  const open = (name: 'style' | 'link', event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const anchor = toolbarRef.current?.contains(event.currentTarget)
      ? event.currentTarget : toolbarRef.current?.querySelector<HTMLElement>('[data-note-more-trigger]');
    if (anchor) openFromAnchor(name, anchor);
  };

  useLayoutEffect(() => {
    if (!openMenu || anchorRef.current?.isConnected) return;
    const fallback = toolbarRef.current?.querySelector<HTMLElement>('[data-note-more-trigger]');
    if (fallback) {
      anchorRef.current = fallback;
      restoreRef.current = fallback;
    }
  }, [openMenu, layout]);

  usePopupPosition({ open: Boolean(openMenu), anchorRef, popupRef: menuRef, narrowPlacement: 'bottom-start', positionKey: openMenu ? `${openMenu}:${primary.includes('Link')}` : undefined });
  useLayoutEffect(() => {
    if (openMenu === 'link') linkInputRef.current?.focus();
    else if (openMenu) focusFirstMenuControl(menuRef.current);
  }, [openMenu]);
  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (event: any) => {
      if (menuRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      closeMenu();
    };
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu('trigger');
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenu, closeMenu]);

  useEffect(() => {
    const openLinkFromShortcut = (event: any) => {
      if (event.detail?.editor !== editor || openMenu === 'link') return;
      const preferredToolbar = document.querySelector('[data-note-toolbar-priority="true"]');
      if (preferredToolbar && !toolbarRef.current?.contains(preferredToolbar)) return;
      const trigger = toolbarRef.current?.querySelector<HTMLElement>('[data-note-link-trigger]')
        ?? toolbarRef.current?.querySelector<HTMLElement>('[data-note-more-trigger]');
      if (trigger) openFromAnchor('link', trigger);
    };
    window.addEventListener('milaboard:note-link', openLinkFromShortcut);
    return () => window.removeEventListener('milaboard:note-link', openLinkFromShortcut);
  }, [editor, openMenu, openFromAnchor]);

  const applyStyleChoice = (type: any, value: any) => {
    applyStyle(editor, type, value);
    closeMenu('editor');
  };
  const applyMarkColor = (mark: any, color: any) => {
    applyEditorMarkColor(editor, mode, mark, color);
    closeMenu('editor');
  };
  const saveLink = () => {
    const value = linkValue.trim();
    if (!value) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      closeMenu('editor');
      return;
    }
    if (!isSafeNoteLink(value)) {
      setLinkError('Enter a valid http, https, or email link.');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: value }).run();
    closeMenu('editor');
  };

  const currentStyle = getCurrentStyleLabel(editor);
  const isLinkMenu = openMenu === 'link';
  const overflow = isTodo
    ? [...OVERFLOW_ORDER.filter(label => TODO_ACTION_LABELS.includes(label)), ...todoIcons.filter(label => !primary.includes(label))]
    : OVERFLOW_ORDER.filter(label => !primary.includes(label) && (label !== 'Comment' || commentAction));

  const inTodoOverflow = (label: TodoLabel) => !todoVisible.includes(label);
  const taskDisabled = taskActions?.disabled || !editor.isEditable;
  const renderTodoLabel = (label: TodoLabel) => {
    switch (label) {
      case 'Title':
        return <TaskListTitleButton visible={titleVisible} onClick={onSetTitle} disabled={taskDisabled} />;
      case 'Due date':
        return <SidebarActionControl label={label} title={label} Icon={CalendarDays} preserveFocus
          active={taskActions?.dueVisible} disabled={taskDisabled || !onSetDueDate}
          onToggle={(event: MouseEvent<HTMLButtonElement>) => {
            if (dismissPopup?.() !== false) onSetDueDate?.(inTodoOverflow(label) ? toolbarRef.current?.querySelector<HTMLElement>('[data-note-more-trigger]') ?? event.currentTarget : event.currentTarget);
          }} />;
      case 'Assign':
        return <SidebarActionControl label={label} title={label} Icon={Users} preserveFocus popupRole="dialog"
          disabled={taskDisabled || taskActions?.assignmentPending || !taskActions?.onAssign}
          onToggle={() => {
            if (dismissPopup?.() !== false) taskActions?.onAssign?.();
          }} />;
      case 'Insert':
        return <DocumentInsertMenu editor={editor} variant="todo" disabled={taskDisabled} />;
      default:
        return todoControls?.[label];
    }
  };

  const renderAction = (label: string, inOverflow: boolean) => {
    if (isTodo && (label === 'Indent' || label === 'Outdent')) {
      const indent = label === 'Indent';
      const Icon = indent ? IndentIncrease : IndentDecrease;
      const run = indent ? taskActions?.onIndent : taskActions?.onOutdent;
      return <button type="button" aria-label={label} title={label} className="mila-editor-tool"
        disabled={taskDisabled || !run} onPointerDown={event => event.preventDefault()} onClick={() => {
          if (dismissPopup?.() !== false) { run?.(); editor.view.focus(); }
        }}><Icon size={ICON_SIZE.md} aria-hidden="true" /></button>;
    }
    if (label === 'Link') {
      return <button type="button" data-note-link-trigger aria-label="Link" aria-pressed={editor.isActive('link')}
        aria-haspopup="dialog" aria-expanded={isLinkMenu} aria-controls={isLinkMenu ? menuId : undefined}
        title="Link" className="mila-editor-tool"
        onPointerDown={event => event.preventDefault()} onClick={event => open('link', event)}>
        <Link2 size={ICON_SIZE.md} strokeWidth={1.8} aria-hidden="true" />
      </button>;
    }
    if (label === 'Comment') {
      return <div className="mila-note-comment-row" onPointerDown={event => event.preventDefault()}
        onClickCapture={inOverflow ? () => { dismissPopup?.(); } : undefined}>
        {commentAction}
      </div>;
    }
    const action = actions.find(entry => entry.label === label);
    if (!action) return null;
    const { icon: Icon, run, active } = action;
    return <button type="button" aria-label={label} aria-pressed={active(editor)} title={label}
      className="mila-editor-tool" onPointerDown={event => event.preventDefault()}
      onClick={() => { if (dismissPopup?.() !== false) run(editor); }}>
      <Icon size={ICON_SIZE.md} strokeWidth={1.8} aria-hidden="true" />
    </button>;
  };

  return (
    <>
    <div ref={toolbarRef} data-note-toolbar data-note-rail data-link-caption-editor={isCaption || undefined} data-todo-editor={isTodo || undefined} data-compact={layout.compact || undefined}
      data-note-toolbar-priority={shortcutPriority ? 'true' : undefined}
      className="mila-editor-formatting mila-note-formatting flex w-full flex-col items-center"
      onKeyDown={event => {
        if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.stopPropagation();
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
          event.preventDefault();
          closeMenu('editor');
        }
      }}>
      <div ref={headingRef} className={isTodo ? "mila-note-formatting-header mila-todo-rail" : "mila-note-formatting-header flex flex-col items-center"}>
        {isTodo ? todoLabels.filter(label => todoVisible.includes(label)).map(label =>
          <div className="mila-todo-labeled-row" key={label} data-note-rail-action={label}>{renderTodoLabel(label)}</div>
        ) : <>
          <StyleTriggerButton isTodo={false} currentStyle={currentStyle} expanded={openMenu === 'style'} menuId={menuId} onOpen={open} />
          {!isCaption && showInsert && <DocumentInsertMenu editor={editor} variant="note" disabled={!editor.isEditable} />}
        </>}
      </div>
      {primary.map(label => <div key={label} className="mila-note-rail-row" data-note-rail-action={label}>
        {renderAction(label, false)}
      </div>)}
      <NoteToolbarMore compact={layout.compact} portalZIndex={portalZIndex} label={isTodo ? 'More To-do editing tools' : undefined}
        actions={<>{isTodo && <div className="mila-note-rail-row">
          <button type="button" aria-label="Task text style" title="Task text style" className="mila-editor-tool"
            aria-haspopup="menu" aria-expanded={openMenu === 'style'} aria-controls={openMenu === 'style' ? menuId : undefined}
            onPointerDown={event => event.preventDefault()} onClick={event => open('style', event)}><Type size={ICON_SIZE.md} aria-hidden="true" /></button>
        </div>}{overflow.map(label => <div key={label} className="mila-note-rail-row">{renderAction(label, true)}</div>)}</>}>
        {isTodo && todoLabels.filter(label => !todoVisible.includes(label)).map(label =>
          <div className="mila-todo-overflow-control" key={label}>{renderTodoLabel(label)}</div>)}
        {isCaption && <DocumentInsertMenu editor={editor} variant="note" disabled={!editor.isEditable} />}
        {moreActions}
      </NoteToolbarMore>
    </div>
      {openMenu && createPortal(
        <ContextMenuSurface
          ref={menuRef}
          id={menuId}
          role={isLinkMenu ? 'dialog' : 'menu'}
          aria-label={isLinkMenu ? 'Edit link' : `Note ${openMenu}`}
          data-note-toolbar
          data-note-toolbar-menu
          className="fixed z-popover w-57.5 shadow-lg"
          style={{ top: 8, left: 72, zIndex: portalZIndex, maxHeight: `min(var(--mila-popup-max-height, 80vh), ${uiPx(600)})`, overflowY: 'auto' }}
          onKeyDown={event => {
            if (isLinkMenu && event.target === linkInputRef.current) {
              event.stopPropagation();
              if (event.key === 'Enter') {
                event.preventDefault();
                saveLink();
              }
              return;
            }
            event.stopPropagation();
            handleContextMenuKeyDown(event, menuRef.current, { onEscape: () => closeMenu('trigger'), onTab: () => closeMenu('trigger') });
          }}
          onPointerDown={event => event.stopPropagation()}
        >
          {openMenu === 'style' && <StyleMenuContent editor={editor} mode={mode} onStyle={applyStyleChoice} onMarkColor={applyMarkColor} />}
          {openMenu === 'link' && <LinkMenuContent editor={editor} inputRef={linkInputRef} value={linkValue} error={linkError}
            onChange={(value: string) => { setLinkValue(value); setLinkError(''); }} onSave={saveLink} onClose={() => closeMenu('editor')} />}
        </ContextMenuSurface>, document.body
      )}
    </>
  );
}
