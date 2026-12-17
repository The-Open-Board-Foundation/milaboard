import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import { getCardTextSearchQuery } from '../../frontend/features/search/canvasSearchQuery';
import { isNoteControl, useSelectedNoteClick, type NoteClickPoint } from '../../frontend/features/notes/useSelectedNoteClick';
import { useBufferedNoteEditorFocusIntent } from '../../frontend/features/notes/useNoteEditorFocusIntent';
import GitAttachmentBadges from '../../frontend/features/items/GitAttachmentBadges';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import { Copy } from 'lucide-react';
import type { CardProps, ItemData } from '../../frontend/tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import { getDefaultItemDimensions, getItemDimensions, getNoteHeightConstraints, NOTE_OVERFLOW_PADDING_GU, NOTE_RESIZE_PADDING_GU } from '../../shared/domain/itemGeometry';
import { createNoteContent, getNoteContent, getNoteText } from '../../shared/domain/noteContent';
import { areItemColorsEqual, getNoteBackgroundColor, getNoteForegroundColor, getItemAccentColor } from '../../shared/domain/itemColor';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import LongNoteSuggestion from './LongNoteSuggestion';
import LinkLabelChips from '../../frontend/features/labels/LinkLabelChips';
import AttachedComments from '../comment/AttachedComments';
import CardReactionControl from '../../frontend/features/items/CardReactionControl';
import { useSyncedNoteLocations } from './SyncedNoteLocationsContext';
import { LinkButton, ResizeGrabber } from '../../frontend/tools/shared';
import { uiPx } from '../../frontend/lib/uiScale';
import { useInterfaceScale } from '../../frontend/hooks/useInterfaceSize';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { NoteData } from '../../frontend/features/notes/noteTypes';

import { preloadNoteRichEditor } from '../../frontend/features/notes/loadNoteRichEditor';

interface CalloutNode {
  type?: string;
  content?: CalloutNode[];
}

const hasCallout = (node: CalloutNode | undefined): boolean => node?.type === 'callout' || (node?.content || []).some(hasCallout);

const PLACEHOLDER_STYLE = { color: 'var(--mila-card-placeholder)' };

function isEmptyHeadingContent(content: any) {
  return content.content?.length === 1
    && content.content[0]?.type === 'heading'
    && !(content.content[0]?.content || []).length;
}

function getNextNoteHeight(data: any, contentHeight: number | undefined) {
  const minimumHeight = Number.isFinite(data.minHeight) ? data.minHeight : 0;
  const defaultHeight = getDefaultItemDimensions('note').height;
  if (contentHeight === undefined || !Number.isFinite(contentHeight)) return data.height || defaultHeight;
  return Math.max(defaultHeight, minimumHeight, contentHeight);
}

const positiveFiniteOrNull = (value: unknown) => (Number.isFinite(value) && (value as number) > 0 ? value as number : null);

function canToggleAutoHeight(editorHeight: number, data: any) {
  const minHeightGU = positiveFiniteOrNull(data.minHeightGU);
  const maxHeightGU = positiveFiniteOrNull(data.maxHeightGU);
  // Native double-click passes the editor's offsetTop as its threshold padding;
  // it is zero for this editor. The overflow cue uses a separate 3.4-GU allowance.
  if (minHeightGU !== null) return editorHeight < minHeightGU * 10;
  return maxHeightGU !== null && editorHeight > maxHeightGU * 10;
}

function isSameHeightModel(currentData: ItemData, data: any) {
  return typeof currentData.autoHeight === 'boolean'
    && currentData.autoHeight === data.autoHeight
    && currentData.minHeightGU === data.minHeightGU
    && currentData.maxHeightGU === data.maxHeightGU;
}

function isSyncedPopupOpen(active: any, itemId: string, syncedNote: any) {
  return active?.noteId === itemId
    && active?.groupId === syncedNote?.groupId
    && active?.revision === syncedNote?.revision;
}

function getNoteMinHeight({ dimensions, isUnsorted, isColumnNote, isNewHeightModel, heightConstraints, data }: any) {
  if (isUnsorted) return getDefaultItemDimensions('note').height;
  if (isColumnNote) return data.autoHeight === false ? heightConstraints.minHeight : undefined;
  if (!isNewHeightModel) return dimensions.height;
  return data.autoHeight === false ? heightConstraints.minHeight : getDefaultItemDimensions('note').height;
}

function getNoteForegroundVars(foreground: string | null | undefined, background: unknown) {
  if (!foreground) return {};
  const isWhite = foreground === '#ffffff';
  return {
    '--mila-note-text': foreground,
    '--mila-note-secondary': isWhite ? 'color-mix(in srgb, var(--mila-white) 60%, transparent)' : 'color-mix(in srgb, var(--mila-black) 50%, transparent)',
    '--mila-note-code-bg': isWhite
      ? `color-mix(in oklch, ${background} 90%, black 10%)`
      : `color-mix(in oklch, ${background} 94%, black 6%)`,
    '--mila-card-text': foreground,
    '--mila-card-placeholder': foreground
  };
}

function buildNoteCardStyle(options: any) {
  const { dimensions, isUnsorted, isNewHeightModel, heightConstraints, data, isEditing, background, foreground, transparent } = options;
  const hideMaxHeight = isUnsorted || !isNewHeightModel || data.autoHeight !== false || isEditing;
  return {
    ...(isUnsorted ? { width: '100%' } : dimensions),
    height: 'auto',
    minHeight: getNoteMinHeight(options),
    maxHeight: hideMaxHeight ? undefined : heightConstraints.maxHeight,
    backgroundColor: transparent ? 'transparent' : background || 'var(--mila-note-bg)',
    '--mila-card-text': 'var(--mila-note-text)',
    ...getNoteForegroundVars(foreground, background)
  };
}

const hasHeightLimit = (autoHeight: unknown, maxHeightGU: unknown) => autoHeight === false && Number.isFinite(maxHeightGU);

function useHeightOverflow(cardRef: RefObject<HTMLDivElement | null>, isEditing: boolean | undefined, autoHeight: unknown, content: unknown, maxHeightGU: any, itemId: string) {
  const [showHeightOverflow, setShowHeightOverflow] = useState(false);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || isEditing || !hasHeightLimit(autoHeight, maxHeightGU)) {
      setShowHeightOverflow(false);
      return undefined;
    }
    const measure = () => {
      const contentElement = card.querySelector('.note-rich-editor, .note-rich-content');
      const editorHeight = contentElement
        ? Number.parseFloat(window.getComputedStyle(contentElement).height)
        : 0;
      const maxHeight = maxHeightGU * 10 - NOTE_OVERFLOW_PADDING_GU * 10;
      const overflowing = Boolean(contentElement) && editorHeight > maxHeight;
      setShowHeightOverflow(current => current === overflowing ? current : overflowing);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    const contentElement = card.querySelector('.note-rich-editor, .note-rich-content');
    if (contentElement) observer.observe(contentElement);
    return () => observer.disconnect();
  }, [cardRef, isEditing, autoHeight, content, maxHeightGU, itemId]);
  return showHeightOverflow;
}

function NoteCardDecorations({ accent, background, interfaceScale, showHeightOverflow, showOverflowFade }: any) {
  return <>
    {accent && <div aria-hidden="true" className="absolute left-0 right-0 top-0 h-[5px]" style={{ backgroundColor: accent }} />}
    {showOverflowFade && (
      <div aria-hidden="true" className="pointer-events-none absolute bottom-0 z-[1] transition-opacity duration-normal"
        style={{ left: 1 / interfaceScale, right: 1 / interfaceScale, height: 60, opacity: showHeightOverflow ? 1 : 0,
          background: `linear-gradient(to bottom, transparent 0%, ${background || 'var(--mila-note-bg)'} 80%)` }} />
    )}
  </>;
}

function NoteCardLayoutControls({ item, ctx, onResizeDoubleClick }: { item: CardProps['item']; ctx: CardProps['ctx']; onResizeDoubleClick: ((event: SyntheticEvent) => void) | undefined }) {
  const { isSelected, isEditing, isColumnCard, onLinkStart, onResizeStart } = ctx;
  return <>
    {isSelected && !isEditing && onLinkStart && <LinkButton onPointerDown={onLinkStart} item={item} />}
    {!isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => onResizeStart(event, item)} onDoubleClick={onResizeDoubleClick} />}
  </>;
}

function SyncedNoteBadge({ interactive, open, onToggle }: { interactive: boolean; open: boolean; onToggle: (target: HTMLElement) => void }) {
  const style = { width: uiPx(22), height: uiPx(22), padding: uiPx(5), color: 'var(--mila-text-secondary)' };
  const icon = <Copy size={ICON_SIZE.sm} style={{ width: uiPx(12), height: uiPx(12), opacity: 0.3 }} aria-hidden="true" />;
  if (!interactive) {
    return <span title="Synced note" aria-label="Synced note"
      className="absolute bottom-0 left-0 z-[3] inline-flex items-center justify-center"
      style={style}>
      {icon}
    </span>;
  }
  return <button type="button" title="Synced note" aria-label="Show synced copies"
    aria-expanded={open} aria-controls={open ? 'synced-note-locations-popup' : undefined}
    className="absolute bottom-0 left-0 z-[3] inline-flex items-center justify-center border-0 bg-transparent"
    style={style}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); onToggle(event.currentTarget); }}
    onDoubleClick={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()}>
    {icon}
  </button>;
}

function EmptyHeadingPlaceholder({ heading }: { heading: any }) {
  const Tag = heading.attrs?.level === 2 ? 'h2' : 'h1';
  const align = heading.attrs?.textAlign;
  return <div className="note-rich-content w-full min-h-[24px] text-sm break-words" style={PLACEHOLDER_STYLE}><Tag style={{ textAlign: align === 'center' || align === 'left' ? align : undefined }}>Start typing...</Tag></div>;
}

function NoteReadContent({ data, content, searchQuery, isEmptyHeading, onCalloutIconClick }: any) {
  if (getNoteText(data) || content.content?.some(hasCallout)) {
    return <NoteContentView data={data} className="w-full min-h-[24px] text-sm break-words" searchQuery={searchQuery} onCalloutIconClick={onCalloutIconClick} />;
  }
  if (isEmptyHeading) return <EmptyHeadingPlaceholder heading={content.content[0]} />;
  return <div className="note-rich-content w-full" style={PLACEHOLDER_STYLE}><p>Start typing...</p></div>;
}

function NoteSyncedBadgeControl({ item, isLive, syncedNoteLocations }: { item: CardProps['item']; isLive: boolean; syncedNoteLocations: ReturnType<typeof useSyncedNoteLocations> }) {
  const syncedNote = item.data?.syncedNote;
  if (!syncedNote) return null;
  return <SyncedNoteBadge interactive={Boolean(syncedNoteLocations && isLive)}
    open={isSyncedPopupOpen(syncedNoteLocations?.active, item.id, syncedNote)}
    onToggle={(target: HTMLElement) => syncedNoteLocations?.toggle(item, target)} />;
}

function NoteCardBody({ item, ctx, content, searchQuery, calloutPickerRequest, setCalloutPickerRequest, itemActions, setEditing, onChange, onFinish, onOpenCalloutPicker, isEmptyHeading }: any) {
  const { isEditing, isUnsorted, readOnly, onDelete } = ctx;
  const editorHost = useRef<HTMLDivElement>(null);
  const scope: string = ctx.itemPresentationKey ?? item.id;
  const [clickPoint, setClickPoint] = useState<{ scope: string; point: NoteClickPoint } | null>(null);
  const [wasEditing, setWasEditing] = useState(isEditing);
  if (wasEditing !== isEditing) {
    setWasEditing(isEditing);
    if (!isEditing) setClickPoint(null);
  }
  const { isTouchDoubleClick, ...clickHandlers } = useSelectedNoteClick(
    ctx.allowSelectedNoteClick && ctx.isSelected && !isEditing && !readOnly && !ctx.drawingMode
      && !ctx.presentationActive && !ctx.isBeingDragged && (ctx.isColumnCard || !ctx.nestedSelection),
    scope,
    point => {
      setClickPoint({ scope, point });
      itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
      setEditing(true);
    }
  );
  const { shouldFocusOnMount, takePendingText } = useBufferedNoteEditorFocusIntent(
    isEditing && !readOnly && !ctx.isPreview && !ctx.isTrashPreview, editorHost, scope
  );

  if (isEditing && !readOnly) {
    return <div ref={editorHost} className="w-full min-w-0 flex items-center" onPointerDown={event => event.stopPropagation()}>
      <NoteRichEditor loading={<NoteReadContent data={item.data} content={content} searchQuery={searchQuery}
        isEmptyHeading={isEmptyHeading} onCalloutIconClick={null} />} itemPresentationKey={ctx.itemPresentationKey} shouldFocusOnMount={shouldFocusOnMount} takePendingText={takePendingText}
          focusPoint={clickPoint?.scope === scope ? clickPoint.point : null}
          data={item.data}
          placeholder={isEmptyHeading ? 'Start typing...' : undefined}
          searchQuery={searchQuery} searchMode="word"
          measureHeight onChange={onChange} onFinish={onFinish} onEmptyBackspace={onDelete}
          calloutPickerRequest={calloutPickerRequest} onCalloutPickerRequestHandled={() => setCalloutPickerRequest(null)} />
    </div>;
  }
  return <div className="w-full min-w-0 flex items-center cursor-pointer overflow-hidden select-none"
    {...clickHandlers}
    onDoubleClick={event => {
      if (isTouchDoubleClick(event)) {
        event.stopPropagation();
        return;
      }
      if (!isUnsorted) return;
      event.stopPropagation();
      if (event.defaultPrevented || readOnly || ctx.drawingMode || ctx.presentationActive || ctx.isBeingDragged
          || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey
          || event.shiftKey || isNoteControl(event.target)) return;
      itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
      setEditing(true);
    }}>
    <NoteReadContent data={item.data} content={content} searchQuery={searchQuery} isEmptyHeading={isEmptyHeading} onCalloutIconClick={readOnly ? null : onOpenCalloutPicker} />
  </div>;
}

export default function NoteCard({ item, ctx }: CardProps) {
  const noteData: NoteData = item.data;
  const interfaceScale = useInterfaceScale();
  const { isSelected, isEditing, isColumnCard, isUnsorted, readOnly } = ctx;
  useEffect(() => {
    if (!readOnly && (isSelected || isEditing)) preloadNoteRichEditor();
  }, [isEditing, isSelected, readOnly]);
  const setEditing = getSetEditing(ctx);
  const updateItemData = getUpdateItemData(ctx);
  const { searchContext } = useLinkLabelContext();
  const searchQuery = getCardTextSearchQuery(ctx, searchContext);
  const isCanvasNote = !isColumnCard && !isUnsorted;
  const isColumnNote = Boolean(isColumnCard);
  const content = useMemo(() => getNoteContent(noteData) || createNoteContent(), [noteData]);
  const isEmptyHeading = isEmptyHeadingContent(content);
  const itemActions = useOptionalItemPresentationActions();
  const syncedNoteLocations = useSyncedNoteLocations();
  const callbacksRef = useRef<{ setBackground: (value: unknown) => void; setAccent: (value: unknown) => void } | null>(null);
  const noteCardRef = useRef<HTMLDivElement | null>(null);
  const [calloutPickerRequest, setCalloutPickerRequest] = useState<number | null>(null);
  const setBackground = useCallback((value: unknown) => {
    if (!readOnly) updateItemData(item.id, (currentData: ItemData) => {
      if (areItemColorsEqual(currentData.backgroundColor, value)) return currentData;
      return { ...currentData, backgroundColor: value };
    });
  }, [item.id, readOnly, updateItemData]);
  const setAccent = useCallback((value: unknown) => {
    if (!readOnly) updateItemData(item.id, (currentData: ItemData) => {
      if (areItemColorsEqual(currentData.color, value)) return currentData;
      return { ...currentData, color: value };
    });
  }, [item.id, readOnly, updateItemData]);
  const entry = useMemo(() => ({
    type: 'note', itemId: item.id, containerId: ctx.columnId || null,
    setBackground: (value: unknown) => callbacksRef.current?.setBackground?.(value),
    setAccent: (value: unknown) => callbacksRef.current?.setAccent?.(value)
  }), [ctx.columnId, item.id]);
  const finishEditing = () => {
    setEditing(false);
    if (itemActions && itemActions.getActiveItemPresentationKey() === (ctx.itemPresentationKey ?? null)) itemActions.setActiveItemPresentation(null);
  };
  const openCalloutPicker = (ordinal: unknown) => {
    if (readOnly || typeof ordinal !== 'number' || !Number.isInteger(ordinal)) return;
    setCalloutPickerRequest(ordinal);
    itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
    setEditing(true);
  };
  useLayoutEffect(() => { callbacksRef.current = { setBackground, setAccent }; }, [setAccent, setBackground]);
  useLayoutEffect(() => {
    const key = ctx.itemPresentationKey;
    if (!itemActions || readOnly || !key) return undefined;
    itemActions.registerItemPresentation(key, entry);
    return () => itemActions.unregisterItemPresentation(key, entry);
  }, [ctx.itemPresentationKey, entry, itemActions, readOnly]);
  const showHeightOverflow = useHeightOverflow(noteCardRef, isEditing, item.data.autoHeight, item.data.content, item.data.maxHeightGU, item.id);

  const updateContentAndHeight = (nextContent: unknown, contentHeight: number | undefined, reason = 'document') => {
    const keepMeasuredHeight = isCanvasNote && typeof item.data.autoHeight !== 'boolean';
    const nextHeight = getNextNoteHeight(item.data, contentHeight);
    if (reason === 'measure' && (!keepMeasuredHeight || nextHeight === item.data.height)) return;
    const contentChanged = nextContent !== content && JSON.stringify(nextContent) !== JSON.stringify(content);
    if (!contentChanged && !keepMeasuredHeight) return;
    if (contentChanged || nextHeight !== item.data.height || Object.hasOwn(item.data, 'text')) {
      updateItemData(item.id, (currentData: ItemData) => {
        const nextData: ItemData = { ...currentData, content: nextContent, height: nextHeight };
        delete nextData.text;
        return nextData;
      });
    }
  };
  const handleResizeDoubleClick = useCallback((event: SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (readOnly || !isCanvasNote || typeof item.data.autoHeight !== 'boolean') return;
    const editor = noteCardRef.current?.querySelector('.note-rich-editor, .note-rich-content');
    if (!editor) return;
    const measuredHeight = Number.parseFloat(window.getComputedStyle(editor).height);
    const editorHeight = measuredHeight - NOTE_RESIZE_PADDING_GU * 10;
    if (!Number.isFinite(editorHeight)) return;
    const heightModel = { autoHeight: item.data.autoHeight, minHeightGU: item.data.minHeightGU, maxHeightGU: item.data.maxHeightGU };
    if (!canToggleAutoHeight(editorHeight, heightModel)) return;
    updateItemData(item.id, (currentData: ItemData) => {
      if (!isSameHeightModel(currentData, heightModel)) return currentData;
      return { ...currentData, autoHeight: !currentData.autoHeight };
    });
  }, [isCanvasNote, item.data.autoHeight, item.data.maxHeightGU, item.data.minHeightGU, item.id, readOnly, updateItemData]);
  const dimensions = getItemDimensions(item, 120, interfaceScale);
  const background = getNoteBackgroundColor(noteData.backgroundColor);
  const foreground = getNoteForegroundColor(background);
  const accent = getItemAccentColor(noteData.color);
  const transparent = background === 'transparent';
  const isLive = !ctx.isPreview && !ctx.isTrashPreview;
  const canEditLayout = !readOnly && !isUnsorted;
  const heightConstraints = getNoteHeightConstraints(item.data);
  const isNewHeightModel = heightConstraints.isModelNote;
  const style = buildNoteCardStyle({ dimensions, isUnsorted, isColumnNote, isNewHeightModel, heightConstraints, data: item.data, isEditing, background, foreground, transparent });

  return (
    <>
    <div ref={noteCardRef} data-item-presentation-owner-id={item.id} onFocusCapture={() => {
      if (!readOnly) {
        preloadNoteRichEditor();
        itemActions?.setActiveItemPresentation(ctx.itemPresentationKey);
      }
    }}
      className={`relative box-border overflow-hidden mila-note-card-typography ${isCanvasNote ? 'mila-canvas-note' : ''} ${isColumnNote ? 'mila-card-inset mila-column-note' : transparent ? '' : 'mila-card-framed'} ${isSelected ? 'mila-card-selected' : ''}`}
      style={style}>
      <NoteCardDecorations accent={accent} background={background} interfaceScale={interfaceScale} showHeightOverflow={showHeightOverflow}
        showOverflowFade={!isEditing && !isUnsorted && hasHeightLimit(item.data.autoHeight, item.data.maxHeightGU)} />
      <NoteSyncedBadgeControl item={item} isLive={isLive} syncedNoteLocations={syncedNoteLocations} />
      <NoteCardBody item={item} ctx={ctx} content={content} searchQuery={searchQuery}
        calloutPickerRequest={calloutPickerRequest} setCalloutPickerRequest={setCalloutPickerRequest}
        itemActions={itemActions} setEditing={setEditing} onChange={updateContentAndHeight} onFinish={finishEditing}
        onOpenCalloutPicker={openCalloutPicker} isEmptyHeading={isEmptyHeading} />
      <GitAttachmentBadges item={item} />
      <LinkLabelChips item={item} className="mila-note-label-chips" style={{ margin: '0 24px 12px' }}
        searchEnabled={isLive} />
      {canEditLayout && <NoteCardLayoutControls item={item} ctx={ctx} onResizeDoubleClick={isNewHeightModel ? handleResizeDoubleClick : undefined} />}
    </div>
    {isLive && isSelected && !isEditing && !readOnly && <LongNoteSuggestion item={item} />}
    <CardReactionControl item={item} ctx={ctx} />
    <AttachedComments item={item} ctx={ctx} />
    </>
  );
}
