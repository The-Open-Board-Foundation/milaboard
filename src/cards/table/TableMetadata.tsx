import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import SearchHighlightText from '../../frontend/features/search/SearchHighlightText';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_TABLE_METADATA_TEXT_BYTES, setTableCaption, setTableTitle } from '../../shared/domain/tableContent';
import { getNoteText, validateNoteContent } from '../../shared/domain/noteContent';
import { useNoteEditing } from '../../frontend/features/notes/useNoteEditing';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import type { ItemData, ToolItem, UpdateItemData } from '../../frontend/tools/cardConfiguration';
import { errorMessage, type TableData } from './tableTypes';

type MetadataField = 'title' | 'caption';
/** A title is text. A caption is a rich text document. */
type MetadataValue = string | Record<string, unknown>;

interface TableMetadataProps {
  field: MetadataField;
  searchQuery?: string | null;
  item: ToolItem;
  data: TableData;
  itemPresentationKey: string | undefined;
  isSelected: boolean | undefined;
  readOnly: boolean | undefined;
  setItemEditing: (editing: boolean) => void;
  updateItemData: UpdateItemData;
  onEditingChange?: (field: MetadataField | null) => void;
  onBeginEditReady?: (field: MetadataField, callback: ((field: MetadataField) => unknown) | null) => void;
}

interface MetadataLatest extends Omit<TableMetadataProps, 'field' | 'onBeginEditReady'> {
  editingField: MetadataField | null;
  draft: MetadataValue | null;
}

const createEmptyCaption = () => ({ type: 'doc', content: [{ type: 'paragraph' }] });
const CHANGED_ELSEWHERE = 'This field changed elsewhere. Your draft is still available.';

const titleText = (data: TableData | ItemData) => typeof data.title === 'string' ? data.title : '';

/** The stored value used to detect edits made elsewhere. */
const storedMetadataValue = (data: TableData | ItemData | undefined, field: MetadataField) =>
  field === 'title' ? data?.title || '' : data?.caption || null;

const sameValue = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

const changedElsewhere = (stored: unknown, baseline: unknown, value: unknown) =>
  !sameValue(stored, baseline) && !sameValue(stored, value);

const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;

/** Returns an error message for an invalid draft, or an empty string. */
const metadataDraftError = (field: MetadataField, value: MetadataValue | null) => {
  if (field === 'title') {
    return typeof value === 'string' && byteLength(value) <= MAX_TABLE_METADATA_TEXT_BYTES ? '' : 'The title is too long.';
  }
  const valid = !validateNoteContent(value) && byteLength(getNoteText({ content: value })) <= MAX_TABLE_METADATA_TEXT_BYTES;
  return valid ? '' : 'The caption is invalid or too long.';
};

const isSameScope = (latest: MetadataLatest | null, itemId: string, scopeKey: string | undefined) =>
  latest?.item.id === itemId && latest.itemPresentationKey === scopeKey;

const canStartEdit = (current: MetadataLatest | null, itemId: string, scopeKey: string | undefined) =>
  Boolean(current && !current.readOnly && current.isSelected && isSameScope(current, itemId, scopeKey));

const metadataEditValues = (data: TableData, field: MetadataField) => field === 'title'
  ? { next: titleText(data), original: titleText(data) }
  : { next: data.caption || createEmptyCaption(), original: data.caption ? JSON.parse(JSON.stringify(data.caption)) : null };

const metadataViewState = (field: MetadataField, data: TableData, draft: MetadataValue | null, editing: boolean) => ({
  visible: field === 'title' ? data.showTitle === true : data.showCaption === true,
  title: titleText(data),
  caption: data.caption || createEmptyCaption(),
  editing,
  titleDraft: typeof draft === 'string' && draft ? draft : 'New Table'
});

interface MetadataTriggerProps {
  field: MetadataField;
  className: string;
  label: string;
  isSelected: boolean | undefined;
  readOnly: boolean | undefined;
  beginEdit: (field: MetadataField) => unknown;
  children: ReactNode;
}

function MetadataTrigger({ field, className, label, isSelected, readOnly, beginEdit, children }: MetadataTriggerProps) {
  const editable = Boolean(isSelected && !readOnly);
  return <div className={className} tabIndex={editable ? 0 : -1} role={readOnly ? undefined : 'button'} aria-label={readOnly ? undefined : label}
    onPointerDown={event => { if (isSelected) event.stopPropagation(); }}
    onClick={() => { if (editable) void beginEdit(field); }}
    onKeyDown={event => { if (event.key === 'Enter' && editable) { event.preventDefault(); void beginEdit(field); } }}
    onDoubleClick={event => { event.stopPropagation(); if (isSelected) void beginEdit(field); }}>
    {children}
  </div>;
}

/** Title and caption editors for a table. Data remains in the table item. */
export default function TableMetadata({
  field,
  searchQuery,
  item,
  data,
  itemPresentationKey,
  isSelected,
  readOnly,
  setItemEditing,
  updateItemData,
  onEditingChange,
  onBeginEditReady
}: TableMetadataProps) {
  const { finishActiveEditor } = useNoteEditing();
  const [editingField, setEditingField] = useState<MetadataField | null>(null);
  const [draft, setDraft] = useState<MetadataValue | null>(null);
  const [error, setError] = useState('');
  const sessionRef = useRef(0);
  const beginPromiseRef = useRef<{ field: MetadataField; promise: Promise<boolean> } | null>(null);
  const finishPromiseRef = useRef<Promise<boolean> | null>(null);
  const latestDraftRef = useRef<MetadataValue | null>(null);
  const originalValueRef = useRef<MetadataValue | null>(null);
  const initialDraftRef = useRef<MetadataValue | null>(null);
  const latestRef = useRef<MetadataLatest | null>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    latestRef.current = { item, data, itemPresentationKey, isSelected, readOnly, updateItemData, setItemEditing, editingField, draft, onEditingChange };
    latestDraftRef.current = draft;
  }, [data, draft, editingField, isSelected, item, itemPresentationKey, onEditingChange, readOnly, setItemEditing, updateItemData]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const beginEdit = useCallback((field: MetadataField) => {
    const pending = beginPromiseRef.current;
    if (pending) return pending.field === field ? pending.promise : Promise.resolve(false);
    const initial = latestRef.current;
    if (!initial || initial.readOnly || !initial.isSelected || !['title', 'caption'].includes(field)) return false;
    if (initial.editingField === field) return true;
    const ticket = ++sessionRef.current;
    const itemId = initial.item.id;
    const scopeKey = initial.itemPresentationKey;
    const promise = (async () => {
      if ((await finishActiveEditor()) === false) return false;
      const current = latestRef.current;
      if (!mountedRef.current || ticket !== sessionRef.current || !current || !canStartEdit(current, itemId, scopeKey)) return false;
      const { next, original } = metadataEditValues(current.data, field);
      originalValueRef.current = original;
      initialDraftRef.current = next;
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
    const current = latestRef.current;
    if (!current?.editingField) return true;
    const endEditing = (latest: MetadataLatest) => {
      setEditingField(null);
      latest.onEditingChange?.(null);
      latest.setItemEditing(false);
      setError('');
      return true;
    };
    if (current.readOnly) return endEditing(current);
    const session = sessionRef.current;
    const field = current.editingField;
    const value = latestDraftRef.current ?? current.draft;
    const baseline = originalValueRef.current;
    const stored = storedMetadataValue(current.data, field);
    if (sameValue(value, initialDraftRef.current) || sameValue(value, stored)) return endEditing(current);
    const draftError = metadataDraftError(field, value);
    if (draftError) {
      setError(draftError);
      return false;
    }

    if (changedElsewhere(stored, baseline, value)) {
      setError(CHANGED_ELSEWHERE);
      return false;
    }

    const { item: activeItem, itemPresentationKey: scopeKey, updateItemData: update } = current;
    const result = Promise.resolve().then(() => update(activeItem.id, (currentData: ItemData) => {
      const latest = latestRef.current;
      if (!mountedRef.current || latest?.readOnly || !isSameScope(latest, activeItem.id, scopeKey) || sessionRef.current !== session) return currentData;
      const liveValue = storedMetadataValue(currentData, field);
      if (sameValue(liveValue, value) || changedElsewhere(liveValue, baseline, value)) return currentData;
      return field === 'title'
        ? setTableTitle(currentData, value)
        : setTableCaption(currentData, value);
    })).then(() => new Promise(resolve => requestAnimationFrame(resolve))).then(() => {
      const latest = latestRef.current;
      if (!mountedRef.current || !latest || !isSameScope(latest, activeItem.id, scopeKey)) return false;
      if (!sameValue(storedMetadataValue(latest.data, field), value)) {
        setError(CHANGED_ELSEWHERE);
        return false;
      }
      if (sessionRef.current === session) endEditing(latest);
      return true;
    }).catch(saveError => {
      const latest = latestRef.current;
      if (mountedRef.current && isSameScope(latest, activeItem.id, scopeKey) && sessionRef.current === session) setError(errorMessage(saveError, 'The table metadata could not be saved.'));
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

  const changeDraft = useCallback((value: MetadataValue, _height?: number, source?: string) => {
    // Measuring the editor can emit normalized content without a document edit.
    if (source === 'measure') return;
    latestDraftRef.current = value;
    setDraft(value);
    setError('');
  }, []);

  const { visible, title, caption, editing, titleDraft } = metadataViewState(field, data, draft, editingField === field && !readOnly);
  const triggerProps = { isSelected, readOnly, beginEdit };

  return <>
    {visible && field === 'title' && <div className="table-metadata-title" data-table-title>
      {editing
        ? <NoteRichEditor loading={<div className="table-metadata-title-text">{titleDraft}</div>} key={`${item.id}:table-title`} mode="table-title" itemPresentationKey={itemPresentationKey}
            value={draft ?? title} placeholder="New Table" editable onChange={changeDraft} onFinish={finishEdit} />
        : <MetadataTrigger field="title" className="table-metadata-title-text" label="Edit table title" {...triggerProps}>
          {title ? <SearchHighlightText value={title} query={searchQuery} mode="word" /> : <span className="table-metadata-placeholder">New Table</span>}
        </MetadataTrigger>}
    </div>}
    {visible && field === 'caption' && <div className="table-metadata-caption" data-table-caption>
      {editing
        ? <NoteRichEditor loading={<NoteContentView data={{ content: draft || caption }} />} key={`${item.id}:table-caption`} mode="table-caption" itemPresentationKey={itemPresentationKey}
            content={draft || caption} placeholder="Add a description" editable onChange={changeDraft} onFinish={finishEdit} />
        : <MetadataTrigger field="caption" className="table-metadata-caption-view" label="Edit table caption" {...triggerProps}>
          <NoteContentView data={{ content: caption }} searchQuery={searchQuery} />
        </MetadataTrigger>}
    </div>}
    {error && <div className="table-formula-error" role="alert">{error}</div>}
  </>;
}
