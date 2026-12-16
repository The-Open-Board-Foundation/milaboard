import { useState } from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { getMapSearchUrl, isValidMapLocation, MAX_MAP_LOCATION_LENGTH } from '../../../shared/domain/linkContent';
import { getItemDimensions } from '../../../shared/domain/itemGeometry';
import { ICON_SIZE } from '../../lib/uiScale';
import type { CardProps } from '../cardConfiguration';
import { getSetEditing, getUpdateItemData } from '../toolContext';
import { LinkCardView } from './linkViews';
import { ResizeGrabber } from '../shared';
import AttachedComments from '../../features/comments/AttachedComments';

function MapLocationEditor({ item, ctx }: CardProps) {
  const [location, setLocation] = useState(String(item.data.mapLocation || ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const setEditing = getSetEditing(ctx);

  return <form data-note-toolbar className="grid gap-2 p-3" onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!saving) setEditing(false);
    }}
    onSubmit={async event => {
      event.preventDefault();
      event.stopPropagation();
      const value = location.trim();
      if (!isValidMapLocation(value) || !value) {
        setError('Enter a place, address, or coordinates.');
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
    <label className="grid gap-1 text-sm font-medium">
      Map location
      <Input value={location} onChange={event => setLocation(event.currentTarget.value)}
        placeholder="Place, address, or coordinates" maxLength={MAX_MAP_LOCATION_LENGTH} autoFocus disabled={saving} />
    </label>
    {error && <span role="alert" className="text-xs text-danger-text">{error}</span>}
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      <Button type="submit" disabled={saving}>Save location</Button>
    </div>
  </form>;
}

function MapCardView({ item, ctx }: CardProps) {
  const location = String(item.data.mapLocation || '');
  const href = getMapSearchUrl(location);
  const { width, height } = ctx.getItemDimensions?.(item) || getItemDimensions(item);
  const editing = ctx.isEditing && !ctx.readOnly && !item.data.locked;
  return <article aria-label="Map card"
    className={`relative max-w-full rounded border border-edge bg-[var(--mila-card-bg)] text-[var(--mila-card-text)] ${ctx.isSelected ? 'mila-card-selected' : ''}`}
    style={{ width: ctx.isColumnCard || ctx.isUnsorted ? ctx.availableWidth ?? width : width, minHeight: height }}>
    {editing ? <MapLocationEditor key={item.id} item={item} ctx={ctx} /> : <>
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
