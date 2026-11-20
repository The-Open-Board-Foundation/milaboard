import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { FileText, X } from 'lucide-react';
import { useNoteEditing } from '../notes/useNoteEditing';
import NoteRichEditor from '../notes/NoteRichEditor';
import ItemTitleEditor from '../items/ItemTitleEditor';
import { itemPresentationKey } from '../items/itemPresentationKeys';
import { getDocumentContent } from '../../../shared/domain/documentContent';
import NoteFormattingToolbar from '../notes/NoteFormattingToolbar';
import DocumentExportMenu from './DocumentExportMenu';
import DocumentInsertMenu from './DocumentInsertMenu';
import { useDocumentExport } from './useDocumentExport';
import './document.css';
import { ICON_SIZE } from '../../lib/uiScale';
import type { ItemData, ToolItem } from '../../tools/cardConfiguration';
import type { NoteNode } from '../notes/noteTypes';

const DEFAULT_TITLE = 'New Document';

interface DocumentEditorProps {
  item: ToolItem | null | undefined;
  readOnly?: boolean;
  onUpdateData?: (patch: ItemData) => void;
  onClose?: () => void;
  scopeKey?: string;
  status?: string;
  error?: string;
  onRetry?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export default function DocumentEditor({ item, readOnly = false, onUpdateData, onClose, scopeKey = '', status = 'open', error = '', onRetry, returnFocusRef }: DocumentEditorProps) {
  const { activeEditor, activeEditorMode, activeEditorActions, finishActiveEditor } = useNoteEditing();
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const canEdit = !readOnly && status === 'open' && !error && Boolean(item?.data);
  const title = typeof item?.data?.title === 'string' && item.data.title.trim() ? item.data.title : DEFAULT_TITLE;
  const content = getDocumentContent(item?.data) || { type: 'doc', content: [{ type: 'paragraph' }] };
  const editorKey = scopeKey ? itemPresentationKey(scopeKey, item?.id || '') : item?.id;
  const documentEditorActive = Boolean(activeEditor && activeEditorMode === 'note'
    && activeEditorActions.itemPresentationKey === editorKey);
  const canExport = status === 'open' && !error && Boolean(item?.data) && Boolean(getDocumentContent(item?.data));
  const { exportDocument, busy: exportBusy, busyPhase: exportBusyPhase, error: exportError, dismissError } = useDocumentExport({
    item, scopeKey, status, error, readOnly, finishActiveEditor
  });

  const requestClose = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    try {
      const finished = await finishActiveEditor(scopeKey || null);
      if (finished !== false) onClose?.();
    } finally {
      closingRef.current = false;
    }
  }, [finishActiveEditor, onClose, scopeKey]);

  useEffect(() => {
    const focusTarget = returnFocusRef?.current;
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => focusTarget?.focus?.({ preventScroll: true });
  }, [returnFocusRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-note-toolbar-menu]')) return;
    if (event.target instanceof Element && event.target.closest('[data-document-export-menu]')) return;
    if (event.target instanceof Element && event.target.closest('[data-document-insert-menu]')) return;
    if (event.key === 'Escape' && (event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229)) return;
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      requestClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = [...(dialogRef.current?.querySelectorAll('input:not(:disabled), button:not(:disabled), [contenteditable="true"]') || [])];
    const menu = document.querySelector('[data-note-toolbar-menu]');
    if (menu) controls.push(...menu.querySelectorAll('input:not(:disabled), button:not(:disabled), [contenteditable="true"]'));
    const insertMenu = document.querySelector('[data-document-insert-menu]');
    if (insertMenu) controls.push(...insertMenu.querySelectorAll('input:not(:disabled), button:not(:disabled), [contenteditable="true"]'));
    const visibleControls = controls
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null);
    if (!visibleControls.length) return;
    const first = visibleControls[0];
    const last = visibleControls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  const updateBody = (nextContent: NoteNode | string, _height?: number, reason = 'document') => {
    if (reason === 'measure') return;
    onUpdateData?.({ content: nextContent });
  };
  const updateTitle = (nextTitle: string) => onUpdateData?.({ title: nextTitle.trim() || DEFAULT_TITLE });

  return createPortal(
    <div className="mila-document-overlay" role="presentation"
      onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) requestClose(); }}
      onClick={event => event.stopPropagation()} onKeyDown={onKeyDown}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Document ${title}`} className="mila-document-editor">
        <header className="mila-document-editor-header">
          <FileText size={ICON_SIZE.lg} aria-hidden="true" />
          {canEdit && editingTitle ? <ItemTitleEditor key={`${item?.id}:${title}`} value={item?.data?.title} defaultTitle={DEFAULT_TITLE} ariaLabel="Document title"
            className="min-w-0 flex-1 border-b border-current/20 bg-transparent text-xl font-semibold outline-none select-text"
            onCommit={updateTitle} onFinish={() => setEditingTitle(false)} />
            : <button type="button" className="min-w-0 flex-1 truncate bg-transparent text-left text-xl font-semibold"
              onClick={() => { if (canEdit) setEditingTitle(true); }}>{title}</button>}
          <DocumentInsertMenu key={editorKey} editor={activeEditor} disabled={!canEdit || !documentEditorActive} />
          <DocumentExportMenu onExport={exportDocument} busy={exportBusy} busyPhase={exportBusyPhase} error={exportError} onDismissError={dismissError} disabled={!canExport} />
          <button ref={closeButtonRef} type="button" aria-label="Close document" onClick={requestClose} className="rounded p-2 hover:bg-black/5"><X size={ICON_SIZE.lg} /></button>
        </header>
        {status === 'error' || error ? (
          <div className="mila-document-editor-error"><p role="alert">{error || 'This document is not available.'}</p><button type="button" onClick={onRetry}>Retry</button></div>
        ) : status !== 'open' || !item?.data ? (
          <div className="mila-document-editor-state" role="status">Loading document…</div>
        ) : (
          <div className="mila-document-editor-content">
            {canEdit && documentEditorActive && <aside className="mila-document-editor-tools" aria-label="Document formatting">
              <NoteFormattingToolbar editor={activeEditor} mode="note" portalZIndex={110} shortcutPriority />
            </aside>}
            <div className="mila-document-editor-page">
              <NoteRichEditor mode="note" key={editorKey} itemPresentationKey={editorKey}
                data={{ content }} editable={canEdit} onChange={updateBody} onFinish={() => {}} placeholder="Start writing…" />
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}
