import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { CALLOUT_EMOJI_CATALOG, getEmojiWithSkinTone } from '../../../shared/domain/emojiCatalog';
import './CalloutIconPicker.css';
import { ICON_SIZE } from '../../lib/uiScale';

const CATEGORIES = [
  ['frequent', 'Frequently used'],
  ['Smileys & Emotion', 'Smileys & Emotions'],
  ['People & Body', 'People & Body'],
  ['Animals & Nature', 'Animals & Nature'],
  ['Food & Drink', 'Food & Drink'],
  ['Travel & Places', 'Travel & Places'],
  ['Activities', 'Activities'],
  ['Objects', 'Objects'],
  ['Symbols', 'Symbols'],
  ['Flags', 'Flags']
];
const RECENT_DEFAULTS = ['👍', '👎', '😀', '😊', '😞', '😍', '🤔', '🙂'];
const TONES = ['', '🏻', '🏼', '🏽', '🏾', '🏿'];
const TONE_NAMES = ['Default skin tone', 'Light skin tone', 'Medium-light skin tone', 'Medium skin tone', 'Medium-dark skin tone', 'Dark skin tone'];
const TONE_SET = new Set<any>(TONES);
const EMOJI_BY_VALUE = new Map<any, any>(CALLOUT_EMOJI_CATALOG.map(entry => [entry.emoji, entry]));
const BASE_EMOJI_CATALOG = CALLOUT_EMOJI_CATALOG.filter(entry => entry.isBase);
const readJson = (key: any, validate: any, fallback: any) => {
  try { const value = JSON.parse(localStorage.getItem(key) as string); return validate(value) ? value : fallback; } catch { return fallback; }
};
const isRecentList = (value: any) => Array.isArray(value) && value.length <= 8 && value.every(emoji => typeof emoji === 'string' && EMOJI_BY_VALUE.has(emoji));
const withTone = (emoji: any, tone: any) => getEmojiWithSkinTone(emoji, tone) || emoji;

export default function EmojiPicker({ anchor, selectedIcon, onSelect, onClose, ariaLabel = 'Choose an emoji', storagePrefix = 'mila:emoji', variant = 'full' }: any) {
  const rootRef = useRef<any>(null);
  const searchRef = useRef<any>(null);
  const categoryRefs = useRef(new Map<any, any>());
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState(() => readJson(`${storagePrefix}-skin-tone`, (value: any) => TONE_SET.has(value), ''));
  const [recents, setRecents] = useState(() => readJson(`${storagePrefix}-recents`, isRecentList, RECENT_DEFAULTS));
  const [toneOptionsOpen, setToneOptionsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState('frequent');
  const [position, setPosition] = useState({ top: 16, left: 16, ready: false, side: 'right', arrowTop: 24 });
  const normalizedQuery = query.trim().toLocaleLowerCase('en');
  const filtered = useMemo(() => BASE_EMOJI_CATALOG.filter(entry => !normalizedQuery || entry.searchText.includes(normalizedQuery)), [normalizedQuery]);
  const visibleCategories = useMemo(() => CATEGORIES.map(([key, label]) => ({
    key,
    label,
    entries: key === 'frequent'
      ? (normalizedQuery
        ? (variant === 'compact' ? recents.map((emoji: any) => EMOJI_BY_VALUE.get(emoji)).filter((entry: any) => entry?.searchText.includes(normalizedQuery)) : [])
        : recents.map((emoji: any) => EMOJI_BY_VALUE.get(emoji)).filter(Boolean))
      : filtered.filter(entry => entry.category === key)
  })).filter(category => category.entries.length), [filtered, normalizedQuery, recents, variant]);

  useEffect(() => { if (position.ready) searchRef.current?.focus(); }, [position.ready]);

  useEffect(() => {
    const scrollRoot = rootRef.current?.querySelector('.callout-emoji-results');
    if (!scrollRoot) return undefined;
    let frame = 0;
    const updateActive = () => {
      const rootBox = scrollRoot.getBoundingClientRect();
      const marker = rootBox.top + 1;
      const sections = [...categoryRefs.current.entries()]
        .map(([key, node]) => ({ key, top: node.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top);
      const visibleSections = sections.filter(section => section.top <= marker);
      const visible = visibleSections[visibleSections.length - 1] || sections[0];
      if (visible) setActiveCategory(visible.key);
    };
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        updateActive();
      });
    };
    scrollRoot.addEventListener('scroll', onScroll, { passive: true });
    updateActive();
    return () => {
      scrollRoot.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [visibleCategories]);

  useEffect(() => {
    const place = () => {
      const box = rootRef.current?.getBoundingClientRect();
      const anchorBox = anchor?.getBoundingClientRect();
      if (!box || !anchorBox) return;
      const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mila-ui-scale')) || 1;
      const gap = (variant === 'compact' ? 4 : variant === 'reaction' ? 34.125 : 15) * scale;
      const pad = 16;
      let left = variant === 'compact' ? anchorBox.left : anchorBox.right + gap;
      if (variant !== 'compact' && left + box.width > innerWidth - pad) left = anchorBox.left - gap - box.width;
      left = Math.max(pad, Math.min(left, innerWidth - box.width - pad));
      const requestedTop = variant === 'compact' ? anchorBox.bottom + gap : anchorBox.top + anchorBox.height / 2 - box.height / 2;
      const top = Math.max(pad, Math.min(requestedTop, innerHeight - box.height - pad));
      const next: Record<string, any> = { top, left, ready: true, side: left < anchorBox.left ? 'left' : 'right', arrowTop: Math.max(14, Math.min(anchorBox.top + anchorBox.height / 2 - top, box.height - 14)) };
      setPosition((previous: any) => Object.keys(next).every(key => previous[key] === next[key]) ? previous : next);
    };
    place();
    const observer = new ResizeObserver(place);
    if (rootRef.current) observer.observe(rootRef.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [anchor, variant]);

  useEffect(() => {
    const onPointerDown = (event: any) => {
      if (!rootRef.current?.contains(event.target) && !anchor?.contains(event.target)) onClose?.('outside');
    };
    const onKeyDown = (event: any) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      onClose?.('escape');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => { document.removeEventListener('pointerdown', onPointerDown, true); document.removeEventListener('keydown', onKeyDown, true); };
  }, [anchor, onClose]);

  const choose = (emoji: any) => {
    const next = [emoji, ...recents.filter((item: any) => item !== emoji)].slice(0, 8);
    setRecents(next);
    try { localStorage.setItem(`${storagePrefix}-recents`, JSON.stringify(next)); } catch { /* Storage can be unavailable in private contexts. */ }
    onSelect?.(emoji);
  };
  const changeTone = (nextTone: any) => {
    setTone(nextTone);
    setToneOptionsOpen(false);
    try { localStorage.setItem(`${storagePrefix}-skin-tone`, JSON.stringify(nextTone)); } catch { /* Storage can be unavailable in private contexts. */ }
  };
  const results = <div className="callout-emoji-results" aria-label="Emoji choices">
    {visibleCategories.map(category => <section key={category.key} data-category={category.key} ref={node => { if (node) categoryRefs.current.set(category.key, node); else categoryRefs.current.delete(category.key); }}>
      <h2>{category.label}</h2>
      <div className="callout-emoji-grid">
        {category.entries.map((entry: any) => {
          const emoji = withTone(entry.emoji, tone);
          return <button key={entry.emoji} type="button" className={selectedIcon === emoji ? 'is-selected' : ''} title={entry.name} aria-label={entry.name} aria-pressed={selectedIcon === emoji} onClick={() => choose(emoji)}>{emoji}</button>;
        })}
      </div>
    </section>)}
    {!visibleCategories.length && <p className="callout-emoji-empty">No emojis found</p>}
  </div>;

  return createPortal(
    <div ref={rootRef} className={`callout-emoji-picker callout-emoji-picker-${position.side || 'right'}${variant === 'compact' ? ' emoji-picker-compact' : ''}${variant === 'reaction' ? ' emoji-picker-reaction' : ''}`} data-note-toolbar role="dialog" aria-label={ariaLabel}
      style={({ top: position.top, left: position.left, '--picker-arrow-top': `${position.arrowTop || 24}px`, visibility: position.ready ? 'visible' : 'hidden' } as import('react').CSSProperties)}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {variant === 'compact' ? <>
        <div className="emoji-picker-compact-header">
          <div className="emoji-picker-compact-search">
            <Search aria-hidden="true" size={ICON_SIZE.md} />
            <input ref={searchRef} className="callout-emoji-search" type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search emojis" />
          </div>
          <div className="callout-emoji-tone">
            <button className="callout-emoji-tone-current" type="button" aria-expanded={toneOptionsOpen} onClick={() => setToneOptionsOpen(value => !value)}>
              <span>Change skin tone</span><span>{withTone('👍', tone)}</span>
            </button>
            {toneOptionsOpen && <div className="callout-emoji-tone-options" role="group" aria-label="Choose skin tone">
              {TONES.map((value, index) => <button key={value || 'default'} type="button" title={TONE_NAMES[index]} aria-label={TONE_NAMES[index]} aria-pressed={tone === value}
                onClick={() => changeTone(value)}>{withTone('👍', value)}</button>)}
            </div>}
          </div>
        </div>
        {results}
      </> : <>
      <div className="callout-emoji-sidebar">
        <nav className="callout-emoji-categories" aria-label="Emoji categories">
          {CATEGORIES.map(([key, label]) => {
            const disabled = normalizedQuery && !visibleCategories.some(category => category.key === key);
            return <button key={key} type="button" disabled={Boolean(disabled)} className={activeCategory === key ? 'is-active' : ''} onClick={() => {
              setActiveCategory(key);
              const results = rootRef.current?.querySelector('.callout-emoji-results');
              const section = categoryRefs.current.get(key);
              if (results && section) {
                const resultsBox = results.getBoundingClientRect();
                const sectionBox = section.getBoundingClientRect();
                results.scrollTo({ top: results.scrollTop + sectionBox.top - resultsBox.top, behavior: 'smooth' });
              }
            }} aria-current={activeCategory === key ? 'location' : undefined}>{label}</button>;
          })}
        </nav>
        <div className="callout-emoji-tone">
          <button className="callout-emoji-tone-current" type="button" aria-expanded={toneOptionsOpen} onClick={() => setToneOptionsOpen(value => !value)}>
            <span>{withTone('👍', tone)}</span><span>Change skin tone</span>
          </button>
          {toneOptionsOpen && <div className="callout-emoji-tone-options" role="group" aria-label="Choose skin tone">
            {TONES.map((value, index) => <button key={value || 'default'} type="button" title={TONE_NAMES[index]} aria-label={TONE_NAMES[index]} aria-pressed={tone === value}
              onClick={() => changeTone(value)}>{withTone('👍', value)}</button>)}
          </div>}
        </div>
        <input ref={searchRef} className="callout-emoji-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search emojis..." aria-label="Search emojis" />
      </div>
      {results}
      </>}
    </div>, document.body
  );
}
