import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlignCenter, Bold, CalendarDays, Code2, Italic, Link2, List, ListOrdered, Minus, Plus, Strikethrough, Type, Underline } from 'lucide-react';
import { isSafeNoteLink } from '../../../shared/domain/noteContent';
import { useEditorRevision } from './useNoteEditing';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import TaskListTitleButton from '../todos/TaskListTitleButton';
import TextMarkPalette from './TextMarkPalette';
import { uiPx } from '../../lib/uiScale';
import { ICON_SIZE } from '../../lib/uiScale';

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

function useMenuPosition(open: any, anchorRef: any, menuRef: any) {
  useEffect(() => {
    if (!open || !anchorRef.current || !menuRef.current) return undefined;
    const update = () => {
      if (!anchorRef.current || !menuRef.current) return;
      const anchor = anchorRef.current.getBoundingClientRect();
      const menu = menuRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(anchor.right + 8, window.innerWidth - menu.width - 8));
      const top = Math.max(8, Math.min(anchor.top, window.innerHeight - menu.height - 8));
      menuRef.current.style.left = `${left}px`;
      menuRef.current.style.top = `${top}px`;
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef, menuRef]);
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

const TODO_ACTION_LABELS = ['Bold', 'Italic', 'Strikethrough', 'Underline', 'Inline code'];

function StyleTriggerButton({ isTodo, currentStyle, expanded, anchorRef, onOpen }: any) {
  return <button
    type="button"
    ref={node => { if (node && expanded) anchorRef.current = node; }}
    aria-label={`${isTodo ? 'Task text style' : 'Text style'}: ${currentStyle}`}
    aria-haspopup="menu"
    aria-expanded={expanded}
    aria-controls="note-formatting-menu"
    className="flex h-13.75 w-14.5 flex-col items-center justify-center gap-0.5 rounded text-ui-2xs leading-tight hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
    onPointerDown={event => event.preventDefault()}
    onClick={event => onOpen('style', event)}
    title="Text style"
  ><Type size={ICON_SIZE.lg} strokeWidth={1.8} /><span>Text style</span></button>;
}

function TodoToolbarButtons({ titleVisible, onSetTitle, onSetDueDate }: any) {
  return <>
    <TaskListTitleButton visible={titleVisible} onClick={onSetTitle} />
    <button type="button" aria-label="Set task due date" title="Due date" className="flex h-10 w-13.5 flex-col items-center justify-center gap-0.5 rounded text-ui-2xs hover:bg-black/5 focus-visible:outline focus-visible:outline-2" onPointerDown={event => event.preventDefault()} onClick={event => onSetDueDate?.(event.currentTarget)}><CalendarDays size={ICON_SIZE.md} strokeWidth={1.8} /><span>Due date</span></button>
  </>;
}

function ToolbarActionGroup({ editor, isTodo, linkExpanded, onOpen }: any) {
  const visibleActions = isTodo ? actions.filter(action => TODO_ACTION_LABELS.includes(action.label)) : actions;
  return <div className="flex w-full flex-col items-center gap-0.25">
    {visibleActions.map(({ label, icon: Icon, run, active }: any) => (
      <button
        key={label}
        type="button"
        aria-label={label}
        aria-pressed={active(editor)}
        title={label}
        className={`flex h-10 w-13.5 items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 ${active(editor) ? 'bg-black/10' : ''}`}
        onPointerDown={event => event.preventDefault()}
        onClick={() => run(editor)}
      ><Icon size={ICON_SIZE.lg} strokeWidth={1.8} /></button>
    ))}
    <button
      type="button"
      data-note-link-trigger
      aria-label="Link"
      aria-pressed={editor.isActive('link')}
      aria-haspopup="dialog"
      aria-expanded={linkExpanded}
      aria-controls="note-formatting-menu"
      title="Link"
      className={`flex h-10 w-13.5 items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 ${editor.isActive('link') ? 'bg-black/10' : ''}`}
      onPointerDown={event => event.preventDefault()}
      onClick={event => onOpen('link', event)}
    ><Link2 size={ICON_SIZE.lg} strokeWidth={1.8} /></button>
  </div>;
}

export default function NoteFormattingToolbar({ editor, mode = 'note', onSetTitle = undefined, titleVisible = false, onSetDueDate = undefined, portalZIndex = 100, shortcutPriority = false }: any) {
  useEditorRevision(editor);
  const [openMenu, setOpenMenu] = useState(null);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState('');
  const anchorRef = useRef<any>(null);
  const menuRef = useRef<any>(null);
  const linkInputRef = useRef<any>(null);
  const restoreRef = useRef<any>(null);
  const toolbarRef = useRef<any>(null);

  const closeMenu = useCallback((restore = 'none') => {
    setOpenMenu(null);
    if (restore === 'trigger') requestAnimationFrame(() => restoreRef.current?.focus({ preventScroll: true }));
    if (restore === 'editor') requestAnimationFrame(() => editor.commands.focus());
  }, [editor]);
  const open = (name: any, event: any) => {
    event.preventDefault();
    event.stopPropagation();
    restoreRef.current = event.currentTarget;
    anchorRef.current = event.currentTarget;
    if (name === 'link') {
      const existing = editor.getAttributes('link')?.href || '';
      setLinkValue(existing);
      setLinkError('');
    }
    setOpenMenu(name);
    requestAnimationFrame(() => {
      if (name === 'link') linkInputRef.current?.focus();
      else focusFirstMenuControl(menuRef.current);
    });
  };

  useMenuPosition(Boolean(openMenu), anchorRef, menuRef);
  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (event: any) => {
      if (menuRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      closeMenu();
    };
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape') {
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
      const trigger = toolbarRef.current?.querySelector('[data-note-link-trigger]');
      if (trigger instanceof HTMLElement) {
        trigger.click();
      }
    };
    window.addEventListener('milaboard:note-link', openLinkFromShortcut);
    return () => window.removeEventListener('milaboard:note-link', openLinkFromShortcut);
  }, [editor, openMenu]);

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
  const isTodo = mode === 'todo';
  const isLinkMenu = openMenu === 'link';

  return (
    <>
    <div ref={toolbarRef} data-note-toolbar data-note-toolbar-priority={shortcutPriority ? 'true' : undefined}
      className="flex max-h-[calc(100vh-100px)] w-full flex-col items-center gap-1.25 overflow-y-auto" onKeyDown={event => event.stopPropagation()}>
      <StyleTriggerButton isTodo={isTodo} currentStyle={currentStyle} expanded={openMenu === 'style'} anchorRef={anchorRef} onOpen={open} />
      {isTodo && <TodoToolbarButtons titleVisible={titleVisible} onSetTitle={onSetTitle} onSetDueDate={onSetDueDate} />}
      <ToolbarActionGroup editor={editor} isTodo={isTodo} linkExpanded={openMenu === 'link'} onOpen={open} />
    </div>
      {openMenu && createPortal(
        <ContextMenuSurface
          ref={menuRef}
          id="note-formatting-menu"
          role={isLinkMenu ? 'dialog' : 'menu'}
          aria-label={isLinkMenu ? 'Edit link' : `Note ${openMenu}`}
          data-note-toolbar
          data-note-toolbar-menu
          className="fixed z-popover w-57.5 shadow-lg"
          style={{ top: 8, left: 72, zIndex: portalZIndex, maxHeight: `min(80vh, ${uiPx(600)})`, overflowY: 'auto' }}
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
