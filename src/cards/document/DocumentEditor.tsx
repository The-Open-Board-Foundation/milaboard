import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { FileText, X } from 'lucide-react';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import NoteRichEditor from '../../frontend/features/notes/NoteRichEditor';
import ItemTitleEditor from '../../frontend/features/items/ItemTitleEditor';
import { itemPresentationKey } from '../../frontend/features/items/itemPresentationKeys';
import { getDocumentContent } from '../../shared/domain/documentContent';
import NoteFormattingToolbar from '../../frontend/features/notes/NoteFormattingToolbar';
import DocumentExportMenu from './DocumentExportMenu';
import DocumentInsertMenu from './DocumentInsertMenu';
import { useDocumentExport } from './useDocumentExport';
import './document.css';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { ItemData, ToolItem } from '../../frontend/tools/cardConfiguration';
import type { NoteNode } from '../../frontend/features/notes/noteTypes';

const DEFAULT_TITLE = 'New Document';

interface DocumentEditorProps {
  item: ToolItem | null | undefined;
  readOnly?: boolean;
  onUpdateData?: (patch: ItemData) => void;
  onClose?: () => void;
  scopeKey?: string;
  recoveryKey?: string;
  status?: string;
  error?: string;
  onRetry?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

function getEditorTitle(title: unknown) {
  return typeof title === 'string' && title.trim() ? title : DEFAULT_TITLE;
}

function canFormatDocument(canEdit: boolean, editor: unknown, mode: string, actions: { itemPresentationKey: string | null }, key: string | undefined) {
  return Boolean(canEdit && editor && mode === 'note' && actions.itemPresentationKey === key);
}

function trapDocumentFocus(event: KeyboardEvent<HTMLDivElement>, dialog: HTMLElement | null) {
  const controls = [...(dialog?.querySelectorAll('input:not(:disabled), button:not(:disabled), [contenteditable="true"]') || [])];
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
}

export default function DocumentEditor({ item, readOnly = false, onUpdateData, onClose, scopeKey = '', recoveryKey, status = 'open', error = '', onRetry, returnFocusRef }: DocumentEditorProps) {
  const { activeEditor, activeEditorMode, activeEditorActions, finishActiveEditor } = useNoteEditing();
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const data = item?.data;
  const itemId = item?.id;
  const documentOpen = status === 'open' && !error && Boolean(data);
  const canEdit = !readOnly && documentOpen;
  const title = getEditorTitle(data?.title);
  const content = getDocumentContent(data) || { type: 'doc', content: [{ type: 'paragraph' }] };
  const editorKey = scopeKey ? itemPresentationKey(scopeKey, itemId || '') : itemId;
  const formattingAvailable = canFormatDocument(canEdit, activeEditor, activeEditorMode, activeEditorActions, editorKey);
  const canExport = documentOpen && Boolean(getDocumentContent(data));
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
    if (event.target instanceof Element && event.target.closest(
      '[data-note-toolbar-menu], [data-document-export-menu], [data-document-insert-menu]'
    )) return;
    if (event.key === 'Escape' && (event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229)) return;
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      requestClose();
      return;
    }
    if (event.key !== 'Tab') return;
    trapDocumentFocus(event, dialogRef.current);
  };

  const updateBody = (nextContent: NoteNode | string, _height?: number, reason = 'document') => {
    if (reason === 'measure') return;
    onUpdateData?.({ content: nextContent });
  };
  const updateTitle = (nextTitle: string) => onUpdateData?.({ title: nextTitle.trim() || DEFAULT_TITLE });

  const renderBody = () => {
    if (status === 'error' || error) {
      return <div className="mila-document-editor-error"><p role="alert">{error || 'This document is not available.'}</p><button type="button" onClick={onRetry}>Retry</button></div>;
    }
    if (!documentOpen) {
      return <div className="mila-document-editor-state" role="status">Loading document…</div>;
    }
    return (
      <div className="mila-document-editor-content">
        {formattingAvailable && <aside className="mila-document-editor-tools" aria-label="Document formatting">
          <NoteFormattingToolbar editor={activeEditor} mode="note" portalZIndex={110} shortcutPriority />
        </aside>}
        <div className="mila-document-editor-page">
          <NoteRichEditor mode="note" key={editorKey} itemPresentationKey={editorKey} recoveryPresentationKey={recoveryKey}
            data={{ content }} recoverySourceData={data} editable={canEdit} onChange={updateBody} onFinish={() => {}} placeholder="Start writing…" />
        </div>
      </div>
    );
  };
  const renderTitle = () => (
    canEdit && editingTitle ? <ItemTitleEditor key={`${itemId}:${title}`} value={data?.title} defaultTitle={DEFAULT_TITLE} ariaLabel="Document title"
            className="min-w-0 flex-1 border-b border-current/20 bg-transparent text-xl font-semibold outline-none select-text"
            onCommit={updateTitle} onFinish={() => setEditingTitle(false)} />
            : <button type="button" className="min-w-0 flex-1 truncate bg-transparent text-left text-xl font-semibold"
              onClick={() => { if (canEdit) setEditingTitle(true); }}>{title}</button>
  );

  return createPortal(
    <div className="mila-document-overlay" role="presentation"
      onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) requestClose(); }}
      onClick={event => event.stopPropagation()} onKeyDown={onKeyDown}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={`Document ${title}`} className="mila-document-editor">
        <header className="mila-document-editor-header">
          <FileText size={ICON_SIZE.lg} aria-hidden="true" />
          {renderTitle()}
          <DocumentInsertMenu key={editorKey} editor={activeEditor} disabled={!formattingAvailable} />
          <DocumentExportMenu onExport={exportDocument} busy={exportBusy} busyPhase={exportBusyPhase} error={exportError} onDismissError={dismissError} disabled={!canExport} />
          <button ref={closeButtonRef} type="button" aria-label="Close document" onClick={requestClose} className="rounded p-2 hover:bg-black/5"><X size={ICON_SIZE.lg} /></button>
        </header>
        {renderBody()}
      </section>
    </div>,
    document.body
  );
}
