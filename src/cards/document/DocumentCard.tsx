import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import { getCardTextSearchQuery } from '../../frontend/features/search/canvasSearchQuery';
import GitAttachmentBadges from '../../frontend/features/items/GitAttachmentBadges';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { Copy, FileText } from 'lucide-react';
import type { CardProps, ItemData, ToolItem, UpdateItemData } from '../../frontend/tools/cardConfiguration';
import { EMPTY_DOCUMENT_CAPTION, getDocumentContent, getDocumentPreviewContent, getDocumentText, isDocumentDetailView, DOCUMENT_DISPLAY_MODES } from '../../shared/domain/documentContent';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { areItemColorsEqual, getItemAccentColor, isItemAccentColor } from '../../shared/domain/itemColor';
import { validateNoteContent } from '../../shared/domain/noteContent';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { createCanvasItemSearchMatcher } from '../../frontend/features/labels/labelSearch';
import LinkLabelChips from '../../frontend/features/labels/LinkLabelChips';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import AttachedComments from '../comment/AttachedComments';
import ItemReactionControl from '../../frontend/features/items/ItemReactionControl';
import { OwnerPreviewItemReactionControl } from '../../frontend/features/public-sharing/OwnerPreviewControls';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import ItemTitleEditor from '../../frontend/features/items/ItemTitleEditor';
import SearchHighlightText from '../../frontend/features/search/SearchHighlightText';
import { LinkButton } from '../../frontend/tools/shared';
import { useSyncedNoteLocations } from '../note/SyncedNoteLocationsContext';
import { uiPx } from '../../frontend/lib/uiScale';
import './document.css';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { DocumentData } from './documentTypes';

const DEFAULT_TITLE = 'New Document';
/** The caption editing session of one card. */
interface CaptionSession {
  id: number;
  itemId: string;
  scopeKey: string;
  baseline: unknown;
  lastSaved: unknown;
}

/** Names the item and presentation that an action was started for. */
interface ScopedTarget {
  itemId: string;
  scopeKey: string;
}

/** The newest props, so late callbacks can check that they are still current. */
interface LatestState {
  item: ToolItem;
  canEdit: boolean;
  isSelected: boolean | undefined;
  detailView: boolean;
  scopeKey: string | undefined;
  updateItemData: UpdateItemData | undefined;
  captionVisible: boolean;
  accentActionRevision: number;
}

const getContrastLuminance = (color: string) => {
  const channels = [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16) / 255);
  const linear = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return (0.2126 * linear[0]) + (0.7152 * linear[1]) + (0.0722 * linear[2]);
};
const isDocumentIconColorLight = (color: string) => {
  const backgroundLuminance = getContrastLuminance(color);
  const contrast = (foreground: string) => {
    const luminance = getContrastLuminance(foreground);
    return (Math.max(backgroundLuminance, luminance) + 0.05) / (Math.min(backgroundLuminance, luminance) + 0.05);
  };
  return contrast('#3d4554') > contrast('#ffffff');
};
const countWords = (value: unknown) => String(value || '').trim().match(/\S+/gu)?.length || 0;
const sameCaptionContent = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => sameCaptionContent(value, right[index]));
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = Object.keys(leftRecord);
  return keys.length === Object.keys(rightRecord).length
    && keys.every(key => Object.hasOwn(rightRecord, key) && sameCaptionContent(leftRecord[key], rightRecord[key]));
};
interface PreviewNode {
  type?: string;
  text?: string;
  content?: PreviewNode[];
}

const hasDocumentPreviewText = (node: PreviewNode | null | undefined): boolean => Boolean(node && typeof node === 'object'
  && (typeof node.text === 'string' && node.text || node.type === 'mention'
    || (Array.isArray(node.content) && node.content.some(hasDocumentPreviewText))));

function getDocumentCardWidth(item: ToolItem, ctx: CardProps['ctx']) {
  return ctx.isColumnCard || ctx.isUnsorted ? '100%' : (ctx.getItemDimensions?.(item)?.width ?? getItemDimensions(item).width);
}

function getCardTitle(title: unknown) {
  return typeof title === 'string' && title.trim() ? title : DEFAULT_TITLE;
}

function matchesTitleSearch(item: ToolItem, search: any, matchesPersistedItem: (item: ToolItem) => boolean) {
  return matchesPersistedItem(item) || (typeof search.itemId === 'string' && search.itemId === item.id);
}

function canEditDocumentCard(ctx: CardProps['ctx']) {
  return !ctx.readOnly && !ctx.isPreview && !ctx.isTrashPreview;
}

function hasCaptionText(item: ToolItem) {
  return Boolean(getDocumentText({ content: item.data?.caption || EMPTY_DOCUMENT_CAPTION }).trim());
}

function getCaptionTarget(state: LatestState | null) {
  if (!state?.canEdit || !state.isSelected || !state.detailView || !state.scopeKey) return null;
  return { itemId: state.item.id, scopeKey: state.scopeKey };
}

function getDocumentCardClass(ctx: CardProps['ctx'], detailView: boolean) {
  return `mila-document-card ${detailView ? 'mila-document-card-detail' : ''} ${ctx.isColumnCard ? 'mila-document-card-column mila-column-inset' : ''} ${ctx.isUnsorted ? 'mila-document-card-unsorted' : ''} ${ctx.isSelected ? 'mila-card-selected' : ''}`;
}

function matchesCaptionTarget(state: LatestState | null, target: ScopedTarget): state is LatestState {
  return Boolean(state?.canEdit && state.isSelected && state.detailView
    && state.item.id === target.itemId && state.scopeKey === target.scopeKey);
}

export default function DocumentCard({ item, ctx }: CardProps) {
  const documentData: DocumentData = item.data;
  const { isSelected, isEditing, setEditing, updateItemData } = ctx;
  const itemActions = useOptionalItemPresentationActions();
  const { finishActiveEditor } = useNoteEditing();
  const { labels, searchContext } = useLinkLabelContext();
  const syncedNoteLocations = useSyncedNoteLocations();
  const canEdit = canEditDocumentCard(ctx);
  const detailView = isDocumentDetailView(item.data);
  const previewContent = useMemo(() => getDocumentPreviewContent(item.data), [item.data]);
  const hasPreviewText = useMemo(() => hasDocumentPreviewText(getDocumentContent(item.data)), [item.data]);
  const detailWidth = getDocumentCardWidth(item, ctx);
  const callbacksRef = useRef<{ toggleDisplayMode: () => void; toggleCaption: () => Promise<void> } | null>(null);
  const captionSessionRef = useRef<CaptionSession | null>(null);
  const captionSessionIdRef = useRef(0);
  const captionBeginTicketRef = useRef(0);
  const captionBeginPromiseRef = useRef<Promise<boolean> | null>(null);
  const captionToggleInFlightRef = useRef(false);
  const captionToggleTicketRef = useRef(0);
  const pendingCaptionEditRef = useRef<ScopedTarget | null>(null);
  const lastCaptionContextRef = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const [captionEditSessionId, setCaptionEditSessionId] = useState<number | null>(null);
  const [accentActionRevision, setAccentActionRevision] = useState(0);
  const accentActionContextRef = useRef<string | null>(null);
  const title = getCardTitle(documentData.title);
  const matchesPersistedItem = useMemo(() => createCanvasItemSearchMatcher(searchContext, { labels }), [labels, searchContext]);
  const captionSearchQuery = getCardTextSearchQuery(ctx, searchContext);
  const titleSearchQuery = captionSearchQuery && matchesTitleSearch(item, searchContext, matchesPersistedItem) ? captionSearchQuery : null;
  const captionVisible = documentData.showCaption === true;
  const accentColor = getItemAccentColor(documentData.color);
  const accentIsLight = accentColor ? isDocumentIconColorLight(accentColor) : true;
  const captionContent = documentData.caption || EMPTY_DOCUMENT_CAPTION;
  const words = countWords(getDocumentText(item.data));
  const commitTitle = (value: string) => {
    if (!canEdit) return;
    updateItemData?.(item.id, (data: ItemData) => ({ ...data, title: value.trim() || DEFAULT_TITLE }));
  };
  const latestRef = useRef<LatestState | null>(null);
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
  const finishCaptionEdit = useCallback((expectedSessionId: number | null | undefined) => {
    if (expectedSessionId == null || captionSessionRef.current?.id !== expectedSessionId) return;
    captionSessionRef.current = null;
    if (mountedRef.current) setCaptionEditSessionId(null);
  }, []);
  const beginCaptionEdit = useCallback(async () => {
    if (captionBeginPromiseRef.current) return captionBeginPromiseRef.current;
    const initial = latestRef.current;
    if (!initial?.canEdit || !initial.isSelected || !initial.detailView || !initial.scopeKey) return false;
    const expected = { itemId: initial.item.id, scopeKey: initial.scopeKey };
    const ticket = ++captionBeginTicketRef.current;
    const promise = (async () => {
      if ((await finishActiveEditor()) === false) return false;
      const current = latestRef.current;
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
  const saveCaption = useCallback((value: unknown, reason = 'document', expectedSessionId: number | null) => {
    if (reason === 'measure' || validateNoteContent(value)) return;
    const session = captionSessionRef.current;
    const current = latestRef.current;
    if (!mountedRef.current || !session || session.id !== expectedSessionId || !current?.canEdit || !current.isSelected || !current.detailView || !current.captionVisible
      || current.item.id !== session.itemId || current.scopeKey !== session.scopeKey) return;
    current.updateItemData?.(session.itemId, (currentData: ItemData) => {
      const live = latestRef.current;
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
    const initial = latestRef.current;
    if (!initial) return;
    const expected = getCaptionTarget(initial);
    if (!expected) return;
    const wasVisible = initial.captionVisible;
    const ticket = ++captionToggleTicketRef.current;
    captionToggleInFlightRef.current = true;
    try {
      if (await finishActiveEditor() === false) return;
      const current = latestRef.current;
      if (!mountedRef.current || ticket !== captionToggleTicketRef.current
        || !matchesCaptionTarget(current, expected) || current.captionVisible !== wasVisible) return;
      current.updateItemData?.(expected.itemId, (data: ItemData) => {
        const live = latestRef.current;
        if (!mountedRef.current || !matchesCaptionTarget(live, expected) || (data.showCaption === true) !== wasVisible) return data;
        return { ...data, showCaption: !wasVisible };
      });
      itemActions?.setActiveItemPresentation(expected.scopeKey);
      if (wasVisible) finishCaptionEdit(captionSessionRef.current?.id);
      else if (!hasCaptionText(current.item)) {
        pendingCaptionEditRef.current = expected;
      }
    } finally { captionToggleInFlightRef.current = false; }
  }, [finishActiveEditor, finishCaptionEdit, itemActions]);
  const toggleDisplayMode = useCallback(() => {
    if (!canEdit || !ctx.itemPresentationKey) return;
    itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    updateItemData?.(item.id, (data: ItemData) => {
      const nextDetailView = !isDocumentDetailView(data);
      const displayMode = nextDetailView ? DOCUMENT_DISPLAY_MODES.DETAIL_VIEW : DOCUMENT_DISPLAY_MODES.ICON_VIEW;
      const showMedia = nextDetailView;
      if (data.displayMode === displayMode && data.showMedia === showMedia) return data;
      return { ...data, displayMode, showMedia };
    });
  }, [canEdit, ctx.itemPresentationKey, item.id, itemActions, updateItemData]);
  const setAccent = useCallback((value: unknown) => {
    if (value !== null && !isItemAccentColor(value)) return;
    const initial = latestRef.current;
    const expectedItemId = item.id;
    const expectedScopeKey = ctx.itemPresentationKey;
    if (!mountedRef.current || !initial?.canEdit || !initial.isSelected || initial.accentActionRevision !== accentActionRevision || !expectedScopeKey
      || initial.item.id !== expectedItemId || initial.scopeKey !== expectedScopeKey) return;
    initial.updateItemData?.(expectedItemId, (currentData: ItemData) => {
      const live = latestRef.current;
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
    const key = ctx.itemPresentationKey;
    if (!itemActions || !canEdit || !key) return undefined;
    itemActions.registerItemPresentation(key, presentationEntry);
    return () => itemActions.unregisterItemPresentation(key, presentationEntry);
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
    const session = captionSessionRef.current;
    if (session && (!canEdit || !isSelected || !detailView || session.itemId !== item.id || session.scopeKey !== ctx.itemPresentationKey || !captionVisible)) {
      captionBeginTicketRef.current += 1;
      finishCaptionEdit(session.id);
    }
  }, [canEdit, captionVisible, ctx.itemPresentationKey, detailView, finishCaptionEdit, isSelected, item.id]);
  useLayoutEffect(() => {
    const pending = pendingCaptionEditRef.current;
    if (!pending || !captionVisible || !canEdit || !isSelected || !detailView
      || pending.itemId !== item.id || pending.scopeKey !== ctx.itemPresentationKey) return;
    pendingCaptionEditRef.current = null;
    void beginCaptionEdit();
  }, [beginCaptionEdit, canEdit, captionVisible, ctx.itemPresentationKey, detailView, isSelected, item.id]);
  const openDocument = (event: SyntheticEvent) => {
    event.stopPropagation();
    ctx.onOpenFilePreview?.(item, event);
  };

  const renderSyncedBadge = () => {
    const syncedNote = item.data?.syncedNote;
    if (!syncedNote) return null;
    const showSyncedBadge = Boolean(syncedNoteLocations && !ctx.isPreview && !ctx.isTrashPreview);
    const active = syncedNoteLocations?.active;
    const popupOpen = active?.noteId === item.id && active.groupId === syncedNote.groupId && active.revision === syncedNote.revision;
    const syncedBadgeStyle = { width: uiPx(22), height: uiPx(22), padding: uiPx(5), color: 'var(--mila-text-secondary)' };
    return (
      showSyncedBadge
        ? <button type="button" title="Synced note" aria-label="Show synced copies"
          aria-expanded={popupOpen} aria-controls={popupOpen ? 'synced-note-locations-popup' : undefined}
          className="mila-document-synced-badge" style={syncedBadgeStyle}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); syncedNoteLocations?.toggle(item, event.currentTarget); }}
          onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </button>
        : <span title="Synced note" aria-label="Synced note" className="mila-document-synced-badge" style={syncedBadgeStyle}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </span>
    );
  };
  const renderReactions = () => {
    if (!detailView) return null;
    const containerId = ctx.columnId || null;
    const scope = `${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`;
    const actions = ctx.commentActions;
    if (ctx.ownerPreviewReaction) return <OwnerPreviewItemReactionControl
      key={`owner-preview:${scope}`}
      item={item} containerId={containerId} actions={ctx.ownerPreviewReaction} />;
    const reactionKey = `${actions?.scopeToken || ''}:${scope}`;
    return <ItemReactionControl key={reactionKey}
        itemId={item.id} containerId={containerId} reactions={item.data?.reactions}
        actorId={ctx.commentActions?.actorId}
        canReact={canEdit && actions?.canWriteItems === true}
        pending={ctx.commentActions?.hasPending === true}
        scopeKey={reactionKey}
        showAdd={false}
        onToggleReaction={(emoji: string) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />;
  };
  const renderPreview = () => (
    detailView ? (
        <div className="mila-document-detail-preview">
          {hasPreviewText
            ? <NoteContentView data={{ content: previewContent }} searchQuery={captionSearchQuery} className="mila-document-detail-preview-content" />
            : <div className="mila-document-detail-empty">Double click to start writing</div>}
        </div>
      ) : <div className={`mila-document-icon${accentColor ? ` mila-document-icon-colored ${accentIsLight ? 'mila-document-icon-background-light' : 'mila-document-icon-background-dark'}` : ''}`} aria-hidden="true">
        {accentColor
          ? <span className="mila-document-paper" style={{ backgroundColor: accentColor, color: accentColor }}><FileText size={44} strokeWidth={1.5} aria-hidden="true" /></span>
          : <span className="mila-document-paper"><FileText size={48} strokeWidth={1.5} aria-hidden="true" /></span>}
      </div>
  );
  const renderDetails = () => (
    <div className={`mila-document-details ${detailView ? 'mila-document-detail-metadata' : ''}`}>
        {detailView && <div className="mila-document-detail-icon" aria-hidden="true"><FileText size={32} strokeWidth={1.5} /></div>}
        <div className="mila-document-detail-copy">
        <div className="mila-document-title">
        {canEdit && isEditing ? (
          <ItemTitleEditor value={documentData.title} defaultTitle={DEFAULT_TITLE} ariaLabel="Document title"
            className={`w-full min-w-0 border-b border-current/30 bg-transparent ${detailView ? 'text-left' : 'text-center'} mila-icon-title outline-none select-text`}
            onCommit={commitTitle} onFinish={() => setEditing?.(false)} />
        ) : (
          <button type="button" className="mila-document-title-button mila-icon-title" title={title}
            onDoubleClick={openDocument}
            onClick={event => { event.stopPropagation(); if (canEdit) { if (ctx.itemPresentationKey) itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); setEditing?.(true); } }}>
            <SearchHighlightText value={title} query={titleSearchQuery} mode="phrase" />
          </button>
        )}
        </div>
        <div className="mila-document-word-count mila-icon-count">{words} {words === 1 ? 'word' : 'words'}</div>
        </div>
      </div>
  );
  const renderCaption = () => (
    detailView && captionVisible && <div className="mila-document-caption" data-document-caption
        onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }}
        onClick={event => {
          if (!canEdit || !isSelected || captionEditSessionId != null) return;
          event.preventDefault();
          event.stopPropagation();
          void beginCaptionEdit();
        }}
        onDoubleClick={event => event.stopPropagation()}>
        {captionEditSessionId != null && canEdit
          ? <NoteRichEditor loading={<NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />} key={`${item.id}:document-caption:${captionEditSessionId}`} itemPresentationKey={ctx.itemPresentationKey}
              mode="note" content={captionContent} searchQuery={captionSearchQuery} searchMode="word"
              placeholder="Add a description" editable emptyBackspaceBehavior="native-caption"
              onChange={(value, _height, reason) => saveCaption(value, reason, captionEditSessionId)}
              onEmptyBackspace={() => {
                const session = captionSessionRef.current;
                const latest = latestRef.current;
                if (!session || session.id !== captionEditSessionId || !latest?.canEdit || !latest.isSelected || !latest.detailView
                  || latest.item.id !== session.itemId || latest.scopeKey !== session.scopeKey) return;
                latest.updateItemData?.(session.itemId, (data: ItemData) => {
                  const currentSession = captionSessionRef.current;
                  const live = latestRef.current;
                  if (!mountedRef.current || currentSession !== session || !live?.canEdit || !live.isSelected || !live.detailView
                    || !live.captionVisible || live.item.id !== session.itemId || live.scopeKey !== session.scopeKey
                    || (!sameCaptionContent(data.caption || null, session.baseline)
                      && !sameCaptionContent(data.caption || null, session.lastSaved))) return data;
                  return { ...data, showCaption: false };
                });
                finishCaptionEdit(session.id);
              }}
              onFinish={() => finishCaptionEdit(captionEditSessionId)} />
          : <NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />}
      </div>
  );
  const renderAccentBar = () => (
    detailView && accentColor && <div className={`mila-document-color-bar${isSelected || isEditing ? ' mila-document-color-target' : ''}`} aria-hidden="true" style={{ backgroundColor: accentColor }} />
  );
  return (
    <>
    <div data-item-presentation-owner-id={item.id}
      onFocusCapture={() => { if (canEdit && ctx.itemPresentationKey) itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); }}
      className={getDocumentCardClass(ctx, detailView)}
      style={detailView ? { width: detailWidth } : undefined}
      onDoubleClick={openDocument}
      onContextMenu={event => {
        if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
        event.preventDefault();
        event.stopPropagation();
        ctx.onShowContextMenu(event, item, isSelected);
      }}>
      {renderPreview()}
      {renderDetails()}
      {renderCaption()}
      {detailView && <GitAttachmentBadges item={item} />}
      {detailView && <LinkLabelChips item={item} className="mila-document-label-chips"
        style={{ margin: '0 18px 12px' }} searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />}
      {renderAccentBar()}
      {renderSyncedBadge()}
      {isSelected && ctx.onLinkStart && canEdit && <LinkButton onPointerDown={ctx.onLinkStart} item={item} />}
    </div>
    {renderReactions()}
    <AttachedComments item={item} ctx={{ ...ctx, attachedCommentsHidden: !detailView }} />
    </>
  );
}
