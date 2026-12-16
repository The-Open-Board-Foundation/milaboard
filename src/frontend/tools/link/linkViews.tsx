import NoteRichEditor from '../../features/notes/OnDemandNoteRichEditor';
import { useBufferedNoteEditorFocusIntent } from '../../features/notes/useNoteEditorFocusIntent';
import { useNestedBlankLinkEntry } from './useNestedBlankLinkEntry';
import type { NoteClickPoint } from '../../features/notes/useSelectedNoteClick';
import { isCanvasNavigationTargetExcluded } from '../../features/canvas/navigationGuards';
import { CARD_PICKUP_THRESHOLD } from '../../features/canvas/interactions/constants';
import ContextMenuDisclosure from '../../components/ContextMenuDisclosure';
import type { BoardImage } from '../../components/ImagePicker';
import { isValidGitCardData } from '../../../shared/domain/gitCard';
import type { GitCardData } from '../../../shared/domain/gitCard';
import { GitCardPreview, GitStateBadge } from './GitCardPreview';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type SyntheticEvent, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BookMarked, Captions, ChevronRight, CircleDot, GitPullRequest, Image, Link2, Music, Pencil, Video } from 'lucide-react';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { isValidLinkMedia } from '../../../shared/domain/linkMedia';
import { getItemAccentColor } from '../../../shared/domain/itemColor';
import { getLinkImageFrameHeight, isValidLinkImageSize } from '../../../shared/domain/linkImage';
import { isRichLinkMediaVisible, shouldShowLinkMediaOnly } from '../../../shared/domain/linkMediaDisplay';
import { getLinkMediaResetPatch, getLinkMediaToggledDefaultWidthGU } from './linkMediaResize';
import { getLinkCaptionContent, getLinkCaptionText, getVisibleLinkCaptionContent } from '../../../shared/domain/linkContent';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from './linkPreviewMetadata';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { api } from '../../lib/api';
import ItemTitleEditor from '../../features/items/ItemTitleEditor';
import NoteContentView from '../../features/notes/NoteContentView';
import { useLinkCaptionEdit } from '../../features/items/LinkCaptionEditContext';
import LinkVideoMedia from './LinkVideoMedia';
import AttachedComments from '../../features/comments/AttachedComments';
import LinkLabelChips from '../../features/labels/LinkLabelChips';
import { useLinkLabelContext } from '../../features/labels/LabelContext';
import ItemReactionControl from '../../features/items/ItemReactionControl';
import { OwnerPreviewItemReactionControl } from '../../features/public-sharing/OwnerPreviewControls';
import SearchHighlightText from '../../features/search/SearchHighlightText';
import './linkTool.css';
import { LinkButton, ResizeGrabber } from '../shared';
import { linkPreviewPath } from '../../../shared/api/routes';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { isCopyableLinkAddress } from '../../lib/linkAddress';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardProps, ToolContext, ToolItem, ItemData } from '../cardConfiguration';

interface LinkSidebarControlsProps {
  disabled?: boolean;
  hasPreview?: boolean;
  previewActive?: boolean;
  onPreview?: () => void;
  hasDisplayInfo?: boolean;
  mediaOnlyPreferred?: boolean;
  onDisplayInfo?: () => void;
  hasRename?: boolean;
  onRename?: () => void;
  hasCaption?: boolean;
  captionVisible?: boolean;
  onCaption?: () => void;
}

export function LinkSidebarControls({ disabled, hasPreview, previewActive, onPreview, hasDisplayInfo, mediaOnlyPreferred, onDisplayInfo, hasRename, onRename, hasCaption, captionVisible, onCaption }: LinkSidebarControlsProps) {
  return <>
    {hasPreview && <SidebarActionControl label="Preview" Icon={Image} active={previewActive} disabled={disabled} onToggle={onPreview} />}
    {hasDisplayInfo && <SidebarActionControl label="Link info" Icon={Link2} active={!mediaOnlyPreferred} disabled={disabled} onToggle={onDisplayInfo} />}
    {hasRename && <SidebarActionControl label="Rename" Icon={Pencil} disabled={disabled} onToggle={onRename} dataLinkRename />}
    {hasCaption && <SidebarActionControl label="Caption" Icon={Captions} active={captionVisible} disabled={disabled} onToggle={onCaption} />}
  </>;
}

export function LinkAddressContextMenuRow({ item, onCopy, withDivider = true }: { item?: ToolItem; onCopy?: (item: ToolItem) => void; withDivider?: boolean }) {
  if (item?.type !== 'link' || !isCopyableLinkAddress(item.data?.url)
      || typeof globalThis.navigator?.clipboard?.writeText !== 'function') return null;
  return <>
    {withDivider && <ContextMenuDivider margin={4} />}
    <ContextMenuRow onClick={() => onCopy?.(item)}>Copy Link Address</ContextMenuRow>
  </>;
}

export function LinkImageContextMenuRow({ item, images, update }: {
  item?: ToolItem;
  images: readonly BoardImage[];
  update?: (change: (data: ItemData) => ItemData) => void;
}) {
  if (item?.type !== 'link' || !update || item.data?.locked || item.data?.mediaType === 'RICH'
      || item.data?.mapLocation !== undefined || item.data?.git || !isCopyableLinkAddress(item.data?.url)) return null;
  const localImages = images.filter(image => /^\/api\/(?:boards|shared-boards)\/[^/?#]+\/attachments\/[^/?#]+$/.test(image.url));
  return <ContextMenuDisclosure label={<><span>Add Image</span><ChevronRight size={ICON_SIZE.sm} /></>}>
    {localImages.length ? localImages.map(image => (
      <ContextMenuRow key={image.id} onClick={() => update(data => {
        if (data.url !== item.data.url || data.image !== item.data.image || data.mediaType === 'RICH'
            || data.mapLocation !== undefined || data.git) return data;
        return { ...data, image: image.url, showMedia: true, mediaType: 'IMAGE', imageSize: null, imageFrameSize: null };
      })}>{image.name}</ContextMenuRow>
    )) : <ContextMenuRow disabled>No images on this board</ContextMenuRow>}
  </ContextMenuDisclosure>;
}

const EMPTY_CAPTION = { type: 'doc', content: [{ type: 'paragraph' }] };

const sameCaptionContent = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameCaptionContent(value, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  return leftKeys.length === rightKeys.length
    && leftKeys.every(key => Object.hasOwn(rightRecord, key) && sameCaptionContent(leftRecord[key], rightRecord[key]));
};

interface ScopedState { itemId: string; scopeKey: string }

interface DraftState extends ScopedState { value: string }

interface TitleBaseline extends ScopedState { value: string }

interface ErrorState extends ScopedState { message: string }

interface CaptionSession extends ScopedState { sessionId: number; baseline: unknown; lastSaved: unknown; caption: unknown }

interface KeyboardChunk { sequence: number; backspace?: boolean; text?: string }

interface KeyboardInput extends ScopedState { sessionId: number; chunks: KeyboardChunk[] }

interface LatestState extends ScopedState { item: ToolItem; ctx: ToolContext; canEdit: boolean; isSelected: boolean }

interface PreviewRequest extends ScopedState {
  url: string;
  savedUrlAtRequestStart: string;
  controller: AbortController;
  promise?: Promise<void>;
}

const safeAssetUrl = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const candidate = new URL(String(value || ''), window.location.origin);
      return ['http:', 'https:'].includes(candidate.protocol) ? candidate.href : '';
    } catch {
      return '';
    }
  };

const canTypeIntoCaption = (live: any, url: unknown, isEditingElsewhere: boolean, hasPendingInput: boolean) => Boolean(
  live?.canEdit && live.isSelected && url && (!isEditingElsewhere || hasPendingInput)
);

const hasKeyboardModifier = (event: ReactKeyboardEvent<HTMLElement>) => event.ctrlKey || event.metaKey || event.altKey;

const isCaptionTypingKey = (key: unknown, hasPendingInput: boolean) => {
  if (typeof key !== 'string' || Array.from(key).length !== 1) return false;
  return key !== ' ' || hasPendingInput;
};

const getCaptionTypingWidthGU = (parentWidthGU: unknown, itemWidthGU: unknown, width: number, interfaceScale: number) => {
  if (Number.isFinite(parentWidthGU)) return parentWidthGU as number;
  if (Number.isFinite(itemWidthGU)) return itemWidthGU as number;
  return (width * interfaceScale + 2) / (10 * interfaceScale);
};

const CAPTION_REGION = '.link-video-caption-region, .link-caption-region';

type LinkPress = {
  target: HTMLElement;
  intent: 'edit' | 'open';
  pointerId: number;
  x: number;
  y: number;
  released: boolean;
};

const hasClickModifier = (event: MouseEvent | ReactMouseEvent) =>
  event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

function withinClickDistance(press: LinkPress, event: MouseEvent | ReactMouseEvent) {
  return Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) < CARD_PICKUP_THRESHOLD;
}

const LinkPreview = ({ item, ctx }: { item: ToolItem; ctx: ToolContext }) => {
  const { isSelected, onResizeStart, onLinkStart, isColumnCard, readOnly, isPreview } = ctx;
  const linkCaptionEdit = useLinkCaptionEdit();
  const { searchContext } = useLinkLabelContext();
  const canEdit = !readOnly && !isPreview;
  function getTextSearchQuery() {
    return !isPreview && !ctx.isTrashPreview && !searchContext?.labelId
      && typeof searchContext?.query === 'string' && searchContext.query.trim()
      ? searchContext.query
      : null;
  }

  const textSearchQuery = getTextSearchQuery();
  function getInterfaceScale() {
    const scale = ctx.interfaceScale;
    return scale !== undefined && Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  function getLinkLayout() {
    const isAudio = item.data.linkType === 'audio';
    const isVideo = item.data.linkType === 'video';
    const isMediaLink = isAudio || isVideo;
    const mediaLinkPrompt = isVideo ? 'Paste a video link (YouTube or Vimeo)' : 'Paste an audio link (Spotify or SoundCloud)';
    const LinkTypeIcon = isAudio ? Music : isVideo ? Video : Link2;
    const accentColor = getItemAccentColor(item.data.color);
    const colorBar = accentColor ? <div aria-hidden="true" className="link-color-bar" style={{ backgroundColor: accentColor }} /> : null;
    const interfaceScale = getInterfaceScale();
    const interfaceSize = interfaceScale <= 0.84 ? 'small' : interfaceScale >= 0.96 ? 'large' : 'medium';
    const layout = {
      small: { header: [20, 18, 9], iconHeight: 13, titleBottom: 10, noCaptionBottom: 20, columnNoCaptionBottom: 22, caption: [2, 18, 16] },
      medium: { header: [22, 21, 11], iconHeight: 14, titleBottom: 11, noCaptionBottom: 23, columnNoCaptionBottom: 25, caption: [3, 21, 18] },
      large: { header: [25, 24, 12], iconHeight: 16, titleBottom: 12, noCaptionBottom: 25, columnNoCaptionBottom: 26, caption: [3, 24, 20] }
    }[interfaceSize];
    const physicalCssPx = (value: number) => value / interfaceScale;
    const editorBottomPadding = isColumnCard ? 0 : physicalCssPx(2);
    const dimensions = getItemDimensions(item, 120, interfaceScale);
    const displayDimensions = ctx.availableWidth !== undefined && Number.isFinite(ctx.availableWidth) && ctx.availableWidth > 0
      ? { ...dimensions, width: Math.min(dimensions.width, ctx.availableWidth) }
      : dimensions;
    const linkWidthGU = Number.isFinite(ctx.parentWidthGU)
      ? ctx.parentWidthGU
      : (displayDimensions.width * interfaceScale + 2) / (10 * interfaceScale);
    return { isAudio, isVideo, isMediaLink, mediaLinkPrompt, LinkTypeIcon, colorBar, interfaceScale, interfaceSize, layout, physicalCssPx, editorBottomPadding, dimensions, displayDimensions, linkWidthGU };
  }

  const { isAudio, isVideo, isMediaLink, mediaLinkPrompt, LinkTypeIcon, colorBar, interfaceScale, interfaceSize, layout, physicalCssPx, editorBottomPadding, dimensions, displayDimensions, linkWidthGU } = getLinkLayout();
  const [editingTarget, setEditingTarget] = useState<ScopedState | null>(null);
  const [storedDraft, setStoredDraft] = useState<DraftState | null>(null);
  const getScopeKey = () => ctx.itemPresentationKey || `${ctx.itemPresentationScope || ''}:${item.id}`;
  const scopeKey = getScopeKey();
  const requestKey = JSON.stringify([scopeKey, item.id]);
  function matchesScope<T extends ScopedState>(state: T | null): state is T {
    return state?.itemId === item.id && state.scopeKey === scopeKey;
  }

  const urlDraft = getUrlDraft();
  const localIsEditing = matchesScope(editingTarget);

  function getUrlDraft() {
    return matchesScope(storedDraft) ? storedDraft.value : item.data.url || '';
  }
  const [editingField, setEditingField] = useState<'title' | 'caption' | null>(null);
  const [editingCaptionSessionId, setEditingCaptionSessionId] = useState<number | null>(null);
  const [captionFocusPoint, setCaptionFocusPoint] = useState<NoteClickPoint | null>(null);
  const captionEditorHost = useRef<HTMLDivElement>(null);
  const [failedIconUrl, setFailedIconUrl] = useState<string | null>(null);
  const titleBaselineRef = useRef<TitleBaseline | null>(null);
  const captionSaveRef = useRef<CaptionSession | null>(null);
  const captionSessionIdRef = useRef(0);
  const isEditing = localIsEditing || (ctx.isEditing && canEdit && !editingField);
  const [loadingRequestKey, setLoadingRequestKey] = useState('');
  const isLoading = loadingRequestKey === requestKey;
  const [errorState, setErrorState] = useState<ErrorState | null>(null);
  const error = matchesScope(errorState) ? errorState.message : '';
  const inputRef = useRef<HTMLInputElement | null>(null);
  const skipUrlBlurRef = useRef<HTMLInputElement | null>(null);
  const linkContainerRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<LinkPress | null>(null);
  const pressTracking = useRef<AbortController | null>(null);
  const canEditAtPointer = canEdit && !ctx.isTrashPreview && !ctx.presentationActive && !ctx.isBeingDragged;
  const trackPress = useCallback((event: PointerEvent, target: HTMLElement, intent: LinkPress['intent']) => {
    pressTracking.current?.abort();
    pressRef.current = null;
    if (event.defaultPrevented || !event.isPrimary || event.button !== 0 || hasClickModifier(event)) return;
    const controller = new AbortController();
    pressTracking.current = controller;
    const press = { target, intent, pointerId: event.pointerId, x: event.clientX, y: event.clientY, released: false };
    pressRef.current = press;
    const options = { capture: true, signal: controller.signal };
    const stop = () => controller.abort();
    const doc = target.ownerDocument;
    doc.addEventListener('pointermove', move => {
      if (move.pointerId === press.pointerId && !withinClickDistance(press, move)) stop();
    }, options);
    doc.addEventListener('pointerup', up => {
      if (up.pointerId !== press.pointerId) return;
      press.released = up.target instanceof Node && target.contains(up.target) && withinClickDistance(press, up);
      stop();
    }, options);
    doc.addEventListener('pointerdown', stop, options);
    doc.addEventListener('pointercancel', stop, options);
    doc.addEventListener('dragstart', stop, options);
    doc.addEventListener('contextmenu', stop, options);
    doc.defaultView?.addEventListener('blur', stop, { signal: controller.signal });
  }, []);

  useLayoutEffect(() => () => {
    pressTracking.current?.abort();
    pressRef.current = null;
  }, [scopeKey]);

  // Unsorted can select a card in capture before the caption handler runs.
  useLayoutEffect(() => {
    if (!isSelected || !canEditAtPointer || editingField === 'caption') return;
    const root = linkContainerRef.current;
    if (!root) return;
    const onPress = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !root.contains(event.target) || isCanvasNavigationTargetExcluded(event.target)) return;
      const inner = event.target.closest<HTMLElement>(CAPTION_REGION);
      const caption = inner?.closest<HTMLElement>('.link-video-caption-region') ?? inner;
      if (caption && root.contains(caption)) trackPress(event, caption, 'edit');
    };
    root.ownerDocument.addEventListener('pointerdown', onPress, true);
    return () => root.ownerDocument.removeEventListener('pointerdown', onPress, true);
  }, [canEditAtPointer, editingField, isSelected, trackPress]);

  const consumePress = (event: ReactMouseEvent) => {
    const press = pressRef.current;
    pressRef.current = null;
    return press?.released && press.target === event.currentTarget && withinClickDistance(press, event)
      && (!('pointerId' in event.nativeEvent) || event.nativeEvent.pointerId === press.pointerId) ? press.intent : null;
  };

  const focusRequestedRef = useRef(false);
  const keyboardInputRef = useRef<KeyboardInput | null>(null);
  const keyboardInputSessionRef = useRef(0);
  const keyboardInputSequenceRef = useRef(0);
  const [keyboardInput, setKeyboardInput] = useState<KeyboardInput | null>(null);
  const { shouldFocusOnMount, takePendingText } = useBufferedNoteEditorFocusIntent(
    Boolean(canEdit && isSelected && editingField === 'caption' && !keyboardInput),
    captionEditorHost, `${scopeKey}:${editingCaptionSessionId}`
  );
  const [naturalImageSize, setNaturalImageSize] = useState<(ScopedState & { savedUrl: string; imageUrl: string | null; size: { width: number; height: number } }) | null>(null);
  const [isResizingImage, setIsResizingImage] = useState(false);
  const requestRef = useRef<PreviewRequest | null>(null);
  const latestRef = useRef<LatestState | null>(null);
  const mountedRef = useRef(true);
  const canEditRef = useRef(canEdit);
  useLayoutEffect(() => {
    canEditRef.current = canEdit;
    latestRef.current = { item, ctx, itemId: item.id, scopeKey, canEdit: Boolean(canEdit), isSelected: Boolean(isSelected) };
    const activeRequest = requestRef.current;
    if (activeRequest && (activeRequest.itemId !== item.id || activeRequest.scopeKey !== scopeKey || !canEdit)) {
      activeRequest.controller.abort();
      requestRef.current = null;
      setLoadingRequestKey('');
    }
    const captionSession = captionSaveRef.current;
    const titleSession = titleBaselineRef.current;
    const identityChanged = (captionSession && (captionSession.itemId !== item.id || captionSession.scopeKey !== scopeKey))
      || (titleSession && (titleSession.itemId !== item.id || titleSession.scopeKey !== scopeKey));
    if ((!canEdit || !isSelected || identityChanged) && keyboardInputRef.current) {
      keyboardInputRef.current = null;
      setKeyboardInput(null);
    }
    if ((!canEdit || !isSelected || identityChanged) && editingField) {
      titleBaselineRef.current = null;
      captionSaveRef.current = null;
      setEditingField(null);
      setEditingCaptionSessionId(null);
    }
  }, [canEdit, ctx, editingField, isSelected, item, item.id, scopeKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.controller.abort();
      requestRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isResizingImage) return undefined;
    const finish = () => setIsResizingImage(false);
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') finish(); };
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', finish);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('blur', finish);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isResizingImage]);

  useLayoutEffect(() => () => {
    mountedRef.current = false;
    titleBaselineRef.current = null;
    captionSaveRef.current = null;
  }, []);

  const setDraftValue = (value: string) => setStoredDraft({ itemId: item.id, scopeKey, value });
  const setError = (message: string) => setErrorState(message ? { itemId: item.id, scopeKey, message } : null);
  const setLocalIsEditing = useCallback((editing: boolean) => {
    if (editing) {
      keyboardInputRef.current = null;
      setKeyboardInput(null);
      titleBaselineRef.current = null;
      captionSaveRef.current = null;
      setEditingField(null);
      setEditingCaptionSessionId(null);
    }
    setEditingTarget(editing ? { itemId: item.id, scopeKey } : null);
  }, [item.id, scopeKey]);

  const finishEditing = useCallback(() => {
    setLocalIsEditing(false);
    const live = latestRef.current;
    if (live?.itemId === item.id && live.scopeKey === scopeKey && live.canEdit) live.ctx.setEditing?.(false);
  }, [item.id, scopeKey, setLocalIsEditing]);

  const beginTitleEdit = useCallback(() => {
    if (!canEdit || !isSelected) return false;
    keyboardInputRef.current = null;
    setKeyboardInput(null);
    captionSaveRef.current = null;
    setEditingCaptionSessionId(null);
    const title = typeof item.data.title === 'string' ? item.data.title : '';
    titleBaselineRef.current = { itemId: item.id, scopeKey, value: title };
    setEditingField('title');
    return true;
  }, [canEdit, isSelected, item.data.title, item.id, scopeKey]);

  const commitTitleEdit = (value: unknown) => {
    const baseline = titleBaselineRef.current;
    const live = latestRef.current;
    const nextTitle = String(value || '').trim().slice(0, 500);
    if (baseline && live?.canEdit && live.isSelected && live.itemId === baseline.itemId && live.scopeKey === baseline.scopeKey && nextTitle) {
      live.ctx.updateItemData?.(baseline.itemId, (currentData: ItemData) => {
        const currentTitle = typeof currentData.title === 'string' ? currentData.title : '';
        if (currentTitle !== baseline.value && currentTitle !== nextTitle) return currentData;
        return currentTitle === nextTitle ? currentData : { ...currentData, title: nextTitle };
      });
    }
  };

  const finishTitleEdit = () => {
    titleBaselineRef.current = null;
    setEditingField((current: 'title' | 'caption' | null) => current === 'title' ? null : current);
  };

  useLayoutEffect(() => {
    const getCurrentContext = linkCaptionEdit.getCurrentContext;
    const setTitleEditing = linkCaptionEdit.setTitleEditing;
    const current = getCurrentContext();
    setTitleEditing?.(current.scopeKey, current.selectionKey, scopeKey,
      canEdit && isSelected && editingField === 'title');
    return () => setTitleEditing?.(current.scopeKey, current.selectionKey, scopeKey, false);
  }, [canEdit, editingField, isSelected, linkCaptionEdit.getCurrentContext, linkCaptionEdit.setTitleEditing, scopeKey]);

  const beginCaptionEdit = useCallback((point: NoteClickPoint | null = null) => {
    if (!canEdit || !isSelected) return false;
    focusRequestedRef.current = false;
    finishEditing();
    titleBaselineRef.current = null;
    const caption = getLinkCaptionContent(item.data) || EMPTY_CAPTION;
    const sessionId = ++captionSessionIdRef.current;
    captionSaveRef.current = {
      sessionId,
      itemId: item.id,
      scopeKey,
      baseline: item.data.caption,
      lastSaved: item.data.caption,
      caption
    };
    setCaptionFocusPoint(point);
    setEditingCaptionSessionId(sessionId);
    setEditingField('caption');
    return true;
  }, [canEdit, finishEditing, isSelected, item.data, item.id, scopeKey]);

  const saveCaption = (nextCaption: unknown, _height: unknown, reason = 'document', expectedSessionId: number | null) => {
    if (reason === 'measure' || !mountedRef.current || !canEditRef.current || validateNoteContent(nextCaption)) return;
    const session = captionSaveRef.current;
    const live = latestRef.current;
    if (!session || session.sessionId !== expectedSessionId || !live?.canEdit || !live.isSelected
      || live.itemId !== session.itemId || live.scopeKey !== session.scopeKey) return;
    live.ctx.updateItemData?.(session.itemId, (currentData: ItemData) => {
      const currentCaption = currentData.caption;
      if (!sameCaptionContent(currentCaption, session.baseline) && !sameCaptionContent(currentCaption, session.lastSaved)) return currentData;
      if (sameCaptionContent(currentCaption, nextCaption)) return currentData;
      session.lastSaved = nextCaption;
      return { ...currentData, caption: nextCaption };
    });
  };

  const finishCaptionEdit = useCallback((expectedSessionId: number | null) => {
    if (captionSaveRef.current?.sessionId !== expectedSessionId) return;
    captionSaveRef.current = null;
    keyboardInputRef.current = null;
    setKeyboardInput(null);
    setEditingCaptionSessionId(null);
    setEditingField((current: 'title' | 'caption' | null) => current === 'caption' ? null : current);
  }, []);

  const escapeCaptionEdit = (sessionId: number | null) => {
    finishCaptionEdit(sessionId);
    linkContainerRef.current?.focus({ preventScroll: true });
  };

  const consumeKeyboardInput = useCallback((sessionId: number, sequence: number) => {
    const current = keyboardInputRef.current;
    if (!current || current.sessionId !== sessionId) return;
    const chunks = current.chunks.filter((chunk: KeyboardChunk) => chunk.sequence > sequence);
    const next = { ...current, chunks };
    keyboardInputRef.current = next;
    setKeyboardInput(next);
  }, []);

  useEffect(() => {
    const request = linkCaptionEdit.request;
    if (!request) return;
    const current = linkCaptionEdit.getCurrentContext();
    if (request.scopeKey !== current.scopeKey || request.selectionKey !== current.selectionKey) {
      linkCaptionEdit.acknowledge(request.id);
      return;
    }
    if (request.presentationKey !== scopeKey) return;
    const frameId = requestAnimationFrame(() => {
      const latestContext = linkCaptionEdit.getCurrentContext();
      linkCaptionEdit.acknowledge(request.id);
      if (request.scopeKey !== latestContext.scopeKey || request.selectionKey !== latestContext.selectionKey
        || !canEditRef.current || !latestRef.current?.isSelected) return;
      if (request.action === 'edit') beginCaptionEdit();
      else if (request.action === 'title-edit') {
        if (localIsEditing || ctx.isEditing || !item.data.url) return;
        if (editingField === 'caption') finishCaptionEdit(editingCaptionSessionId);
        beginTitleEdit();
      }
      else if (request.action === 'finish' && editingField === 'caption') finishCaptionEdit(editingCaptionSessionId);
    });
    return () => cancelAnimationFrame(frameId);
  }, [beginCaptionEdit, beginTitleEdit, canEdit, ctx.isEditing, editingCaptionSessionId, editingField, finishCaptionEdit, isSelected, item.data.url, linkCaptionEdit, localIsEditing, scopeKey]);

  useLayoutEffect(() => {
    if (item.data.showCaption === false && editingField === 'caption') {
      finishCaptionEdit(editingCaptionSessionId);
    }
  }, [editingCaptionSessionId, editingField, finishCaptionEdit, item.data.showCaption]);

  const captionContent = getVisibleLinkCaptionContent(item.data);
  function shouldShowCaption() {
    return item.data.showCaption === true
      || (item.data.showCaption !== false && Boolean(getLinkCaptionText(item.data)));
  }

  const showCaption = shouldShowCaption();
  function renderCaption() {
    if (!showCaption) return null;
    const content = captionContent || EMPTY_CAPTION;
    if (editingField === 'caption' && canEdit) {
      const captionSessionId = editingCaptionSessionId;
      const onCaptionChange = (value: unknown, height: unknown, reason?: string) => saveCaption(value, height, reason, captionSessionId);
      return <div ref={captionEditorHost}>
        <NoteRichEditor mode="link-caption" loading={<NoteContentView data={{ content }} searchQuery={textSearchQuery} />}
          key={`${item.id}:link-caption:${captionSessionId}`}
          itemPresentationKey={scopeKey}
          content={content}
          searchQuery={textSearchQuery}
          searchMode="word"
          placeholder="Add a description"
          editable
          emptyBackspaceBehavior="native-caption"
          initialInput={keyboardInput}
          shouldFocusOnMount={keyboardInput ? undefined : shouldFocusOnMount}
          takePendingText={keyboardInput ? undefined : takePendingText}
          focusPoint={captionFocusPoint}
          onEscape={() => escapeCaptionEdit(captionSessionId)}
          onInitialInputConsumed={consumeKeyboardInput}
          onEmptyBackspace={() => {
            const session = captionSaveRef.current;
            const live = latestRef.current;
            if (!editingCaptionSessionId || session?.sessionId !== editingCaptionSessionId
              || !canEditRef.current || !live?.canEdit || !live.isSelected
              || live.itemId !== session.itemId || live.scopeKey !== session.scopeKey) return;
            live.ctx.updateItemData?.(session.itemId, (currentData: ItemData) => {
              if (!sameCaptionContent(currentData.caption, session.baseline) && !sameCaptionContent(currentData.caption, session.lastSaved)) return currentData;
              session.lastSaved = EMPTY_CAPTION;
              return { ...currentData, caption: EMPTY_CAPTION, showCaption: false };
            });
            finishCaptionEdit(session.sessionId);
          }}
          onChange={onCaptionChange}
          onFinish={() => finishCaptionEdit(captionSessionId)}
        />
      </div>;
    }
    return <NoteContentView data={{ content }} searchQuery={textSearchQuery} />;
  }

  const handleCaptionClick = (event: ReactMouseEvent) => {
    if (!canEditAtPointer || !isSelected || editingField === 'caption' || event.defaultPrevented || event.button !== 0
        || hasClickModifier(event) || isCanvasNavigationTargetExcluded(event.target) || consumePress(event) !== 'edit') return;
    event.preventDefault();
    event.stopPropagation();
    beginCaptionEdit({ left: event.clientX, top: event.clientY });
  };

  const stopCaptionDoubleClick = (event: ReactMouseEvent) => {
    event.stopPropagation();
  };

  const queueCaptionTyping = (key: string, isPendingBackspace: boolean, hasPendingInput: boolean, currentPending: typeof keyboardInputRef.current) => {
    let pending = currentPending;
    if (!pending || !hasPendingInput) {
      pending = {
        sessionId: ++keyboardInputSessionRef.current,
        itemId: item.id,
        scopeKey,
        chunks: []
      };
      keyboardInputSequenceRef.current = 0;
    }
    const sequence = ++keyboardInputSequenceRef.current;
    const chunk = isPendingBackspace ? { sequence, backspace: true } : { sequence, text: key };
    pending = { ...pending, chunks: [...pending.chunks, chunk] };
    keyboardInputRef.current = pending;
    setKeyboardInput(pending);
    if (editingField !== 'caption' && pending.chunks.length === 1) beginCaptionEdit();
  };

  const isCaptionKeyEvent = (event: ReactKeyboardEvent<HTMLElement>) => (
    event.target === event.currentTarget && !event.nativeEvent.isComposing && event.keyCode !== 229
  );

  const isEmptyColumnLink = Boolean(isColumnCard && !item.data.url);
  const canEditBlankColumnLink = isEmptyColumnLink && canEditAtPointer && !item.data.locked;
  const isColumnUrlEditing = canEditBlankColumnLink && Boolean(isSelected && isEditing);
  const columnUrlEntryRef = useRef<HTMLDivElement>(null);
  const columnUrlEntry = useNestedBlankLinkEntry(columnUrlEntryRef, canEditBlankColumnLink && !isColumnUrlEditing, Boolean(isSelected), scopeKey, () => {
    focusRequestedRef.current = true;
    setLocalIsEditing(true);
  });

  if (isEmptyColumnLink && !isSelected && localIsEditing) setEditingTarget(null);

  const { isEditing: workspaceEditing, setEditing: setWorkspaceEditing } = ctx;
  useEffect(() => {
    if (isEmptyColumnLink && !isSelected && workspaceEditing) setWorkspaceEditing?.(false);
  }, [isEmptyColumnLink, isSelected, setWorkspaceEditing, workspaceEditing]);

  const handleLinkContainerKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!isCaptionKeyEvent(event) || event.defaultPrevented) return;
    columnUrlEntry.onKeyDown(event);
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && editingField === 'caption') {
      event.preventDefault();
      event.stopPropagation();
      escapeCaptionEdit(editingCaptionSessionId);
      return;
    }
    const live = latestRef.current;
    const currentPending = keyboardInputRef.current;
    const hasPendingInput = currentPending?.itemId === item.id && currentPending.scopeKey === scopeKey;
    const isEditingElsewhere = Boolean(editingField || localIsEditing || ctx.isEditing);
    if (!live || !canTypeIntoCaption(live, item.data.url, isEditingElsewhere, hasPendingInput)) return;
    if (hasKeyboardModifier(event)) return;
    const isPendingBackspace = hasPendingInput && event.key === 'Backspace';
    if (!isPendingBackspace && !isCaptionTypingKey(event.key, hasPendingInput)) return;

    if (item.data.showCaption !== true) {
      live.ctx.updateItemData?.(item.id, (currentData: ItemData) => currentData.showCaption === true
        ? currentData
        : { ...currentData, showCaption: true });
    }

    if (getCaptionTypingWidthGU(ctx.parentWidthGU, item.data.widthGU, dimensions.width, interfaceScale) < 12) return;

    event.preventDefault();
    event.stopPropagation();
    queueCaptionTyping(event.key, isPendingBackspace, hasPendingInput, currentPending);
  };

  const handleLinkContainerClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (!canEdit || !isSelected || !linkContainerRef.current) return;
    if (event.target instanceof Element
      && event.target.closest('a, input, textarea, select, button, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], .link-caption-region')) return;
    linkContainerRef.current.focus({ preventScroll: true });
  };

  const previousCaptionVisibilityRef = useRef(showCaption);
  useLayoutEffect(() => {
    const previous = previousCaptionVisibilityRef.current;
    previousCaptionVisibilityRef.current = showCaption;
    if (previous && !showCaption && canEdit && isSelected) {
      linkContainerRef.current?.focus({ preventScroll: true });
    }
  }, [canEdit, isSelected, showCaption]);

  const previousSelectionRef = useRef(isSelected);
  useLayoutEffect(() => {
    const wasSelected = previousSelectionRef.current;
    previousSelectionRef.current = isSelected;
    if (!wasSelected && isSelected && canEdit && !editingField && !localIsEditing && !ctx.isEditing) {
      linkContainerRef.current?.focus({ preventScroll: true });
    }
  }, [canEdit, ctx.isEditing, editingField, isSelected, localIsEditing]);

  const linkContainerAttributes = {
    ref: linkContainerRef,
    tabIndex: canEdit ? -1 : undefined,
    'data-link-caption-container': '',
    'data-link-selected': isSelected ? 'true' : undefined,
    onKeyDown: handleLinkContainerKeyDown,
    onClick: handleLinkContainerClick
  };

  const discardUrlEdit = () => {
    skipUrlBlurRef.current = inputRef.current;
    requestRef.current?.controller.abort();
    requestRef.current = null;
    focusRequestedRef.current = false;
    setLoadingRequestKey('');
    setStoredDraft(null);
    setError('');
    finishEditing();
  };

  const savePreview = async () => {
    if (!canEditRef.current) return;
    titleBaselineRef.current = null;
    captionSaveRef.current = null;
    setEditingCaptionSessionId(null);
    setEditingField(null);
    const url = String(urlDraft || '').trim();
    const savedUrl = String(item.data.url || '').trim();
    if (!url || url === savedUrl) {
      discardUrlEdit();
      return;
    }

    let parsed;
    try {
      parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw new Error('Invalid web URL');
    } catch {
      setError('Enter a valid web address that starts with http:// or https://.');
      setLocalIsEditing(true);
      return;
    }

    if (parsed.href === safeAssetUrl(savedUrl)) {
      discardUrlEdit();
      return;
    }

    const activeRequest = requestRef.current;
    if (activeRequest && activeRequest.url === parsed.href && activeRequest.itemId === item.id && activeRequest.scopeKey === scopeKey) {
      return activeRequest.promise;
    }

    activeRequest?.controller.abort();
    const request: PreviewRequest = {
      url: parsed.href,
      savedUrlAtRequestStart: item.data.url || '',
      itemId: item.id,
      scopeKey,
      controller: new AbortController()
    };
    requestRef.current = request;
    setError('');
    setLoadingRequestKey(requestKey);
    request.promise = (async () => {
      try {
        const result = await api.post(linkPreviewPath, { url: parsed.href }, { signal: request.controller.signal });
        const live = latestRef.current;
        if (!mountedRef.current || requestRef.current !== request || request.controller.signal.aborted
          || !live?.canEdit || live.itemId !== request.itemId || live.scopeKey !== request.scopeKey
          || (live.item?.data?.url || '') !== request.savedUrlAtRequestStart) return;

        const metadata = normalizeLinkPreviewResult(result);
        live.ctx.updateItemData?.(request.itemId, (currentData: ItemData) => {
          if ((currentData.url || '') !== request.savedUrlAtRequestStart) return currentData;
          return applyLinkPreviewMetadata(currentData, metadata);
        });
        setStoredDraft(null);
        setLocalIsEditing(false);
        live.ctx.setEditing?.(false);
      } catch (cause: unknown) {
        const live = latestRef.current;
        if ((cause as Error | undefined)?.name === 'AbortError' || request.controller.signal.aborted || !mountedRef.current
          || requestRef.current !== request || !live?.canEdit || live.itemId !== request.itemId
          || live.scopeKey !== request.scopeKey) return;
        setError((cause as Error | undefined)?.message || 'Could not load the link preview. Check the address and try again.');
        setLocalIsEditing(true);
      } finally {
        if (requestRef.current === request) {
          requestRef.current = null;
          if (mountedRef.current) setLoadingRequestKey('');
        }
      }
    })();
    return request.promise;
  };

  useEffect(() => {
    if (!canEdit) return;
    if (editingField === 'caption' || editingField === 'title') return;
    if (isEmptyColumnLink && !isColumnUrlEditing) return;
    if (ctx.isEditing || focusRequestedRef.current) {
      inputRef.current?.focus();
      focusRequestedRef.current = false;
    }
  }, [canEdit, ctx.isEditing, editingField, isColumnUrlEditing, isEditing, isEmptyColumnLink, localIsEditing]);

  const onUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!canEditRef.current) return;
    setError('');
    requestRef.current?.controller.abort();
    requestRef.current = null;
    setLoadingRequestKey('');
    setDraftValue(event.target.value);
  };

  const onUrlBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    if (skipUrlBlurRef.current === event.currentTarget) return;
    void savePreview();
  };
  const onUrlKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void savePreview();
    }
    if (event.key === 'Escape' && canEditRef.current) {
      event.preventDefault();
      event.stopPropagation();
      discardUrlEdit();
      linkContainerRef.current?.focus({ preventScroll: true });
    }
    if (isMediaLink && !isLoading && !urlDraft && ['Backspace', 'Delete'].includes(event.key) && canEditRef.current) {
      event.preventDefault();
      event.stopPropagation();
      ctx.onDelete?.();
    }
  };
  const labelChips = <LinkLabelChips item={item} searchEnabled={!isPreview && !ctx.isTrashPreview} />;
  function renderReactionControl() {
    const itemReactionScope = `${ctx.commentActions?.scopeToken || ''}:${scopeKey}:${ctx.columnId || ''}:${item.id}`;
    return ctx.ownerPreviewReaction
      ? <OwnerPreviewItemReactionControl key={`owner-preview:${itemReactionScope}`} item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} />
      : <ItemReactionControl key={itemReactionScope} itemId={item.id} containerId={ctx.columnId || null}
      reactions={item.data?.reactions} actorId={ctx.commentActions?.actorId}
      canReact={!readOnly && !isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
      pending={ctx.commentActions?.hasPending === true}
      scopeKey={itemReactionScope}
      mode="inline" showAdd={false}
      onToggleReaction={(emoji: string) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />;
  }

  const itemReactionControl = renderReactionControl();
  const urlCardFrameClass = isEmptyColumnLink ? ' border border-[var(--mila-card-border)]' : '';
  const urlPlaceholder = isEmptyColumnLink && isMediaLink
    ? (isVideo ? 'Paste a link from YouTube or Vimeo' : 'Paste a link from Spotify or Soundcloud')
    : isMediaLink ? mediaLinkPrompt : 'Enter a link URL';

  function renderUrlEditor() {
    return (
      <div {...linkContainerAttributes} className={`relative flex flex-col gap-0${urlCardFrameClass}`} style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <div className="mila-link-entry-row min-h-0" ref={isEmptyColumnLink ? columnUrlEntryRef : undefined} {...(isEmptyColumnLink ? columnUrlEntry : {})}>
          <LinkTypeIcon size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} />
          <input
          ref={inputRef}
          type="url"
          autoComplete={isMediaLink ? 'off' : undefined}
          autoCorrect={isMediaLink ? 'off' : undefined}
          autoCapitalize={isMediaLink ? 'off' : undefined}
          value={urlDraft}
          placeholder={urlPlaceholder}
          aria-label={isAudio ? 'Audio URL' : isVideo ? 'Video URL' : 'Link URL'}
          disabled={isEmptyColumnLink ? !isColumnUrlEditing : isMediaLink && !isEditing}
          readOnly={isLoading}
          aria-busy={isLoading || undefined}
          className={`mila-link-entry-value bg-transparent outline-none select-text placeholder:text-[var(--mila-card-placeholder)] ${isEmptyColumnLink && !isColumnUrlEditing ? 'pointer-events-none' : ''}`}
          style={{ color: 'var(--mila-note-text)' }}
          onFocus={() => {
            skipUrlBlurRef.current = null;
            if (canEditRef.current && !isEditing) setLocalIsEditing(true);
          }}
          onChange={onUrlChange}
          onBlur={onUrlBlur}
          onKeyDown={onUrlKeyDown}
          onPointerDown={(event) => event.stopPropagation()}
          />
        </div>
        {isLoading && <span className="absolute right-3 text-xs" style={{ color: 'var(--mila-card-placeholder)' }} aria-live="polite">Loading preview…</span>}
        {error && <span className="absolute left-4 top-full z-raised mt-1 text-xs text-danger-text">{error}</span>}
        {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
        {labelChips}
        {itemReactionControl}
        <AttachedComments item={item} ctx={ctx} />
      </div>
    );
  }

  function shouldRenderUrlEditor() {
    return canEdit && (isEditing || !item.data.url);
  }

  if (shouldRenderUrlEditor()) {
    return renderUrlEditor();
  }

  function renderEmptyMediaLink() {
    return (
      <div {...linkContainerAttributes} className={`relative flex flex-col gap-0${urlCardFrameClass}`} style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <div className="mila-link-entry-row min-h-0">
        <LinkTypeIcon size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
        <span className="mila-link-entry-value truncate" style={{ color: 'var(--mila-card-placeholder)' }}>{urlPlaceholder}</span>
        </div>
        {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
        {labelChips}
        {itemReactionControl}
        <AttachedComments item={item} ctx={ctx} />
      </div>
    );
  }

  if (isMediaLink && !item.data.url) {
    return renderEmptyMediaLink();
  }

  function getPreviewMedia() {
    const parsedItemUrl = (() => {
      try {
        const candidate = new URL(item.data.url);
        return ['http:', 'https:'].includes(candidate.protocol) ? candidate : null;
      } catch {
        return null;
      }
    })();
    const safeUrl = parsedItemUrl?.href || '';
    const imageUrl = safeAssetUrl(item.data.image);
    const iconUrl = safeAssetUrl(item.data.icon) || (parsedItemUrl ? `${parsedItemUrl.origin}/favicon.ico` : '');
    const showFavicon = Boolean(iconUrl && failedIconUrl !== iconUrl);
    const git = isValidGitCardData(item.data.git) ? item.data.git : null;
    const LinkIcon = git?.kind === 'issue' ? CircleDot : git?.kind === 'pull_request' ? GitPullRequest : git ? BookMarked : Link2;
    const hasPreviewMedia = !git && Boolean(imageUrl) && item.data.showMedia !== false;
    const imageMediaOnly = shouldShowLinkMediaOnly(item.data, linkWidthGU);
    function getImageFrame() {
      const storedImageSize = isValidLinkImageSize(item.data.imageSize) ? item.data.imageSize : null;
      const transientImageSize = naturalImageSize?.itemId === item.id
        && naturalImageSize.scopeKey === scopeKey
        && naturalImageSize.savedUrl === item.data.url
        && naturalImageSize.imageUrl === imageUrl
        ? naturalImageSize.size
        : null;
      const storedImageFrameSize = isValidLinkImageSize(item.data.imageFrameSize) ? item.data.imageFrameSize : null;
      const imageSize = storedImageFrameSize || storedImageSize || transientImageSize;
      const imageFrameHeight = getLinkImageFrameHeight({
        width: displayDimensions.width * interfaceScale,
        imageSize,
        gridSizePx: 10 * interfaceScale,
        cropInset: isColumnCard ? 0 : 2,
        cropToGrid: !isResizingImage
      });
      return { imageSize, imageFrameHeight };
    }

    const { imageSize, imageFrameHeight } = getImageFrame();
    return { safeUrl, imageUrl, iconUrl, showFavicon, git, LinkIcon, hasPreviewMedia, imageMediaOnly, imageSize, imageFrameHeight };
  }

  const { safeUrl, imageUrl, iconUrl, showFavicon, git, LinkIcon, hasPreviewMedia, imageMediaOnly, imageSize, imageFrameHeight } = getPreviewMedia();

  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const loadedSize = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
    if (!isValidLinkImageSize(loadedSize)) return;
    const live = latestRef.current;
    if (!mountedRef.current || live?.itemId !== item.id || live.scopeKey !== scopeKey
        || live.item?.data?.url !== item.data.url || safeAssetUrl(live.item?.data?.image) !== imageUrl) return;
    setNaturalImageSize({ itemId: item.id, scopeKey, savedUrl: item.data.url, imageUrl, size: loadedSize });
    if (!canEdit || !live.canEdit || isValidLinkImageSize(live.item?.data?.imageSize)) return;
    live.ctx.updateItemData?.(item.id, (currentData: ItemData) => {
      if (currentData.url !== item.data.url || safeAssetUrl(currentData.image) !== imageUrl
          || isValidLinkImageSize(currentData.imageSize)) return currentData;
      return { ...currentData, imageSize: loadedSize };
    });
  };

  const handleImageResizeStart = (event: ReactPointerEvent) => {
    setIsResizingImage(true);
    onResizeStart?.(event, item);
  };

  const handleImageFrameReset = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const live = latestRef.current;
    if (!live?.canEdit || live.itemId !== item.id || live.scopeKey !== scopeKey) return;
    live.ctx.updateItemData?.(item.id, (currentData: ItemData) => {
      if (currentData.url !== item.data.url || currentData.image !== item.data.image
          || currentData.mediaType === 'RICH'
          || (currentData.mediaType !== undefined && currentData.mediaType !== 'IMAGE')
          || currentData.imageSize?.width !== item.data.imageSize?.width
          || currentData.imageSize?.height !== item.data.imageSize?.height) return currentData;
      if (isValidLinkImageSize(currentData.imageFrameSize)) {
        const next: ItemData = { ...currentData, mediaOnlyDisplay: 'showAll' };
        delete next.imageFrameSize;
        return next;
      }
      if (Number.isFinite(currentData.widthGU) && currentData.widthGU !== 34) {
        return { ...currentData, widthGU: 34, width: 338 };
      }
      return currentData;
    });
  };

  const renderTitle = (className: string, style?: CSSProperties) => {
    if (editingField === 'title' && canEdit) {
      return <ItemTitleEditor
        value={typeof item.data.title === 'string' ? item.data.title : ''}
        defaultTitle=""
        ariaLabel="Link title"
        maxLength={500}
        multiline
        shiftEnterInsertsNewline
        preserveOnRenameBlur
        className={className}
        style={{ ...style, background: 'transparent', outline: 'none' }}
        onCommit={commitTitleEdit}
        onFinish={finishTitleEdit}
      />;
    }
    return null;
  };
  function getTitleBottom() {
    return showCaption
      ? layout.titleBottom + (isColumnCard && interfaceSize === 'large' ? 1 : 0)
      : (isColumnCard ? layout.columnNoCaptionBottom : layout.noCaptionBottom);
  }

  const titleBottom = getTitleBottom();
  const displayUrl = safeUrl.replace(/\/$/, '');
  const handleOpenLink = (event: ReactMouseEvent) => {
    event.stopPropagation();
    if (ctx.presentationFocusEnabled && ctx.onFocusPresentationItem) {
      event.preventDefault();
      ctx.onFocusPresentationItem(item, ctx.columnId || ctx.presentationContainerId || null, event);
    }
  };

  const handleTitlePointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    const edit = canEditAtPointer && isSelected && !hasClickModifier(event);
    trackPress(event.nativeEvent, event.currentTarget, edit ? 'edit' : 'open');
    if (edit || hasClickModifier(event) || event.button === 1) event.stopPropagation();
  };

  const handleTitleLinkClick = (event: ReactMouseEvent) => {
    if (event.defaultPrevented) return;
    if (hasClickModifier(event)) {
      event.stopPropagation();
      return;
    }
    const intent = event.detail === 0 ? (isSelected && canEditAtPointer ? 'edit' : 'open') : consumePress(event);
    if (!intent || ctx.isBeingDragged) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (intent === 'edit') {
      event.preventDefault();
      event.stopPropagation();
      if (canEditAtPointer && isSelected) beginTitleEdit();
      return;
    }
    handleOpenLink(event);
  };

  const handleMediaReset = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const live = latestRef.current;
    if (!live?.canEdit || live.itemId !== item.id || live.scopeKey !== scopeKey) return;
    const gridSize = 10 * interfaceScale;
    live.ctx.updateItemData?.(item.id, (currentData: ItemData) => {
      if (currentData.mediaType !== 'RICH' || !isValidLinkMedia(currentData.media)
          || currentData.url !== item.data.url
          || currentData.media.provider !== item.data.media.provider
          || currentData.media.videoId !== item.data.media.videoId
          || currentData.media.hash !== item.data.media.hash) return currentData;
      const reset = getLinkMediaResetPatch(currentData.media);
      if (reset) return { ...currentData, ...reset };
      const widthGU = getLinkMediaToggledDefaultWidthGU(currentData.widthGU, currentData.media, gridSize);
      if (widthGU === null || !Number.isFinite(widthGU)) return currentData;
      return { ...currentData, widthGU, width: widthGU * 10 - 2 };
    });
  };

  function renderRichMediaLink() {
    const mediaWidthGU = linkWidthGU;
    const mediaOnly = shouldShowLinkMediaOnly(item.data, mediaWidthGU, Boolean(imageUrl));
    const videoTitleStyle = { padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' };
    const videoTitleNode = (item.data.title || editingField === 'title' && canEdit) && (editingField === 'title' && canEdit
      ? renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', videoTitleStyle)
      : <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block whitespace-pre-wrap break-words font-semibold underline underline-offset-2" style={videoTitleStyle} draggable={false} onPointerDown={handleTitlePointerDown} onClick={handleTitleLinkClick} onDoubleClick={event => event.stopPropagation()}><SearchHighlightText value={item.data.title} query={textSearchQuery} mode="phrase" /></a>);
    return <LinkVideoMedia
      key={`${scopeKey}:${item.id}:${item.data.url}:${item.data.media.provider}:${item.data.media.videoId}:${item.data.media.hash || ''}`}
      media={item.data.media}
      mediaOnly={mediaOnly}
      image={item.data.image}
      title={item.data.title}
      url={safeUrl}
      width={displayDimensions.width}
      isSelected={isSelected}
      isPreview={isPreview}
      isTrashPreview={ctx.isTrashPreview}
      onOpenLink={handleOpenLink}
      titleNode={videoTitleNode}
      showCaption={showCaption}
      renderCaption={renderCaption}
      onCaptionPointerDown={(event: ReactPointerEvent) => { if (canEdit && isSelected) event.stopPropagation(); }}
      onCaptionClick={handleCaptionClick}
      onCaptionDoubleClick={stopCaptionDoubleClick}
      canEdit={canEdit}
      isEditing={isEditing}
      onEditClick={() => { focusRequestedRef.current = true; setLocalIsEditing(true); }}
      isColumnCard={isColumnCard}
      onLinkStart={onLinkStart}
      item={item}
      onResizeStart={onResizeStart}
      onResizeReset={handleMediaReset}
      containerAttributes={linkContainerAttributes}
      headerStyle={{ padding: `${physicalCssPx(layout.header[0])}px ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}
      headerLinkStyle={{ color: 'var(--mila-c-500)', fontSize: 12, lineHeight: '12px' }}
      captionStyle={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}
      bottomSpacer={!isColumnCard && <div aria-hidden="true" style={{ height: physicalCssPx(2) }} />}
      colorBar={colorBar}
      labelChips={labelChips}
      itemReactionControl={itemReactionControl}
      attachedComments={<AttachedComments item={item} ctx={ctx} />}
      icon={<Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, color: 'var(--mila-c-500)' }} aria-hidden="true" />}
    />;
  }

  function shouldRenderRichMedia() {
    return !git && isRichLinkMediaVisible(item.data, Boolean(imageUrl));
  }

  if (shouldRenderRichMedia()) {
    return renderRichMediaLink();
  }

  const applyGitRefresh = (fresh: GitCardData) => {
    const live = latestRef.current;
    if (!mountedRef.current || !live?.canEdit || live.itemId !== item.id || live.scopeKey !== scopeKey) return;
    live.ctx.updateItemData?.(item.id, (currentData: ItemData) => {
      if (currentData.url !== item.data.url || !isValidGitCardData(currentData.git)
        || currentData.git.syncedAt !== git?.syncedAt) return currentData;
      return { ...currentData, title: fresh.title, description: fresh.description, git: fresh };
    });
  };

  function renderPreviewControls(showUrlEdit = true) {
    return (
      <>
        {!isColumnCard && <div aria-hidden="true" style={{ height: physicalCssPx(2) }} />}
        {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
        {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
        {showUrlEdit && canEdit && isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-ui-xs text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); focusRequestedRef.current = true; setLocalIsEditing(true); }}>Edit</button>}
      </>
    );
  }

  function renderTextLink() {
    if (!item.data.url) {
      return (
        <div {...linkContainerAttributes} className={`relative flex flex-col gap-0${urlCardFrameClass}`} style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
          {colorBar}
          <div className="mila-link-entry-row min-h-0">
          <Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
          <span className="mila-link-entry-value truncate" style={{ color: 'var(--mila-card-placeholder)' }}>{isEmptyColumnLink ? urlPlaceholder : 'Enter a link URL'}</span>
          </div>
          {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
          {labelChips}
          {itemReactionControl}
          <AttachedComments item={item} ctx={ctx} />
        </div>
      );
    }

    const hasGitResourceDetails = Boolean(git && git.kind !== 'repository');
    const captionDuplicatesGitBody = hasGitResourceDetails && Boolean(git?.description)
      && getLinkCaptionText(item.data).trim() === git?.description.trim();
    const showCardCaption = showCaption && !captionDuplicatesGitBody;

    function renderTextLinkHeader() {
      return (
        <div className="flex items-center gap-2" style={{ padding: `${physicalCssPx(isColumnCard && interfaceSize === 'large' ? 26 : layout.header[0])}px ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}>
          <div className="flex min-w-0 flex-1 items-center">
            {showFavicon && !git
              ? <img src={iconUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, flexShrink: 0, objectFit: 'contain' }} onError={() => setFailedIconUrl(iconUrl)} />
              : <LinkIcon size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, color: 'var(--mila-c-500)' }} aria-hidden="true" />}
            <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate" style={{ color: 'var(--mila-c-500)', fontSize: 12, lineHeight: '12px' }} onClick={handleOpenLink}>
              {git ? (git.kind === 'repository' ? `GitHub · ${git.owner}` : `${git.owner}/${git.repo}${git.number ? ` #${git.number}` : ''}`) : displayUrl}
            </a>
          </div>
          {hasGitResourceDetails && git?.state && <GitStateBadge state={git.state} />}
          {canEdit && isSelected && <div className="relative h-4 w-5 shrink-0">
            <button type="button" aria-label="Edit URL" title="Edit URL"
              className="absolute inset-x-0 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-[var(--mila-ctx-text)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 hover:bg-[var(--mila-ctx-hover)]"
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                focusRequestedRef.current = true;
                setLocalIsEditing(true);
              }}>
              <Pencil size={ICON_SIZE.sm} aria-hidden="true" />
            </button>
          </div>}
        </div>
      );
    }

    function renderTextLinkTitle() {
      if (!item.data.title && !git?.title && !(editingField === 'title' && canEdit)) return null;
      const style = {
        padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`,
        color: hasGitResourceDetails ? 'var(--mila-heading)' : 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px'
      };
      if (editingField === 'title' && canEdit) return renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', style);
      return <div className="whitespace-pre-wrap break-words font-semibold" style={style}>
        <a href={safeUrl || undefined} target="_blank" rel="noopener noreferrer nofollow" draggable={false}
          className={`${git ? 'no-underline hover:underline' : 'underline'} underline-offset-2`}
          onPointerDown={handleTitlePointerDown} onClick={handleTitleLinkClick} onDoubleClick={event => event.stopPropagation()}>
          <SearchHighlightText value={item.data.title ?? git?.title} query={textSearchQuery} mode="phrase" />
        </a>
      </div>;
    }

    return (
      <div {...linkContainerAttributes} className="relative group" style={{ width: displayDimensions.width, minHeight: dimensions.height, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        {renderTextLinkHeader()}
        {renderTextLinkTitle()}
        {showCardCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(git ? 0 : layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
        {git && <div style={{ padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}>
          <GitCardPreview key={item.data.url} git={git} url={item.data.url} onRefresh={canEdit ? applyGitRefresh : undefined} />
        </div>}
        {labelChips}
        {itemReactionControl}
        {renderPreviewControls(false)}
        <AttachedComments item={item} ctx={ctx} />
        {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => onResizeStart(event, item)} />}
      </div>
    );
  }

  if (!hasPreviewMedia) {
    return renderTextLink();
  }

  function renderImageLinkDetails() {
    return (
      !imageMediaOnly && <>
        <div className="link-video-header" style={{ padding: `${physicalCssPx(layout.header[0])}px ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}>
          {showFavicon
            ? <img src={iconUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, flexShrink: 0, objectFit: 'contain' }} onError={() => setFailedIconUrl(iconUrl)} />
            : <Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, color: 'var(--mila-c-500)' }} aria-hidden="true" />}
          <a className="min-w-0 truncate" href={safeUrl || undefined} target="_blank" rel="noreferrer" aria-label="Open link" onClick={handleOpenLink} style={{ color: 'var(--mila-c-500)', fontSize: 12, lineHeight: '12px' }}>{displayUrl}</a>
        </div>
        {(item.data.title || editingField === 'title' && canEdit) && (editingField === 'title' && canEdit
          ? renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', { padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' })
          : <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block whitespace-pre-wrap break-words font-semibold underline underline-offset-2" style={{ padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' }} draggable={false} onPointerDown={handleTitlePointerDown} onClick={handleTitleLinkClick} onDoubleClick={event => event.stopPropagation()}><SearchHighlightText value={item.data.title} query={textSearchQuery} mode="phrase" /></a>)}
        {showCaption && <div className="link-video-caption-region" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick}>
          <div className="link-caption-region" style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>
        </div>}
      </>
    );
  }

  function renderImageLink() {
    return (
      <div {...linkContainerAttributes} className="link-image-card relative group" style={{ width: displayDimensions.width, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block" onClick={handleOpenLink}>
          <div className="link-image-frame relative w-full overflow-hidden bg-white" style={{ height: imageFrameHeight === null ? 0 : imageFrameHeight / interfaceScale }}>
            <img key={imageUrl} src={imageUrl} alt="" loading={imageSize ? 'lazy' : 'eager'} decoding="async" referrerPolicy="no-referrer"
              className="absolute inset-0 block h-full w-full object-cover"
              style={{ visibility: imageFrameHeight === null ? 'hidden' : 'visible' }}
              onLoad={handleImageLoad}
              onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
          </div>
        </a>
        {renderImageLinkDetails()}
        {labelChips}
        {itemReactionControl}
        {renderPreviewControls()}
        {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={handleImageResizeStart} onDoubleClick={handleImageFrameReset} />}
        <AttachedComments item={item} ctx={ctx} />
      </div>
    );
  }

  return renderImageLink();
};

// A new presentation key remounts the card.
export function LinkCardView({ item, ctx }: CardProps) {
  const presentationKey = ctx.itemPresentationKey || `${ctx.itemPresentationScope || ''}:${item.id}`;
  return <LinkPreview key={presentationKey} item={item} ctx={ctx} />;
}
