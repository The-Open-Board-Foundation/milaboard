import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getTableDatePickerParts, changeTableDateCell } from '../../../shared/domain/tableDateEditing';
import { getNoteText } from '../../../shared/domain/noteContent';
import { patchTableCells } from '../../../shared/domain/tableContent';
import { applyTableDateInput } from '../../../shared/domain/tableDateInputCell';
import { replaceTableCellText } from '../../../shared/domain/tableTextStyle';
import { getTableCellValue } from './tableCellValues';
import { formatTableCellValue } from './tableCellFormatting';
import { useNoteEditing } from '../notes/useNoteEditing';

const snapshotCell = (cell: any) => {
  try { return JSON.stringify(cell || {}); } catch { return null; }
};
const applyDatePatch = (cell: any, patch: any) => {
  const updated = changeTableDateCell(cell, patch);
  if (updated.format && Object.keys(updated.format).length === 0) delete updated.format;
  return updated;
};
export const getLocalTableToday = () => {
  const now = new Date();
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const formatDateCell = (cell: any, locale: any) => formatTableCellValue(cell, getTableCellValue(cell), locale);

/** Owns one scoped, draft-only datetime cell edit. */
export function useTableDateEditing({ item, itemPresentationKey, readOnly, updateItemData, setItemEditing, finishActiveEditor, tableLocale = 'en-US' }: any) {
  const { registerEditor, unregisterEditor }: any = useNoteEditing();
  const [active, setActive] = useState<any>(null);
  const [error, setError] = useState('');
  const activeRef = useRef<any>(null);
  const latestRef = useRef<any>(null);
  const tokenRef = useRef({});
  const finishPromiseRef = useRef(null);
  const lifecycleRef = useRef(0);
  const savingRef = useRef(false);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    latestRef.current = { item, itemPresentationKey, readOnly, updateItemData, setItemEditing, tableLocale };
  }, [item, itemPresentationKey, readOnly, setItemEditing, tableLocale, updateItemData]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const finish = useCallback(() => {
    if (finishPromiseRef.current) return finishPromiseRef.current;
    const draft: any = activeRef.current;
    if (!draft) return true;
    const current: any = latestRef.current;
    if (!mountedRef.current || !current || current.readOnly || current.item.id !== draft.itemId
        || current.itemPresentationKey !== draft.scopeKey) return false;
    if (!draft.changed) {
      activeRef.current = null;
      setActive(null);
      setError('');
      current.setItemEditing(false);
      return true;
    }

    let applied = false;
    let applyError: any = null;
    savingRef.current = true;
    const result: any = Promise.resolve().then(() => current.updateItemData(draft.itemId, (currentData: any) => {
      const latest: any = latestRef.current;
      if (!mountedRef.current || activeRef.current !== draft || draft.lifecycle !== lifecycleRef.current
          || !latest || latest.readOnly || latest.item.id !== draft.itemId
          || latest.itemPresentationKey !== draft.scopeKey) return currentData;
      const rowExists = currentData?.rows?.some((row: any) => row?.id === draft.rowId);
      const columnExists = currentData?.columns?.some((column: any) => column?.id === draft.columnId);
      if (!rowExists || !columnExists) return currentData;
      const currentCell = currentData.cells?.[draft.rowId]?.[draft.columnId] || {};
      if (snapshotCell(currentCell) !== draft.baseline) return currentData;
      try {
        const updatedCell = draft.previewCell || applyDatePatch(currentCell, draft.patch);
        const nextData = patchTableCells(currentData, [{ rowId: draft.rowId, columnId: draft.columnId, replace: true, patch: updatedCell }]);
        applied = true;
        return nextData;
      } catch (saveError: any) {
        applyError = saveError;
        return currentData;
      }
    })).then(() => {
      if (!applied) {
        if (mountedRef.current && activeRef.current === draft) {
          setError(applyError?.message || 'This cell changed while you were editing it. Your date is still available.');
        }
        return false;
      }
      if (activeRef.current === draft) {
        activeRef.current = null;
        setActive(null);
        setError('');
        latestRef.current?.setItemEditing(false);
      }
      return true;
    }).catch(saveError => {
      if (activeRef.current === draft) setError(saveError?.message || 'This date could not be saved.');
      return false;
    }).finally(() => {
      savingRef.current = false;
      if (finishPromiseRef.current === result) finishPromiseRef.current = null;
    });
    finishPromiseRef.current = result;
    return result;
  }, []);

  const cancel = useCallback(() => {
    if (savingRef.current) return false;
    const draft: any = activeRef.current;
    const current: any = latestRef.current;
    activeRef.current = null;
    setActive(null);
    setError('');
    current?.setItemEditing(false);
    requestAnimationFrame(() => draft?.anchor?.focus?.({ preventScroll: true }));
    return true;
  }, []);

  useEffect(() => {
    if (!readOnly || !activeRef.current) return;
    activeRef.current = null;
    setActive(null);
    setError('');
    latestRef.current?.setItemEditing(false);
  }, [readOnly]);

  const begin = useCallback(async (rowId: any, columnId: any, anchor: any) => {
    const initial: any = latestRef.current;
    if (!mountedRef.current || !initial || initial.readOnly || !initial.itemPresentationKey) return false;
    const lifecycle = lifecycleRef.current;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    if (activeRef.current) {
      if (!(await finish())) return false;
    } else if (finishActiveEditor && (await finishActiveEditor()) === false) return false;

    const current: any = latestRef.current;
    if (!mountedRef.current || lifecycleRef.current !== lifecycle || !current || current.readOnly
        || current.item.id !== itemId || current.itemPresentationKey !== scopeKey) return false;
    const row = current.item.data?.rows?.find((entry: any) => entry?.id === rowId);
    const column = current.item.data?.columns?.find((entry: any) => entry?.id === columnId);
    if (!row || !column) return false;
    const cell = current.item.data.cells?.[rowId]?.[columnId] || {};
    if ((cell.type || 'auto') !== 'datetime') return false;
    const text = cell.content ? getNoteText({ content: cell.content }) : '';
    if (text.startsWith('=')) return false;
    const parts = getTableDatePickerParts(cell);
    const today = getLocalTableToday();
    const date = parts?.date || today;
    const locale = current.tableLocale || 'en-US';
    const initialText = formatDateCell(cell, locale);
    const next = {
      itemId: current.item.id,
      scopeKey: current.itemPresentationKey,
      rowId,
      columnId,
      anchor: anchor instanceof HTMLElement ? anchor : null,
      originalCell: cell,
      baseline: snapshotCell(cell),
      initialText,
      text: initialText,
      previewCell: cell,
      initialParts: parts,
      today,
      locale,
      parts: { date, time: parts?.time || '' },
      patch: {},
      changed: false,
      lifecycle
    };
    activeRef.current = next;
    setActive(next);
    setError('');
    current.setItemEditing(true);
    return true;
  }, [finish, finishActiveEditor]);

  const updateParts = useCallback((patch: any) => {
    const current: any = activeRef.current;
    if (!current || savingRef.current) return;
    const baseCell = current.previewCell?.type === 'datetime' ? current.previewCell : current.originalCell;
    const nextPatch = { ...patch };
    if (!getTableDatePickerParts(baseCell)?.date && !Object.hasOwn(nextPatch, 'date')) nextPatch.date = current.parts.date;
    let previewCell;
    try { previewCell = applyDatePatch(baseCell, nextPatch); }
    catch (updateError: any) { setError(updateError?.message || 'This date is invalid.'); return; }
    const parts = getTableDatePickerParts(previewCell) || current.parts;
    const text = formatDateCell(previewCell, current.locale);
    const changed = snapshotCell(previewCell) !== current.baseline;
    const next = { ...current, parts, patch: nextPatch, previewCell, text, changed };
    activeRef.current = next;
    setActive(next);
    setError('');
  }, []);

  const updateText = useCallback((text: any) => {
    const current: any = activeRef.current;
    if (!current || savingRef.current || typeof text !== 'string') return;
    if (text === current.initialText) {
      const originalParts = getTableDatePickerParts(current.originalCell);
      const next = {
        ...current,
        text,
        previewCell: current.originalCell,
        parts: { date: originalParts?.date || current.today, time: originalParts?.time || '' },
        changed: false,
        patch: {}
      };
      activeRef.current = next;
      setActive(next);
      setError('');
      return;
    }
    let previewCell;
    try {
      const content = replaceTableCellText(current.originalCell, text).content;
      previewCell = applyTableDateInput(current.originalCell, content, { today: current.today, locale: current.locale });
    } catch (updateError: any) {
      setError(updateError?.message || 'This date is invalid.');
      return;
    }
    const parsedParts = previewCell.type === 'datetime' ? getTableDatePickerParts(previewCell) : null;
    const parts = parsedParts
      ? { ...parsedParts, time: parsedParts.time || '' }
      : current.parts;
    const changed = snapshotCell(previewCell) !== current.baseline;
    const next = { ...current, text, previewCell, parts, changed, patch: {} };
    activeRef.current = next;
    setActive(next);
    setError('');
  }, []);

  const registrationIdentity = active
    ? JSON.stringify([active.scopeKey, active.itemId, active.rowId, active.columnId])
    : '';
  useEffect(() => {
    const token = tokenRef.current;
    if (!registrationIdentity) return undefined;
    const registration: any = activeRef.current;
    if (!registration) return undefined;
    registerEditor(token, {
      mode: 'table',
      itemPresentationKey: registration.scopeKey,
      onFinish: finish,
      activate: false
    });
    return () => unregisterEditor(token);
  }, [registrationIdentity, finish, registerEditor, unregisterEditor]);

  useEffect(() => {
    const lifecycle = ++lifecycleRef.current;
    return () => {
      lifecycleRef.current += 1;
      if (activeRef.current?.lifecycle === lifecycle) {
        activeRef.current = null;
        setActive(null);
      }
    };
  }, [item.id, itemPresentationKey]);

  return { active, error, setError, begin, finish, cancel, updateParts, updateText };
}
