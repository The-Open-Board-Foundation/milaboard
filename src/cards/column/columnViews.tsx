import { getCardSurface } from '../../shared/cards';
import { getEmptyColumnSlotHeight } from '../../shared/domain/columnCardGeometry';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import { DEFAULT_COLUMN_TITLE, getColumnTitle } from '../../shared/domain/containerContent';
import { areItemColorsEqual, getColumnBackgroundColor, getItemAccentColor, getNoteForegroundColor, isLightItemForeground } from '../../shared/domain/itemColor';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type MouseEvent, type PointerEvent, type SyntheticEvent } from 'react';
import { Minus, Plus, TextCursorInput } from 'lucide-react';
import { COLUMN_CARD_GAP, COLUMN_CARD_INSET, getColumnCardContentWidth, getItemDimensions } from '../../shared/domain/itemGeometry';
import { EMPTY_CONTENT_COUNTS, formatContentCounts, getColumnContentCounts } from '../../shared/domain/contentCounts';
import { normalizeNoteData } from '../../shared/domain/noteContent';
import { createId } from '../../shared/id';
import { ContextMenuDivider, ContextMenuRow } from '../../frontend/components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, Kbd, LockActionRow, RenameActionRow } from '../../frontend/components/ContextMenuActionRows';
import { useOptionalItemPresentationActions } from '../../frontend/features/items/ItemPresentationActionsContext';
import type { DrawingMode, DrawPoint, DrawStroke, ToolContext, ToolItem, ItemMenuProps, ItemData, CardSidebarSlots } from '../../frontend/tools/cardConfiguration';
import { nestedItemPresentationKey } from '../../frontend/features/items/itemPresentationKeys';
import { usePresentationClick } from '../../frontend/features/presentation/usePresentationClick';
import { LinkButton, ResizeGrabber } from '../../frontend/tools/shared';
import ItemTitleEditor from '../../frontend/features/items/ItemTitleEditor';
import { createDrawingTargetSnapshot } from '../draw/drawingTargetSnapshot';
import { useLinkLabelContext } from '../../frontend/features/labels/LabelContext';
import { createColumnSearchMatcher } from '../../frontend/features/labels/labelSearch';
import AttachedComments from '../comment/AttachedComments';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { isBoardReferenceType } from '../../frontend/tools/cardCapabilities';
import { getSelectionTargets, makeNestedSelection, type SelectionTarget } from '../../frontend/features/boards/nestedSelection';
import { useCollapsedColumnSelection } from './useCollapsedColumnSelection';
import { deferCanvasTouchTap } from '../../frontend/features/canvas/canvasTouchGestures';
import { DEFAULT_COLUMN_WIDTH } from '../../frontend/features/canvas/interactions/columnResize';
import { getColumnListDropSlot, insertAtColumnDropSlot } from '../../frontend/features/canvas/interactions/geometry';
import { useSelectedNoteClick } from '../../frontend/features/notes/useSelectedNoteClick';
import { NoteToolbarPopupScope } from '../../frontend/features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';

const EMPTY_CARDS: ToolItem[] = [];

const isReferenceControlTarget = (target: EventTarget | null) => target instanceof Element
  && Boolean(target.closest('input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [data-note-toolbar], button'));

const getPositiveInterfaceScale = (value: number | undefined) => (value !== undefined && Number.isFinite(value) && value > 0 ? value : 1);

const getColumnCardBaseData = (type: string, tool: any, card: ToolItem) => {
  if (type === 'table') return card.data || {};
  if (type === 'note') return { ...tool.getInitialData(), ...normalizeNoteData(card.data || {}), widthGU: card.data?.widthGU, autoHeight: card.data?.autoHeight };
  return { ...tool.getInitialData(), ...card.data };
};

const getColumnCardRenderData = (type: string, data: ItemData, availableWidth: number, cardWidth: number) => {
  if (type === 'table' || type === 'color') return data;
  if (type === 'draw') {
    return {
      ...data, width: availableWidth, height: data.scaleStrokes === true
        ? getItemDimensions({ type: 'draw', data: { ...data, width: availableWidth } }).height
        : Math.max(1, Math.round((data.height || data.originalHeight || 100) * availableWidth / cardWidth))
    };
  }
  if (type === 'link') return { ...data, width: availableWidth, widthGU: undefined };
  return { ...data, width: availableWidth, ...(type === 'note' ? { widthGU: undefined } : {}) };
};

const keepColumnCardSize = (persistedData: ItemData, currentData: ItemData | undefined) => {
  if (currentData?.width == null) delete persistedData.width;
  else persistedData.width = currentData.width;
  if (currentData?.widthGU == null) delete persistedData.widthGU;
  else persistedData.widthGU = currentData.widthGU;
  return persistedData;
};

const getCardBoardOrigin = (cardRect: DOMRect, boardRect: DOMRect, transform: ToolContext['transform']) => {
  const scale = transform?.scale || 1;
  return {
    scale,
    x: (cardRect.left - boardRect.left - (transform?.x || 0)) / scale,
    y: (cardRect.top - boardRect.top - (transform?.y || 0)) / scale
  };
};

const READ_ONLY_INTERACTIVE_SELECTOR = 'button, input, textarea, select, a, [contenteditable="true"], [contenteditable="plaintext-only"], [role="button"], [role="link"], [data-note-toolbar]';

const focusBoardAfterReadOnlyClick = (event: MouseEvent, boardRef: ToolContext['boardRef']) => {
  const target = event.target instanceof Element ? event.target : null;
  const selection = document.getSelection?.();
  const isInteractiveTarget = target?.closest(READ_ONLY_INTERACTIVE_SELECTOR);
  if (!isInteractiveTarget && !(selection && !selection.isCollapsed && selection.toString())) {
    boardRef?.current?.focus({ preventScroll: true });
  }
};

const getColumnStyle = (width: number, backgroundColorValue: unknown) => {
  const backgroundColor = getColumnBackgroundColor(backgroundColorValue);
  const foregroundColor = getNoteForegroundColor(backgroundColor);
  const lightForeground = isLightItemForeground(foregroundColor);
  const columnStyle: CSSProperties & Record<string, string | number | undefined> = {
    width,
    backgroundColor: backgroundColor || 'var(--mila-column-bg)',
    ...(backgroundColor ? { '--mila-column-bg': backgroundColor } : {}),
    ...(foregroundColor ? {
      '--mila-column-title': foregroundColor,
      '--mila-column-subtitle': lightForeground
        ? 'color-mix(in srgb, var(--mila-white) 65%, transparent)'
        : 'color-mix(in srgb, var(--mila-black) 55%, transparent)',
      '--mila-column-inner-bg': lightForeground
        ? 'color-mix(in srgb, var(--mila-black) 16%, transparent)'
        : 'color-mix(in srgb, var(--mila-black) 6%, transparent)'
    } : {})
  };
  return columnStyle;
};

const getTableShellClass = (type: string, cardContext: { isUnsorted: boolean; isSelected: boolean; isEditing: boolean }) => (
  type === 'table'
    ? `table-viewport-shell overflow-x-auto ${cardContext.isUnsorted ? 'table-viewport-shell-unsorted' : ''} ${cardContext.isSelected || cardContext.isEditing ? 'table-viewport-shell-active' : ''}`
    : ''
);

const getColumnCardLayout = (cards: ToolItem[], drag: ToolContext['draggedColumnCard'], columnId: string, hideComments: unknown) => {
  const liveIds = drag?.columnId === columnId ? new Set(cards.map(card => card.id)) : null;
  const slots = liveIds && drag ? drag.slots.filter(slot => !liveIds.has(slot.card.id)) : [];
  const slotsById = new Map(slots.map(slot => [slot.card.id, slot]));
  const layoutCards = slots.length ? [] : cards;
  if (slots.length) {
    let start = 0;
    for (const [offset, slot] of slots.entries()) {
      const end = Math.max(start, slot.index - offset);
      layoutCards.push(...cards.slice(start, end), slot.card);
      start = end;
    }
    layoutCards.push(...cards.slice(start));
  }
  const visibleCards = hideComments ? layoutCards.filter(card => card.type !== 'comment') : layoutCards;
  const dropCardCount = slots.length ? visibleCards.filter(card => !slotsById.has(card.id)).length : visibleCards.length;
  return { slotsById, layoutCards, visibleCards, dropCardCount };
};

const getActiveEditingCardId = (isCollapsed: boolean, editingCardId: string | null | undefined, cards: ToolItem[]) => (
  !isCollapsed && editingCardId && cards.some((card: ToolItem) => card.id === editingCardId)
    ? editingCardId
    : null
);

const getCollapsedDisplayItem = (item: ToolItem, isCollapsed: boolean) => (
  isCollapsed === (item.data.collapsed === true)
    ? item
    : { ...item, data: { ...item.data, collapsed: isCollapsed } }
);

const resolveColumnCollapsed = (columnDisplay: ToolContext['columnDisplay'], item: ToolItem): boolean => (
  columnDisplay?.getCollapsed?.(item) ?? item.data.collapsed === true
);

const getColumnDropLines = (cardIndex: number, dropIndex: number | null | undefined, dropCardCount: number) => {
  return {
    lineAtTop: dropIndex === cardIndex,
    lineAtBottom: dropIndex != null && dropIndex >= dropCardCount && cardIndex === dropCardCount - 1
  };
};

const isUnsortedSearchMatch = (searchContext: ToolContext['searchContext'], containerId: string, cardId: string) => (
  searchContext?.section === 'unsorted'
    && searchContext.containerId === containerId
    && searchContext.itemId === cardId
);

export const ColumnCard = ({ item, ctx }: { item: ToolItem; ctx: ToolContext }) => {
  const { isSelected, isEditing, isDropTarget, onResizeStart, onLinkStart, onCardDragStart, onShowCardContextMenu, setNestedSelection, readOnly } = ctx;
  const setEditing = ctx.setEditing as (editing: boolean) => void;
  const updateItemData = ctx.updateItemData as NonNullable<ToolContext["updateItemData"]>;
  const { editingCardId, setEditingItem } = ctx;
  const { searchContext: providerSearchContext, labels: providerLabels, canvasSearchFormulaValues } = useLinkLabelContext();
  const itemActions = useOptionalItemPresentationActions();
  const callbacksRef = useRef<{ setBackground: (value: unknown) => void; setAccent: (value: unknown) => void } | null>(null);
  const columnRootRef = useRef<HTMLDivElement>(null);
  const cardListRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const canClickRename = Boolean(isSelected && !isEditing && !readOnly && !ctx.nestedSelection
    && !ctx.isPreview && !ctx.isTrashPreview && !ctx.presentationActive && !ctx.drawingMode && !ctx.isBeingDragged);
  const { onClick: onTitleClick } = useSelectedNoteClick(canClickRename, item.id, () => {
    if (!ctx.isSpacePressed?.()) setEditing(true);
  }, titleRef);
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
  const presentationEntry = useMemo(() => ({
    type: 'column',
    itemId: item.id,
    containerId: null,
    setBackground: (value: unknown) => callbacksRef.current?.setBackground?.(value),
    setAccent: (value: unknown) => callbacksRef.current?.setAccent?.(value)
  }), [item.id]);
  useLayoutEffect(() => {
    callbacksRef.current = { setBackground, setAccent };
  }, [setAccent, setBackground]);
  useLayoutEffect(() => {
    const key = ctx.itemPresentationKey;
    if (!itemActions || readOnly || !key) return undefined;
    itemActions.registerItemPresentation(key, presentationEntry);
    return () => itemActions.unregisterItemPresentation(key, presentationEntry);
  }, [ctx.itemPresentationKey, itemActions, presentationEntry, readOnly]);
  const cards = Array.isArray(item.data.cards) ? item.data.cards : EMPTY_CARDS;
  const getColumnSearchContext = () => ctx.isPreview || ctx.isTrashPreview ? null : providerSearchContext;
  const searchContext = getColumnSearchContext();
  const searchLabelId = searchContext?.labelId;
  const searchQuery = searchContext?.query;
  const matchesColumnSearch = useMemo(() => createColumnSearchMatcher({
    labelId: searchLabelId,
    query: searchQuery
  }, {
    attachments: ctx.attachments,
    labels: providerLabels,
    formulaValuesByTableId: canvasSearchFormulaValues,
    tableLocale: ctx.tableLocale
  }), [canvasSearchFormulaValues, ctx.attachments, ctx.tableLocale, providerLabels, searchLabelId, searchQuery]);
  const hasDirectSearchMatch = matchesColumnSearch(item);
  const isCollapsed = !hasDirectSearchMatch && resolveColumnCollapsed(ctx.columnDisplay, item);
  const { slotsById, layoutCards, visibleCards, dropCardCount } = getColumnCardLayout(cards, ctx.draggedColumnCard, item.id, ctx.presentationHideComments);
  const selection = ctx.nestedSelection?.columnId === item.id ? ctx.nestedSelection : null;
  const targets = getSelectionTargets(ctx.nestedSelection);
  const collapsedSelection = useCollapsedColumnSelection(cards, ctx.itemPresentationScope, isCollapsed, ctx.nestedSelection,
    ctx.columnDisplay?.selectedTopLevelIds,
    !isEditing && !editingCardId && !hasDirectSearchMatch && !ctx.presentationActive
      && !ctx.drawingMode && !ctx.isPreview && !ctx.isTrashPreview);
  const selectedIds = new Set(targets.filter(target => target.columnId === item.id).map(target => target.cardId));
  const isMultiSelection = targets.length > 1;
  const hasSelectedChildren = selectedIds.size > 0;
  const activeEditingCardId = isMultiSelection ? null : getActiveEditingCardId(isCollapsed, editingCardId, cards);
  const displayItem = getCollapsedDisplayItem(item, isCollapsed);
  const dimensions = ctx.getItemDimensions?.(displayItem) || getItemDimensions(displayItem);
  const interfaceScale = getPositiveInterfaceScale(ctx.interfaceScale);
  const attachments = useMemo(() => ctx.attachments instanceof Map ? Object.fromEntries(ctx.attachments) : ctx.attachments, [ctx.attachments]);
  const parentWidthGU = (dimensions.width * interfaceScale + 2) / (10 * interfaceScale);
  const beginPresentationClick = usePresentationClick({
    enabled: ctx.presentationActive && ctx.presentationFocusEnabled,
    containerId: item.id,
    onFocus: (cardId: string, containerId: string, event: SyntheticEvent) => {
      const currentCard = cards.find((card: ToolItem) => card.id === cardId);
      if (currentCard) ctx.onFocusPresentationItem?.(currentCard, containerId, event);
    }
  });
  useEffect(() => {
    if (!isCollapsed || !hasSelectedChildren) return;
    const remaining = getSelectionTargets(ctx.nestedSelection).filter(target => target.columnId !== item.id);
    if (ctx.columnDisplay?.setSelectionTargets) ctx.columnDisplay.setSelectionTargets(remaining);
    else setNestedSelection?.(null);
  }, [ctx.columnDisplay, ctx.nestedSelection, hasSelectedChildren, isCollapsed, item.id, setNestedSelection]);
  useEffect(() => {
    if (isCollapsed && editingCardId) setEditingItem?.(null);
  }, [editingCardId, isCollapsed, setEditingItem]);
  const updateCards = (transformCards: (cards: ToolItem[]) => ToolItem[]) => updateItemData(item.id, (prevData: ItemData) => {
    const previousCards = Array.isArray(prevData.cards) ? prevData.cards : EMPTY_CARDS;
    const nextCards = transformCards(previousCards);
    return nextCards === previousCards ? prevData : { ...prevData, cards: nextCards };
  });

  const handleColumnGapDoubleClick = (event: MouseEvent) => {
    // Keep the board-surface handler from creating a note behind this column,
    // even when this target is not eligible for nested-note creation.
    event.stopPropagation();
    const list = cardListRef.current;
    if (!list || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || readOnly || ctx.isPreview || ctx.isTrashPreview || ctx.isSpacePressed?.()
      || item.data?.locked === true || ctx.drawingMode || ctx.doubleClickNotes === false || isCollapsed) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[data-column-card-id]') || isReferenceControlTarget(target)) return;
    const isCountRow = event.currentTarget.classList.contains('mila-column-header-count');
    if (!isCountRow && target !== list && target !== columnRootRef.current && !target.closest('.EmptyListPlaceholder')) return;

    const noteTool = ctx.toolRegistry?.note;
    if (!noteTool || typeof noteTool.getInitialData !== 'function') return;
    const id = createId();
    const card = {
      id,
      type: 'note',
      data: { ...noteTool.getInitialData(), createdAt: Date.now() }
    };
    const slot = isCountRow ? undefined : getColumnListDropSlot(list, event.clientY);
    const updated: unknown = updateItemData(item.id, current => {
      if (current.locked) return current;
      const cards = Array.isArray(current.cards) ? current.cards : EMPTY_CARDS;
      return { ...current, cards: isCountRow ? [card, ...cards] : insertAtColumnDropSlot(cards, [card], slot) };
    });
    if (updated === false) return;
    setNestedSelection?.({ columnId: item.id, cardId: id });
    setEditingItem?.(noteTool.editOnCreate ? id : null);
  };

  const handleCardContentClick = (event: MouseEvent, card: ToolItem, type: string, cardItem: ToolItem, cardContext: ToolContext) => {
    if (isBoardReferenceType(type) && isReferenceControlTarget(event.target)) {
      event.stopPropagation();
      return;
    }
    if (isBoardReferenceType(type)
      && cardContext.onBoardReferenceGesture?.(cardItem, event, 'click')) return;
    if (ctx.presentationActive && (!ctx.presentationFocusEnabled || ctx.presentationFocusCardId === card.id)) return;
    if (!ctx.presentationActive) {
      if (readOnly) focusBoardAfterReadOnlyClick(event, ctx.boardRef);
      return;
    }
    event.stopPropagation();
    ctx.onFocusPresentationItem?.(card, item.id, event);
  };

  const renderCardContent = (card: ToolItem) => {
    const type = card.type || 'note';

    // Column cards use the same tools as canvas items. The adapter keeps their
    // data in the column while giving each tool its normal editor and layout.
    const tool = ctx.toolRegistry?.[type] || ctx.toolRegistry?.note;
    if (!tool) return null;
    // Legacy plain note data is normalized through the shared ingestion rule.
    const data = getColumnCardBaseData(type, tool, card);
    const availableWidth = getColumnCardContentWidth(dimensions.width);
    const cardWidth = (ctx.getItemDimensions?.({ ...card, type, data }) || getItemDimensions({ ...card, type, data })).width;
    const cardData = getColumnCardRenderData(type, data, availableWidth, cardWidth);
    const cardItem = {
      ...card,
      type: tool.type,
      x: 0,
      y: 0,
      data: cardData
    };
    const cardContext = {
      ...ctx,
      isSelected: !isMultiSelection && selectedIds.has(card.id),
      isEditing: activeEditingCardId === card.id,
      isBeingDragged: false,
      isOverValidDropTarget: false,
      isDropTarget: ctx.dropTargetBoardItemId === card.id,
      isColumnCard: true,
      ownerPreviewParentRevision: item.revision,
      availableWidth,
      parentWidthGU,
      isUnsorted: Boolean(ctx.isUnsorted),
      columnId: item.id,
      itemPresentationKey: nestedItemPresentationKey(ctx.itemPresentationScope, item.id, card.id),
      childCount: ctx.isPreview ? ctx.childCounts?.[card.id] ?? null : ctx.childCounts?.[card.id] ?? EMPTY_CONTENT_COUNTS,
      onBoardReferenceGesture: ctx.isPreview ? undefined : ctx.onBoardReferenceGesture,
      drawingMode: ctx.drawingMode,
      setEditing: (editing: boolean) => { if (!readOnly && (!editing || !isMultiSelection)) setEditingItem?.(editing ? card.id : null); },
      updateItemData: readOnly ? () => { } : (_id: string, nextData: ItemData | ((data: ItemData) => ItemData)) => updateCards((currentCards: ToolItem[]) => {
        let changed = false;
        const nextCards = currentCards.map((current: ToolItem) => {
          if (current.id !== card.id) return current;
          const resolvedData = typeof nextData === 'function'
            ? nextData(current.data || {})
            : nextData;
          if (resolvedData === current.data) return current;
          const persistedData = keepColumnCardSize({ ...resolvedData }, current.data);
          const updatedCard = { ...current, type: card.type || type, data: persistedData };
          if (type === 'note') delete (updatedCard as ItemData).text;
          changed = true;
          return updatedCard;
        });
        return changed ? nextCards : currentCards;
      }),
      onDelete: readOnly ? undefined : () => {
        if (activeEditingCardId === card.id) setEditingItem?.(null);
        setNestedSelection?.(null);
        updateCards((currentCards: ToolItem[]) => currentCards.filter((current: ToolItem) => current.id !== card.id));
      },
      onCardDragStart: readOnly ? undefined : (event: SyntheticEvent, sourceItem: ToolItem, draggedPart: unknown) => sourceItem === item
        ? onCardDragStart?.(event, item, draggedPart)
        : onCardDragStart?.(event, item, sourceItem, draggedPart),
      onLinkStart: readOnly || ctx.isUnsorted || !ctx.onLinkStart ? undefined : (event: SyntheticEvent) => {
        const cardNode = event.currentTarget.closest('[data-column-card-id]');
        const boardNode = ctx.boardRef?.current;
        if (!cardNode || !boardNode) return;
        const cardRect = cardNode.getBoundingClientRect();
        const { scale, x, y } = getCardBoardOrigin(cardRect, boardNode.getBoundingClientRect(), ctx.transform);
        ctx.onLinkStart?.(event, {
          ...cardItem,
          x,
          y,
          connectionDimensions: { width: cardRect.width / scale, height: cardRect.height / scale }
        });
      },
      setDrawingMode: (mode: DrawingMode | null) => {
        if (readOnly) return;
        if (!mode) return ctx.setDrawingMode?.(mode);
        const boardElement = ctx.boardRef?.current;
        const cardElement = boardElement
          ? [...document.querySelectorAll('[data-column-card-id]')].find((element) => element.getAttribute('data-column-card-id') === card.id)
          : null;
        if (!cardElement || !boardElement || !ctx.setDrawingMode) return;
        const cardRect = cardElement.getBoundingClientRect();
        const { scale, ...origin } = getCardBoardOrigin(cardRect, boardElement.getBoundingClientRect(), ctx.transform);
        ctx.setDrawingMode({
          ...mode, columnId: item.id, itemId: card.id,
          targetSnapshot: createDrawingTargetSnapshot(card, {
            containerId: item.id,
            origin,
            size: { width: cardRect.width / scale, height: cardRect.height / scale }
          }),
          strokes: (mode.strokes || []).map((stroke: DrawStroke) => ({
            ...stroke,
            points: stroke.points.map((point: DrawPoint) => ({ ...point, x: point.x + origin.x, y: point.y + origin.y }))
          }))
        });
      }
    };

    return (
      <div
        className={`mila-column-card-content w-full ${getTableShellClass(type, cardContext)}`}
        onDoubleClick={(event) => {
          if (isBoardReferenceType(type) && isReferenceControlTarget(event.target)) {
            event.stopPropagation();
            return;
          }
          event.stopPropagation();
          if (isBoardReferenceType(type)
            && cardContext.onBoardReferenceGesture?.(cardItem, event, 'doubleClick')) return;
          if (!readOnly || isBoardReferenceType(type)) tool.onDoubleClick(cardItem, cardContext);
        }}
        onClick={event => handleCardContentClick(event, card, type, cardItem, cardContext)}
      >
        {tool.render(cardItem, cardContext)}
      </div>
    );
  };

  const handleColumnCardPointerDown = (e: PointerEvent<HTMLDivElement>, card: ToolItem) => {
    if (e.button !== 0 || ctx.drawingMode) return;
    if (isBoardReferenceType(card.type) && (e.ctrlKey || e.metaKey) && e.altKey) {
      e.stopPropagation();
      return;
    }
    if (deferCanvasTouchTap(e, () => {
      ctx.commentActions?.clearAttachedThreadSelection?.();
      setNestedSelection?.({ columnId: item.id, cardId: card.id });
    })) {
      e.stopPropagation();
      if (!readOnly) onCardDragStart?.(e, item, card);
      return;
    }
    ctx.commentActions?.clearAttachedThreadSelection?.();
    const isControl = isReferenceControlTarget(e.target);
    if (!isControl && !ctx.presentationActive && !e.altKey && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      if (editingCardId) return;
      e.currentTarget.focus({ preventScroll: true });
      const selectableCards = visibleCards.filter(candidate => !slotsById.has(candidate.id));
      const anchorIndex = selectableCards.findIndex(candidate => candidate.id === selection?.cardId);
      const clickedIndex = selectableCards.findIndex(candidate => candidate.id === card.id);
      if (e.shiftKey && anchorIndex >= 0 && clickedIndex >= 0 && !e.ctrlKey && !e.metaKey) {
        const range = selectableCards.slice(Math.min(anchorIndex, clickedIndex), Math.max(anchorIndex, clickedIndex) + 1);
        if (ctx.nestedSelection?.targets && ctx.columnDisplay?.setSelectionTargets) {
          ctx.columnDisplay.setSelectionTargets([
            ...range.map(candidate => ({ columnId: item.id, cardId: candidate.id })),
            ...targets.filter(target => target.columnId !== item.id)
          ]);
        } else {
          const next = makeNestedSelection(item.id, range.map(candidate => candidate.id));
          if (next && selection) setNestedSelection?.({ ...next, cardId: selection.cardId });
        }
      } else {
        const toggle = e.ctrlKey || e.metaKey;
        const target: SelectionTarget = { columnId: item.id, cardId: card.id };
        const next = selectedIds.has(card.id)
          ? targets.filter(candidate => !toggle || candidate.columnId !== item.id || candidate.cardId !== card.id)
          : [...targets, target];
        ctx.columnDisplay?.setSelectionTargets?.(next, true);
      }
      return;
    }
    if (!isMultiSelection || !selectedIds.has(card.id)) setNestedSelection?.({ columnId: item.id, cardId: card.id });
    // Drag pickup prevents native focus on pointer down.
    if (!isControl && !editingCardId) e.currentTarget.focus({ preventScroll: true });
    if (readOnly) e.stopPropagation();
    if (!isControl) beginPresentationClick(e, card.id);
    if (!readOnly) onCardDragStart?.(e, item, card);
  };

  const originalSlot = slotsById.size > 0 && [...slotsById.values()].every((slot, offset) =>
    slot.index === (ctx.columnDropIndex ?? -1) + offset);
  const renderColumnCard = (card: ToolItem, cardIndex: number) => {
    const renderInsertionLine = () => (
      (lineAtTop || lineAtBottom) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2"
          style={{
            backgroundColor: 'var(--mila-column-title)',
            top: lineAtBottom ? `calc(100% + ${COLUMN_CARD_GAP / 2}px)` : -COLUMN_CARD_GAP / 2
          }}
        />
      )
    );

    const surfaceProps = { 'data-card-surface': getCardSurface(card, attachments), 'data-card-placement': 'column' };
    const slot = slotsById.get(card.id);
    if (slot) {
      return <div key={card.id} {...surfaceProps} aria-hidden="true" className="mila-drag-placeholder shrink-0" style={{ height: slot.height }} inert>
        {renderCardContent(card)}
      </div>;
    }
    const { lineAtTop, lineAtBottom } = getColumnDropLines(cardIndex, isDropTarget && !originalSlot ? ctx.columnDropIndex : null, dropCardCount);
    const isSearchMatch = isUnsortedSearchMatch(ctx.searchContext, item.id, card.id);
    const isCardLocked = readOnly || item.data?.locked || card.data?.locked;
    const isLiveDrawingTarget = ctx.liveDrawingTargetCardKeys?.has(`${item.id}\u0000${card.id}`) === true;
    return (
      <div
        key={card.id}
        {...surfaceProps}
        data-column-card-id={ctx.isPreview ? undefined : card.id}
        tabIndex={-1}
        data-search-match={isSearchMatch ? '' : undefined}
        className={`group/card relative ${isCardLocked ? '' : 'cursor-grab active:cursor-grabbing'} ${isMultiSelection && selectedIds.has(card.id) ? 'mila-card-selected' : ''} ${isSearchMatch ? 'outline outline-2 outline-accent' : ''} ${isLiveDrawingTarget ? 'pointer-events-none opacity-0' : ''}`}
        onPointerDownCapture={event => {
          if (!ctx.presentationActive && !event.altKey && (event.shiftKey || event.ctrlKey || event.metaKey)
              && !isReferenceControlTarget(event.target)) handleColumnCardPointerDown(event, card);
        }}
        onPointerDown={(e) => handleColumnCardPointerDown(e, card)}
        onClickCapture={event => {
          if (ctx.presentationActive || ctx.drawingMode || isReferenceControlTarget(event.target)
              || event.defaultPrevented || event.detail === 0 || event.button !== 0 || event.altKey) return;
          if (event.shiftKey || event.ctrlKey || event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (!isMultiSelection || !selectedIds.has(card.id)) return;
          event.stopPropagation();
          event.currentTarget.focus({ preventScroll: true });
          setNestedSelection?.({ columnId: item.id, cardId: card.id });
        }}
        onContextMenu={(e) => onShowCardContextMenu?.(e, item, card, () => {
          if (readOnly || isCollapsed || !cards.some((current: ToolItem) => current.id === card.id)) return;
          setNestedSelection?.({ columnId: item.id, cardId: card.id });
          setEditingItem?.(card.id);
        })}
      >
        {renderCardContent(card)}
        {renderInsertionLine()}
      </div>
    );
  };

  const renderColumnHeader = () => (
    <div className="mila-column-header" onDoubleClick={event => {
      if (!ctx.presentationActive) event.stopPropagation();
    }}>
      {isEditing && !readOnly ? (
        <ItemTitleEditor
          value={item.data.title}
          defaultTitle={DEFAULT_COLUMN_TITLE}
          ariaLabel="Column title"
          addAnotherType="column"
          itemId={item.id}
          multiline
          className="mila-column-header-title-input bg-transparent outline-none select-text text-center"
          onCommit={title => {
            if (getColumnTitle(item.data.title) === title) return;
            updateItemData(item.id, data => getColumnTitle(data.title) === title ? data : { ...data, title });
          }}
          onFinish={() => setEditing(false)}
        />
      ) : (
        <h3 className="mila-column-header-title select-none text-center">
          <span ref={titleRef} className={canClickRename ? 'cursor-pointer' : undefined} onClick={onTitleClick}>
            {getColumnTitle(item.data.title)}
          </span>
        </h3>
      )}
      <p className="mila-column-header-count select-none" onDoubleClick={handleColumnGapDoubleClick}
        style={{ color: 'var(--mila-column-subtitle)' }}>
        {formatContentCounts(getColumnContentCounts(layoutCards))}
      </p>
    </div>
  );

  const renderCardList = () => {
    let cardIndex = 0;
    return (
    <div
      ref={cardListRef}
      id={`column-cards-${item.id}`}
      data-column-comment-drop-area={item.id}
      className={`ListContainer flex flex-col ${layoutCards.length === 0 ? 'is-empty relative h-[71.5px]' : ''}`}
      style={{
        height: !layoutCards.length && isDropTarget && ctx.columnDropCard
          ? getEmptyColumnSlotHeight(ctx.columnDropCard, getColumnCardContentWidth(dimensions.width), interfaceScale, attachments)
          : undefined,
        backgroundColor: layoutCards.length === 0 ? 'var(--mila-column-inner-bg)' : 'transparent',
        marginInline: COLUMN_CARD_INSET,
        marginBottom: COLUMN_CARD_INSET,
        rowGap: COLUMN_CARD_GAP
      }}
      data-long-press-delay="500"
      data-allow-double-click-creates="true"
      onDoubleClick={handleColumnGapDoubleClick}
    >
      {layoutCards.length === 0 && (
        <>
          <div className="AttachedCommentsDropTarget pointer-events-none" />
          <div className={`EmptyListPlaceholder absolute inset-0 pointer-events-none select-none ${isDropTarget ? 'mila-drop-outline' : ''}`} data-allow-double-click-creates="true">
            <div className="default-placeholder h-full">
              <div className="background h-full" />
            </div>
          </div>
        </>
      )}
      {visibleCards.map(card => renderColumnCard(card, slotsById.has(card.id) ? -1 : cardIndex++))}
    </div>
    );
  };

  const renderCollapseControl = () => (
    ctx.columnDisplay?.setCollapsed && (
      <button
        type="button"
        data-column-collapse-button
        className="mila-column-collapse-button absolute right-0 top-0 z-raised flex items-center justify-center rounded-ui-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
        style={{ color: 'var(--mila-column-subtitle)', width: 16, height: 16, marginTop: 8, marginRight: 8 }}
        aria-label={isCollapsed ? 'Expand column' : 'Collapse column'}
        aria-expanded={!isCollapsed}
        aria-controls={isCollapsed ? undefined : `column-cards-${item.id}`}
        title={isCollapsed ? 'Expand column' : 'Collapse column'}
        onPointerDown={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
        onClick={event => {
          event.stopPropagation();
          if (isCollapsed) {
            const restore = collapsedSelection.take();
            if (ctx.columnDisplay?.setCollapsed?.(item, false) && restore) setNestedSelection?.(restore);
          } else {
            const activeElement = document.activeElement;
            if (activeElement instanceof HTMLElement && activeElement !== event.currentTarget && columnRootRef.current?.contains(activeElement)) {
              activeElement.blur();
            }
            if (activeEditingCardId) setEditingItem?.(null);
            if (ctx.columnDisplay?.setCollapsed?.(item, true) && hasSelectedChildren && ctx.nestedSelection) {
              const remaining = targets.filter(target => target.columnId !== item.id);
              collapsedSelection.remember(event.currentTarget, item.id, ctx.nestedSelection, remaining);
              if (ctx.columnDisplay.setSelectionTargets) ctx.columnDisplay.setSelectionTargets(remaining);
              else setNestedSelection?.(null);
            }
          }
        }}
      >
        {isCollapsed ? <Plus size={ICON_SIZE.md} aria-hidden="true" /> : <Minus size={ICON_SIZE.md} aria-hidden="true" />}
      </button>
    )
  );
  const renderLinkControl = () => (
    isSelected && !isEditing && !readOnly && !ctx.isUnsorted && onLinkStart && (
      <LinkButton onPointerDown={onLinkStart} item={item} />
    )
  );
  const renderResizeControl = () => (
    !readOnly && !item.data.locked && !isEditing && !ctx.isUnsorted && onResizeStart && (
      <ResizeGrabber cursorClass="cursor-nwse-resize" columnScale={ctx.transform?.scale ?? 1}
        onPointerDown={event => onResizeStart(event, item)}
        onDoubleClick={event => {
          event.preventDefault();
          event.stopPropagation();
          updateItemData(item.id, data => (data.locked || getItemDimensions({ type: 'column', data }).width === DEFAULT_COLUMN_WIDTH)
            ? data : { ...data, width: DEFAULT_COLUMN_WIDTH });
        }} />
    )
  );


  const renderFocusedCard = () => {
    const focusCard = cards.find((card: ToolItem) => card.id === ctx.presentationFocusCardId);
    if (!focusCard || (ctx.presentationHideComments && focusCard.type === 'comment')) return null;
    return <div className="relative" data-card-placement="column" data-card-surface={getCardSurface(focusCard, attachments)}>
      {renderCardContent(focusCard)}
    </div>;
  };

  if (ctx.presentationFocusCardId) return renderFocusedCard();

  function renderColumn() {
    const accentColor = getItemAccentColor(item.data.color);
    const columnStyle = getColumnStyle(dimensions.width, item.data.backgroundColor);
    return (
      <div
        ref={columnRootRef}
        onDoubleClick={isCollapsed ? undefined : event => {
          if (event.target === event.currentTarget) handleColumnGapDoubleClick(event);
        }}
        data-column-render-id={item.id}
        data-column-selected={isSelected ? 'true' : undefined}
        data-column-collapsed={isCollapsed ? 'true' : undefined}
        className={`mila-card-face relative flex flex-col transition-all ${isSelected ? 'mila-card-selected' : ''} ${isDropTarget && isCollapsed ? 'mila-drop-outline' : ''}`}
        style={columnStyle}
      >
        {accentColor && (
          <div
            aria-hidden="true"
            className="h-[3px] w-full shrink-0"
            style={{ backgroundColor: accentColor }}
          />
        )}
        {renderCollapseControl()}
        {/* Column Title */}
        {renderColumnHeader()}

        {/* Stacked cards. Empty state uses an 8px inset and 71.5px well. */}
        <AttachedComments item={item} ctx={ctx} />
        {!isCollapsed && renderCardList()}

        {renderLinkControl()}

        {/* Width Resize Grabber (height is content-driven) */}
        {renderResizeControl()}
      </div>
    );
  }

  return renderColumn();
};

export function ColumnNodeMenu({
  item, onCut, onCopy, onDuplicate, onDelete, showTrashShortcut, onRename, onConvertColumn, onToggleLock,
  onSendToFront, onSendToBack, selectionHasUnsorted, canPaste, onPaste, canPasteStyles, onPasteStyles, onMoveToBoard,
  sidebarMenu = false
}: ItemMenuProps & { sidebarMenu?: boolean; showTrashShortcut?: boolean }) {
  if (sidebarMenu) {
    return (
      <div className="w-full">
        <ContextMenuRow onClick={() => onConvertColumn?.(item)}>Convert to Board</ContextMenuRow>
        <ContextMenuDivider margin={4} />
        <LockActionRow locked={Boolean(item.data?.locked)} onToggleLock={onToggleLock} />
        <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
        <ItemMetadataFooter data={item.data} />
      </div>
    );
  }
  return (
    <div className="w-full">
      {canPaste && <ContextMenuRow onClick={onPaste}><span>Paste</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>V</Kbd></span></ContextMenuRow>}
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} showTrashShortcut={showTrashShortcut} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      <RenameActionRow item={item} onRename={onRename} />
      <ContextMenuDivider margin={4} />
      <ContextMenuRow onClick={() => onConvertColumn?.(item)}>Convert to Board</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(item.data?.locked)} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
      <ItemMetadataFooter data={item.data} />
    </div>
  );
}

function ColumnSidebar({ preserveFocus, ...slots }: CardSidebarSlots & { preserveFocus?: boolean }) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return <div className="mila-column-selected-rail" role="group" aria-label="Column tools">
    {slots.color && <div className="mila-card-rail-color">{slots.color}</div>}
    {slots.onRename && <SidebarActionControl label="Rename" Icon={TextCursorInput} disabled={slots.disabled} onToggle={slots.onRename} />}
    {slots.shared}
    <button type="button" aria-label="More column actions" title="More column actions" aria-haspopup="menu" data-note-toolbar
      className="mila-sidebar-more-button" disabled={slots.disabled}
      onPointerDown={preserveFocus ? event => event.preventDefault() : undefined}
      onClick={event => { if (dismissPopup?.() !== false) slots.onMore(event, true); }}>
      <SidebarMoreIcon />
    </button>
  </div>;
}

export function ColumnSelectedSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope><ColumnSidebar {...slots} /></NoteToolbarPopupScope>;
}

export function ColumnEditingSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope><ColumnSidebar {...slots} preserveFocus /></NoteToolbarPopupScope>;
}
