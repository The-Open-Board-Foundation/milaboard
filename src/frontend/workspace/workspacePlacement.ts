import { placementData, resolveCardPlacement } from '../features/boards/cardPlacements';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON } from '../../shared/domain/containerContent';
import { selectBoardAutoColor, selectBoardAutoIcon } from '../../shared/domain/boardAutoColor';
import { isLinkMediaVisible, shouldShowLinkMediaOnly } from '../../shared/domain/linkMediaDisplay';
import { getNestedCardIds } from '../features/boards/nestedSelection';
import { isLabelableItemType } from '../../shared/domain/itemLabels';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { isContainerItem, supportsAttachedComments } from '../../shared/domain/itemTypes';
import { cardPresentations, cardSidebars } from '../tools/registry';
import { getItemDimensions as getSavedItemDimensions } from '../../shared/domain/itemGeometry';

export const applyBoardAutoStyleOnName = (prevData: any, nextData: any, context: any) => {
  if (!context || prevData?.label?.trim() || !nextData?.label?.trim()) return nextData;
  const styled = { ...nextData };
  if (!styled.color || styled.color === DEFAULT_BOARD_COLOR) {
    Object.assign(styled, selectBoardAutoColor({
      title: styled.label,
      locale: context.locale,
      createdAt: context.createdAt,
      palette: context.defaultColorPalette,
      items: context.items
    }));
  }
  if (!styled.icon || styled.icon === DEFAULT_BOARD_ICON) {
    styled.icon = selectBoardAutoIcon(styled.label);
  }
  return styled;
};

export const noopCanvasEdit = () => {};

export const updateItemDataInList = (items: any, id: any, newData: any, boardStyleContext: any = null) => {
  if (!Array.isArray(items)) return items;
  let changed = false;
  const nextItems = items.map(item => {
    if (item.id !== id) return item;
    let nextData = typeof newData === 'function' ? newData(item.data) : newData;
    if (nextData === item.data) return item;
    if (item.type === 'board') {
      nextData = applyBoardAutoStyleOnName(item.data, nextData, boardStyleContext);
    } else if (item.type === 'column' && Array.isArray(nextData?.cards) && Array.isArray(item.data?.cards)) {
      let cardsChanged = false;
      const styledCards = nextData.cards.map((card: any) => {
        if (card?.type !== 'board') return card;
        const prevCard = item.data.cards.find((entry: any) => entry?.id === card.id);
        if (!prevCard) return card;
        const styledData = applyBoardAutoStyleOnName(prevCard.data, card.data, boardStyleContext);
        if (styledData === card.data) return card;
        cardsChanged = true;
        return { ...card, data: styledData };
      });
      if (cardsChanged) nextData = { ...nextData, cards: styledCards };
    }
    changed = true;
    return { ...item, data: { ...nextData, modifiedAt: Date.now() } };
  });
  return changed ? keepSectionRenderableArrows(nextItems) : items;
};

export const colorTargetsKey = (targets: any) => targets.map((target: any) => `${target.type}:${target.type === 'nested' ? target.columnId : ''}:${target.itemId}`).join('|');
export const getLinkTargetData = (items: any, target: any) => placementData(items, target, card => card.type === 'link');
export const getLabelTargetData = (items: any, target: any) => placementData(items, target, isLabelableItemType);
export const isSelectedCommentHost = (item: any) => supportsAttachedComments(item)
  && !isContainerItem(item) && (cardPresentations[item.type]?.canComment?.(item.data) ?? true);
export const getSelectedCommentTargets = (items: any, selectedIds: any, nestedSelection: any) => {
  if (nestedSelection) {
    if (getNestedCardIds(nestedSelection).length !== 1) return [];
    const { columnId, cardId } = nestedSelection;
    return resolveCardPlacement(items, { columnId, itemId: cardId }, isSelectedCommentHost)
      ? [{ type: 'nested', columnId, itemId: cardId }] : [];
  }
  if (selectedIds.length !== 1) return [];
  const item = items.find((entry: any) => entry.id === selectedIds[0] && isSelectedCommentHost(entry));
  return item ? [{ type: 'top-level', itemId: item.id }] : [];
};
export const getCommentTargetData = (items: any, target: any) => placementData(items, target, isSelectedCommentHost);
export const findAttachedThread = (items: any, target: any) => {
  if (!target?.rootItemId || !target?.hostItemId || !target?.threadId) return null;
  const root = items.find((item: any) => item?.id === target.rootItemId);
  const host = target.cardId
    ? root?.type === 'column' ? root.data?.cards?.find((card: any) => card?.id === target.cardId) : null
    : root?.id === target.hostItemId ? root : null;
  if (!host || host.id !== target.hostItemId || !supportsAttachedComments(host)) return null;
  return host.data?.attachedComments?.find((thread: any) => thread?.type === 'comment'
    && thread.id === target.threadId && (thread.taskId || null) === (target.taskId || null)) || null;
};
export const getLinkTargetWidthGU = (items: any, target: any, data: any, interfaceScale = 1) => {
  if (target?.type === 'nested') {
    const column = resolveCardPlacement(items, target, card => card.type === 'link')?.parent;
    const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
    const width = getSavedItemDimensions(column || { type: 'column', data: {} }, 120, scale).width;
    return (width * scale + 2) / (10 * scale);
  }
  if (Number.isFinite(data?.widthGU)) return data.widthGU;
  const scale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const width = getSavedItemDimensions({ type: 'link', data: data || {} }, 120, scale).width;
  return (width * scale + 2) / (10 * scale);
};
export const isLinkCaptionAvailable = (data: any, widthGU: any) => {
  return isLinkDetailsVisible(data, widthGU);
};
export const isLinkDetailsVisible = (data: any, widthGU: any) => {
  return !shouldShowLinkMediaOnly(data, widthGU);
};
export const isLinkCaptionVisible = (data: any) => cardSidebars.link.captionVisible?.(data) ?? false;
export const canToggleRichLinkInfo = (items: any, target: any, interfaceScale: any) => {
  const data = getLinkTargetData(items, target);
  return isLinkMediaVisible(data)
    && getLinkTargetWidthGU(items, target, data, interfaceScale) >= 12;
};
export const makeColorPickerScopeKey = (actor: any, boardKey: any, loaded: any, readOnly: any, selectionKey: any) =>
  `${actor || ''}\u0000${boardKey}\u0000${loaded ? 'loaded' : 'loading'}\u0000${readOnly ? 'readonly' : 'writable'}\u0000${selectionKey}`;
export const getColorTargetData = (items: any, target: any) => placementData(items, target, card => card.type === 'color');
