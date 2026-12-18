/**
 * Return IDs hidden by the active presentation settings.
 * This only controls rendering and interaction. It never changes board data.
 */
export const getPresentationHiddenItemIds = (items: Array<Record<string, any>>, presentationActive: boolean, settings: {hideComments?: boolean}|null): Set<string> => {
  const hidden = new Set<any>();
  if (!presentationActive || settings?.hideComments !== true || !Array.isArray(items)) return hidden;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'comment' && typeof item.id === 'string') hidden.add(item.id);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) {
      for (const card of item.data.cards) {
        if (card?.type === 'comment' && typeof card.id === 'string') hidden.add(card.id);
      }
    }
  }
  return hidden;
};

const PRESENTATION_FOCUS_SCALE_LIMITS: Record<string, any> = Object.freeze({
  note: 2,
  todo: 2,
  column: 2,
  comment: 2,
  file: 10,
  link: 10,
  table: 10
});

/** Return the native maximum zoom multiplier for a supported focus target. */
export const getPresentationFocusScaleLimit = (itemType: any) =>
  Object.hasOwn(PRESENTATION_FOCUS_SCALE_LIMITS, itemType)
    ? PRESENTATION_FOCUS_SCALE_LIMITS[itemType]
    : null;

export const isPresentationFocusableItem = (item: any) => Boolean(item && typeof item === 'object'
  && getPresentationFocusScaleLimit(item.type) !== null);

/**
 * Find the canvas-level item to hide while its focused presentation copy is open.
 * Nested cards hide their parent column so only one live editor can mount.
 */
export const getPresentationFocusSourceId = (items: Array<Record<string, any>>, presentationActive: boolean, settings: {focusSelected?: boolean, hideComments?: boolean}|null, focus: {item?: Record<string, any>, containerId?: string|null}|null, hiddenItemIds: Set<string>): string|null => {
  if (!presentationActive || settings?.focusSelected === false || !focus?.item
      || !isPresentationFocusableItem(focus.item) || hiddenItemIds?.has(focus.item.id)) return null;
  if (focus.containerId) {
    const parent = items.find(item => item?.id === focus.containerId && item.type === 'column');
    if (!parent || !Array.isArray(parent.data?.cards)
        || !parent.data.cards.some((card: any) => card?.id === focus.item!.id && isPresentationFocusableItem(card))) return null;
    return parent.id;
  }
  return items.some(item => item?.id === focus.item!.id) ? focus.item.id : null;
};

export const clampFocusScale = (type: string, scale: number) =>
  Math.max(1.5, Math.min(getPresentationFocusScaleLimit(type) ?? 2, scale));
