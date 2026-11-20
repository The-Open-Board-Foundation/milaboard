import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import type { Attachment, CardProps, ItemData, Size, ToolContext, ToolItem } from '../../tools/cardConfiguration';
import { EMPTY_DOCUMENT_CAPTION } from '../../../shared/domain/documentContent';
import { IMAGE_CAPTION_MIN_WIDTH } from '../../../shared/domain/itemGeometry';
import { getNoteText, validateNoteContent } from '../../../shared/domain/noteContent';
import { useOptionalItemPresentationActions } from '../items/ItemPresentationActionsContext';
import { useLinkLabelContext } from '../labels/LabelContext';
import NoteContentView from '../notes/NoteContentView';
import { useNoteEditing } from '../notes/useNoteEditing';
import { ResizeGrabber } from '../../tools/shared';
import RasterImagePreview from './RasterImagePreview';
import { useFileDropTarget } from './useFileDropTarget';
import AttachedComments from '../comments/AttachedComments';
import type { FileData } from './fileTypes';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));
const sameContent = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The caption editing session of one image card. */
interface CaptionSession {
  id: number;
  itemId: string;
  key: string;
  baseline: unknown;
  lastSaved: unknown;
}

/** Keys the user typed before the caption editor opened. */
interface KeyboardChunk {
  sequence: number;
  backspace?: boolean;
  text?: string;
}

interface KeyboardInput {
  sessionId: number;
  itemId: string;
  key: string;
  chunks: KeyboardChunk[];
}

/** The newest props, so late callbacks can check that they are still current. */
interface LatestState {
  item: ToolItem;
  ctx: ToolContext;
  canEdit: boolean;
  captionVisible: boolean;
  captionAvailable: boolean;
}

interface ImageFileCardProps extends CardProps {
  attachment: Attachment;
  downloadUrl: string;
  title: string;
  dimensions: Size;
  onPasswordRequired?: (...args: unknown[]) => void;
  onOpenPreview?: (event: SyntheticEvent) => void;
  onReplaceImage?: (itemId: string, attachmentId: string, files: FileList) => void;
}

export default function ImageFileCard({ item, ctx, attachment, downloadUrl, title, dimensions, onPasswordRequired, onOpenPreview, onReplaceImage = undefined }: ImageFileCardProps) {
  const fileData: FileData = item.data;
  const actions = useOptionalItemPresentationActions();
  const { searchContext } = useLinkLabelContext();
  const { finishActiveEditor } = useNoteEditing();
  const canEdit = !ctx.readOnly && !ctx.isPreview && !ctx.isTrashPreview;
  const captionVisible = fileData.showCaption === true;
  const captionAvailable = dimensions.width >= IMAGE_CAPTION_MIN_WIDTH;
  const captionContent = fileData.caption || EMPTY_DOCUMENT_CAPTION;
  const captionSearchQuery = !ctx.isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim() ? searchContext.query : null;
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [keyboardInput, setKeyboardInput] = useState<KeyboardInput | null>(null);
  const keyboardInputRef = useRef<KeyboardInput | null>(null);
  const keyboardSession = useRef(0);
  const keyboardSequence = useRef(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef<LatestState | null>(null);
  const mounted = useRef(false);
  const session = useRef<CaptionSession | null>(null);
  const sequence = useRef(0);
  const pending = useRef<{ id: string; key: string } | null>(null);
  const toggleBusy = useRef(false);
  const callbacks = useRef<{ toggle: () => Promise<void> } | null>(null);
  const replaceDrop = useFileDropTarget({
    enabled: canEdit && Boolean(onReplaceImage), delay: 500,
    onFiles: files => onReplaceImage?.(item.id, attachment.id, files)
  });

  useLayoutEffect(() => {
    latest.current = { item, ctx, canEdit, captionVisible, captionAvailable };
  }, [item, ctx, canEdit, captionVisible, captionAvailable]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current += 1; session.current = null; pending.current = null; };
  }, []);

  const finish = useCallback((id: number | null | undefined) => {
    if (!session.current || session.current.id !== id) return;
    session.current = null;
    keyboardInputRef.current = null;
    if (mounted.current) { setSessionId(null); setKeyboardInput(null); }
  }, []);
  const begin = useCallback(async () => {
    const initial = latest.current;
    if (!initial?.canEdit || !initial.ctx.isSelected || !initial.captionVisible || !initial.captionAvailable || !initial.ctx.itemPresentationKey) return;
    const id = initial.item.id;
    const key = initial.ctx.itemPresentationKey;
    const ticket = ++sequence.current;
    if (await finishActiveEditor() === false) return;
    const current = latest.current;
    if (!mounted.current || sequence.current !== ticket || !current?.canEdit || !current.ctx.isSelected || !current.captionVisible
      || !current.captionAvailable || current.item.id !== id || current.ctx.itemPresentationKey !== key) return;
    const nextId = ++sequence.current;
    const baseline = current.item.data?.caption || null;
    session.current = { id: nextId, itemId: id, key, baseline, lastSaved: baseline };
    setSessionId(nextId);
    actions?.setActiveItemPresentation(key);
  }, [actions, finishActiveEditor]);
  const toggle = useCallback(async () => {
    const initial = latest.current;
    if (toggleBusy.current || !initial?.canEdit || !initial.ctx.isSelected || !initial.captionAvailable || !initial.ctx.itemPresentationKey) return;
    const id = initial.item.id;
    const key = initial.ctx.itemPresentationKey;
    const wasVisible = initial.captionVisible;
    const ticket = ++sequence.current;
    toggleBusy.current = true;
    try {
      if (await finishActiveEditor() === false) return;
      const current = latest.current;
      if (!mounted.current || sequence.current !== ticket || !current?.canEdit || !current.ctx.isSelected || !current.captionAvailable
        || current.captionVisible !== wasVisible || current.item.id !== id || current.ctx.itemPresentationKey !== key) return;
      if (!wasVisible && !getNoteText({ content: current.item.data?.caption }).trim()) pending.current = { id, key };
      current.ctx.updateItemData?.(id, (data: ItemData) => {
        const live = latest.current;
        if (!mounted.current || !live?.canEdit || !live.ctx.isSelected || live.item.id !== id || live.ctx.itemPresentationKey !== key
          || (data.showCaption === true) !== wasVisible) return data;
        return { ...data, showCaption: !wasVisible };
      });
      actions?.setActiveItemPresentation(key);
      if (wasVisible) finish(session.current?.id);
    } finally { toggleBusy.current = false; }
  }, [actions, finish, finishActiveEditor]);
  useLayoutEffect(() => { callbacks.current = { toggle }; }, [toggle]);
  const entry = useMemo(() => ({ type: 'file', itemId: item.id, containerId: ctx.columnId || null,
    captionVisible, captionAvailable, toggleCaption: () => callbacks.current?.toggle() }),
  [item.id, ctx.columnId, captionVisible, captionAvailable]);
  useLayoutEffect(() => {
    const key = ctx.itemPresentationKey;
    if (!actions || !canEdit || !key) return undefined;
    actions.registerItemPresentation(key, entry);
    return () => actions.unregisterItemPresentation(key, entry);
  }, [actions, canEdit, ctx.itemPresentationKey, entry]);
  useLayoutEffect(() => {
    const current = session.current;
    if (current && (!canEdit || !ctx.isSelected || !captionVisible || !captionAvailable || current.itemId !== item.id || current.key !== ctx.itemPresentationKey)) finish(current.id);
    if (!canEdit || !ctx.isSelected || !captionAvailable) {
      sequence.current += 1;
      pending.current = null;
      if (keyboardInputRef.current) {
        keyboardInputRef.current = null;
        setKeyboardInput(null);
      }
    }
  }, [canEdit, captionVisible, captionAvailable, ctx.isSelected, ctx.itemPresentationKey, item.id, finish]);
  useLayoutEffect(() => {
    const request = pending.current;
    if (!request || !captionVisible || !canEdit || !ctx.isSelected || !captionAvailable
      || request.id !== item.id || request.key !== ctx.itemPresentationKey) return;
    pending.current = null;
    void begin();
  }, [begin, canEdit, captionAvailable, captionVisible, ctx.isSelected, ctx.itemPresentationKey, item.id]);
  const previousSelection = useRef(ctx.isSelected);
  useLayoutEffect(() => {
    const wasSelected = previousSelection.current;
    previousSelection.current = ctx.isSelected;
    if (!wasSelected && ctx.isSelected && canEdit && sessionId === null) cardRef.current?.focus({ preventScroll: true });
  }, [canEdit, ctx.isSelected, sessionId]);
  const consumeKeyboardInput = useCallback((id: number, lastSequence: number) => {
    const current = keyboardInputRef.current;
    if (!current || current.sessionId !== id) return;
    const next = { ...current, chunks: current.chunks.filter((chunk: KeyboardChunk) => chunk.sequence > lastSequence) };
    keyboardInputRef.current = next;
    setKeyboardInput(next);
  }, []);
  const onCardKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (ctx.publicFileDetailNavigation && event.target === event.currentTarget
        && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      event.stopPropagation();
      onOpenPreview?.(event);
      return;
    }
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
    const live = latest.current;
    const current = keyboardInputRef.current;
    const presentationKey = live?.ctx.itemPresentationKey;
    const hasPending = current?.itemId === item.id && current.key === ctx.itemPresentationKey;
    if (!live?.canEdit || !live.ctx.isSelected || !presentationKey || (session.current && !hasPending)) return;
    const backspace = hasPending && event.key === 'Backspace';
    if (!backspace && (Array.from(event.key || '').length !== 1 || (event.key === ' ' && !hasPending))) return;
    if (!live.captionAvailable) {
      if (!live.captionVisible) live.ctx.updateItemData?.(item.id, (data: ItemData) => data.showCaption === true ? data : { ...data, showCaption: true });
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    let input: KeyboardInput = hasPending && current ? current : { sessionId: ++keyboardSession.current, itemId: item.id, key: presentationKey, chunks: [] };
    if (!hasPending) keyboardSequence.current = 0;
    const chunk = backspace ? { sequence: ++keyboardSequence.current, backspace: true }
      : { sequence: ++keyboardSequence.current, text: event.key };
    input = { ...input, chunks: [...input.chunks, chunk] };
    keyboardInputRef.current = input;
    setKeyboardInput(input);
    if (!hasPending) {
      if (live.captionVisible) void begin();
      else {
        pending.current = { id: item.id, key: presentationKey };
        live.ctx.updateItemData?.(item.id, (data: ItemData) => data.showCaption === true ? data : { ...data, showCaption: true });
      }
    }
  };

  const save = (content: unknown, _height?: number, reason?: string) => {
    const active = session.current;
    const current = latest.current;
    if (reason === 'measure' || validateNoteContent(content) || !active || active.id !== sessionId || !current?.canEdit
      || !current.ctx.isSelected || !current.captionVisible || current.item.id !== active.itemId || current.ctx.itemPresentationKey !== active.key) return;
    current.ctx.updateItemData?.(active.itemId, (data: ItemData) => {
      const live = latest.current;
      if (!mounted.current || session.current !== active || !live?.canEdit || !live.ctx.isSelected || !live.captionVisible
        || live.item.id !== active.itemId || live.ctx.itemPresentationKey !== active.key
        || (!sameContent(data.caption, active.baseline) && !sameContent(data.caption, active.lastSaved))) return data;
      if (sameContent(data.caption, content)) return data;
      active.lastSaved = content;
      return { ...data, caption: content };
    });
  };
  const hideEmpty = () => {
    const active = session.current;
    const current = latest.current;
    if (!active || active.id !== sessionId || !current?.canEdit || !current.ctx.isSelected) return;
    current.ctx.updateItemData?.(active.itemId, (data: ItemData) => {
      const live = latest.current;
      if (!mounted.current || session.current !== active || !live?.canEdit || !live.ctx.isSelected || !live.captionVisible
        || live.item.id !== active.itemId || live.ctx.itemPresentationKey !== active.key
        || (!sameContent(data.caption, active.baseline) && !sameContent(data.caption, active.lastSaved))) return data;
      return { ...data, showCaption: false };
    });
    finish(active.id);
  };

  return <div ref={cardRef} data-image-replacement-target={item.id} tabIndex={ctx.publicFileDetailNavigation ? 0 : canEdit ? -1 : undefined} data-item-presentation-owner-id={item.id} className={`group/file relative ${ctx.isSelected ? 'mila-card-selected' : ''}`}
    style={{ width: dimensions.width }} onDoubleClick={onOpenPreview}
    {...replaceDrop.handlers}
    onKeyDown={onCardKeyDown}
    onClick={event => {
      if (canEdit && ctx.isSelected && event.target instanceof Element
        && !event.target.closest('button, a, input, textarea, select, [contenteditable], [data-image-caption]')) cardRef.current?.focus({ preventScroll: true });
    }}
    onFocusCapture={() => { if (canEdit && ctx.itemPresentationKey) actions?.setActiveItemPresentation(ctx.itemPresentationKey); }}
    onContextMenu={event => {
      if (!ctx.isUnsorted || ctx.isColumnCard || !ctx.onShowContextMenu) return;
      event.preventDefault(); event.stopPropagation(); ctx.onShowContextMenu(event, item, ctx.isSelected);
    }}>
    <RasterImagePreview url={downloadUrl} mimeType={attachment.mimeType}
      identity={`${ctx.attachmentBasePath || ''}\u0000${attachment.id}`} alt={title} variant="card" fallbackHeight={dimensions.height}
      onPasswordRequired={onPasswordRequired} />
    {replaceDrop.ready && <span aria-hidden="true" className="mila-file-drop-outline" />}
    {captionVisible && captionAvailable && <div className="mila-image-caption" data-image-caption
      onPointerDown={event => { if (canEdit && ctx.isSelected) event.stopPropagation(); }}
      onClick={event => { if (!canEdit || !ctx.isSelected || sessionId !== null) return; event.stopPropagation(); void begin(); }}
      onDoubleClick={event => event.stopPropagation()}>
      {sessionId !== null && canEdit ? <Suspense fallback={<NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />}>
        <NoteRichEditor key={`${item.id}:image-caption:${sessionId}`} itemPresentationKey={ctx.itemPresentationKey}
          mode="note" content={captionContent} searchQuery={captionSearchQuery} searchMode="word" placeholder="Add a description" editable emptyBackspaceBehavior="native-caption"
          initialInput={keyboardInput} onInitialInputConsumed={consumeKeyboardInput}
          onChange={save} onEmptyBackspace={hideEmpty} onFinish={() => finish(sessionId)} />
      </Suspense> : <NoteContentView data={{ content: captionContent }} searchQuery={captionSearchQuery} />}
    </div>}
    <AttachedComments item={item} ctx={ctx} />
    {canEdit && ctx.isSelected && !ctx.isColumnCard && ctx.onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => ctx.onResizeStart?.(event, item)} />}
  </div>;
}
