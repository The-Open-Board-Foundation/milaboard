import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Captions, Image, Link2, Music, Pencil, Video } from 'lucide-react';

import { getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry';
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
import OwnerPreviewItemReactionControl from '../../features/public-sharing/OwnerPreviewItemReactionControl';
import SearchHighlightText from '../../features/search/SearchHighlightText';
import './linkTool.css';

import { BoardTool } from '../BoardTool';
import { LinkButton, ResizeGrabber } from '../shared';
import { linkPreviewPath } from '../../../shared/api/routes';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { isCopyableLinkAddress } from '../../lib/linkAddress';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardMenuDefinition, CardSidebarDefinition } from '../cardConfiguration';

export const linkToolbar = { type: 'link', label: 'Link', icon: Link2, draggable: true, editOnCreate: true } as const;
export const linkMenu: CardMenuDefinition = { copyLinkAddress: true };
export const audioToolbar = { type: 'audio', label: 'Audio', icon: Music, iconClass: 'text-white', tileClass: 'bg-tool-green', available: true, draggable: true } as const;
export const videoToolbar = { type: 'video', label: 'Video', icon: Video, iconClass: 'text-white', tileClass: 'bg-tool-sky', available: true, draggable: true } as const;
export const linkSidebar: CardSidebarDefinition = {
  selected: slots => <>{slots.color}{slots.shared}</>,
  editing: slots => <>{slots.color}{slots.shared}{slots.formatting}</>
};

export function LinkSidebarControls({ disabled, hasPreview, previewActive, onPreview, hasDisplayInfo, mediaOnlyPreferred, onDisplayInfo, hasRename, onRename, hasCaption, captionVisible, onCaption }: any) {
  return <>
    {hasPreview && <SidebarActionControl label="Preview" Icon={Image} active={previewActive} disabled={disabled} onToggle={onPreview} />}
    {hasDisplayInfo && <SidebarActionControl label="Link info" Icon={Link2} active={!mediaOnlyPreferred} disabled={disabled} onToggle={onDisplayInfo} />}
    {hasRename && <SidebarActionControl label="Rename" Icon={Pencil} disabled={disabled} onToggle={onRename} dataLinkRename />}
    {hasCaption && <SidebarActionControl label="Caption" Icon={Captions} active={captionVisible} disabled={disabled} onToggle={onCaption} />}
  </>;
}

export function LinkAddressContextMenuRow({ item, onCopy, withDivider = true }: any) {
  if (item?.type !== 'link' || !isCopyableLinkAddress(item.data?.url)
      || typeof globalThis.navigator?.clipboard?.writeText !== 'function') return null;
  return <>
    {withDivider && <ContextMenuDivider margin={4} />}
    <ContextMenuRow onClick={() => onCopy?.(item)}>Copy Link Address</ContextMenuRow>
  </>;
}

const NoteRichEditor = lazy(() => import('../../features/notes/NoteRichEditor'));
const EMPTY_CAPTION = { type: 'doc', content: [{ type: 'paragraph' }] };
const sameCaptionContent = (left: any, right: any): any => {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameCaptionContent(value, right[index]));
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every(key => Object.hasOwn(right, key) && sameCaptionContent(left[key], right[key]));
};

const LinkPreview = ({ item, ctx }: any) => {
  const { isSelected, onResizeStart, onLinkStart, isColumnCard, readOnly, isPreview } = ctx;
  const linkCaptionEdit = useLinkCaptionEdit();
  const { searchContext } = useLinkLabelContext();
  const canEdit = !readOnly && !isPreview;
  const textSearchQuery = !isPreview && !ctx.isTrashPreview && !searchContext?.labelId
    && typeof searchContext?.query === 'string' && searchContext.query.trim()
    ? searchContext.query
    : null;
  const isAudio = item.data.linkType === 'audio';
  const isVideo = item.data.linkType === 'video';
  const isMediaLink = isAudio || isVideo;
  const mediaLinkPrompt = isVideo ? 'Paste a link from YouTube or Vimeo' : 'Paste a link from Spotify or Soundcloud';
  const LinkTypeIcon = isAudio ? Music : isVideo ? Video : Link2;
  const accentColor = getItemAccentColor(item.data.color);
  const colorBar = accentColor ? <div aria-hidden="true" className="link-color-bar" style={{ backgroundColor: accentColor }} /> : null;
  const interfaceScale = Number.isFinite(ctx.interfaceScale) && ctx.interfaceScale > 0 ? ctx.interfaceScale : 1;
  const interfaceSize = interfaceScale <= 0.84 ? 'small' : interfaceScale >= 0.96 ? 'large' : 'medium';
  const layout = {
    small: { header: [20, 18, 9], iconHeight: 13, titleBottom: 10, noCaptionBottom: 20, columnNoCaptionBottom: 22, caption: [2, 18, 16] },
    medium: { header: [22, 21, 11], iconHeight: 14, titleBottom: 11, noCaptionBottom: 23, columnNoCaptionBottom: 25, caption: [3, 21, 18] },
    large: { header: [25, 24, 12], iconHeight: 16, titleBottom: 12, noCaptionBottom: 25, columnNoCaptionBottom: 26, caption: [3, 24, 20] }
  }[interfaceSize];
  const physicalCssPx = (value: any) => value / interfaceScale;
  const editorBottomPadding = isColumnCard ? 0 : physicalCssPx(2);
  const dimensions = getItemDimensions(item, 120, interfaceScale);
  const displayDimensions = Number.isFinite(ctx.availableWidth) && ctx.availableWidth > 0
    ? { ...dimensions, width: Math.min(dimensions.width, ctx.availableWidth) }
    : dimensions;
  const linkWidthGU = Number.isFinite(ctx.parentWidthGU)
    ? ctx.parentWidthGU
    : (displayDimensions.width * interfaceScale + 2) / (10 * interfaceScale);
  const [editingTarget, setEditingTarget] = useState<any>(null);
  const [storedDraft, setStoredDraft] = useState<any>(null);
  const scopeKey = ctx.itemPresentationKey || `${ctx.itemPresentationScope || ''}:${item.id}`;
  const requestKey = JSON.stringify([scopeKey, item.id]);
  const draftMatchesItem = storedDraft?.itemId === item.id && storedDraft.scopeKey === scopeKey;
  const urlDraft = draftMatchesItem ? storedDraft.value : item.data.url || '';
  const localIsEditing = editingTarget?.itemId === item.id && editingTarget.scopeKey === scopeKey;
  const [editingField, setEditingField] = useState<any>(null);
  const [editingCaptionSessionId, setEditingCaptionSessionId] = useState<any>(null);
  const titleBaselineRef = useRef<any>(null);
  const captionSaveRef = useRef<any>(null);
  const captionSessionIdRef = useRef(0);
  const isEditing = localIsEditing || (ctx.isEditing && canEdit && !editingField);
  const [loadingRequestKey, setLoadingRequestKey] = useState('');
  const isLoading = loadingRequestKey === requestKey;
  const [errorState, setErrorState] = useState<any>(null);
  const error = errorState?.itemId === item.id && errorState.scopeKey === scopeKey ? errorState.message : '';
  const inputRef = useRef<any>(null);
  const linkContainerRef = useRef<any>(null);
  const focusRequestedRef = useRef(false);
  const keyboardInputRef = useRef(null);
  const keyboardInputSessionRef = useRef(0);
  const keyboardInputSequenceRef = useRef(0);
  const [keyboardInput, setKeyboardInput] = useState(null);
  const [naturalImageSize, setNaturalImageSize] = useState<any>(null);
  const [isResizingImage, setIsResizingImage] = useState(false);
  const requestRef = useRef<any>(null);
  const latestRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const canEditRef = useRef(canEdit);
  useLayoutEffect(() => {
    canEditRef.current = canEdit;
    latestRef.current = { item, ctx, itemId: item.id, scopeKey, canEdit, isSelected };
    const activeRequest: any = requestRef.current;
    if (activeRequest && (activeRequest.itemId !== item.id || activeRequest.scopeKey !== scopeKey || !canEdit)) {
      activeRequest.controller.abort();
      requestRef.current = null;
      setLoadingRequestKey('');
    }
    const captionSession: any = captionSaveRef.current;
    const titleSession: any = titleBaselineRef.current;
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
    const onKeyDown = (event: any) => { if (event.key === 'Escape') finish(); };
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

  const setDraftValue = (value: any) => setStoredDraft({ itemId: item.id, scopeKey, value });
  const setError = (message: any) => setErrorState(message ? { itemId: item.id, scopeKey, message } : null);
  const setLocalIsEditing = useCallback((editing: any) => {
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
    const live: any = latestRef.current;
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

  const commitTitleEdit = (value: any) => {
    const baseline: any = titleBaselineRef.current;
    const live: any = latestRef.current;
    const nextTitle = String(value || '').trim().slice(0, 500);
    if (baseline && live?.canEdit && live.isSelected && live.itemId === baseline.itemId && live.scopeKey === baseline.scopeKey && nextTitle) {
      live.ctx.updateItemData?.(baseline.itemId, (currentData: any) => {
        const currentTitle = typeof currentData.title === 'string' ? currentData.title : '';
        if (currentTitle !== baseline.value && currentTitle !== nextTitle) return currentData;
        return currentTitle === nextTitle ? currentData : { ...currentData, title: nextTitle };
      });
    }
  };

  const finishTitleEdit = () => {
    titleBaselineRef.current = null;
    setEditingField((current: any) => current === 'title' ? null : current);
  };

  useLayoutEffect(() => {
    const getCurrentContext = linkCaptionEdit.getCurrentContext;
    const setTitleEditing = linkCaptionEdit.setTitleEditing;
    const current = getCurrentContext();
    setTitleEditing?.(current.scopeKey, current.selectionKey, scopeKey,
      canEdit && isSelected && editingField === 'title');
    return () => setTitleEditing?.(current.scopeKey, current.selectionKey, scopeKey, false);
  }, [canEdit, editingField, isSelected, linkCaptionEdit.getCurrentContext, linkCaptionEdit.setTitleEditing, scopeKey]);

  const beginCaptionEdit = useCallback(() => {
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
    setEditingCaptionSessionId(sessionId);
    setEditingField('caption');
    return true;
  }, [canEdit, finishEditing, isSelected, item.data, item.id, scopeKey]);

  const saveCaption = (nextCaption: any, _height: any, reason = 'document', expectedSessionId: any) => {
    if (reason === 'measure' || !mountedRef.current || !canEditRef.current || validateNoteContent(nextCaption)) return;
    const session: any = captionSaveRef.current;
    const live: any = latestRef.current;
    if (!session || session.sessionId !== expectedSessionId || !live?.canEdit || !live.isSelected
      || live.itemId !== session.itemId || live.scopeKey !== session.scopeKey) return;
    live.ctx.updateItemData?.(session.itemId, (currentData: any) => {
      const currentCaption = currentData.caption;
      if (!sameCaptionContent(currentCaption, session.baseline) && !sameCaptionContent(currentCaption, session.lastSaved)) return currentData;
      if (sameCaptionContent(currentCaption, nextCaption)) return currentData;
      session.lastSaved = nextCaption;
      return { ...currentData, caption: nextCaption };
    });
  };

  const finishCaptionEdit = useCallback((expectedSessionId: any) => {
    if (captionSaveRef.current?.sessionId !== expectedSessionId) return;
    captionSaveRef.current = null;
    keyboardInputRef.current = null;
    setKeyboardInput(null);
    setEditingCaptionSessionId(null);
    setEditingField((current: any) => current === 'caption' ? null : current);
  }, []);

  const consumeKeyboardInput = useCallback((sessionId: any, sequence: any) => {
    const current: any = keyboardInputRef.current;
    if (!current || current.sessionId !== sessionId) return;
    const chunks = current.chunks.filter((chunk: any) => chunk.sequence > sequence);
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
  const showCaption = item.data.showCaption === true
    || (item.data.showCaption !== false && Boolean(getLinkCaptionText(item.data)));
  const renderCaption = () => {
    if (!showCaption) return null;
    const content = captionContent || EMPTY_CAPTION;
    if (editingField === 'caption' && canEdit) {
      const captionSessionId = editingCaptionSessionId;
      const onCaptionChange = (value: any, height: any, reason: any) => saveCaption(value, height, reason, captionSessionId);
      return <Suspense fallback={<NoteContentView data={{ content }} searchQuery={textSearchQuery} />}>
        <NoteRichEditor
          key={`${item.id}:link-caption:${captionSessionId}`}
          itemPresentationKey={scopeKey}
          content={content}
          searchQuery={textSearchQuery}
          searchMode="word"
          placeholder="Add a description"
          editable
          emptyBackspaceBehavior="native-caption"
          initialInput={keyboardInput}
          onInitialInputConsumed={consumeKeyboardInput}
          onEmptyBackspace={() => {
            const session: any = captionSaveRef.current;
            const live: any = latestRef.current;
            if (!editingCaptionSessionId || session?.sessionId !== editingCaptionSessionId
              || !canEditRef.current || !live?.canEdit || !live.isSelected
              || live.itemId !== session.itemId || live.scopeKey !== session.scopeKey) return;
            live.ctx.updateItemData?.(session.itemId, (currentData: any) => {
              if (!sameCaptionContent(currentData.caption, session.baseline) && !sameCaptionContent(currentData.caption, session.lastSaved)) return currentData;
              session.lastSaved = EMPTY_CAPTION;
              return { ...currentData, caption: EMPTY_CAPTION, showCaption: false };
            });
            finishCaptionEdit(session.sessionId);
          }}
          onChange={onCaptionChange}
          onFinish={() => finishCaptionEdit(captionSessionId)}
        />
      </Suspense>;
    }
    return <NoteContentView data={{ content }} searchQuery={textSearchQuery} />;
  };

  const handleCaptionClick = (event: any) => {
    if (!canEdit || !isSelected || editingField === 'caption') return;
    event.preventDefault();
    event.stopPropagation();
    beginCaptionEdit();
  };

  const stopCaptionDoubleClick = (event: any) => {
    event.stopPropagation();
  };

  const handleLinkContainerKeyDown = (event: any) => {
    if (event.target !== event.currentTarget || event.isComposing || event.keyCode === 229) return;
    const live: any = latestRef.current;
    const currentPending: any = keyboardInputRef.current;
    const hasPendingInput = currentPending?.itemId === item.id && currentPending.scopeKey === scopeKey;
    if (!live?.canEdit || !live.isSelected || !item.data.url || (editingField && !hasPendingInput)
      || ((localIsEditing || ctx.isEditing) && !hasPendingInput)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const isPendingBackspace = hasPendingInput && event.key === 'Backspace';
    const isSingleCharacter = typeof event.key === 'string' && Array.from(event.key).length === 1;
    if (!isPendingBackspace && (!isSingleCharacter || (event.key === ' ' && !hasPendingInput))) return;

    if (item.data.showCaption !== true) {
      live.ctx.updateItemData?.(item.id, (currentData: any) => currentData.showCaption === true
        ? currentData
        : { ...currentData, showCaption: true });
    }

    const widthGU = Number.isFinite(ctx.parentWidthGU)
      ? ctx.parentWidthGU
      : Number.isFinite(item.data.widthGU)
        ? item.data.widthGU
        : (dimensions.width * interfaceScale + 2) / (10 * interfaceScale);
    if (widthGU < 12) return;

    event.preventDefault();
    event.stopPropagation();
    let pending: any = currentPending;
    if (!pending || pending.itemId !== item.id || pending.scopeKey !== scopeKey) {
      pending = {
        sessionId: ++keyboardInputSessionRef.current,
        itemId: item.id,
        scopeKey,
        chunks: []
      };
      keyboardInputSequenceRef.current = 0;
    }
    const chunk = isPendingBackspace
      ? { sequence: ++keyboardInputSequenceRef.current, backspace: true }
      : { sequence: ++keyboardInputSequenceRef.current, text: event.key };
    pending = { ...pending, chunks: [...pending.chunks, chunk] };
    keyboardInputRef.current = pending;
    setKeyboardInput(pending);
    if (editingField !== 'caption' && pending.chunks.length === 1) beginCaptionEdit();
  };

  const handleLinkContainerClick = (event: any) => {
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

  const savePreview = async () => {
    if (!canEditRef.current) return;
    titleBaselineRef.current = null;
    captionSaveRef.current = null;
    setEditingCaptionSessionId(null);
    setEditingField(null);
    const url = String(urlDraft || '').trim();
    if (!url) {
      finishEditing();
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

    const activeRequest: any = requestRef.current;
    if (activeRequest && activeRequest.url === parsed.href && activeRequest.itemId === item.id && activeRequest.scopeKey === scopeKey) {
      return activeRequest.promise;
    }

    activeRequest?.controller.abort();
    const request: any = {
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
        const live: any = latestRef.current;
        if (!mountedRef.current || requestRef.current !== request || request.controller.signal.aborted
          || !live?.canEdit || live.itemId !== request.itemId || live.scopeKey !== request.scopeKey
          || (live.item?.data?.url || '') !== request.savedUrlAtRequestStart) return;

        const metadata = normalizeLinkPreviewResult(result);
        live.ctx.updateItemData?.(request.itemId, (currentData: any) => {
          if ((currentData.url || '') !== request.savedUrlAtRequestStart) return currentData;
          return applyLinkPreviewMetadata(currentData, metadata);
        });
        setStoredDraft(null);
        setLocalIsEditing(false);
        live.ctx.setEditing?.(false);
      } catch (cause: any) {
        const live: any = latestRef.current;
        if (cause?.name === 'AbortError' || request.controller.signal.aborted || !mountedRef.current
          || requestRef.current !== request || !live?.canEdit || live.itemId !== request.itemId
          || live.scopeKey !== request.scopeKey) return;
        setError(cause?.message || 'Could not load the link preview. Check the address and try again.');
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
    if (ctx.isEditing || focusRequestedRef.current) {
      inputRef.current?.focus();
      focusRequestedRef.current = false;
    }
  }, [canEdit, ctx.isEditing, editingField, isEditing, localIsEditing]);

  const onUrlChange = (event: any) => {
    if (!canEditRef.current) return;
    setError('');
    requestRef.current?.controller.abort();
    requestRef.current = null;
    setLoadingRequestKey('');
    setDraftValue(event.target.value);
  };

  const onUrlBlur = () => {
    if (!urlDraft.trim()) {
      finishEditing();
      return;
    }
    void savePreview();
  };
  const labelChips = <LinkLabelChips item={item} searchEnabled={!isPreview && !ctx.isTrashPreview} />;
  const itemReactionScope = `${ctx.commentActions?.scopeToken || ''}:${scopeKey}:${ctx.columnId || ''}:${item.id}`;
  const itemReactionControl = ctx.ownerPreviewReaction
    ? <OwnerPreviewItemReactionControl key={`owner-preview:${itemReactionScope}`} item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} />
    : <ItemReactionControl key={itemReactionScope} itemId={item.id} containerId={ctx.columnId || null}
    reactions={item.data?.reactions} actorId={ctx.commentActions?.actorId}
    canReact={!readOnly && !isPreview && !ctx.isTrashPreview && ctx.commentActions?.canWriteItems === true}
    pending={ctx.commentActions?.hasPending === true}
    scopeKey={itemReactionScope}
    mode="inline" showAdd={false}
    onToggleReaction={(emoji: any) => ctx.commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />;

  if (canEdit && (isEditing || !item.data.url)) {
    return (
      <div {...linkContainerAttributes} className="relative flex flex-col gap-0" style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <div className="flex min-h-0 items-center gap-0" style={{ paddingLeft: 24 }}>
          <LinkTypeIcon size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} />
          <input
          ref={inputRef}
          type="url"
          autoComplete={isMediaLink ? 'off' : undefined}
          autoCorrect={isMediaLink ? 'off' : undefined}
          autoCapitalize={isMediaLink ? 'off' : undefined}
          value={urlDraft}
          placeholder={isMediaLink ? mediaLinkPrompt : 'Enter a link URL'}
          aria-label={isAudio ? 'Audio URL' : isVideo ? 'Video URL' : 'Link URL'}
          disabled={isLoading || (isMediaLink && !isEditing)}
          className="min-w-0 flex-1 bg-transparent outline-none select-text placeholder:text-[var(--mila-card-placeholder)]"
          style={{ padding: '24px 24px 24px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--mila-note-text)' }}
          onFocus={() => { if (canEditRef.current) setLocalIsEditing(true); }}
          onChange={onUrlChange}
          onBlur={onUrlBlur}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); void savePreview(); event.currentTarget.blur(); }
            if (event.key === 'Escape' && canEditRef.current) {
              event.preventDefault();
              void savePreview();
              event.currentTarget.blur();
            }
            if (isMediaLink && !urlDraft && ['Backspace', 'Delete'].includes(event.key) && canEditRef.current) {
              event.preventDefault();
              event.stopPropagation();
              ctx.onDelete?.();
            }
          }}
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

  if (isMediaLink && !item.data.url) {
    return (
      <div {...linkContainerAttributes} className="relative flex flex-col gap-0" style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <div className="flex min-h-0 items-center gap-0" style={{ paddingLeft: 24 }}>
        <LinkTypeIcon size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate" style={{ padding: '24px 24px 24px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--mila-card-placeholder)' }}>{mediaLinkPrompt}</span>
        </div>
        {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
        {labelChips}
        {itemReactionControl}
        <AttachedComments item={item} ctx={ctx} />
      </div>
    );
  }

  const parsedItemUrl = (() => {
    try {
      const candidate = new URL(item.data.url);
      return ['http:', 'https:'].includes(candidate.protocol) ? candidate : null;
    } catch {
      return null;
    }
  })();
  const safeUrl = parsedItemUrl?.href || '';
  const safeAssetUrl = (value: any) => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const candidate = new URL(String(value || ''), window.location.origin);
      return ['http:', 'https:'].includes(candidate.protocol) ? candidate.href : '';
    } catch {
      return '';
    }
  };
  const imageUrl = safeAssetUrl(item.data.image);
  const iconUrl = safeAssetUrl(item.data.icon);
  const hasPreviewMedia = Boolean(imageUrl) && item.data.showMedia !== false;
  const imageMediaOnly = shouldShowLinkMediaOnly(item.data, linkWidthGU);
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

  const handleImageLoad = (event: any) => {
    const loadedSize = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
    if (!isValidLinkImageSize(loadedSize)) return;
    const live: any = latestRef.current;
    if (!mountedRef.current || live?.itemId !== item.id || live.scopeKey !== scopeKey
        || live.item?.data?.url !== item.data.url || safeAssetUrl(live.item?.data?.image) !== imageUrl) return;
    setNaturalImageSize({ itemId: item.id, scopeKey, savedUrl: item.data.url, imageUrl, size: loadedSize });
    if (!canEdit || !live.canEdit || isValidLinkImageSize(live.item?.data?.imageSize)) return;
    live.ctx.updateItemData?.(item.id, (currentData: any) => {
      if (currentData.url !== item.data.url || safeAssetUrl(currentData.image) !== imageUrl
          || isValidLinkImageSize(currentData.imageSize)) return currentData;
      return { ...currentData, imageSize: loadedSize };
    });
  };

  const handleImageResizeStart = (event: any) => {
    setIsResizingImage(true);
    onResizeStart?.(event, item);
  };

  const handleImageFrameReset = (event: any) => {
    event.preventDefault();
    event.stopPropagation();
    const live: any = latestRef.current;
    if (!live?.canEdit || live.itemId !== item.id || live.scopeKey !== scopeKey) return;
    live.ctx.updateItemData?.(item.id, (currentData: any) => {
      if (currentData.url !== item.data.url || currentData.image !== item.data.image
          || currentData.mediaType === 'RICH'
          || (currentData.mediaType !== undefined && currentData.mediaType !== 'IMAGE')
          || currentData.imageSize?.width !== item.data.imageSize?.width
          || currentData.imageSize?.height !== item.data.imageSize?.height) return currentData;
      if (isValidLinkImageSize(currentData.imageFrameSize)) {
        const next = { ...currentData, mediaOnlyDisplay: 'showAll' };
        delete next.imageFrameSize;
        return next;
      }
      if (Number.isFinite(currentData.widthGU) && currentData.widthGU !== 34) {
        return { ...currentData, widthGU: 34, width: 338 };
      }
      return currentData;
    });
  };

  const renderTitle = (className: any, style: any) => {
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
  const titleBottom = showCaption
    ? layout.titleBottom + (isColumnCard && interfaceSize === 'large' ? 1 : 0)
    : (isColumnCard ? layout.columnNoCaptionBottom : layout.noCaptionBottom);
  const displayUrl = safeUrl.replace(/\/$/, '');
  const handleOpenLink = (event: any) => {
    event.stopPropagation();
    if (ctx.presentationFocusEnabled && ctx.onFocusPresentationItem) {
      event.preventDefault();
      ctx.onFocusPresentationItem(item, ctx.columnId || ctx.presentationContainerId || null, event);
    }
  };

  if (isRichLinkMediaVisible(item.data, Boolean(imageUrl))) {
    const mediaWidthGU = linkWidthGU;
    const mediaOnly = shouldShowLinkMediaOnly(item.data, mediaWidthGU, Boolean(imageUrl));
    const handleMediaReset = (event: any) => {
      event.preventDefault();
      event.stopPropagation();
      const live: any = latestRef.current;
      if (!live?.canEdit || live.itemId !== item.id || live.scopeKey !== scopeKey) return;
      const gridSize = 10 * interfaceScale;
      live.ctx.updateItemData?.(item.id, (currentData: any) => {
        if (currentData.mediaType !== 'RICH' || !isValidLinkMedia(currentData.media)
            || currentData.url !== item.data.url
            || currentData.media.provider !== item.data.media.provider
            || currentData.media.videoId !== item.data.media.videoId
            || currentData.media.hash !== item.data.media.hash) return currentData;
        const reset = getLinkMediaResetPatch(currentData.media);
        if (reset) return { ...currentData, ...reset };
        const widthGU: any = getLinkMediaToggledDefaultWidthGU(currentData.widthGU, currentData.media, gridSize);
        if (!Number.isFinite(widthGU)) return currentData;
        return { ...currentData, widthGU, width: widthGU * 10 - 2 };
      });
    };
    const videoTitleStyle = { padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' };
    const videoTitleNode = (item.data.title || editingField === 'title' && canEdit) && (editingField === 'title' && canEdit
      ? renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', videoTitleStyle)
      : <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block whitespace-pre-wrap break-words font-semibold" style={videoTitleStyle} onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={event => {
        if (canEdit && isSelected) { event.preventDefault(); event.stopPropagation(); beginTitleEdit(); return; }
        handleOpenLink(event);
      }} onDoubleClick={event => event.stopPropagation()}><SearchHighlightText value={item.data.title} query={textSearchQuery} mode="phrase" /></a>);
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
      onCaptionPointerDown={(event: any) => { if (canEdit && isSelected) event.stopPropagation(); }}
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

  if (!hasPreviewMedia) {
    if (!item.data.url) {
      return (
        <div {...linkContainerAttributes} className="relative flex flex-col gap-0" style={{ width: displayDimensions.width, minHeight: dimensions.height + editorBottomPadding, paddingBottom: editorBottomPadding, backgroundColor: 'var(--mila-card-bg)' }}>
          {colorBar}
          <div className="flex min-h-0 items-center gap-0" style={{ paddingLeft: 24 }}>
          <Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: 16, color: 'var(--mila-card-placeholder)' }} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate" style={{ padding: '24px 24px 24px 12px', fontSize: 14, lineHeight: '20px', color: 'var(--mila-card-placeholder)' }}>Enter a link URL</span>
          </div>
          {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
          {labelChips}
          {itemReactionControl}
          <AttachedComments item={item} ctx={ctx} />
        </div>
      );
    }

    return (
      <div {...linkContainerAttributes} className="relative group" style={{ width: displayDimensions.width, minHeight: dimensions.height, backgroundColor: 'var(--mila-card-bg)' }}>
        {colorBar}
        <div className="flex items-center" style={{ padding: `${physicalCssPx(isColumnCard && interfaceSize === 'large' ? 26 : layout.header[0])}px ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}>
          {iconUrl
            ? <img src={iconUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, flexShrink: 0, objectFit: 'contain' }} />
            : <Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, color: 'var(--mila-c-500)' }} aria-hidden="true" />}
          <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="min-w-0 truncate" style={{ color: 'var(--mila-c-500)', fontSize: 12, lineHeight: '12px' }} onClick={handleOpenLink}>{displayUrl}</a>
        </div>
        {(item.data.title || editingField === 'title' && canEdit) && (editingField === 'title' && canEdit
          ? renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', { padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' })
          : <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block whitespace-pre-wrap break-words font-semibold" style={{ padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' }} onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={event => { if (canEdit && isSelected) { event.preventDefault(); event.stopPropagation(); beginTitleEdit(); return; } handleOpenLink(event); }} onDoubleClick={event => event.stopPropagation()}><SearchHighlightText value={item.data.title} query={textSearchQuery} mode="phrase" /></a>)}
        {showCaption && <div className="link-caption-region whitespace-pre-wrap break-words" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick} style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>}
        {labelChips}
        {itemReactionControl}
        {!isColumnCard && <div aria-hidden="true" style={{ height: physicalCssPx(2) }} />}
        {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
        {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
        {canEdit && isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-ui-xs text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); focusRequestedRef.current = true; setLocalIsEditing(true); }}>Edit</button>}
        <AttachedComments item={item} ctx={ctx} />
        {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event: any) => onResizeStart(event, item)} />}
      </div>
    );
  }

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
      {!imageMediaOnly && <>
        <div className="link-video-header" style={{ padding: `${physicalCssPx(layout.header[0])}px ${physicalCssPx(layout.header[1])}px ${physicalCssPx(layout.header[2])}px` }}>
          {iconUrl
            ? <img src={iconUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, flexShrink: 0, objectFit: 'contain' }} />
            : <Link2 size={ICON_SIZE.md} className="shrink-0" style={{ width: 16, height: physicalCssPx(layout.iconHeight), marginRight: 12, color: 'var(--mila-c-500)' }} aria-hidden="true" />}
          <a className="min-w-0 truncate" href={safeUrl || undefined} target="_blank" rel="noreferrer" aria-label="Open link" onClick={handleOpenLink} style={{ color: 'var(--mila-c-500)', fontSize: 12, lineHeight: '12px' }}>{displayUrl}</a>
        </div>
        {(item.data.title || editingField === 'title' && canEdit) && (editingField === 'title' && canEdit
          ? renderTitle('block w-full whitespace-pre-wrap break-words font-semibold', { padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' })
          : <a href={safeUrl || undefined} target="_blank" rel="noreferrer" className="block whitespace-pre-wrap break-words font-semibold" style={{ padding: `0 ${physicalCssPx(layout.header[1])}px ${physicalCssPx(titleBottom)}px`, color: 'var(--mila-link-title)', fontSize: 15, lineHeight: '20px' }} onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={event => { if (canEdit && isSelected) { event.preventDefault(); event.stopPropagation(); beginTitleEdit(); return; } handleOpenLink(event); }} onDoubleClick={event => event.stopPropagation()}><SearchHighlightText value={item.data.title} query={textSearchQuery} mode="phrase" /></a>)}
        {showCaption && <div className="link-video-caption-region" onPointerDown={event => { if (canEdit && isSelected) event.stopPropagation(); }} onClick={handleCaptionClick} onDoubleClick={stopCaptionDoubleClick}>
          <div className="link-caption-region" style={{ padding: `${physicalCssPx(layout.caption[0])}px ${physicalCssPx(layout.caption[1])}px ${physicalCssPx(layout.caption[2])}px`, color: 'var(--mila-note-text)', fontSize: 12, lineHeight: '20px' }}>{renderCaption()}</div>
        </div>}
      </>}
      {labelChips}
      {itemReactionControl}
      {!isColumnCard && <div aria-hidden="true" style={{ height: physicalCssPx(2) }} />}
      {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
      {isSelected && onLinkStart && canEdit && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {canEdit && isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-ui-xs text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); focusRequestedRef.current = true; setLocalIsEditing(true); }}>Edit</button>}
      {canEdit && !isEditing && !isColumnCard && onResizeStart && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={handleImageResizeStart} onDoubleClick={handleImageFrameReset} />}
      <AttachedComments item={item} ctx={ctx} />
    </div>
  );
};

export class LinkTool extends BoardTool {
  constructor() { super('link', 'Link', <Link2 size={ICON_SIZE.xl} />); }

  getInitialData() {
    return { url: '', title: '', description: '', image: '', icon: '', siteName: '', ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: any, ctx: any) { ctx.setEditing?.(true); }

  render(item: any, ctx: any) {
    const presentationKey = ctx.itemPresentationKey || `${ctx.itemPresentationScope || ''}:${item.id}`;
    return <LinkPreview key={presentationKey} item={item} ctx={ctx} />;
  }
}
