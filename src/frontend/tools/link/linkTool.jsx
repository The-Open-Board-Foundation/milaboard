import { useEffect, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';

import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

const LinkPreview = ({ item, ctx }) => {
  const { isSelected, updateItemData, onResizeStart, onLinkStart, isColumnCard, readOnly } = ctx;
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
    // Do not proxy arbitrary URLs through the server. This keeps link cards
    // from turning into a server-side request forgery primitive.
    updateItemData(item.id, {
      ...item.data,
      url,
      title: parsed.hostname.replace(/^www\./, ''),
      description: '',
      image: '',
      icon: '',
      siteName: parsed.hostname.replace(/^www\./, '')
    });
    setIsEditing(false);
    setIsLoading(false);
  };

  useEffect(() => {
    if (isEditing) inputRef.current?.focus();
  }, [isEditing]);

  useEffect(() => {
    if (ctx.isEditing && !readOnly) setIsEditing(true);
  }, [ctx.isEditing, readOnly]);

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

  if (!readOnly && (isEditing || !item.data.url)) {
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

  const parsedItemUrl = (() => {
    try {
      const candidate = new URL(item.data.url);
      return ['http:', 'https:'].includes(candidate.protocol) ? candidate : null;
    } catch {
      return null;
    }
  })();
  const safeUrl = parsedItemUrl?.href || '';
  const hostname = parsedItemUrl?.hostname.replace(/^www\./, '') || '';
  const safeAssetUrl = (value) => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const candidate = new URL(String(value || ''), window.location.origin);
      return ['http:', 'https:'].includes(candidate.protocol) ? candidate.href : '';
    } catch {
      return '';
    }
  };
  const imageUrl = safeAssetUrl(item.data.image);
  const iconUrl = safeAssetUrl(item.data.icon);
  const siteName = item.data.siteName || hostname;
  return (
    <div className={`relative group overflow-hidden border shadow-sm ${isSelected ? 'border-white shadow-lg' : ''}`} style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)' }}>
      <a
        href={safeUrl || undefined}
        target="_blank"
        rel="noreferrer"
        className="block"
        // Let pointer-down bubble to the board so the card can be selected or
        // dragged. The browser still opens the URL only on a real click.
        onClick={(event) => event.stopPropagation()}
      >
        {imageUrl ? (
          <img src={imageUrl} alt="" className="block h-[148px] w-full object-cover bg-white" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
        ) : (
          <div className="flex h-[92px] items-center justify-center bg-white text-4xl font-bold text-red-500"><Link2 size={42} /></div>
        )}
        <div className="px-4 py-3" style={{ backgroundColor: 'var(--mila-card-bg)' }}>
          <div className="mb-1 flex items-center gap-2 truncate text-[11px]" style={{ color: 'var(--mila-card-placeholder)' }}>
            {iconUrl ? <img src={iconUrl} alt="" className="h-3 w-3" /> : <Link2 size={12} />}
            <span className="truncate">{siteName}</span>
          </div>
          <div className="truncate text-sm font-semibold text-orange-400">{item.data.title || hostname}</div>
          {item.data.description && <p className="mt-2 line-clamp-3 text-xs leading-4" style={{ color: 'var(--mila-card-text)' }}>{item.data.description}</p>}
        </div>
      </a>
      {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
      {isSelected && onLinkStart && !readOnly && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {!readOnly && isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setIsEditing(true); }}>Edit</button>}
      {!readOnly && !isEditing && !isColumnCard && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event) => onResizeStart(event, item)} />}
    </div>
  );
};

export class LinkTool extends BoardTool {
  constructor() { super('link', 'Link', <Link2 size={20} />); }

  getInitialData() {
    return { url: '', title: '', description: '', image: '', icon: '', siteName: '', width: 288, height: 72 };
  }

  onDoubleClick(item, ctx) { ctx.setEditing(true); }

  render(item, ctx) { return <LinkPreview item={item} ctx={ctx} />; }
}
