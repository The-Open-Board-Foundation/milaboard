import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

const createOverrideStore = () => {
  let snapshot = { scopeKey: null, values: {} };
  const listeners = new Set();
  const notify = () => listeners.forEach(listener => listener());

  return {
    getSnapshot: () => snapshot,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    sync: (scopeKey, columns) => {
      const values = snapshot.scopeKey === scopeKey ? snapshot.values : {};
      const nextValues = {};
      for (const [id, override] of Object.entries(values)) {
        const column = columns.get(id);
        if (column && (column.data?.collapsed === true) === override.savedCollapsed) nextValues[id] = override;
      }
      const sameValues = Object.keys(nextValues).length === Object.keys(values).length
        && Object.keys(values).every(id => nextValues[id] === values[id]);
      if (snapshot.scopeKey === scopeKey && sameValues) return;
      snapshot = { scopeKey, values: nextValues };
      notify();
    },
    set: (scopeKey, id, value) => {
      const values = snapshot.scopeKey === scopeKey ? snapshot.values : {};
      if (snapshot.scopeKey === scopeKey && values[id]?.collapsed === value.collapsed
          && values[id]?.savedCollapsed === value.savedCollapsed) return;
      snapshot = { scopeKey, values: { ...values, [id]: value } };
      notify();
    },
    clear: (scopeKey, id) => {
      if (snapshot.scopeKey === scopeKey && !Object.hasOwn(snapshot.values, id)) return;
      const values = snapshot.scopeKey === scopeKey ? { ...snapshot.values } : {};
      delete values[id];
      snapshot = { scopeKey, values };
      notify();
    }
  };
};

/** Keep per-viewer presentation overrides separate from saved board data. */
export function useColumnDisplay({
  scopeKey,
  readOnly,
  items,
  updateItemData,
  editingItemId,
  setEditingItemId,
  nestedSelection,
  setNestedSelection
}) {
  const [overrideStore] = useState(createOverrideStore);
  const overrideState = useSyncExternalStore(overrideStore.subscribe, overrideStore.getSnapshot, overrideStore.getSnapshot);
  const columns = useMemo(() => new Map(
    (Array.isArray(items) ? items : [])
      .filter(item => item?.type === 'column' && typeof item.id === 'string')
      .map(item => [item.id, item])
  ), [items]);
  useEffect(() => overrideStore.sync(scopeKey, columns), [columns, overrideStore, scopeKey]);
  const overrides = useMemo(() => overrideState.scopeKey === scopeKey ? overrideState.values : {}, [overrideState, scopeKey]);

  const getCollapsed = useCallback((item) => {
    const savedCollapsed = item?.data?.collapsed === true;
    const override = item?.id ? overrides[item.id] : null;
    return override && override.savedCollapsed === savedCollapsed
      ? override.collapsed
      : savedCollapsed;
  }, [overrides]);

  const setLocalCollapsed = useCallback((id, collapsed) => {
    const column = columns.get(id);
    if (!column) return;
    const savedCollapsed = column.data?.collapsed === true;
    if (collapsed === savedCollapsed) overrideStore.clear(scopeKey, id);
    else overrideStore.set(scopeKey, id, { collapsed, savedCollapsed });
  }, [columns, overrideStore, scopeKey]);

  const setCollapsed = useCallback((item, collapsed) => {
    if (!item?.id) return;
    const currentColumn = columns.get(item.id);
    if (!currentColumn) return;
    if (collapsed) {
      const childIds = new Set((currentColumn.data?.cards || []).map(card => card?.id).filter(Boolean));
      if (editingItemId && childIds.has(editingItemId)) setEditingItemId?.(null);
      if (nestedSelection?.columnId === item.id) setNestedSelection?.(null);
    }
    if (readOnly) {
      setLocalCollapsed(item.id, Boolean(collapsed));
      return;
    }
    overrideStore.clear(scopeKey, item.id);
    if ((currentColumn.data?.collapsed === true) === Boolean(collapsed)) return;
    updateItemData?.(item.id, data => ({ ...data, collapsed: Boolean(collapsed) }));
  }, [columns, editingItemId, nestedSelection, overrideStore, readOnly, scopeKey, setEditingItemId, setLocalCollapsed, setNestedSelection, updateItemData]);

  const revealColumn = useCallback((id) => {
    if (typeof id !== 'string') return;
    setLocalCollapsed(id, false);
  }, [setLocalCollapsed]);

  return useMemo(() => ({ getCollapsed, setCollapsed, revealColumn }), [getCollapsed, revealColumn, setCollapsed]);
}
