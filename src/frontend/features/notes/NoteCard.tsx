import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { getDefaultItemDimensions, getItemDimensions, getNoteHeightConstraints, NOTE_OVERFLOW_PADDING_GU, NOTE_RESIZE_PADDING_GU } from '../../../shared/domain/itemGeometry';
import { createNoteContent, getNoteContent, getNoteText } from '../../../shared/domain/noteContent';
import { areItemColorsEqual, getNoteBackgroundColor, getNoteForegroundColor, getItemAccentColor } from '../../../shared/domain/itemColor';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext';
import { useLinkLabelContext } from '../labels/LabelContext';
import NoteContentView from './NoteContentView';
import NoteRichEditor from './NoteRichEditor';
import LinkLabelChips from '../labels/LinkLabelChips';
import AttachedComments from '../comments/AttachedComments';
import ItemReactionControl from '../items/ItemReactionControl';
import OwnerPreviewItemReactionControl from '../public-sharing/OwnerPreviewItemReactionControl';
import { useSyncedNoteLocations } from './SyncedNoteLocationsContext';
import { LinkButton, ResizeGrabber } from '../../tools/shared';
import { uiPx } from '../../lib/uiScale';
import { useInterfaceScale } from '../../hooks/useInterfaceSize';
import { ICON_SIZE } from '../../lib/uiScale';

const hasCallout = (node: any) => node?.type === 'callout' || (node?.content || []).some(hasCallout);

export default function NoteCard({ item, ctx }: any) {
  const interfaceScale = useInterfaceScale();
  const { isSelected, isEditing, setEditing, updateItemData, onResizeStart, onLinkStart, onDelete, isColumnCard, isUnsorted, readOnly } = ctx;
  const { searchContext } = useLinkLabelContext();
  const searchQuery = !ctx.isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim()
    ? searchContext.query
    : null;
  const isCanvasNote = !isColumnCard && !isUnsorted;
  const content = getNoteContent(item.data) || createNoteContent();
  const isEmptyHeading = content.content?.length === 1
    && content.content[0]?.type === 'heading'
    && !(content.content[0]?.content || []).length;
  const itemActions: any = useOptionalItemPresentationActions();
  const syncedNoteLocations: any = useSyncedNoteLocations();
  const callbacksRef = useRef<any>(null);
  const noteCardRef = useRef<any>(null);
  const [calloutPickerRequest, setCalloutPickerRequest] = useState(null);
  const [showHeightOverflow, setShowHeightOverflow] = useState(false);
  const setBackground = useCallback((value: any) => {
    if (!readOnly) updateItemData(item.id, (currentData: any) => {
      if (areItemColorsEqual(currentData.backgroundColor, value)) return currentData;
      return { ...currentData, backgroundColor: value };
    });
  }, [item.id, readOnly, updateItemData]);
  const setAccent = useCallback((value: any) => {
    if (!readOnly) updateItemData(item.id, (currentData: any) => {
      if (areItemColorsEqual(currentData.color, value)) return currentData;
      return { ...currentData, color: value };
    });
  }, [item.id, readOnly, updateItemData]);
  const entry = useMemo(() => ({
    type: 'note', itemId: item.id, containerId: ctx.columnId || null,
    setBackground: (value: any) => callbacksRef.current?.setBackground?.(value),
    setAccent: (value: any) => callbacksRef.current?.setAccent?.(value)
  }), [ctx.columnId, item.id]);
  const finishEditing = () => {
    setEditing(false);
    if (itemActions?.getActiveItemPresentationKey() === ctx.itemPresentationKey) itemActions.setActiveItemPresentation(null);
  };
  const openCalloutPicker = (ordinal: any) => {
    if (readOnly || !Number.isInteger(ordinal)) return;
    setCalloutPickerRequest(ordinal);
    itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setEditing(true);
  };
  useLayoutEffect(() => { callbacksRef.current = { setBackground, setAccent }; }, [setAccent, setBackground]);
  useLayoutEffect(() => {
    if (!itemActions || readOnly || !ctx.itemPresentationKey) return undefined;
    itemActions.registerItemPresentation(ctx.itemPresentationKey, entry);
    return () => itemActions.unregisterItemPresentation(ctx.itemPresentationKey, entry);
  }, [ctx.itemPresentationKey, entry, itemActions, readOnly]);
  useLayoutEffect(() => {
    const card: any = noteCardRef.current;
    if (!card || isEditing || item.data.autoHeight !== false || !Number.isFinite(item.data.maxHeightGU)) {
      setShowHeightOverflow(false);
      return undefined;
    }
    const measure = () => {
      const contentElement = card.querySelector('.note-rich-editor, .note-rich-content');
      const editorHeight = contentElement
        ? Number.parseFloat(window.getComputedStyle(contentElement).height)
        : 0;
      const maxHeight = item.data.maxHeightGU * 10 - NOTE_OVERFLOW_PADDING_GU * 10;
      const overflowing = Boolean(contentElement) && editorHeight > maxHeight;
      setShowHeightOverflow(current => current === overflowing ? current : overflowing);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    const contentElement = card.querySelector('.note-rich-editor, .note-rich-content');
    if (contentElement) observer.observe(contentElement);
    return () => observer.disconnect();
  }, [isEditing, item.data.autoHeight, item.data.content, item.data.maxHeightGU, item.id]);

  const updateContentAndHeight = (nextContent: any, contentHeight: any, reason = 'document') => {
    const contentChanged = JSON.stringify(nextContent) !== JSON.stringify(content);
    if (typeof item.data.autoHeight === 'boolean' && (reason === 'measure' || !contentChanged)) return;
    const minimumHeight = Number.isFinite(item.data.minHeight) ? item.data.minHeight : 0;
    const defaultHeight = isCanvasNote ? getDefaultItemDimensions('note').height : 68;
    const nextHeight = Number.isFinite(contentHeight)
      ? Math.max(defaultHeight, minimumHeight, contentHeight + (isCanvasNote ? 0 : 44))
      : (item.data.height || defaultHeight);
    if (contentChanged || nextHeight !== item.data.height || Object.hasOwn(item.data, 'text')) {
      updateItemData(item.id, (currentData: any) => {
        const nextData = { ...currentData, content: nextContent, height: nextHeight };
        delete nextData.text;
        return nextData;
      });
    }
  };
  const handleResizeDoubleClick = useCallback((event: any) => {
    event.preventDefault();
    event.stopPropagation();
    if (readOnly || !isCanvasNote || typeof item.data.autoHeight !== 'boolean') return;
    const editor = noteCardRef.current?.querySelector('.note-rich-editor, .note-rich-content');
    if (!editor) return;
    const measuredHeight = Number.parseFloat(window.getComputedStyle(editor).height);
    const editorHeight = measuredHeight - NOTE_RESIZE_PADDING_GU * 10;
    if (!Number.isFinite(editorHeight)) return;
    const minHeightGU = Number.isFinite(item.data.minHeightGU) && item.data.minHeightGU > 0
      ? item.data.minHeightGU
      : null;
    const maxHeightGU = Number.isFinite(item.data.maxHeightGU) && item.data.maxHeightGU > 0
      ? item.data.maxHeightGU
      : null;
    // Native double-click passes the editor's offsetTop as its threshold padding;
    // it is zero for this editor. The overflow cue uses a separate 3.4-GU allowance.
    const canToggle = minHeightGU !== null
      ? editorHeight < minHeightGU * 10
      : maxHeightGU !== null && editorHeight > maxHeightGU * 10;
    if (!canToggle) return;
    updateItemData(item.id, (currentData: any) => {
      if (typeof currentData.autoHeight !== 'boolean'
          || currentData.autoHeight !== item.data.autoHeight
          || currentData.minHeightGU !== item.data.minHeightGU
          || currentData.maxHeightGU !== item.data.maxHeightGU) return currentData;
      return { ...currentData, autoHeight: !currentData.autoHeight };
    });
  }, [isCanvasNote, item.data.autoHeight, item.data.maxHeightGU, item.data.minHeightGU, item.id, readOnly, updateItemData]);
  const dimensions = getItemDimensions(item, 120, interfaceScale);
  const background = getNoteBackgroundColor(item.data.backgroundColor);
  const foreground = getNoteForegroundColor(background);
  const accent = getItemAccentColor(item.data.color);
  const transparent = background === 'transparent';
  const syncedNote = item.data?.syncedNote;
  const showInteractiveSyncedBadge = Boolean(syncedNote && syncedNoteLocations && !ctx.isPreview && !ctx.isTrashPreview);
  const syncedBadgeStyle = { width: uiPx(22), height: uiPx(22), padding: uiPx(5), color: 'var(--mila-text-secondary)' };
  const syncedPopupOpen = syncedNoteLocations?.active?.noteId === item.id
    && syncedNoteLocations?.active?.groupId === syncedNote?.groupId
    && syncedNoteLocations?.active?.revision === syncedNote?.revision;
  const heightConstraints = getNoteHeightConstraints(item.data);
  const isNewHeightModel = heightConstraints.isModelNote;
  const style = {
    ...(isUnsorted ? { width: '100%' } : dimensions),
    height: 'auto',
    minHeight: isUnsorted ? undefined : isNewHeightModel
      ? (item.data.autoHeight === false ? heightConstraints.minHeight : undefined)
      : dimensions.height,
    maxHeight: isUnsorted || !isNewHeightModel || item.data.autoHeight !== false || isEditing
      ? undefined
      : heightConstraints.maxHeight,
    backgroundColor: transparent ? 'transparent' : background || 'var(--mila-note-bg)',
    borderColor: transparent ? 'transparent' : 'var(--mila-card-border)',
    ...(transparent && !isSelected ? { boxShadow: 'none' } : {}),
    '--mila-card-text': 'var(--mila-note-text)',
    ...(foreground ? {
      '--mila-note-text': foreground,
      '--mila-note-secondary': foreground === '#ffffff' ? 'color-mix(in srgb, var(--mila-white) 60%, transparent)' : 'color-mix(in srgb, var(--mila-black) 50%, transparent)',
      '--mila-note-code-bg': foreground === '#ffffff'
        ? `color-mix(in oklch, ${background} 90%, black 10%)`
        : `color-mix(in oklch, ${background} 94%, black 6%)`
    } : {}),
    ...(foreground ? { '--mila-card-text': foreground, '--mila-card-placeholder': foreground } : {})
  };

  return (
    <>
    <div ref={noteCardRef} data-item-presentation-owner-id={item.id} onFocusCapture={() => { if (!readOnly) itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); }}
      className={`relative box-border overflow-hidden shadow-sm ${isCanvasNote ? 'mila-canvas-note' : 'border'} ${isSelected ? 'ring-2 ring-white shadow-lg' : ''}`}
      style={style}>
      {accent && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: accent }} />}
      {!isEditing && !isUnsorted && item.data.autoHeight === false && Number.isFinite(item.data.maxHeightGU) && (
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 z-[1] transition-opacity duration-normal"
          style={{ left: 1 / interfaceScale, right: 1 / interfaceScale, height: 60, opacity: showHeightOverflow ? 1 : 0,
            background: `linear-gradient(to bottom, transparent 0%, ${background || 'var(--mila-note-bg)'} 80%)` }} />
      )}
      {syncedNote && (showInteractiveSyncedBadge
        ? <button type="button" title="Synced note" aria-label="Show synced copies"
          aria-expanded={syncedPopupOpen} aria-controls={syncedPopupOpen ? 'synced-note-locations-popup' : undefined}
          className="absolute bottom-0 left-0 z-[3] inline-flex items-center justify-center border-0 bg-transparent"
          style={syncedBadgeStyle}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); syncedNoteLocations.toggle(item, event.currentTarget); }}
          onDoubleClick={event => event.stopPropagation()}
          onContextMenu={event => event.stopPropagation()}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </button>
        : <span title="Synced note" aria-label="Synced note"
          className="absolute bottom-0 left-0 z-[3] inline-flex items-center justify-center"
          style={syncedBadgeStyle}>
          <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />
        </span>)}
      {isEditing && !readOnly ? (
        <div className={`w-full min-w-0 flex items-center ${isCanvasNote ? '' : isUnsorted ? 'p-3' : 'px-6 py-[21px]'}`} onPointerDown={event => event.stopPropagation()}>
          <NoteRichEditor itemPresentationKey={ctx.itemPresentationKey}
            data={item.data}
            placeholder={isEmptyHeading ? 'Start typing...' : undefined}
            searchQuery={searchQuery} searchMode="word"
            onChange={updateContentAndHeight} onFinish={finishEditing} onEmptyBackspace={onDelete}
            calloutPickerRequest={calloutPickerRequest} onCalloutPickerRequestHandled={() => setCalloutPickerRequest(null)} />
        </div>
      ) : (
        <div className={`w-full min-w-0 flex items-center ${isCanvasNote ? '' : isUnsorted ? 'p-3' : 'px-6 py-[21px]'} cursor-pointer overflow-hidden select-none`}
          onDoubleClick={event => { if (isUnsorted && !readOnly) { event.stopPropagation(); itemActions?.setActiveItemPresentation(ctx.itemPresentationKey); setEditing(true); } }}>
          {getNoteText(item.data) || content.content?.some(hasCallout)
            ? <NoteContentView data={item.data} className="w-full min-h-[24px] text-sm break-words" searchQuery={searchQuery} onCalloutIconClick={!readOnly ? openCalloutPicker : null} />
            : isEmptyHeading
              ? (() => {
                const heading = content.content[0];
                const Tag = heading.attrs?.level === 2 ? 'h2' : 'h1';
                return <div className="note-rich-content w-full min-h-[24px] text-sm break-words" style={{ color: 'var(--mila-card-placeholder)' }}><Tag style={{ textAlign: heading.attrs?.textAlign }}>Start typing...</Tag></div>;
              })()
              : isCanvasNote
                ? <div className="note-rich-content w-full" style={{ color: 'var(--mila-card-placeholder)' }}><p>Start typing...</p></div>
                : <span className="w-full" style={{ color: 'var(--mila-card-placeholder)' }}>Start typing...</span>}
        </div>
      )}
      <LinkLabelChips item={item} className="mila-note-label-chips" style={{ margin: '0 24px 12px' }}
        searchEnabled={!ctx.isPreview && !ctx.isTrashPreview} />
      {isSelected && !isEditing && !isUnsorted && onLinkStart && !readOnly && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {!readOnly && !isColumnCard && !isUnsorted && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event: any) => onResizeStart(event, item)} onDoubleClick={isNewHeightModel ? handleResizeDoubleClick : undefined} />}
    </div>
    {ctx.ownerPreviewReaction ? <OwnerPreviewItemReactionControl key={`owner-preview:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
      item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} /> : <ItemReactionControl key={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
      itemId={item.id} containerId={ctx.columnId || null} reactions={item.data?.reactions}
      actorId={ctx.commentActions?.actorId}
      canReact={!readOnly && !ctx.isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
      pending={ctx.commentActions?.hasPending === true}
      scopeKey={`${ctx.commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${ctx.columnId || ''}:${item.id}`}
      showAdd={false}
      onToggleReaction={(emoji: any) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />}
    <AttachedComments item={item} ctx={ctx} />
    </>
  );
}
