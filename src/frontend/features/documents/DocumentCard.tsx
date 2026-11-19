import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy, FileText } from 'lucide-react';
import { EMPTY_DOCUMENT_CAPTION, getDocumentContent, getDocumentPreviewContent, getDocumentText, isDocumentDetailView, DOCUMENT_DISPLAY_MODES } from '../../../shared/domain/documentContent';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { areItemColorsEqual, getItemAccentColor, isItemAccentColor } from '../../../shared/domain/itemColor';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { useLinkLabelContext } from '../labels/LabelContext';
import { createCanvasItemSearchMatcher } from '../labels/labelSearch';
import LinkLabelChips from '../labels/LinkLabelChips';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext';
import NoteContentView from '../notes/NoteContentView';
import AttachedComments from '../comments/AttachedComments';
import ItemReactionControl from '../items/ItemReactionControl';
import OwnerPreviewItemReactionControl from '../public-sharing/OwnerPreviewItemReactionControl';
import { useNoteEditing } from '../notes/useNoteEditing';
import ItemTitleEditor from '../items/ItemTitleEditor';
import SearchHighlightText from '../search/SearchHighlightText';
import { LinkButton } from '../../tools/shared';
import { useSyncedNoteLocations } from '../notes/SyncedNoteLocationsContext';
import { uiPx } from '../../lib/uiScale';
import './document.css';
import { ICON_SIZE } from '../../lib/uiScale';

const DEFAULT_TITLE = 'New Document';
const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));
const getContrastLuminance = (color: any) => {
  const channels = [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16) / 255);
  const linear = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
};
const isDocumentIconColorLight = (color: any) => {
  const backgroundLuminance = getContrastLuminance(color);
  const contrast = (foreground: any) => {
    const luminance = getContrastLuminance(foreground);
    return (Math.max(backgroundLuminance, luminance) + 0.05) / (Math.min(backgroundLuminance, luminance) + 0.05);
  };
  return contrast('#3d4554') > contrast('#ffffff');
};
const countWords = (value: any) => String(value || '').trim().match(/\S+/gu)?.length || 0;
const sameCaptionContent = (left: any, right: any): any => {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => sameCaptionContent(value, right[index]));
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameCaptionContent(left[key], right[key]));
};
const hasDocumentPreviewText = (node: any) => Boolean(node && typeof node === 'object'
  && (typeof node.text === 'string' && node.text || node.type === 'mention'
    || (Array.isArray(node.content) && node.content.some(hasDocumentPreviewText))));

export default function DocumentCard({ item, ctx }: any) {
  const { isSelected, isEditing, setEditing, updateItemData, readOnly } = ctx;
  const itemActions: any = useOptionalItemPresentationActions();
  const { finishActiveEditor }: any = useNoteEditing();
  const { labels, searchContext } = useLinkLabelContext();
  const syncedNoteLocations: any = useSyncedNoteLocations();
  const canEdit = !readOnly && !ctx.isPreview && !ctx.isTrashPreview;
  const detailView = isDocumentDetailView(item.data);
  const previewContent = useMemo(() => getDocumentPreviewContent(item.data), [item.data]);
  const hasPreviewText = useMemo(() => hasDocumentPreviewText(getDocumentContent(item.data)), [item.data]);
  const detailWidth = ctx.isColumnCard || ctx.isUnsorted
    ? '100%'
    : (ctx.getItemDimensions?.(item)?.width ?? getItemDimensions(item).width);
  const callbacksRef = useRef<any>(null);
  const captionSessionRef = useRef<any>(null);
  const captionSessionIdRef = useRef(0);
  const captionBeginTicketRef = useRef(0);
  const captionBeginPromiseRef = useRef<any>(null);
  const captionToggleInFlightRef = useRef(false);
  const captionToggleTicketRef = useRef(0);
  const pendingCaptionEditRef = useRef<any>(null);
  const lastCaptionContextRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const [captionEditSessionId, setCaptionEditSessionId] = useState<any>(null);
  const [accentActionRevision, setAccentActionRevision] = useState(0);
  const accentActionContextRef = useRef<any>(null);
  const title = typeof item.data?.title === 'string' && item.data.title.trim() ? item.data.title : DEFAULT_TITLE;
  const matchesPersistedItem = useMemo(() => createCanvasItemSearchMatcher(searchContext, { labels }), [labels, searchContext]);
  const titleSearchQuery = !ctx.isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim()
    && (matchesPersistedItem(item) || (typeof searchContext.itemId === 'string' && searchContext.itemId === item.id))
    ? searchContext.query
    : null;
  const captionSearchQuery = !ctx.isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim()
    ? searchContext.query
    : null;
  const captionVisible = item.data?.showCaption === true;
  const accentColor = getItemAccentColor(item.data?.color);
  const accentIsLight = accentColor ? isDocumentIconColorLight(accentColor) : true;
  const captionContent = item.data?.caption || EMPTY_DOCUMENT_CAPTION;
  const words = countWords(getDocumentText(item.data));
  const syncedNote = item.data?.syncedNote;
  const showSyncedBadge = Boolean(syncedNote && syncedNoteLocations && !ctx.isPreview && !ctx.isTrashPreview);
  const popupOpen = syncedNoteLocations?.active?.noteId === item.id
    && syncedNoteLocations?.active?.groupId === syncedNote?.groupId
    && syncedNoteLocations?.active?.revision === syncedNote?.revision;
  const syncedBadgeStyle = { width: uiPx(22), height: uiPx(22), padding: uiPx(5), color: 'var(--mila-text-secondary)' };
  const commitTitle = (value: any) => {
    if (!canEdit) return;
    updateItemData?.(item.id, (data: any) => ({ ...data, title: value.trim() || DEFAULT_TITLE }));
  };
  const latestRef = useRef<any>(null);
  useLayoutEffect(() => {
    latestRef.current = { item, canEdit, isSelected, detailView, scopeKey: ctx.itemPresentationKey, updateItemData, captionVisible, accentActionRevision };
  }, [accentActionRevision, canEdit, captionVisible, ctx.itemPresentationKey, detailView, isSelected, item, updateItemData]);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captionBeginTicketRef.current += 1;
      captionToggleTicketRef.current += 1;
      captionSessionRef.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const context = `${item.id}\u0000${ctx.itemPresentationKey || ''}\u0000${canEdit}\u0000${isSelected}`;
    if (accentActionContextRef.current !== null && accentActionContextRef.current !== context) {
      setAccentActionRevision(value => value + 1);
    }
    accentActionContextRef.current = context;
  }, [canEdit, ctx.itemPresentationKey, isSelected, item.id]);
  const finishCaptionEdit = useCallback((expectedSessionId: any) => {
    if (expectedSessionId == null || captionSessionRef.current?.id !== expectedSessionId) return;
    captionSessionRef.current = null;
    if (mountedRef.current) setCaptionEditSessionId(null);
  }, []);
  const beginCaptionEdit = useCallback(async () => {
    if (captionBeginPromiseRef.current) return captionBeginPromiseRef.current;
    const initial: any = latestRef.current;
    if (!initial?.canEdit || !initial.isSelected || !initial.detailView || !initial.scopeKey) return false;
    const expected = { itemId: initial.item.id, scopeKey: initial.scopeKey };
    const ticket = ++captionBeginTicketRef.current;
    const promise = (async () => {
      if ((await finishActiveEditor()) === false) return false;
      const current: any = latestRef.current;
      if (!mountedRef.current || ticket !== captionBeginTicketRef.current || !current?.canEdit || !current.isSelected || !current.detailView
        || !current.captionVisible || current.item.id !== expected.itemId || current.scopeKey !== expected.scopeKey) return false;
      const id = ++captionSessionIdRef.current;
      const baseline = current.item.data?.caption || null;
      captionSessionRef.current = { id, itemId: expected.itemId, scopeKey: expected.scopeKey, baseline, lastSaved: baseline };
      setCaptionEditSessionId(id);
      itemActions?.setActiveItemPresentation(expected.scopeKey);
      return true;
    })();
    captionBeginPromiseRef.current = promise;
    try { return await promise; }
    finally { if (captionBeginPromiseRef.current === promise) captionBeginPromiseRef.current = null; }
  }, [finishActiveEditor, itemActions]);
  const saveCaption = useCallback((value: any, reason = 'document', expectedSessionId: any) => {
    if (reason === 'measure' || validateNoteContent(value)) return;
    const session: any = captionSessionRef.current;
    const current: any = latestRef.current;
    if (!mountedRef.current || !session || session.id !== expectedSessionId || !current?.canEdit || !current.isSelected || !current.detailView || !current.captionVisible
      || current.item.id !== session.itemId || current.scopeKey !== session.scopeKey) return;
    current.updateItemData?.(session.itemId, (currentData: any) => {
      const live: any = latestRef.current;
      if (!mountedRef.current || !live?.canEdit || !live.isSelected || !live.detailView || !live.captionVisible || live.item.id !== session.itemId
        || live.scopeKey !== session.scopeKey || captionSessionRef.current !== session) return currentData;
      const stored = currentData.caption || null;
      if (!sameCaptionContent(stored, session.baseline) && !sameCaptionContent(stored, session.lastSaved)) return currentData;
      if (sameCaptionContent(stored, value)) return currentData;
      session.lastSaved = value;
      return { ...currentData, caption: value };
    });
  }, []);
  const toggleCaption = useCallback(async () => {
    if (captionToggleInFlightRef.current) return;
    const initial: any = latestRef.current;
    if (!initial?.canEdit || !initial.isSelected || !initial.detailView || !initial.scopeKey) return;
    const expected = { itemId: initial.item.id, scopeKey: initial.scopeKey };
    const wasVisible = initial.captionVisible;
    const ticket = ++captionToggleTicketRef.current;
    captionToggleInFlightRef.current = true;
    try {
      if (await finishActiveEditor() === false) return;
      const current: any = latestRef.current;
      if (!mountedRef.current || ticket !== captionToggleTicketRef.current || !current?.canEdit || !current.isSelected || !current.detailView
        || current.item.id !== expected.itemId || current.scopeKey !== expected.scopeKey
        || current.captionVisible !== wasVisible) return;
      current.updateItemData?.(expected.itemId, (data: any) => {
        const live: any = latestRef.current;
        if (!mountedRef.current || !live?.canEdit || !live.isSelected || !live.detailView || live.item.id !== expected.itemId
          || live.scopeKey !== expected.scopeKey || (data.showCaption === true) !== wasVisible) return data;
        return { ...data, showCaption: !wasVisible };
      });
      itemActions?.setActiveItemPresentation(expected.scopeKey);
      if (wasVisible) finishCaptionEdit(captionSessionRef.current?.id);
      else if (!getDocumentText({ content: current.item.data?.caption || EMPTY_DOCUMENT_CAPTION }).trim()) {
        pendingCaptionEditRef.current = expected;
      }
    } finally { captionToggleInFlightRef.current = false; }
  }, [finishActiveEditor, finishCaptionEdit, itemActions]);
  const toggleDisplayMode = useCallback(() => {
    if (!canEdit || !ctx.itemPresentationKey) return;
    itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    updateItemData?.(item.id, (data: any) => {
      const nextDetailView = !isDocumentDetailView(data);
      const displayMode = nextDetailView ? DOCUMENT_DISPLAY_MODES.DETAIL_VIEW : DOCUMENT_DISPLAY_MODES.ICON_VIEW;
      const showMedia = nextDetailView;
      if (data.displayMode === displayMode && data.showMedia === showMedia) return data;
      return { ...data, displayMode, showMedia };
    });
  }, [canEdit, ctx.itemPresentationKey, item.id, itemActions, updateItemData]);
  const setAccent = useCallback((value: any) => {
    if (value !== null && !isItemAccentColor(value)) return;
    const initial: any = latestRef.current;
    const expectedItemId = item.id;
    const expectedScopeKey = ctx.itemPresentationKey;
    if (!mountedRef.current || !initial?.canEdit || !initial.isSelected || initial.accentActionRevision !== accentActionRevision || !expectedScopeKey
      || initial.item.id !== expectedItemId || initial.scopeKey !== expectedScopeKey) return;
    initial.updateItemData?.(expectedItemId, (currentData: any) => {
      const live: any = latestRef.current;
      if (!mountedRef.current || !live?.canEdit || !live.isSelected || live.accentActionRevision !== accentActionRevision
        || live.item.id !== expectedItemId || live.scopeKey !== expectedScopeKey) return currentData;
      if (areItemColorsEqual(currentData.color, value)) return currentData;
      return { ...currentData, color: value };
    });
  }, [accentActionRevision, ctx.itemPresentationKey, item.id]);
  const presentationEntry = useMemo(() => ({
    type: 'document',
    itemId: item.id,
    containerId: ctx.columnId || null,
    detailView,
    captionVisible,
    setAccent,
    toggleDisplayMode: () => callbacksRef.current?.toggleDisplayMode?.(),
    toggleCaption: () => callbacksRef.current?.toggleCaption?.()
  }), [captionVisible, ctx.columnId, detailView, item.id, setAccent]);
  useLayoutEffect(() => { callbacksRef.current = { toggleDisplayMode, toggleCaption }; }, [toggleCaption, toggleDisplayMode]);
  useLayoutEffect(() => {
    if (!itemActions || !canEdit || !ctx.itemPresentationKey) return undefined;
    itemActions.registerItemPresentation(ctx.itemPresentationKey, presentationEntry);
    return () => itemActions.unregisterItemPresentation(ctx.itemPresentationKey, presentationEntry);
  }, [canEdit, ctx.itemPresentationKey, itemActions, presentationEntry]);
  useLayoutEffect(() => {
    const context = `${item.id}\u0000${ctx.itemPresentationKey || ''}\u0000${canEdit}\u0000${isSelected}\u0000${detailView}`;
    if (lastCaptionContextRef.current !== null && lastCaptionContextRef.current !== context) {
      captionBeginTicketRef.current += 1;
      captionToggleTicketRef.current += 1;
      pendingCaptionEditRef.current = null;
    }
    lastCaptionContextRef.current = context;
    if (!canEdit || !isSelected || !detailView || !ctx.itemPresentationKey) {
      captionBeginTicketRef.current += 1;
      pendingCaptionEditRef.current = null;
    }
    const session: any = captionSessionRef.current;
    if (session && (!canEdit || !isSelected || !detailView || session.itemId !== item.id || session.scopeKey !== ctx.itemPresentationKey || !captionVisible)) {
      captionBeginTicketRef.current += 1;
      finishCaptionEdit(session.id);
    }
  }, [canEdit, captionVisible, ctx.itemPresentationKey, detailView, finishCaptionEdit, isSelected, item.id]);
  useLayoutEffect(() => {
    const pending: any = pendingCaptionEditRef.current;
    if (!pending || !captionVisible || !canEdit || !isSelected || !detailView
      || pending.itemId !== item.id || pending.scopeKey !== ctx.itemPresentationKey) return;
    pendingCaptionEditRef.current = null;
    void beginCaptionEdit();
  }, [beginCaptionEdit, canEdit, captionVisible, ctx.itemPresentationKey, detailView, isSelected, item.id]);
  const openDocument = (event: any) => {
    event?.stopPropagation?.();
    ctx.onOpenFilePreview?.(item, event);
  };

  return (
    <>
    <div data-item-presentation-owner-id={item.id}
      onFocusCapture={() => { if (canEdit && ctx.itemPresentationKey) itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); }}
      className={`mila-document-card ${detailView ? 'mila-document-card-detail' : ''} ${ctx.isColumnCard ? 'mila-document-card-column' : ''} ${ctx.isUnsorted ? 'mila-document-card-unsorted' : ''} ${isSelected ? 'mila-document-card-selected' : ''}`}
      style={detailView ? { width: detailWidth } : undefined}
      onDoubleClick={openDocument}
      onContextMenu={event => {
        if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
        event.preventDefault();
        event.stopPropagation();
        ctx.onShowContextMenu(event, item, isSelected);
      }}>
      {detailView ? (
        <div className="mila-document-detail-preview">
          {hasPreviewText
            ? <NoteContentView data={{ content: previewContent }} className="mila-document-detail-preview-content" />
            : <div className="mila-document-detail-empty">Double click to start writing</div>}
        </div>
      ) : <div className={`mila-document-icon${accentColor ? ` mila-document-icon-colored ${accentIsLight ? 'mila-document-icon-background-light' : 'mila-document-icon-background-dark'}` : ''}`} aria-hidden="true">
        {accentColor
          ? <span className="mila-document-paper" style={{ backgroundColor: accentColor, color: accentColor }}><FileText size={44} strokeWidth={1.5} aria-hidden="true" /></span>
          : <FileText size={48} strokeWidth={1.5} aria-hidden="true" />}
      </div>}
      <div className={`mila-document-details ${detailView ? 'mila-document-detail-metadata' : ''}`}>
        {detailView && <div className="mila-document-detail-icon" aria-hidden="true"><FileText size={32} strokeWidth={1.5} /></div>}
        <div className="mila-document-detail-copy">
        <div className="mila-document-title">
        {canEdit && isEditing ? (
          <ItemTitleEditor value={item.data?.title} defaultTitle={DEFAULT_TITLE} ariaLabel="Document title"
            className={`w-full min-w-0 border-b border-current/30 bg-transparent ${detailView ? 'text-left' : 'text-center'} text-sm font-semibold outline-none select-text`}
            onCommit={commitTitle} onFinish={() => setEditing?.(false)} />
        ) : (
          <button type="button" className="mila-document-title-button" title={title}
            onDoubleClick={openDocument}
            onClick={event => { event.stopPropagation(); if (canEdit) { if (ctx.itemPresentationKey) itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); setEditing?.(true); } }}>
            <SearchHighlightText value={title} query={titleSearchQuery} mode="phrase" />
          </button>
        )}
        </div>
        <div className="mila-document-word-count">{words} {words === 1 ? 'word' : 'words'}</div>
        </div>
      </div>
      {detailView && captionVisible && <div className="mila-document-caption" data-document-caption
        onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }}
        onClick={event => {
          if (!canEdit || !isSelected || captionEditSessionId != null) return;
          event.preventDefault();
          event.stopPropagation();
          void beginCaptionEdit();
        }}
        onDoubleClick={event => event.stopPropagation()}>
        {captionEditSessionId != null && canEdit
          ? <Suspense fallback={<NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />}>
            <NoteRichEditor key={`${item.id}:document-caption:${captionEditSessionId}`} itemPresentationKey={ctx.itemPresentationKey}
              mode="note" content={captionContent} searchQuery={captionSearchQuery} searchMode="word"
              placeholder="Add a description" editable emptyBackspaceBehavior="native-caption"
              onChange={(value, _height, reason) => saveCaption(value, reason, captionEditSessionId)}
              onEmptyBackspace={() => {
                const session: any = captionSessionRef.current;
                const latest: any = latestRef.current;
                if (!session || session.id !== captionEditSessionId || !latest?.canEdit || !latest.isSelected || !latest.detailView
                  || latest.item.id !== session.itemId || latest.scopeKey !== session.scopeKey) return;
                latest.updateItemData?.(session.itemId, (data: any) => {
                  const currentSession = captionSessionRef.current;
                  const live: any = latestRef.current;
                  if (!mountedRef.current || currentSession !== session || !live?.canEdit || !live.isSelected || !live.detailView
                    || !live.captionVisible || live.item.id !== session.itemId || live.scopeKey !== session.scopeKey
                    || (!sameCaptionContent(data.caption || null, session.baseline)
                      && !sameCaptionContent(data.caption || null, session.lastSaved))) return data;
                  return { ...data, showCaption: false };
                });
                finishCaptionEdit(session.id);
              }}
              onFinish={() => finishCaptionEdit(captionEditSessionId)} />
          </Suspense>
          : <NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />}
      </div>}
      {detailView && <LinkLabelChips item={item} className="mila-document-label-chips"
        style={{ margin: '0 18px 12px' }} searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />}
      {detailView && accentColor && <div className={`mila-document-color-bar${isSelected || isEditing ? ' mila-document-color-target' : ''}`} aria-hidden="true" style={{ backgroundColor: accentColor }} />}
      {syncedNote && (showSyncedBadge
        ? <button type="button" title="Synced note" aria-label="Show synced copies"
          aria-expanded={popupOpen} aria-controls={popupOpen ? 'synced-note-locations-popup' : undefined}
          className="mila-document-synced-badge" style={syncedBadgeStyle}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); syncedNoteLocations.toggle(item, event.currentTarget); }}
          onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </button>
        : <span title="Synced note" aria-label="Synced note" className="mila-document-synced-badge" style={syncedBadgeStyle}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </span>)}
      {isSelected && ctx.onLinkStart && canEdit && <LinkButton onPointerDown={ctx.onLinkStart} item={item} />}
    </div>
    {detailView && (ctx.ownerPreviewReaction ? <OwnerPreviewItemReactionControl
      key={`owner-preview:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
      item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} />
      : <ItemReactionControl key={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        itemId={item.id} containerId={ctx.columnId || null} reactions={item.data?.reactions}
        actorId={ctx.commentActions?.actorId}
        canReact={!readOnly && !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
        pending={ctx.commentActions?.hasPending === true}
        scopeKey={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
        showAdd={false}
        onToggleReaction={(emoji: any) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />)}
    <AttachedComments item={item} ctx={{ ...ctx, attachedCommentsHidden: !detailView }} />
    </>
  );
}
