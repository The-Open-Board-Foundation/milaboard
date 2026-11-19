import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { getItemDisplayText } from '../../../shared/domain/itemText';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { BOARD_ITEM_TYPE_SET } from '../../../shared/domain/itemTypes';
import { collectFileAttachmentIds } from '../../../shared/domain/attachmentReferences';
import { MAX_FILE_CARD_TITLE_LENGTH } from '../../../shared/domain/itemValidation';
import BoardItem from '../../components/BoardItem';
import { api } from '../../lib/api';
import { useInterfaceScale } from '../../hooks/useInterfaceSize';
import { boardTrashItemPreviewPath } from '../../../shared/api/routes';
import { ICON_SIZE } from '../../lib/uiScale';

const EMPTY_ATTACHMENTS = Object.freeze({});
const EMPTY_COUNTS = Object.freeze({});
const EMPTY_ITEM_MAP = new Map<any, any>();
const MAX_ITEM_DIMENSION = 10_000;
const MAX_PREVIEW_HEIGHT = 260;
const NEAR_VIEWPORT_MARGIN = '240px 0px';

const getPreviewKey = (entry: any, scopeKey: any) => JSON.stringify([
  scopeKey,
  entry?.namespace,
  entry?.boardId,
  entry?.id
]);

// This copy only removes remote image references from the preview. It does not
// change the trash entry or any data sent to the restore operation.
const withoutExternalLinkImages = (item: any) => {
  if (!item || typeof item !== 'object') return item;
  if (item.type === 'link') {
    return { ...item, data: { ...(item.data || {}), image: '', icon: '' } };
  }
  if (item.type === 'column' && Array.isArray(item.data?.cards)) {
    return {
      ...item,
      data: {
        ...item.data,
        cards: item.data.cards.map((card: any) => withoutExternalLinkImages(card))
      }
    };
  }
  return item;
};

const getSummary = (entry: any) => {
  if (typeof entry?.summary === 'string' && entry.summary.trim()) return entry.summary.trim();
  const fallback = getItemDisplayText(entry?.item || {});
  return typeof fallback === 'string' && fallback.trim() ? fallback.trim() : 'Preview unavailable';
};

const hasTableCard = (item: any) => item?.type === 'table'
  || (item?.type === 'column' && Array.isArray(item.data?.cards) && item.data.cards.some(hasTableCard));

export default function TrashItemPreview({ entry, scopeKey, theme, tableLocale = 'en-US' }: any) {
  const viewportRef = useRef<any>(null);
  const contentRef = useRef<any>(null);
  const requestKeyRef = useRef('');
  const visibleKeyRef = useRef('');
  const [visibleKey, setVisibleKey] = useState('');
  const [previewState, setPreviewState] = useState({ key: '', item: null, attachments: EMPTY_ATTACHMENTS, failed: false });
  const [layoutState, setLayoutState] = useState({ key: '', width: 0, height: 0, itemWidth: 0, preserveTableSize: false });

  const requestKey = getPreviewKey(entry, scopeKey);
  const summary = getSummary(entry);
  const itemType = entry?.item?.type;
  const isShared = entry?.namespace === 'shared';
  const validOrigin = typeof entry?.boardId === 'string' && entry.boardId
    && (entry?.namespace === 'owner' || entry?.namespace === 'shared')
    && typeof entry?.id === 'string' && entry.id;
  const unsupportedType = !BOARD_ITEM_TYPE_SET.has(itemType) || itemType === 'arrow';
  const previewItem = previewState.key === requestKey ? previewState.item : null;
  const previewAttachments = previewState.key === requestKey ? previewState.attachments : EMPTY_ATTACHMENTS;
  const failed = previewState.key === requestKey && previewState.failed;
  const renderItem = useMemo(() => withoutExternalLinkImages(previewItem), [previewItem]);
  const dimensions = useMemo(() => renderItem ? getItemDimensions(renderItem) : null, [renderItem]);
  const unsupported = Boolean(renderItem) && (!itemType || renderItem.type !== itemType
    || !dimensions || !Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height)
    || dimensions.width <= 0 || dimensions.height <= 0
    || dimensions.width > MAX_ITEM_DIMENSION || dimensions.height > MAX_ITEM_DIMENSION);
  const interfaceScale = useInterfaceScale();

  useLayoutEffect(() => {
    requestKeyRef.current = requestKey;
  }, [requestKey]);

  useEffect(() => {
    const viewport: any = viewportRef.current;
    if (!viewport || !validOrigin || unsupportedType) return undefined;
    const root = viewport.closest('[role="tabpanel"]');
    if (typeof IntersectionObserver !== 'function') {
      const frame = requestAnimationFrame(() => {
        if (requestKeyRef.current !== requestKey) return;
        visibleKeyRef.current = requestKey;
        setVisibleKey(requestKey);
      });
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([record]) => {
      if (requestKeyRef.current !== requestKey) return;
      const next = Boolean(record?.isIntersecting);
      visibleKeyRef.current = next ? requestKey : '';
      setVisibleKey(next ? requestKey : '');
      if (!next) {
        setPreviewState(current => current.key === requestKey
          ? { key: requestKey, item: null, attachments: EMPTY_ATTACHMENTS, failed: false }
          : current);
      }
    }, { root, rootMargin: NEAR_VIEWPORT_MARGIN, threshold: 0 });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [requestKey, unsupportedType, validOrigin]);

  useEffect(() => {
    if (visibleKey !== requestKey || !validOrigin || !itemType || unsupportedType) return undefined;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted
      && requestKeyRef.current === requestKey
      && visibleKeyRef.current === requestKey;
    const path = boardTrashItemPreviewPath(isShared, entry.boardId, entry.id);
    api.get(path, { signal: controller.signal, cache: 'no-store' }).then(payload => {
      if (!isCurrent()) return;
      const item = payload?.item;
      if (payload?.boardId !== entry.boardId || payload?.namespace !== entry.namespace
          || !item || typeof item !== 'object' || item.type !== itemType || item.id !== entry.id) {
        setPreviewState({ key: requestKey, item: null, attachments: EMPTY_ATTACHMENTS, failed: true });
        return;
      }
      const allowedIds = collectFileAttachmentIds([item]);
      const attachments = Object.create(null);
      if (payload.attachments && typeof payload.attachments === 'object' && !Array.isArray(payload.attachments)) {
        for (const [id, value] of Object.entries<any>(payload.attachments)) {
          if (!allowedIds.has(id) || !value || typeof value !== 'object' || value.id !== id
              || typeof value.name !== 'string' || value.name.length > MAX_FILE_CARD_TITLE_LENGTH
              || !Number.isSafeInteger(value.size) || value.size < 0
              || typeof value.mimeType !== 'string' || value.mimeType.length > 127
              || (value.createdAt !== null && typeof value.createdAt !== 'string')) continue;
          attachments[id] = {
            id,
            name: value.name,
            size: value.size,
            mimeType: value.mimeType,
            createdAt: value.createdAt,
          };
        }
      }
      setPreviewState({ key: requestKey, item, attachments, failed: false });
    }).catch(cause => {
      if (!isCurrent() || controller.signal.aborted || cause?.name === 'AbortError') return;
      setPreviewState({ key: requestKey, item: null, attachments: EMPTY_ATTACHMENTS, failed: true });
    });
    return () => controller.abort();
  }, [isShared, entry?.boardId, entry?.id, entry?.namespace, itemType, requestKey, unsupportedType, validOrigin, visibleKey]);

  useLayoutEffect(() => {
    const viewport: any = viewportRef.current;
    if (!viewport) return undefined;
    const updateWidth = () => {
      const width = viewport.clientWidth;
      setLayoutState(current => current.key === requestKey && current.width === width
        ? current
        : { key: requestKey, width, height: current.key === requestKey ? current.height : 0,
          itemWidth: current.key === requestKey ? current.itemWidth : 0,
          preserveTableSize: current.key === requestKey ? current.preserveTableSize : false });
    };
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(viewport);
      return () => observer.disconnect();
    }
    const frame = requestAnimationFrame(updateWidth);
    window.addEventListener('resize', updateWidth);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', updateWidth);
    };
  }, [requestKey]);

  useLayoutEffect(() => {
    const content = contentRef.current?.querySelector('[data-trash-preview-item-id]');
    if (!content || !dimensions || unsupported) return undefined;
    const updateHeight = () => {
      const height = content.offsetHeight;
      if (!Number.isFinite(height) || height <= 0) return;
      const preserveTableSize = Boolean(renderItem && hasTableCard(renderItem));
      setLayoutState(current => current.key === requestKey && current.height === height && current.itemWidth === dimensions.width
        && current.preserveTableSize === preserveTableSize
        ? current
        : { key: requestKey, width: current.key === requestKey ? current.width : viewportRef.current?.clientWidth || 0,
          height, itemWidth: dimensions.width, preserveTableSize });
    };
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(content);
      return () => observer.disconnect();
    }
    const frame = requestAnimationFrame(updateHeight);
    return () => cancelAnimationFrame(frame);
  }, [dimensions, previewItem, renderItem, requestKey, unsupported]);

  const baseWidth = dimensions?.width || (layoutState.key === requestKey ? layoutState.itemWidth : 0) || 1;
  const naturalHeight = layoutState.key === requestKey && layoutState.height > 0
    ? layoutState.height
    : dimensions?.height || 72;
  const availableWidth = layoutState.key === requestKey && layoutState.width > 0
    ? layoutState.width
    : baseWidth;
  const scale = Math.min(1, availableWidth / (baseWidth * interfaceScale));
  const preserveTableSize = renderItem
    ? hasTableCard(renderItem)
    : entry?.item?.type === 'table' || layoutState.key === requestKey && layoutState.preserveTableSize;
  const previewScale = preserveTableSize ? 1 : scale;
  const displayScale = previewScale * interfaceScale;
  const shownHeight = Math.min(MAX_PREVIEW_HEIGHT, naturalHeight * displayScale);
  const horizontalClipped = preserveTableSize && baseWidth * displayScale > availableWidth;
  const clipped = horizontalClipped || naturalHeight * displayScale > MAX_PREVIEW_HEIGHT;
  const showPreview = visibleKey === requestKey && Boolean(previewItem) && !unsupported && !failed;
  const keepHeight = layoutState.key === requestKey && layoutState.height > 0
    ? Math.min(MAX_PREVIEW_HEIGHT, layoutState.height * displayScale)
    : 64;

  return (
    <div
      ref={viewportRef}
      className="relative min-w-0 w-full overflow-hidden rounded-md"
      style={{ minHeight: showPreview ? shownHeight : keepHeight, backgroundColor: 'var(--mila-surface)' }}
      role="img"
      aria-label={`${summary} preview`}
    >
      {unsupportedType || failed || unsupported ? (
        <div className="flex min-h-16 items-center px-3 py-2 text-sm" style={{ color: 'var(--mila-card-text)' }}>{summary}</div>
      ) : showPreview ? (
        <div className="relative w-full overflow-hidden" style={{ height: shownHeight }}>
          <div
            ref={contentRef}
            aria-hidden="true"
            className="mila-world-content absolute left-0 top-0 origin-top-left"
            style={{ width: baseWidth, minHeight: naturalHeight, transform: `scale(${displayScale})` }}
          >
            <BoardItem
              item={{ ...renderItem, x: 0, y: 0 }}
              itemPresentationScope={`trash-preview:${scopeKey}:${entry.id}`}
              tableLocale={tableLocale}
              theme={theme}
              isPreview
              isTrashPreview
              previewAvailableWidth={availableWidth}
              readOnly
              isSelected={false}
              isEditing={false}
              isDropTarget={false}
              isBeingDragged={false}
              isOverValidDropTarget={false}
              isDrawingActive={false}
              nestedSelection={null}
              drawingMode={null}
              childCount={null}
              childCounts={EMPTY_COUNTS}
              boardRef={viewportRef}
              transform={{ x: 0, y: 0, scale: 1 }}
              getItemDimensions={getItemDimensions}
              itemById={EMPTY_ITEM_MAP}
              attachments={previewAttachments}
              attachmentBasePath=""
              setNestedSelection={() => {}}
              setEditingItem={() => {}}
              setDrawingMode={() => {}}
              updateItemData={() => {}}
              openBoard={() => {}}
            />
          </div>
          {clipped && <span className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-center text-ui-2xs text-white">
            {horizontalClipped ? 'Table content clipped to preview width' : 'Preview shortened'}
          </span>}
        </div>
      ) : visibleKey === requestKey ? (
        <div className="flex min-h-16 items-center justify-center gap-2 px-3 py-2 text-xs" style={{ color: 'var(--mila-text-secondary)' }} role="status">
          <LoaderCircle size={ICON_SIZE.sm} className="animate-spin" aria-hidden="true" />Loading preview…
        </div>
      ) : (
        <div aria-hidden="true" style={{ height: keepHeight }} />
      )}
    </div>
  );
}
