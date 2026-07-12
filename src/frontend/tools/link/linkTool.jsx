import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Link2, LayoutTemplate, Menu, Pen, Rows3, Trash2, Type } from 'lucide-react';
import { AutoResizingTextarea } from '../../components/AutoResizingTextarea.jsx';
import { api } from '../../lib/api.js';
import { createId } from '../../../shared/id.js';
import { GRID_SIZE } from '../../lib/grid.js';
import { getBoxIntersection } from '../../lib/geometry.js';
import { getAdaptiveColor, DEFAULT_BOARD_COLOR } from '../../lib/colors.js';
import { getBoardIcon } from '../../lib/boardOptions.js';
import { strokePointsString } from '../../lib/strokes.js';
import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

const LinkPreview = ({ item, ctx }) => {
  const { isSelected, updateItemData, onResizeStart, onLinkStart } = ctx;
  const [isEditing, setIsEditing] = useState(!item.data.url);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const savePreview = async () => {
    const url = String(item.data.url || '').trim();
    if (!url) return;
    let parsed;
    try {
      parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only web links are supported.');
    } catch {
      setError('Enter a valid web address.');
      setIsEditing(true);
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      const preview = await api.post('/api/link-preview', { url });
      updateItemData(item.id, {
        ...item.data,
        url,
        ...preview,
        previewFetchedAt: Date.now()
      });
      setIsEditing(false);
    } catch (requestError) {
      // A link remains useful even when its remote page does not expose metadata.
      updateItemData(item.id, { ...item.data, url, title: parsed.hostname, description: '', previewFetchedAt: Date.now() });
      setError(requestError.message || 'Could not load a preview.');
      setIsEditing(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isEditing) inputRef.current?.focus();
  }, [isEditing]);

  useEffect(() => {
    if (ctx.isEditing) setIsEditing(true);
  }, [ctx.isEditing]);

  const onUrlChange = (event) => {
    setError('');
    updateItemData(item.id, {
      ...item.data,
      url: event.target.value,
      title: '',
      description: '',
      image: '',
      siteName: ''
    });
  };

  if (isEditing || !item.data.url) {
    return (
      <div className={`relative flex items-center gap-3 border shadow-sm ${isSelected ? 'border-white shadow-lg' : ''}`} style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)' }}>
        <Link2 size={17} className="ml-4 shrink-0" style={{ color: 'var(--mila-card-placeholder)' }} />
        <input
          ref={inputRef}
          value={item.data.url || ''}
          placeholder="Paste a link..."
          aria-label="Link URL"
          className="min-w-0 flex-1 bg-transparent py-4 pr-4 text-sm outline-none select-text placeholder:text-[var(--mila-card-placeholder)]"
          style={{ color: 'var(--mila-card-text)' }}
          onChange={onUrlChange}
          onBlur={savePreview}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
            if (event.key === 'Escape') { event.preventDefault(); setIsEditing(false); }
          }}
          onPointerDown={(event) => event.stopPropagation()}
        />
        {error && <span className="absolute left-4 top-full z-10 mt-1 text-xs text-red-400">{error}</span>}
      </div>
    );
  }

  const hostname = (() => { try { return new URL(item.data.url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const siteName = item.data.siteName || hostname;
  return (
    <div className={`relative group overflow-hidden border shadow-sm ${isSelected ? 'border-white shadow-lg' : ''}`} style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)' }}>
      <a
        href={item.data.url}
        target="_blank"
        rel="noreferrer"
        className="block"
        // Let pointer-down bubble to the board so the card can be selected or
        // dragged. The browser still opens the URL only on a real click.
        onClick={(event) => event.stopPropagation()}
      >
        {item.data.image ? (
          <img src={item.data.image} alt="" className="block h-[148px] w-full object-cover bg-white" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
        ) : (
          <div className="flex h-[92px] items-center justify-center bg-white text-4xl font-bold text-red-500"><Link2 size={42} /></div>
        )}
        <div className="px-4 py-3" style={{ backgroundColor: 'var(--mila-card-bg)' }}>
          <div className="mb-1 flex items-center gap-2 truncate text-[11px]" style={{ color: 'var(--mila-card-placeholder)' }}>
            {item.data.icon ? <img src={item.data.icon} alt="" className="h-3 w-3" /> : <Link2 size={12} />}
            <span className="truncate">{siteName}</span>
          </div>
          <div className="truncate text-sm font-semibold text-orange-400">{item.data.title || hostname}</div>
          {item.data.description && <p className="mt-2 line-clamp-3 text-xs leading-4" style={{ color: 'var(--mila-card-text)' }}>{item.data.description}</p>}
        </div>
      </a>
      {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
      {isSelected && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setIsEditing(true); }}>Edit</button>}
      {!isEditing && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event) => onResizeStart(event, item)} />}
    </div>
  );
};

export class LinkTool extends BoardTool {
  constructor() { super('link', 'Link', <Link2 size={20} />); }

  getInitialData() {
    return { url: '', title: '', description: '', image: '', icon: '', siteName: '', width: 272, height: 96 };
  }

  onDoubleClick(item, ctx) { ctx.setEditing(true); }

  render(item, ctx) { return <LinkPreview item={item} ctx={ctx} />; }
}


