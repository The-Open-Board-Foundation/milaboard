import { useMemo } from 'react';
import { Copy, FileText } from 'lucide-react';
import { getDocumentText } from '../../../shared/domain/documentContent.js';
import { useLinkLabelContext } from '../labels/LabelContext.js';
import { createCanvasItemSearchMatcher } from '../labels/labelSearch.js';
import ItemTitleEditor from '../items/ItemTitleEditor.jsx';
import SearchHighlightText from '../search/SearchHighlightText.jsx';
import { LinkButton } from '../../tools/shared.jsx';
import { useSyncedNoteLocations } from '../notes/SyncedNoteLocationsContext.js';
import { uiPx } from '../../lib/uiScale.js';
import './document.css';

const DEFAULT_TITLE = 'New Document';
const countWords = value => String(value || '').trim().match(/\S+/gu)?.length || 0;

export default function DocumentCard({ item, ctx }) {
  const { isSelected, isEditing, setEditing, updateItemData, readOnly } = ctx;
  const { labels, searchContext } = useLinkLabelContext();
  const syncedNoteLocations = useSyncedNoteLocations();
  const canEdit = !readOnly && !ctx.isPreview && !ctx.isTrashPreview;
  const title = typeof item.data?.title === 'string' && item.data.title.trim() ? item.data.title : DEFAULT_TITLE;
  const matchesPersistedItem = useMemo(() => createCanvasItemSearchMatcher(searchContext, { labels }), [labels, searchContext]);
  const titleSearchQuery = !ctx.isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim()
    && (matchesPersistedItem(item) || (typeof searchContext.itemId === 'string' && searchContext.itemId === item.id))
    ? searchContext.query
    : null;
  const words = countWords(getDocumentText(item.data));
  const syncedNote = item.data?.syncedNote;
  const showSyncedBadge = Boolean(syncedNote && syncedNoteLocations && !ctx.isPreview && !ctx.isTrashPreview);
  const popupOpen = syncedNoteLocations?.active?.noteId === item.id
    && syncedNoteLocations?.active?.groupId === syncedNote?.groupId
    && syncedNoteLocations?.active?.revision === syncedNote?.revision;
  const syncedBadgeStyle = { width: uiPx(22), height: uiPx(22), padding: uiPx(5), color: 'var(--mila-text-secondary)' };
  const commitTitle = value => {
    if (!canEdit) return;
    updateItemData?.(item.id, data => ({ ...data, title: value.trim() || DEFAULT_TITLE }));
  };
  const openDocument = event => {
    event?.stopPropagation?.();
    ctx.onOpenFilePreview?.(item, event);
  };

  return (
    <div className={`mila-document-card ${ctx.isColumnCard ? 'mila-document-card-column' : ''} ${isSelected ? 'mila-document-card-selected' : ''}`}
      onDoubleClick={openDocument}
      onContextMenu={event => {
        if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
        event.preventDefault();
        event.stopPropagation();
        ctx.onShowContextMenu(event, item, isSelected);
      }}>
      <div className="mila-document-icon" aria-hidden="true">
        <FileText size={48} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <div className="mila-document-details">
        <div className="mila-document-title">
        {canEdit && isEditing ? (
          <ItemTitleEditor value={item.data?.title} defaultTitle={DEFAULT_TITLE} ariaLabel="Document title"
            className="w-full min-w-0 border-b border-current/30 bg-transparent text-center text-sm font-semibold outline-none select-text"
            onCommit={commitTitle} onFinish={() => setEditing?.(false)} />
        ) : (
          <button type="button" className="mila-document-title-button" title={title}
            onDoubleClick={openDocument}
            onClick={event => { event.stopPropagation(); if (canEdit) setEditing?.(true); }}>
            <SearchHighlightText value={title} query={titleSearchQuery} mode="phrase" />
          </button>
        )}
        </div>
        <div className="mila-document-word-count">{words} {words === 1 ? 'word' : 'words'}</div>
      </div>
      {syncedNote && (showSyncedBadge
        ? <button type="button" title="Synced note" aria-label="Show synced copies"
          aria-expanded={popupOpen} aria-controls={popupOpen ? 'synced-note-locations-popup' : undefined}
          className="mila-document-synced-badge" style={syncedBadgeStyle}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); syncedNoteLocations.toggle(item, event.currentTarget); }}
          onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
          <Copy size={12} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </button>
        : <span title="Synced note" aria-label="Synced note" className="mila-document-synced-badge" style={syncedBadgeStyle}>
          <Copy size={12} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </span>)}
      {isSelected && ctx.onLinkStart && canEdit && <LinkButton onPointerDown={ctx.onLinkStart} item={item} />}
    </div>
  );
}
