import { createPortal } from 'react-dom';
import { personName } from './personName';

const MENU_WIDTH = 320;

const MENU_MAX_HEIGHT = 310;

function currentScale() {
  if (typeof document === 'undefined') return 1;
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mila-ui-scale'));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function placeMenu(coords: any, scale: any) {
  const width = Math.min(MENU_WIDTH * scale, Math.max(0, window.innerWidth - 16));
  const height = Math.min(MENU_MAX_HEIGHT * scale, Math.max(0, window.innerHeight - 16));
  const left = Math.max(8, Math.min(coords.left, window.innerWidth - width - 8));
  const below = coords.bottom + 6;
  const top = below + height <= window.innerHeight - 8
    ? below
    : Math.max(8, coords.top - height - 6);
  return { left, top, width, maxHeight: height };
}

export function MentionSuggestionPopup({ id, state, people, loading, error, activeIndex, onChoose, onInvite, onMove, hasMore, canInvite }: any) {
  const enabled = people.filter((person: any) => person.canMention === true);
  const notShared = people.filter((person: any) => person.canMention !== true);
  const scale = currentScale();
  const style = placeMenu(state.coords, scale);
  const itemStyle = { minHeight: 50 * scale };
  const label = (person: any) => personName(person) || 'Board member';

  return createPortal(
    <div
      id={id}
      className="fixed z-menu overflow-x-hidden overflow-y-auto rounded-md border border-menu-border bg-menu text-menu-text shadow-xl"
      style={style}
      role="listbox"
      aria-label="Mention suggestions"
      data-note-mention-listbox
      data-note-toolbar
      onMouseDown={event => event.preventDefault()}
      onKeyDown={event => event.stopPropagation()}
    >
      {loading && <div className="px-3 py-2 text-sm text-menu-muted" role="status">Searching…</div>}
      {error && <div className="px-3 py-2 text-sm text-menu-muted" role="status">Suggestions are unavailable.</div>}
      {!loading && !error && enabled.map((person: any, index: any) => (
        <div
          key={person.userId}
          id={`${id}-option-${person.userId}`}
          className={`flex w-full cursor-pointer items-center gap-2 px-3 text-sm ${index === activeIndex ? 'bg-menu-hover' : ''}`}
          style={itemStyle}
          role="option"
          aria-selected={index === activeIndex}
          onMouseEnter={() => onMove(index)}
          onClick={() => onChoose(person)}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-chip text-xs font-medium" aria-hidden="true">
            {(person.firstName || person.lastName || '?').slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 truncate">{label(person)}</span>
        </div>
      ))}
      {!loading && !error && notShared.length > 0 && (
        <div className="border-t border-menu-border" role="group" aria-label="Not sharing this board">
          <div className="px-3 py-2 text-xs text-menu-muted">Not sharing this board</div>
          {notShared.map((person: any) => (
            <div key={person.userId} className="flex items-center gap-2 px-3 py-1.5 text-sm text-menu-muted" style={itemStyle} aria-disabled={!canInvite}>
              <span className="min-w-0 flex-1 truncate">{label(person)}</span>
              {canInvite && <button type="button" className="shrink-0 text-xs text-accent hover:underline" onClick={() => onInvite()}>Invite</button>}
            </div>
          ))}
        </div>
      )}
      {hasMore && <div className="sr-only">More suggestions are available. Type to narrow the list.</div>}
    </div>,
    document.body
  );
}
