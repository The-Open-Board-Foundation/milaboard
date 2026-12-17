import { useNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuRow, ContextMenuSurface } from '../../frontend/components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../frontend/components/contextMenuKeyboard';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import { Plus } from 'lucide-react';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { Button } from '@the-open-board-foundation/milaboard-design/react';
import EmojiPicker from '../../frontend/features/notes/LazyEmojiPicker';
import DocumentBoardLinkPicker from './DocumentBoardLinkPicker';
import { getSharedBoardPath } from '../../frontend/lib/routes';
import { isValidNoteBoardLinkAttrs } from '../../shared/domain/noteContent';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { TextRange } from '../../frontend/features/notes/noteTypes';

interface InsertMenuPanelProps {
  menuId: string;
  variant: 'document' | 'note' | 'todo';
  triggerRef: RefObject<HTMLButtonElement | null>;
  editor: Editor | null;
  selectionRef: RefObject<TextRange | null>;
  onClose: (focusTrigger: boolean) => void;
  onOpenEmoji: () => void;
  onOpenBoardLink: () => void;
}

function InsertMenuPanel({ menuId, variant, triggerRef, editor, selectionRef, onClose, onOpenEmoji, onOpenBoardLink }: InsertMenuPanelProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  usePopupPosition({ popupRef: menuRef, anchorRef: triggerRef, placement: variant !== 'document' ? 'right-start' : 'bottom-start', narrowPlacement: 'bottom-start', gap: variant === 'todo' ? -10 : 4 });

  useLayoutEffect(() => {
    focusFirstMenuControl(menuRef.current);
  }, []);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target))) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [onClose, triggerRef]);

  const insertDivider = useCallback(() => {
    if (!editor?.isEditable || editor.view?.composing) return;
    const selection = selectionRef.current;
    const max = editor.state.doc.content.size;
    const from = Math.min(selection?.from ?? editor.state.selection.from, max);
    const to = Math.min(selection?.to ?? from, max);
    editor.chain().focus().setTextSelection({ from, to }).setHorizontalRule().run();
    onClose(false);
    requestAnimationFrame(() => editor.commands.focus());
  }, [editor, onClose, selectionRef]);

  const insertMention = useCallback(() => {
    if (!editor?.isEditable || editor.view?.composing) return;
    const selection = selectionRef.current;
    const max = editor.state.doc.content.size;
    const from = Math.min(selection?.from ?? editor.state.selection.from, max);
    const to = Math.min(selection?.to ?? from, max);
    const $from = editor.state.doc.resolve(from);
    const before = $from.parent.isTextblock
      ? $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc')
      : '';
    const hasMentionBoundary = $from.parentOffset === 0 || /[\s([{]$/u.test(before);
    editor.chain().focus().setTextSelection({ from, to }).insertContent(`${hasMentionBoundary ? '' : ' '}@`).run();
    onClose(false);
    requestAnimationFrame(() => editor.commands.focus());
  }, [editor, onClose, selectionRef]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <ContextMenuSurface
      ref={menuRef}
      id={menuId}
      data-document-insert-menu={variant === 'document' ? '' : undefined}
      data-note-toolbar={variant !== 'document' ? '' : undefined}
      data-note-toolbar-menu={variant !== 'document' ? '' : undefined}
      role="menu"
      aria-label={variant === 'todo' ? 'Insert into task' : variant === 'note' ? 'Insert into note' : 'Insert into document'}
      className={variant === 'todo' ? 'fixed w-60' : 'fixed w-55'}
      style={{ zIndex: 'var(--z-menu)' }}
      onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, {
        onEscape: () => onClose(true),
        onTab: () => onClose(true)
      })}
      onPointerDown={event => event.stopPropagation()}
    >
      <ContextMenuRow onPointerDown={(event: ReactPointerEvent) => event.preventDefault()} onClick={onOpenEmoji}>Emoji</ContextMenuRow>
      {variant !== 'todo' && editor?.schema.nodes.horizontalRule && <ContextMenuRow onPointerDown={(event: ReactPointerEvent) => event.preventDefault()} onClick={insertDivider}>Divider line</ContextMenuRow>}
      {editor?.schema.nodes.boardLink && <ContextMenuRow onPointerDown={(event: ReactPointerEvent) => event.preventDefault()} onClick={onOpenBoardLink}>Link to board</ContextMenuRow>}
      {variant !== 'todo' && editor?.schema.nodes.mention && <ContextMenuRow onPointerDown={(event: ReactPointerEvent) => event.preventDefault()} onClick={insertMention}>Mention</ContextMenuRow>}
    </ContextMenuSurface>, document.body
  );
}

export default function DocumentInsertMenu({ editor, disabled = false, variant = 'document' }: {
  editor: Editor | null;
  disabled?: boolean;
  variant?: 'document' | 'note' | 'todo';
}) {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const selectionRef = useRef<TextRange | null>(null);
  const selectionEditorRef = useRef<Editor | null>(null);
  const selectionDocRef = useRef<ProseMirrorNode | null>(null);
  const [open, setOpen] = useState(false);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);
  const [boardLinkOpen, setBoardLinkOpen] = useState(false);

  const close = useCallback((focusTrigger: boolean) => {
    setOpen(false);
    releasePopup();
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  }, [releasePopup]);
  const dismissInsert = () => {
    close(false);
    setEmojiOpen(false);
    setEmojiAnchor(null);
    setBoardLinkOpen(false);
  };
  const toggle = () => {
    if (open || emojiOpen || boardLinkOpen) {
      dismissInsert();
      return;
    }
    if (!claimPopup(dismissInsert)) return;
    selectionEditorRef.current = editor;
    selectionDocRef.current = editor?.state.doc || null;
    selectionRef.current = editor?.state.selection ? {
      from: editor.state.selection.from,
      to: editor.state.selection.to
    } : null;
    setOpen(true);
  };
  const openEmoji = useCallback(() => {
    setOpen(false);
    setEmojiAnchor(triggerRef.current);
    setEmojiOpen(true);
  }, []);
  const openBoardLink = useCallback(() => {
    setOpen(false);
    setBoardLinkOpen(true);
  }, []);
  const closeBoardLink = useCallback((restoreFocus = false) => {
    setBoardLinkOpen(false);
    releasePopup();
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, [releasePopup]);
  const insertBoardLink = useCallback((board: { boardId?: string; title?: string } | null) => {
    const activeEditor = selectionEditorRef.current;
    const view = activeEditor?.view;
    if (!activeEditor || activeEditor !== editor || activeEditor.isDestroyed || !view
        || activeEditor.state.doc !== selectionDocRef.current || !activeEditor.isEditable || view.composing || typeof board?.boardId !== 'string'
        || typeof board?.title !== 'string') {
      closeBoardLink();
      return;
    }
    const href = new URL(getSharedBoardPath(board.boardId), window.location.origin).href;
    const attrs = { boardId: board.boardId, label: board.title, href };
    if (!isValidNoteBoardLinkAttrs(attrs)) return;
    const saved = selectionRef.current;
    const max = activeEditor.state.doc.content.size;
    const from = Math.min(saved?.from ?? activeEditor.state.selection.from, max);
    const to = Math.min(saved?.to ?? from, max);
    if (from > to) return;
    const nodeType = activeEditor.schema.nodes.boardLink;
    if (!nodeType) return;
    const node = nodeType.create(attrs);
    let transaction = activeEditor.state.tr.replaceRangeWith(from, to, node);
    const caret = Math.min(from + node.nodeSize, transaction.doc.content.size);
    transaction = transaction.setSelection(TextSelection.near(transaction.doc.resolve(caret), 1));
    view.dispatch(transaction.scrollIntoView());
    closeBoardLink();
    requestAnimationFrame(() => {
      if (!activeEditor.isDestroyed && activeEditor.isEditable && !activeEditor.view?.composing) activeEditor.commands.focus();
    });
  }, [closeBoardLink, editor]);
  const insertEmoji = useCallback((emoji: string) => {
    const view = editor?.view;
    if (!editor || selectionEditorRef.current !== editor || editor.isDestroyed || !view || !editor.isEditable || view.composing) {
      setEmojiOpen(false);
      setEmojiAnchor(null);
      releasePopup();
      return;
    }
    const selection = selectionRef.current;
    const max = editor.state.doc.content.size;
    const from = Math.min(selection?.from ?? editor.state.selection.from, max);
    const to = Math.min(selection?.to ?? from, max);
    const inserted = editor.chain().focus().setTextSelection({ from, to }).insertContent(emoji).run();
    if (!inserted) return;
    setEmojiOpen(false);
    setEmojiAnchor(null);
    releasePopup();
    requestAnimationFrame(() => {
      if (!editor.isDestroyed && editor.isEditable && !editor.view?.composing) editor.commands.focus();
    });
  }, [editor, releasePopup]);
  const closeEmoji = useCallback(() => {
    setEmojiOpen(false);
    setEmojiAnchor(null);
    releasePopup();
  }, [releasePopup]);

  return <>
    <Button
      ref={triggerRef}
      type="button"
      variant="ghost"
      aria-haspopup="menu"
      aria-expanded={(open || emojiOpen || boardLinkOpen) && !disabled}
      aria-controls={open ? menuId : undefined}
      disabled={disabled}
      className={variant !== 'document' ? 'mila-editor-tool mila-editor-tool-labeled' : 'rounded px-3 py-2 text-sm hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50'}
      title={variant === 'todo' ? 'Insert into task' : variant === 'note' ? 'Insert into note' : undefined}
      onPointerDown={event => event.preventDefault()}
      onClick={toggle}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open && !emojiOpen && !boardLinkOpen) { event.preventDefault(); toggle(); } }}
    >{variant !== 'document' && <Plus size={ICON_SIZE.md} aria-hidden="true" />}<span>Insert</span>
      {variant === 'document' && <span aria-hidden="true" className="ml-1">⌄</span>}</Button>
    {open && !disabled && <InsertMenuPanel menuId={menuId} variant={variant} triggerRef={triggerRef} editor={editor} selectionRef={selectionRef} onClose={close} onOpenEmoji={openEmoji} onOpenBoardLink={openBoardLink} />}
    {emojiOpen && !disabled && <EmojiPicker anchor={emojiAnchor} selectedIcon={null} ariaLabel="Insert emoji" storagePrefix={variant === 'document' ? 'mila:document-emoji' : 'mila:note-emoji'} variant="compact" onSelect={insertEmoji} onClose={closeEmoji} />}
    {boardLinkOpen && !disabled && <DocumentBoardLinkPicker anchorRef={triggerRef} onClose={closeBoardLink} onChoose={insertBoardLink} />}
  </>;
}
