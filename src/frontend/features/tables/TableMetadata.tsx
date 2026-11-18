import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_TABLE_METADATA_TEXT_BYTES, setTableCaption, setTableTitle } from '../../../shared/domain/tableContent';
import { getNoteText, validateNoteContent } from '../../../shared/domain/noteContent';
import { useNoteEditing } from '../notes/useNoteEditing';
import NoteContentView from '../notes/NoteContentView';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));

/** Title and caption editors for a table. Data remains in the table item. */
export default function TableMetadata({
  field,
  item,
  data,
  itemPresentationKey,
  isSelected,
  readOnly,
  setItemEditing,
  updateItemData,
  onEditingChange,
  onBeginEditReady
}: any) {
  const { finishActiveEditor }: any = useNoteEditing();
  const [editingField, setEditingField] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const sessionRef = useRef(0);
  const beginPromiseRef = useRef<any>(null);
  const finishPromiseRef = useRef<any>(null);
  const latestDraftRef = useRef(null);
  const originalValueRef = useRef(null);
  const latestRef = useRef<any>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    latestRef.current = { item, data, itemPresentationKey, isSelected, readOnly, updateItemData, setItemEditing, editingField, draft, onEditingChange };
    latestDraftRef.current = draft;
  }, [data, draft, editingField, isSelected, item, itemPresentationKey, onEditingChange, readOnly, setItemEditing, updateItemData]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const beginEdit = useCallback((field: any) => {
    const pending: any = beginPromiseRef.current;
    if (pending) return pending.field === field ? pending.promise : Promise.resolve(false);
    const initial: any = latestRef.current;
    if (!initial || initial.readOnly || !initial.isSelected || !['title', 'caption'].includes(field)) return false;
    if (initial.editingField === field) return true;
    const ticket = ++sessionRef.current;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    const promise = (async () => {
      if ((await finishActiveEditor()) === false) return false;
      const current: any = latestRef.current;
      if (!mountedRef.current || ticket !== sessionRef.current || !current || current.readOnly || !current.isSelected
          || current.item.id !== itemId || current.itemPresentationKey !== scopeKey) return false;
      const next = field === 'title'
        ? (typeof current.data.title === 'string' ? current.data.title : '')
        : (current.data.caption || { type: 'doc', content: [{ type: 'paragraph' }] });
      originalValueRef.current = field === 'title'
        ? (typeof current.data.title === 'string' ? current.data.title : '')
        : (current.data.caption ? JSON.parse(JSON.stringify(current.data.caption)) : null);
      latestDraftRef.current = next;
      setDraft(next);
      setError('');
      setEditingField(field);
      current.onEditingChange?.(field);
      current.setItemEditing(true);
      return true;
    })();
    const entry = { field, promise };
    beginPromiseRef.current = entry;
    return promise.finally(() => {
      if (beginPromiseRef.current === entry) beginPromiseRef.current = null;
    });
  }, [finishActiveEditor]);

  useLayoutEffect(() => {
    onBeginEditReady?.(field, beginEdit);
    return () => onBeginEditReady?.(field, null);
  }, [beginEdit, field, onBeginEditReady]);

  const finishEdit = useCallback(() => {
    if (finishPromiseRef.current) return finishPromiseRef.current;
    const current: any = latestRef.current;
    if (!current?.editingField) return true;
    if (current.readOnly) {
      setEditingField(null);
      current.onEditingChange?.(null);
      current.setItemEditing(false);
      return true;
    }
    const session = sessionRef.current;
    const field = current.editingField;
    const value = latestDraftRef.current ?? current.draft;
    const baseline = originalValueRef.current;
    const storedAtFinish = field === 'title' ? current.data.title || '' : current.data.caption || null;
    const text = field === 'title' ? value : getNoteText({ content: value });
    const valid = field === 'title'
      ? typeof value === 'string' && new TextEncoder().encode(value).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
      : !validateNoteContent(value) && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES;
    if (!valid) {
      setError(field === 'title' ? 'The title is too long.' : 'The caption is invalid or too long.');
      return false;
    }

    if (JSON.stringify(storedAtFinish) !== JSON.stringify(baseline)
        && JSON.stringify(storedAtFinish) !== JSON.stringify(value)) {
      setError('This field changed elsewhere. Your draft is still available.');
      return false;
    }

    const { item: activeItem, itemPresentationKey: scopeKey, updateItemData: update } = current;
    const result = Promise.resolve().then(() => update(activeItem.id, (currentData: any) => {
      const latest: any = latestRef.current;
      if (!mountedRef.current || !latest || latest.readOnly || latest.item.id !== activeItem.id
          || latest.itemPresentationKey !== scopeKey || sessionRef.current !== session) return currentData;
      const storedValue = field === 'title' ? currentData.title || '' : currentData.caption || null;
      if (JSON.stringify(storedValue) !== JSON.stringify(baseline)
          && JSON.stringify(storedValue) !== JSON.stringify(value)) return currentData;
      return field === 'title'
        ? setTableTitle(currentData, value)
        : setTableCaption(currentData, value);
    })).then(() => new Promise(resolve => requestAnimationFrame(resolve))).then(() => {
      const latest: any = latestRef.current;
      const savedValue = field === 'title' ? latest?.data.title || '' : latest?.data.caption || null;
      if (!mountedRef.current || !latest || latest.item.id !== activeItem.id || latest.itemPresentationKey !== scopeKey) return false;
      if (JSON.stringify(savedValue) !== JSON.stringify(value)) {
        setError('This field changed elsewhere. Your draft is still available.');
        return false;
      }
      if (sessionRef.current === session) {
        setEditingField(null);
        latest.onEditingChange?.(null);
        latest.setItemEditing(false);
        setError('');
      }
      return true;
    }).catch(saveError => {
      const latest: any = latestRef.current;
      if (mountedRef.current && latest?.item.id === activeItem.id && latest?.itemPresentationKey === scopeKey
          && sessionRef.current === session) setError(saveError?.message || 'The table metadata could not be saved.');
      return false;
    }).finally(() => {
      if (finishPromiseRef.current === result) finishPromiseRef.current = null;
    });
    finishPromiseRef.current = result;
    return result;
  }, []);

  useEffect(() => {
    if (editingField && readOnly) void finishEdit();
  }, [editingField, finishEdit, readOnly]);

  const changeDraft = useCallback((value: any) => {
    latestDraftRef.current = value;
    setDraft(value);
    setError('');
  }, []);

  const titleVisible = data.showTitle === true;
  const captionVisible = data.showCaption === true;
  const title = typeof data.title === 'string' ? data.title : '';
  const caption = data.caption || { type: 'doc', content: [{ type: 'paragraph' }] };

  return <>
    {field === 'title' && titleVisible && <div className="table-metadata-title" data-table-title>
      {editingField === 'title' && !readOnly
        ? <Suspense fallback={<div className="table-metadata-title-text">{draft || 'New Table'}</div>}>
          <NoteRichEditor key={`${item.id}:table-title`} mode="table-title" itemPresentationKey={itemPresentationKey}
            value={draft ?? title} placeholder="New Table" editable onChange={changeDraft} onFinish={finishEdit} />
        </Suspense>
        : <div className="table-metadata-title-text" tabIndex={isSelected && !readOnly ? 0 : -1} role={readOnly ? undefined : 'button'} aria-label={readOnly ? undefined : 'Edit table title'}
          onPointerDown={event => { if (isSelected) event.stopPropagation(); }}
          onClick={() => { if (isSelected && !readOnly) void beginEdit('title'); }}
          onKeyDown={event => { if (event.key === 'Enter' && isSelected && !readOnly) { event.preventDefault(); void beginEdit('title'); } }}
          onDoubleClick={event => { event.stopPropagation(); if (isSelected) void beginEdit('title'); }}>
          {title || <span className="table-metadata-placeholder">New Table</span>}
        </div>}
    </div>}
    {field === 'caption' && captionVisible && <div className="table-metadata-caption" data-table-caption>
      {editingField === 'caption' && !readOnly
        ? <Suspense fallback={<NoteContentView data={{ content: draft || caption }} />}>
          <NoteRichEditor key={`${item.id}:table-caption`} mode="table-caption" itemPresentationKey={itemPresentationKey}
            content={draft || caption} placeholder="Add a description" editable onChange={changeDraft} onFinish={finishEdit} />
        </Suspense>
        : <div className="table-metadata-caption-view" tabIndex={isSelected && !readOnly ? 0 : -1} role={readOnly ? undefined : 'button'} aria-label={readOnly ? undefined : 'Edit table caption'}
          onPointerDown={event => { if (isSelected) event.stopPropagation(); }}
          onClick={() => { if (isSelected && !readOnly) void beginEdit('caption'); }}
          onKeyDown={event => { if (event.key === 'Enter' && isSelected && !readOnly) { event.preventDefault(); void beginEdit('caption'); } }}
          onDoubleClick={event => { event.stopPropagation(); if (isSelected) void beginEdit('caption'); }}>
          <NoteContentView data={{ content: caption }} />
        </div>}
    </div>}
    {error && <div className="table-formula-error" role="alert">{error}</div>}
  </>;
}
