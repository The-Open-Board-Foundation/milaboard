import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { getMapSearchUrl, isValidMapLocation } from '../../shared/domain/linkContent';
import { getItemDimensions } from '../../shared/domain/itemGeometry';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardProps } from '../../frontend/tools/cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../../frontend/tools/toolContext';
import { useNestedBlankLinkEntry } from './useNestedBlankLinkEntry';
import { LinkCardView } from './linkViews';
import { ResizeGrabber } from '../../frontend/tools/shared';
import AttachedComments from '../../frontend/features/comments/AttachedComments';

const MAX_MAP_INPUT_LENGTH = 2048;
const COLUMN_MAP_PROMPT = 'Paste a link from Google Maps';

function getLocationFromInput(input: string) {
  const value = input.trim();
  if (!/^https?:\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.hostname === 'www.openstreetmap.org' && url.pathname === '/search') {
      return url.searchParams.get('query')?.trim() || '';
    }
    if (!['google.com', 'www.google.com', 'maps.google.com'].includes(url.hostname)) return '';
    const query = url.searchParams.get('query') || url.searchParams.get('q');
    const place = url.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
    return query?.trim() || (place ? decodeURIComponent(place.replaceAll('+', ' ')).trim() : '');
  } catch {
    return '';
  }
}

function MapLocationEditor({ item, ctx, compact = false, onCancel }: CardProps & { compact?: boolean; onCancel?: () => void }) {
  const [location, setLocation] = useState(String(item.data.mapLocation || ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const setEditing = getSetEditing(ctx);

  return <form data-note-toolbar className={compact ? 'mila-link-entry-row relative' : 'grid gap-2 p-3'} onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      if (!saving) {
        setLocation(String(item.data.mapLocation || ''));
        setError('');
        if (onCancel) onCancel();
        else setEditing(false);
      }
    }}
    onSubmit={async event => {
      event.preventDefault();
      event.stopPropagation();
      const value = getLocationFromInput(location);
      if (!isValidMapLocation(value) || !value) {
        setError('Enter a place, address, coordinates, or a full Maps link with a location.');
        return;
      }
      if (saving) return;
      setSaving(true);
      try {
        let matched = false;
        const saved: unknown = await getUpdateItemData(ctx)(item.id, current => {
          if (current.locked || current.mapLocation !== item.data.mapLocation) return current;
          matched = true;
          return { ...current, mapLocation: value, title: value, url: getMapSearchUrl(value) || '' };
        });
        if (!matched || saved === false) setError('The location could not be saved. The card may have changed.');
        else setEditing(false);
      } catch {
        setError('The location could not be saved.');
      } finally {
        setSaving(false);
      }
    }}>
    {compact ? <>
      <MapPin className="size-4 shrink-0 text-[var(--mila-card-placeholder)]" aria-hidden="true" />
      <input className="mila-link-entry-value bg-transparent outline-none placeholder:text-[var(--mila-card-placeholder)]"
        aria-label="Map location" aria-describedby={error ? `map-location-error-${item.id}` : undefined}
        value={location} onChange={event => { setLocation(event.currentTarget.value); setError(''); }}
        placeholder={COLUMN_MAP_PROMPT} maxLength={MAX_MAP_INPUT_LENGTH} autoFocus={ctx.isEditing} readOnly={saving} />
      {error && <span id={`map-location-error-${item.id}`} role="alert" className="absolute left-4 top-full z-raised mt-1 text-xs text-danger-text">{error}</span>}
    </> : <>
      <label className="grid gap-1 text-sm font-medium">
        Map location
        <Input value={location} onChange={event => setLocation(event.currentTarget.value)}
          placeholder="Place, address, coordinates, or Maps link" maxLength={MAX_MAP_INPUT_LENGTH} autoFocus disabled={saving} />
      </label>
      {error && <span role="alert" className="text-xs text-danger-text">{error}</span>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
        <Button type="submit" disabled={saving}>Save location</Button>
      </div>
    </>}
  </form>;
}

function MapCardView({ item, ctx }: CardProps) {
  const location = String(item.data.mapLocation || '');
  const href = getMapSearchUrl(location);
  const { width, height } = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const blankInColumn = Boolean(ctx.isColumnCard && !location.trim());
  const canEdit = !ctx.readOnly && !item.data.locked && !ctx.isPreview && !ctx.isTrashPreview;
  const editing = Boolean(ctx.isEditing && canEdit && (!blankInColumn || ctx.isSelected));
  const setEditing = getSetEditing(ctx);
  const restoreBlankFocus = useRef(false);
  const blankEntryRef = useRef<HTMLDivElement>(null);
  const blankEntry = useNestedBlankLinkEntry(blankEntryRef, blankInColumn && canEdit && !editing && !ctx.presentationActive && !ctx.isBeingDragged,
    Boolean(ctx.isSelected), ctx.itemPresentationKey || item.id, () => setEditing(true));

  useEffect(() => {
    if (blankInColumn && ctx.isEditing && !ctx.isSelected) setEditing(false);
  }, [blankInColumn, ctx.isEditing, ctx.isSelected, setEditing]);

  useLayoutEffect(() => {
    if (editing || !restoreBlankFocus.current) return;
    restoreBlankFocus.current = false;
    blankEntryRef.current?.focus({ preventScroll: true });
  }, [blankEntryRef, editing]);
  return <article aria-label="Map card"
    className={`relative max-w-full rounded border border-edge bg-[var(--mila-card-bg)] text-[var(--mila-card-text)] ${ctx.isSelected ? 'mila-card-selected' : ''}`}
    style={{ width: ctx.isColumnCard || ctx.isUnsorted ? ctx.availableWidth ?? width : width, minHeight: blankInColumn ? undefined : height }}>
    {blankInColumn ? (editing
      ? <MapLocationEditor key={item.id} item={item} ctx={ctx} compact onCancel={() => {
        restoreBlankFocus.current = true;
        setEditing(false);
      }} />
      : <div className="mila-link-entry-row" ref={blankEntryRef} {...blankEntry}>
        <MapPin className="size-4 shrink-0 text-[var(--mila-card-placeholder)]" aria-hidden="true" />
        <input disabled aria-label="Map location" placeholder={COLUMN_MAP_PROMPT}
          className="mila-link-entry-value pointer-events-none bg-transparent outline-none placeholder:text-[var(--mila-card-placeholder)]" />
      </div>)
      : editing ? <MapLocationEditor key={item.id} item={item} ctx={ctx} /> : <>
      <div className="flex items-center gap-3 p-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded bg-tool-green text-white"><MapPin aria-hidden="true" size={ICON_SIZE.lg} /></span>
        <div className="min-w-0">
          <div className="text-xs opacity-70">Map</div>
          <div className="break-words font-medium">{(location && (String(item.data.title || '') || location)) || 'Add a location'}</div>
        </div>
      </div>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" data-note-toolbar
        className="mx-3 mb-3 inline-flex min-h-8 items-center gap-1 rounded px-2 text-sm underline"
        onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}>
        Open in OpenStreetMap <ExternalLink size={ICON_SIZE.sm} aria-hidden="true" />
      </a>}
      {!location && !ctx.readOnly && !item.data.locked && <Button type="button" variant="ghost" className="mx-3 mb-2"
        onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); getSetEditing(ctx)(true); }}>
        Set location
      </Button>}
    </>}
    {ctx.isSelected && !ctx.readOnly && !item.data.locked && !ctx.isColumnCard && !editing && ctx.onResizeStart &&
      <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={event => ctx.onResizeStart?.(event, item)} />}
    {!ctx.isPreview && <AttachedComments item={item} ctx={ctx} />}
  </article>;
}

export function LinkOrMapCardView(props: CardProps) {
  return isValidMapLocation(props.item.data.mapLocation) ? <MapCardView {...props} /> : <LinkCardView {...props} />;
}
