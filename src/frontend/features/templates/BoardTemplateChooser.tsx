import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button, Checkbox, Input } from '@the-open-board-foundation/milaboard-design/react';
import { belongsToCategory, type TemplateCategory, type TemplateMetadata } from './boardTemplates';

type BoardTemplateChooserProps = {
  open: boolean;
  templates?: readonly TemplateMetadata[];
  categories?: readonly TemplateCategory[];
  selectedTemplateId?: string | null;
  onSelectTemplate?: (id: string | null) => void;
  keepExampleContent?: boolean;
  onKeepExampleContentChange?: (value: boolean) => void;
  onApply?: () => void;
  onClose?: () => void;
  applying?: boolean;
  disabled?: boolean;
  error?: string;
  onLoadCatalog?: () => void;
  catalogLoading?: boolean;
  catalogError?: string;
  customTemplatesLoading?: boolean;
  customTemplatesError?: string;
  customPreviewLoading?: boolean;
  customPreviewError?: string;
  onRetryCustomTemplates?: () => void;
  onRetryCustomPreview?: () => void;
};

const EMPTY_LIST = [] as const;
const ROW_CLASS = 'flex min-h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-ui-xs px-2.5 py-1 text-left text-ui-md hover:bg-hover-soft';
const CHOICE_SELECTOR = 'button[data-template-choice]:enabled';

export default function BoardTemplateChooser({
  open, templates = EMPTY_LIST, categories = EMPTY_LIST, selectedTemplateId = null, onSelectTemplate,
  onClose, applying = false, disabled = false, onLoadCatalog, catalogLoading, catalogError,
  customTemplatesLoading, customTemplatesError, onRetryCustomTemplates, ...footer
}: BoardTemplateChooserProps) {
  const [showMore, setShowMore] = useState(false);
  const [categoryId, setCategoryId] = useState<TemplateCategory['id'] | null>(null);
  const [query, setQuery] = useState('');
  const panelRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const nextFocus = useRef<'search' | 'first' | 'more' | TemplateCategory['id'] | null>(null);
  const visible = open && !disabled;
  const search = query.trim().toLocaleLowerCase();
  const category = categories.find(entry => entry.id === categoryId);
  const quickTemplates = useMemo(() => templates.filter(template => template.quick), [templates]);
  const matches = useMemo(() => {
    if (!search) return [];
    const words = search.match(/[\p{L}\p{N}]+/gu) ?? [search];
    const names = new Map(categories.map(entry => [entry.id, entry.name]));
    return templates.filter(template => {
      const topics = [template.category, ...(template.tags ?? [])].map(id => names.get(id));
      const text = [template.name, template.description, ...topics].join(' ').toLocaleLowerCase();
      return words.every(word => text.includes(word));
    });
  }, [categories, search, templates]);
  const categoryTemplates = categoryId ? templates.filter(template => belongsToCategory(template, categoryId)) : EMPTY_LIST;
  const selectedTemplate = templates.find(template => template.id === selectedTemplateId);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!visible || !panel) return;
    const opener = document.activeElement;
    if (opener === document.body || (opener instanceof HTMLElement && opener.matches('[data-board-surface]'))) {
      panel.querySelector<HTMLElement>(CHOICE_SELECTOR)?.focus({ preventScroll: true });
    }
    return () => {
      if (!panel.contains(document.activeElement) && document.activeElement !== document.body) return;
      queueMicrotask(() => {
        if (document.activeElement !== document.body || panel.isConnected) return;
        const target = opener instanceof HTMLElement && opener !== document.body && opener.isConnected
          ? opener : document.querySelector<HTMLElement>('[data-board-surface]');
        target?.focus({ preventScroll: true });
      });
    };
  }, [visible]);

  useLayoutEffect(() => {
    const intent = nextFocus.current;
    if (!intent) return;
    nextFocus.current = null;
    const list = listRef.current;
    if (list) list.scrollTop = 0;
    const target = intent === 'search' ? searchRef.current : intent === 'first' ? list?.querySelector<HTMLElement>(CHOICE_SELECTOR)
      : intent === 'more' ? moreRef.current : list?.querySelector<HTMLElement>(`[data-template-category="${intent}"]`);
    (target ?? backRef.current)?.focus({ preventScroll: true });
    if (target && list?.contains(target)) target.scrollIntoView({ block: 'nearest' });
  }, [categoryId, showMore]);

  const openMore = () => {
    nextFocus.current = 'search';
    setShowMore(true);
    onLoadCatalog?.();
  };
  const openCategory = (id: TemplateCategory['id']) => {
    nextFocus.current = 'first';
    setCategoryId(id);
  };
  const goBack = () => {
    setQuery('');
    if (categoryId) {
      nextFocus.current = categoryId;
      setCategoryId(null);
    } else {
      nextFocus.current = 'more';
      setShowMore(false);
    }
  };

  const handleKeys = (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation();
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (applying || event.repeat) return;
      if (query) {
        setQuery('');
        searchRef.current?.focus({ preventScroll: true });
      } else if (showMore) goBack();
      else onClose?.();
      return;
    }
    if (!(event.target instanceof HTMLElement) || !event.target.matches(CHOICE_SELECTOR)) return;
    const controls = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>(CHOICE_SELECTOR) ?? []);
    const index = controls.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = event.key === 'ArrowDown' ? Math.min(index + 1, controls.length - 1)
      : event.key === 'ArrowUp' ? Math.max(index - 1, 0)
        : event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    controls[next]?.focus();
  };

  if (!visible) return null;

  const choices = (entries: readonly TemplateMetadata[]) => entries.map(template => (
    <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />
  ));
  const browsedChoices = () => {
    if (search) {
      if (matches.length) return choices(matches);
      if (!catalogLoading && !customTemplatesLoading && !catalogError) {
        return <p role="status" className="px-2.5 py-2 text-ui-sm opacity-70">No templates match your search.</p>;
      }
      return null;
    }
    if (categoryId) return choices(categoryTemplates);
    return categories.map(entry => (
      <Button key={entry.id} type="button" disabled={applying} data-template-choice data-template-category={entry.id}
        className={ROW_CLASS} onClick={() => openCategory(entry.id)}>
        {entry.name}
        <span className="flex items-center gap-1 opacity-65">
          {entry.loading ? 'Loading…' : entry.count}<span aria-hidden="true">›</span>
        </span>
      </Button>
    ));
  };

  return (
    <section ref={panelRef} role="dialog" aria-labelledby="board-template-title"
      className="mila-popover-enter fixed bottom-4 right-4 z-dialog flex max-h-[calc(100dvh-32px)] w-[min(calc(288px*var(--mila-ui-scale)),calc(100vw-32px))] flex-col overflow-hidden rounded-ui-lg border"
      style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text-heading)', borderColor: 'var(--mila-edge)', boxShadow: 'var(--mila-ctx-shadow)' }}
      onPointerDown={event => event.stopPropagation()} onKeyDown={handleKeys}>
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-3">
        {showMore && <Button ref={backRef} type="button" onClick={goBack} disabled={applying}
          aria-label={categoryId ? 'Back to categories' : 'Back to quick templates'}
          className="shrink-0 rounded px-1 text-ui-sm hover:bg-hover-soft">‹ Back</Button>}
        <h2 id="board-template-title" className="min-w-0 flex-1 text-ui-md font-semibold">
          {showMore ? category?.name || (categoryId === 'custom' ? 'Your custom templates' : 'More templates') : 'Choose a template'}
        </h2>
        <Button type="button" aria-label="Close template chooser" onClick={onClose} disabled={applying}
          className="shrink-0 cursor-pointer rounded px-1 text-base leading-none opacity-65 hover:opacity-100">×</Button>
      </header>

      {showMore && <div className="shrink-0 px-4 pb-2">
        <Input ref={searchRef} type="search" aria-label="Search templates" placeholder="Search templates" value={query}
          onChange={event => {
            setQuery(event.target.value);
            if (listRef.current) listRef.current.scrollTop = 0;
          }} maxLength={100} disabled={applying}
          className="h-9.75 w-full rounded-ui-sm border border-edge bg-transparent px-2 text-ui-sm" />
      </div>}

      <div ref={listRef} role="group" aria-label={showMore ? 'Browse templates' : 'Quick template choices'}
        className={`min-h-0 space-y-0.5 overflow-y-auto overscroll-contain px-3 py-1 ${showMore ? 'h-61' : ''}`}>
        {showMore ? <>
          {browsedChoices()}
          {catalogLoading && <p role="status" className="px-2.5 py-1 text-ui-xs opacity-70">Loading more templates…</p>}
          {catalogError && <CatalogError message={catalogError} retry={onLoadCatalog} disabled={applying} />}
          {(categoryId === 'custom' || search) && customTemplatesLoading &&
            <p role="status" className="px-2.5 py-1 text-ui-xs opacity-70">Loading custom templates…</p>}
          {(categoryId === 'custom' || search) && customTemplatesError &&
            <CatalogError message={customTemplatesError} retry={onRetryCustomTemplates} disabled={applying} />}
          {categoryId === 'custom' && !search && !customTemplatesLoading && !customTemplatesError && categoryTemplates.length === 0 &&
            <p className="px-2.5 py-1 text-ui-xs opacity-70">No custom templates are available.</p>}
        </> : <>
          <Button type="button" disabled={applying} aria-pressed={!selectedTemplateId} onClick={() => onSelectTemplate?.(null)}
            data-template-choice className={ROW_CLASS} style={{ backgroundColor: !selectedTemplateId ? 'var(--mila-hover-soft)' : undefined }}>
            Empty board
          </Button>
          {choices(quickTemplates)}
          <Button ref={moreRef} type="button" disabled={applying} data-template-choice onClick={openMore} className={ROW_CLASS}>
            More templates… <span aria-hidden="true">›</span>
          </Button>
        </>}
      </div>

      <ChooserFooter {...footer} selectedTemplate={selectedTemplate} onClose={onClose} applying={applying} disabled={disabled} />
    </section>
  );
}

function CatalogError({ message, retry, disabled }: { message: string; retry?: () => void; disabled: boolean }) {
  return <div className="px-2.5 py-1 text-ui-xs text-danger-text">
    <p role="alert">{message}</p>
    <Button type="button" onClick={retry} disabled={disabled} className="underline">Retry</Button>
  </div>;
}

function ChooserFooter({
  selectedTemplate, keepExampleContent = false, onKeepExampleContentChange, onApply, onClose, applying, disabled,
  error, customPreviewLoading, customPreviewError, onRetryCustomPreview
}: Pick<BoardTemplateChooserProps, 'keepExampleContent' | 'onKeepExampleContentChange' | 'onApply' | 'onClose' | 'error'
  | 'customPreviewLoading' | 'customPreviewError' | 'onRetryCustomPreview'> & {
    selectedTemplate?: TemplateMetadata; applying: boolean; disabled: boolean
  }) {
  const canApply = !applying && !disabled;
  const selectedIsCustom = Boolean(selectedTemplate?.customBoardId);
  const applyDisabled = !canApply || (selectedIsCustom && (customPreviewLoading || Boolean(customPreviewError)));
  return (
    <footer className="shrink-0 px-4 pb-3.5 pt-2.5">
      <Button type="button" disabled={applyDisabled}
        onClick={selectedTemplate ? onApply : onClose}
        className="h-9 w-full cursor-pointer rounded-ui-xs bg-accent px-3 text-ui-md font-semibold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50">
        {applying ? 'Applying…' : selectedTemplate ? 'Use this template' : 'Continue'}
      </Button>
      {!selectedIsCustom && <label className={`mt-2.5 flex items-center justify-center gap-2 text-ui-xs ${selectedTemplate ? 'cursor-pointer opacity-80' : 'opacity-45'}`}>
        <Checkbox checked={keepExampleContent} onChange={event => onKeepExampleContentChange?.(event.target.checked)}
          disabled={!selectedTemplate || !canApply} />
        <span>Keep example content</span>
      </label>}
      {selectedIsCustom && customPreviewLoading && <p role="status" className="mt-1.5 text-center text-ui-xs opacity-70">Loading preview…</p>}
      {selectedIsCustom && customPreviewError && <div className="mt-1.5 text-center"><CatalogError message={customPreviewError} retry={onRetryCustomPreview} disabled={applying} /></div>}
      {error && <p role="alert" className="mt-1.5 text-center text-ui-xs text-danger-text">{error}</p>}
    </footer>
  );
}

function TemplateChoice({ template, selected, onSelect, disabled }: {
  template: TemplateMetadata;
  selected: boolean;
  onSelect?: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <Button type="button" disabled={disabled} aria-pressed={selected} title={template.description} aria-description={template.description}
      onClick={() => onSelect?.(template.id)} data-template-choice className={ROW_CLASS}
      style={{ backgroundColor: selected ? 'var(--mila-hover-soft)' : undefined }}>
      <span>{template.name}</span>
      {template.topPick && <span className="shrink-0 text-ui-xs opacity-70">Top pick</span>}
    </Button>
  );
}
