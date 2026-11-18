import { useEffect, useRef, useState } from 'react';
import { getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { useLinkLabelContext } from './LabelContext';

export default function LinkLabelChips({ item, className = '', style = undefined, searchEnabled = true }: any) {
  const { labels, canEdit, renameLabel, searchContext: contextSearch, getLabelColor } = useLinkLabelContext();
  const searchContext = searchEnabled ? contextSearch : null;
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [editingSession, setEditingSession] = useState(0);
  const savingRef = useRef(false);
  const cancelRef = useRef(false);
  const sessionRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; sessionRef.current += 1; };
  }, []);
  const labelById = new Map<any, any>((Array.isArray(labels) ? labels : []).map(label => [label.id, label]));
  const chips = (Array.isArray(item?.data?.labels) ? item.data.labels : [])
    .map((id: any) => labelById.get(id))
    .filter(Boolean);
  const searchQuery = typeof searchContext?.query === 'string' ? searchContext.query.toLowerCase() : '';
  const isSearchMatch = (label: any) => searchContext?.labelId
    ? label.id === searchContext.labelId
    : Boolean(searchQuery && String(label.name || '').toLowerCase().includes(searchQuery));
  if (!chips.length) return null;

  const startEdit = (label: any) => {
    if (!canEdit || label.readOnly === true || typeof renameLabel !== 'function') return;
    sessionRef.current += 1;
    setEditingSession(sessionRef.current);
    cancelRef.current = false;
    setError('');
    setDraft(label.name);
    setEditingId(label.id);
  };
  const finishEdit = async (label: any, save: any, session: any) => {
    if (session !== sessionRef.current) return;
    if (!save) { sessionRef.current += 1; cancelRef.current = false; setEditingId(null); setError(''); return; }
    if (savingRef.current) return;
    const name = draft.trim();
    if (!name || name.length > 30) { setError('Use a label name with 1 to 30 characters.'); return; }
    if (name === label.name) { setEditingId(null); return; }
    if (!canEdit || label.readOnly === true || typeof renameLabel !== 'function') { setError('This label can no longer be changed.'); return; }
    savingRef.current = true;
    try {
      const succeeded = await renameLabel(label, name);
      if (!mountedRef.current || session !== sessionRef.current) return;
      if (succeeded === false) { setError('Could not rename this label. Try again.'); return; }
      setEditingId(null);
      setError('');
    } catch (actionError: any) {
      if (mountedRef.current && session === sessionRef.current) setError(actionError?.message || 'Could not rename this label. Try again.');
    } finally { savingRef.current = false; }
  };

  return <div className={`mila-link-label-chips ${className}`} style={style} aria-label="Labels" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    {chips.map((label: any) => {
      const searchMatch = isSearchMatch(label);
      const searchClass = searchMatch ? ' mila-link-label-chip-search-match' : '';
      const searchAttribute = searchMatch ? 'true' : undefined;
      const displayColor = getLabelColor?.(label) || label.color;
      return editingId === label.id && canEdit && label.readOnly !== true
      ? <input key={label.id} autoFocus aria-label={`Rename ${label.name}`} data-search-highlight={searchAttribute} className={`mila-link-label-chip mila-link-label-chip-edit${searchClass}`} style={{ backgroundColor: displayColor, color: getNoteForegroundColor(displayColor) || '#ffffff' }} value={draft} maxLength={30}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => { if (cancelRef.current) { cancelRef.current = false; return; } void finishEdit(label, true, editingSession); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelRef.current = true; void finishEdit(label, false, editingSession); }
        }}
      />
        : canEdit && label.readOnly !== true
        ? <button key={label.id} type="button" data-search-highlight={searchAttribute} className={`mila-link-label-chip${searchClass}`} aria-label={`Rename label ${label.name}`} title="Rename label" style={{ backgroundColor: displayColor, color: getNoteForegroundColor(displayColor) || '#ffffff' }} onClick={() => startEdit(label)}>{label.name}</button>
        : <span key={label.id} data-search-highlight={searchAttribute} className={`mila-link-label-chip${searchClass}`} style={{ backgroundColor: displayColor, color: getNoteForegroundColor(displayColor) || '#ffffff' }}>{label.name}</span>;
    })}
    {error && <span className="mila-link-label-error" role="alert">{error}</span>}
  </div>;
}
