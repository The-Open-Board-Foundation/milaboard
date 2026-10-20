/** A board's content revision does not order changes to its shortcut targets. */
export function mergeBoardReferenceMetadata(current, incoming) {
  if (!incoming?.childCounts || !incoming?.childRevisions) return incoming;
  const childCounts = Object.assign(Object.create(null), incoming.childCounts);
  const childRevisions = Object.assign(Object.create(null), incoming.childRevisions);
  for (const [id, revision] of Object.entries(childRevisions)) {
    if (!Object.hasOwn(current?.childRevisions || {}, id)) continue;
    const previous = current.childRevisions[id];
    // A missing, reserved identity cannot reappear. Existing containers keep
    // increasing their revision when their representation changes.
    if (previous !== null && (revision === null || previous <= revision)) continue;
    childRevisions[id] = previous;
    if (Object.hasOwn(current.childCounts || {}, id)) childCounts[id] = current.childCounts[id];
    else delete childCounts[id];
  }
  return { ...incoming, childCounts, childRevisions };
}

const collectShortcutTargets = items => {
  const targets = [];
  const add = item => {
    if (item?.type !== 'shortcut' || typeof item.id !== 'string') return;
    targets.push([item.id, typeof item.data?.targetBoardId === 'string' ? item.data.targetBoardId : null]);
  };
  for (const item of Array.isArray(items) ? items : []) {
    add(item);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(add);
  }
  return targets;
};

export function createBoardReferenceAccessProjection(payload) {
  if (!Number.isSafeInteger(payload?.revision) || !Array.isArray(payload?.items)) return null;
  return {
    revision: payload.revision,
    shortcutTargets: Object.fromEntries(collectShortcutTargets(payload.items)),
    visibleReferenceIds: Object.keys(payload.childRevisions || {})
  };
}

const findShortcuts = items => {
  const result = new Map();
  const add = item => {
    if (item?.type === 'shortcut' && typeof item.id === 'string') result.set(item.id, item);
  };
  for (const item of Array.isArray(items) ? items : []) {
    add(item);
    if (item?.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(add);
  }
  return result;
};

// Apply only server-owned access projection fields. A local target edit is
// detectable when desired differs from its prior confirmed baseline.
export function applyBoardReferenceAccessProjection(items, projection, priorBaseline = null) {
  if (!Array.isArray(items) || !projection?.shortcutTargets) return items;
  const prior = findShortcuts(priorBaseline);
  const projected = findShortcuts(items);
  for (const [id, targetId] of Object.entries(projection.shortcutTargets)) {
    const item = projected.get(id);
    if (!item) continue;
    const oldTarget = prior.get(id)?.data?.targetBoardId;
    const currentTarget = item.data?.targetBoardId;
    if (priorBaseline && currentTarget !== oldTarget) continue;
    const data = { ...(item.data || {}) };
    if (typeof targetId === 'string') data.targetBoardId = targetId;
    else delete data.targetBoardId;
    item.data = data;
  }
  return items;
}

export function mergeProjectedBoardReferenceMetadata(current, incoming, projection) {
  const merged = mergeBoardReferenceMetadata(current, incoming);
  if (!projection?.visibleReferenceIds) return merged;
  const visible = new Set(projection.visibleReferenceIds);
  const incomingRevisions = incoming?.childRevisions || {};
  const childCounts = Object.assign(Object.create(null), merged.childCounts || {});
  const childRevisions = Object.assign(Object.create(null), merged.childRevisions || {});
  for (const id of visible) {
    if (Object.hasOwn(incomingRevisions, id)) continue;
    if (Object.hasOwn(current?.childRevisions || {}, id)) childRevisions[id] = current.childRevisions[id];
    if (Object.hasOwn(current?.childCounts || {}, id)) childCounts[id] = current.childCounts[id];
  }
  const visibleCounts = Object.create(null);
  const visibleRevisions = Object.create(null);
  for (const [id, count] of Object.entries(childCounts)) if (visible.has(id)) visibleCounts[id] = count;
  for (const [id, revision] of Object.entries(childRevisions)) if (visible.has(id)) visibleRevisions[id] = revision;
  return {
    ...merged,
    childCounts: visibleCounts,
    childRevisions: visibleRevisions
  };
}
