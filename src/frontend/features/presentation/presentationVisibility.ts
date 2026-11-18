/**
 * Return IDs hidden by the active presentation settings.
 * This only controls rendering and interaction. It never changes board data.
 * @param {Array<object>} items
 * @param {boolean} presentationActive
 * @param {{hideComments?: boolean}|null} settings
 * @returns {Set<string>}
 */
export const getPresentationHiddenItemIds = (items, presentationActive, settings) => {
  const hidden = new Set();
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

const PRESENTATION_FOCUS_SCALE_LIMITS = Object.freeze({
  note: 2,
  todo: 2,
  column: 2,
  comment: 2,
  file: 10,
  link: 10,
  table: 10
});

/** Return the native maximum zoom multiplier for a supported focus target. */
export const getPresentationFocusScaleLimit = itemType =>
  Object.hasOwn(PRESENTATION_FOCUS_SCALE_LIMITS, itemType)
    ? PRESENTATION_FOCUS_SCALE_LIMITS[itemType]
    : null;

export const isPresentationFocusableItem = item => Boolean(item && typeof item === 'object'
  && getPresentationFocusScaleLimit(item.type) !== null);

/**
 * Find the canvas-level item to hide while its focused presentation copy is open.
 * Nested cards hide their parent column so only one live editor can mount.
 * @param {Array<object>} items
 * @param {boolean} presentationActive
 * @param {{focusSelected?: boolean, hideComments?: boolean}|null} settings
 * @param {{item?: object, containerId?: string|null}|null} focus
 * @param {Set<string>} hiddenItemIds
 * @returns {string|null}
 */
export const getPresentationFocusSourceId = (items, presentationActive, settings, focus, hiddenItemIds) => {
  if (!presentationActive || settings?.focusSelected === false || !focus?.item
      || !isPresentationFocusableItem(focus.item) || hiddenItemIds?.has(focus.item.id)) return null;
  if (focus.containerId) {
    const parent = items.find(item => item?.id === focus.containerId && item.type === 'column');
    if (!parent || !Array.isArray(parent.data?.cards)
        || !parent.data.cards.some(card => card?.id === focus.item.id && isPresentationFocusableItem(card))) return null;
    return parent.id;
  }
  return items.some(item => item?.id === focus.item.id) ? focus.item.id : null;
};
