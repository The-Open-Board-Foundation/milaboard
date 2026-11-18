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
    const chain = editor.chain().focus();
    const opposite = mark === 'highlight' ? 'textColor' : 'highlight';
    const activeName = editor.getAttributes(mark)?.color || null;
    if (mode === 'table' && mark === 'highlight' && color === activeName) chain.unsetMark(mark);
    else if (color == null) chain.unsetMark(mark);
    else chain.setMark(mark, { color });
    if (mode === 'table' && (color != null || mark === 'textColor')) chain.unsetMark(opposite);
    chain.run();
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

  const currentStyle = editor.isActive('heading', { level: 1 }) ? 'Large heading'
    : editor.isActive('heading', { level: 2 }) ? 'Normal heading'
      : editor.isActive('codeBlock') ? 'Code block'
        : editor.isActive('callout') ? 'Callout'
          : editor.isActive('blockquote') ? 'Quote block'
            : editor.isActive('paragraph', { size: 'small' }) ? 'Small text' : 'Normal text';
  const visibleActions = mode === 'todo'
    ? actions.filter(action => ['Bold', 'Italic', 'Strikethrough', 'Underline', 'Inline code'].includes(action.label))
    : actions;

  return (
    <>
    <div ref={toolbarRef} data-note-toolbar data-note-toolbar-priority={shortcutPriority ? 'true' : undefined}
      className="flex max-h-[calc(100vh-100px)] w-full flex-col items-center gap-[calc(5px*var(--mila-ui-scale))] overflow-y-auto" onKeyDown={event => event.stopPropagation()}>
      <button
        type="button"
        ref={node => { if (node && openMenu === 'style') anchorRef.current = node; }}
        aria-label={`${mode === 'todo' ? 'Task text style' : 'Text style'}: ${currentStyle}`}
        aria-haspopup="menu"
        aria-expanded={openMenu === 'style'}
        aria-controls="note-formatting-menu"
        className="flex h-[calc(55px*var(--mila-ui-scale))] w-[calc(58px*var(--mila-ui-scale))] flex-col items-center justify-center gap-0.5 rounded text-[calc(10px*var(--mila-ui-scale))] leading-tight hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
        onPointerDown={event => event.preventDefault()}
        onClick={event => open('style', event)}
        title="Text style"
      ><Type size={18} strokeWidth={1.8} /><span>Text style</span></button>
      {mode === 'todo' && <TaskListTitleButton visible={titleVisible} onClick={onSetTitle} />}
      {mode === 'todo' && <button type="button" aria-label="Set task due date" title="Due date" className="flex h-[calc(40px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] flex-col items-center justify-center gap-0.5 rounded text-[calc(9px*var(--mila-ui-scale))] hover:bg-black/5 focus-visible:outline focus-visible:outline-2" onPointerDown={event => event.preventDefault()} onClick={event => onSetDueDate?.(event.currentTarget)}><CalendarDays size={16} strokeWidth={1.8} /><span>Due date</span></button>}
      <div className="flex w-full flex-col items-center gap-[calc(1px*var(--mila-ui-scale))]">
        {visibleActions.map(({ label, icon: Icon, run, active }: any) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            aria-pressed={active(editor)}
            title={label}
            className={`flex h-[calc(40px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 ${active(editor) ? 'bg-black/10' : ''}`}
            onPointerDown={event => event.preventDefault()}
            onClick={() => run(editor)}
          ><Icon size={17} strokeWidth={1.8} /></button>
        ))}
        <button
          type="button"
          data-note-link-trigger
          aria-label="Link"
          aria-pressed={editor.isActive('link')}
          aria-haspopup="dialog"
          aria-expanded={openMenu === 'link'}
          aria-controls="note-formatting-menu"
          title="Link"
          className={`flex h-[calc(40px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] items-center justify-center rounded hover:bg-black/5 focus-visible:outline focus-visible:outline-2 ${editor.isActive('link') ? 'bg-black/10' : ''}`}
          onPointerDown={event => event.preventDefault()}
          onClick={event => open('link', event)}
        ><Link2 size={17} strokeWidth={1.8} /></button>
      </div>

    </div>
      {openMenu && createPortal(
        <ContextMenuSurface
          ref={menuRef}
          id="note-formatting-menu"
          role={openMenu === 'link' ? 'dialog' : 'menu'}
          aria-label={openMenu === 'link' ? 'Edit link' : `Note ${openMenu}`}
          data-note-toolbar
          data-note-toolbar-menu
          className="fixed z-[100] w-[calc(230px*var(--mila-ui-scale))] shadow-lg"
          style={{ top: 8, left: 72, zIndex: portalZIndex, maxHeight: `min(80vh, ${uiPx(600)})`, overflowY: 'auto' }}
          onKeyDown={event => {
            if (openMenu === 'link' && event.target === linkInputRef.current) {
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
          {openMenu === 'style' && <>
            {mode !== 'todo' && mode !== 'table' && styleOptions.map(([label, type, value]) => <ContextMenuRow key={label} onPointerDown={(event: any) => event.preventDefault()} onClick={() => applyStyleChoice(type, value)}>{label}</ContextMenuRow>)}
            {mode !== 'table' && <ContextMenuDivider />}
            <TextMarkPalette variant={mode === 'table' ? 'table' : 'note'} textColor={editor.isActive('textColor') ? editor.getAttributes('textColor').color : null}
              highlight={editor.isActive('highlight') ? editor.getAttributes('highlight').color : null}
              onTextColor={(color: any) => applyMarkColor('textColor', color)}
              onHighlight={(color: any) => applyMarkColor('highlight', color)} />
          </>}
          {openMenu === 'link' && <div className="p-3" role="group" aria-label="Link address">
            <label className="mb-1 block text-xs font-semibold" htmlFor="note-link-address">Link address</label>
            <input id="note-link-address" ref={linkInputRef} value={linkValue} onChange={event => { setLinkValue(event.target.value); setLinkError(''); }} className="w-full rounded border px-2 py-1 text-sm" style={{ color: 'var(--mila-ctx-text)', background: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-divider)' }} />
            {linkError && <div className="mt-1 text-xs text-red-600" role="alert">{linkError}</div>}
            <div className="mt-2 flex justify-end gap-2">
              {editor.isActive('link') && <button type="button" className="px-2 py-1 text-xs" onPointerDown={event => event.preventDefault()} onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); closeMenu('editor'); }}>Remove</button>}
              <button type="button" className="rounded px-2 py-1 text-xs font-semibold" style={{ background: 'var(--mila-ctx-hover)' }} onPointerDown={event => event.preventDefault()} onClick={saveLink}>Apply</button>
            </div>
          </div>}
        </ContextMenuSurface>, document.body
      )}
    </>
  );
}
