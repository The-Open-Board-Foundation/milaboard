import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Search, SquareStack, X } from 'lucide-react';
import { getSearchResultLabel, searchBoardItems } from '../lib/search.js';
import { getBoardIcon } from '../lib/boardOptions.js';
import { DEFAULT_BOARD_COLOR } from '../lib/colors.js';

const icons = { note: FileText, column: SquareStack };

export default function SearchPalette({ items, onClose, onChoose }) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const results = useMemo(() => searchBoardItems(items, query), [items, query]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => setActiveIndex(0), [query]);

  const choose = (index) => {
    const result = results[index];
    if (result) onChoose(result.item);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/25" onPointerDown={onClose}>
      <div
        className="mx-auto mt-16 w-[min(560px,calc(100vw-32px))] overflow-hidden rounded-lg border shadow-2xl"
        style={{ backgroundColor: 'var(--mila-column-bg)', borderColor: 'var(--mila-column-card-border)' }}
        role="dialog"
        aria-modal="true"
        aria-label="Search this board"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b px-4" style={{ borderColor: 'var(--mila-column-card-border)' }}>
          <Search size={19} style={{ color: 'var(--mila-board-node-count)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((index) => Math.min(index + 1, results.length - 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((index) => Math.max(index - 1, 0)); }
              if (event.key === 'Enter') { event.preventDefault(); choose(activeIndex); }
            }}
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            style={{ color: 'var(--mila-text-primary)' }}
            placeholder="Search notes, boards, and columns…"
            aria-label="Search query"
          />
          <button onClick={onClose} className="rounded p-1 opacity-60 hover:opacity-100" aria-label="Close search"><X size={18} /></button>
        </div>

        <div className="max-h-[min(420px,60vh)] overflow-y-auto p-2">
          {!query.trim() ? (
            <p className="px-3 py-8 text-center text-sm" style={{ color: 'var(--mila-board-node-count)' }}>Start typing to search this board</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm" style={{ color: 'var(--mila-board-node-count)' }}>No results for “{query}”</p>
          ) : results.map(({ item, text }, index) => {
            const isBoard = item.type === 'board' || item.type === 'shortcut';
            const Icon = isBoard ? getBoardIcon(item.data?.icon) : (icons[item.type] || FileText);
            return (
              <button
                key={item.id}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left"
                style={{ backgroundColor: index === activeIndex ? 'var(--mila-column-card-bg)' : 'transparent' }}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                {isBoard ? (
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/90 shadow-sm"
                    style={{ backgroundColor: item.data?.color || DEFAULT_BOARD_COLOR }}
                  >
                    <Icon size={17} fill="currentColor" />
                  </span>
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                    <Icon size={18} style={{ color: 'var(--mila-board-node-count)' }} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: 'var(--mila-text-primary)' }}>{getSearchResultLabel(item)}</span>
                  <span className="block truncate text-xs" style={{ color: 'var(--mila-board-node-count)' }}>{item.type} · {text}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="border-t px-4 py-2 text-[11px]" style={{ borderColor: 'var(--mila-column-card-border)', color: 'var(--mila-board-node-count)' }}>↑↓ Navigate · Enter Select · Esc Close</div>
      </div>
    </div>
  );
}
