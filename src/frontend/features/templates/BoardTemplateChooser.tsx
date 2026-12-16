import { useMemo, useState } from 'react';
import { Button, Checkbox, Input } from '@the-open-board-foundation/milaboard-design/react';

/** A local chooser. Selecting an entry only changes the canvas preview. */

type BoardTemplateChooserProps = { open: boolean, templates?: readonly any[], categories?: readonly any[], selectedTemplateId?: string|null, onSelectTemplate?: (id: string|null) => void, keepExampleContent?: boolean, onKeepExampleContentChange?: (value: boolean) => void, onApply?: () => void, onClose?: () => void, applying?: boolean, disabled?: boolean, error?: string, customTemplatesLoading?: boolean, customTemplatesError?: string, customPreviewLoading?: boolean, customPreviewError?: string, onRetryCustomTemplates?: () => void, onRetryCustomPreview?: () => void };

const EMPTY_LIST: readonly any[] = [];

export default function BoardTemplateChooser({
  open,
  templates = EMPTY_LIST,
  categories = EMPTY_LIST,
  selectedTemplateId = null,
  onSelectTemplate,
  keepExampleContent = false,
  onKeepExampleContentChange,
  onApply,
  onClose,
  applying = false,
  disabled = false,
  error = '',
  customTemplatesLoading,
  customTemplatesError,
  customPreviewLoading,
  customPreviewError,
  onRetryCustomTemplates,
  onRetryCustomPreview
}: BoardTemplateChooserProps) {
  const [showMore, setShowMore] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return [];
    const words = search.split(/\s+/u);
    const names = new Map(categories.map(category => [category.id, category.name]));
    return templates.filter(template => {
      const text = `${template.name} ${template.description || ''} ${names.get(template.category) || ''}`.toLocaleLowerCase();
      return words.every(word => text.includes(word));
    });
  }, [categories, search, templates]);
  const quickTemplates = useMemo(() => templates.filter(template => template.quick), [templates]);
  const selectedTemplate = templates.find(template => template.id === selectedTemplateId);

  if (!open || disabled) return null;

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="board-template-title"
      className="mila-popover-enter fixed bottom-5 right-5 z-dialog flex max-h-[min(calc(420px*var(--mila-ui-scale)),calc(100dvh-32px))] w-[min(calc(300px*var(--mila-ui-scale)),calc(100vw-32px))] flex-col overflow-hidden rounded-ui-lg border"
      style={{
        backgroundColor: 'var(--mila-surface)',
        color: 'var(--mila-text-heading)',
        borderColor: 'var(--mila-edge)',
        boxShadow: 'var(--mila-ctx-shadow)'
      }}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose?.();
        }
      }}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <h2 id="board-template-title" className="text-ui-lg font-semibold">Choose a template</h2>
        <Button type="button" aria-label="Close template chooser" onClick={onClose} className="cursor-pointer rounded px-1 text-base leading-none opacity-65 transition-opacity duration-fast hover:opacity-100 focus-visible:outline focus-visible:outline-2">
          ×
        </Button>
      </header>

      <div className="shrink-0 px-3 pb-2">
        <Input type="search" aria-label="Search templates" placeholder="Search templates"
          value={query} onChange={event => setQuery(event.target.value)} maxLength={100}
          className="w-full rounded-ui-sm border border-edge bg-transparent px-2 py-1 text-ui-sm" />
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-1">
        <Button
          type="button"
          disabled={applying}
          aria-pressed={!selectedTemplateId}
          onClick={() => onSelectTemplate?.(null)}
          data-template-choice
          className={`flex h-7 w-full cursor-pointer items-center rounded-ui-xs px-2.5 text-left text-ui-md transition-colors duration-fast ${!selectedTemplateId ? 'font-semibold' : 'opacity-90 hover:bg-hover-soft'}`}
          style={{ backgroundColor: !selectedTemplateId ? 'var(--mila-hover-soft)' : undefined }}
        >
          Empty board
        </Button>

        {search ? (
          matches.length ? matches.map(template => (
            <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />
          )) : <p role="status" className="px-2.5 py-2 text-ui-sm opacity-70">No templates match your search.</p>
        ) : showMore ? (
          <MoreTemplates
            templates={templates}
            categories={categories}
            activeCategory={activeCategory}
            selectedTemplateId={selectedTemplateId}
            applying={applying}
            customTemplatesLoading={customTemplatesLoading}
            customTemplatesError={customTemplatesError}
            onSelectTemplate={onSelectTemplate}
            onSelectCategory={setActiveCategory}
            onShowQuick={() => { setShowMore(false); setActiveCategory(null); }}
            onRetryCustomTemplates={onRetryCustomTemplates}
          />
        ) : <>
          {quickTemplates.map(template => (
            <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />
          ))}
          <Button type="button" disabled={applying} data-template-choice onClick={() => setShowMore(true)} className="mt-1 flex h-7 w-full cursor-pointer items-center justify-between rounded-ui-xs px-2.5 text-left text-ui-md opacity-70 transition-colors duration-fast hover:bg-hover-soft hover:opacity-100">
            <span>More templates…</span>
            <span aria-hidden="true">›</span>
          </Button>
        </>}
      </div>

      <ChooserFooter
        selectedTemplate={selectedTemplate}
        selectedTemplateId={selectedTemplateId}
        keepExampleContent={keepExampleContent}
        onKeepExampleContentChange={onKeepExampleContentChange}
        onApply={onApply}
        onClose={onClose}
        applying={applying}
        disabled={disabled}
        error={error}
        customPreviewLoading={customPreviewLoading}
        customPreviewError={customPreviewError}
        onRetryCustomPreview={onRetryCustomPreview}
      />
    </section>
  );
}

const categoryCountLabel = (category: any) => {
  if (category.loading) return 'Loading…';
  return Number.isSafeInteger(category.count) ? category.count : null;
};

function MoreTemplates({ templates, categories, activeCategory, selectedTemplateId, applying, customTemplatesLoading, customTemplatesError, onSelectTemplate, onSelectCategory, onShowQuick, onRetryCustomTemplates }: any) {
  return <>
    <Button type="button" disabled={applying} data-template-choice onClick={onShowQuick} className="flex h-7 w-full cursor-pointer items-center rounded-ui-xs px-2.5 text-left text-ui-sm opacity-70 transition-colors duration-fast hover:bg-hover-soft">
      ‹ Quick templates
    </Button>
    {activeCategory ? (
      <CategoryTemplates
        templates={templates.filter((template: any) => template.category === activeCategory)}
        isCustom={activeCategory === 'custom'}
        selectedTemplateId={selectedTemplateId}
        applying={applying}
        customTemplatesLoading={customTemplatesLoading}
        customTemplatesError={customTemplatesError}
        onSelectTemplate={onSelectTemplate}
        onBack={() => onSelectCategory(null)}
        onRetryCustomTemplates={onRetryCustomTemplates}
      />
    ) : categories.map((category: any) => (
      <Button key={category.id} type="button" disabled={applying} data-template-choice onClick={() => onSelectCategory(category.id)} className="flex h-7 w-full cursor-pointer items-center justify-between rounded-ui-xs px-2.5 text-left text-ui-md transition-colors duration-fast hover:bg-hover-soft">
        {category.name}<span className="flex items-center gap-1 opacity-60">{categoryCountLabel(category)}<span aria-hidden="true">›</span></span>
      </Button>
    ))}
  </>;
}

function CategoryTemplates({ templates, isCustom, selectedTemplateId, applying, customTemplatesLoading, customTemplatesError, onSelectTemplate, onBack, onRetryCustomTemplates }: any) {
  return <>
    <Button type="button" disabled={applying} data-template-choice onClick={onBack} className="h-7 w-full cursor-pointer rounded-ui-xs px-2.5 text-left text-ui-sm opacity-70 transition-colors duration-fast hover:bg-hover-soft">‹ Back to categories</Button>
    {isCustom && <p className="px-2.5 py-1 text-ui-2xs opacity-60">Custom templates are available to board owners only.</p>}
    {isCustom && customTemplatesLoading && <p role="status" className="px-2.5 py-1 text-ui-xs opacity-70">Loading custom templates…</p>}
    {isCustom && customTemplatesError && <div className="px-2.5 py-1 text-ui-xs text-danger-text"><p role="alert">{customTemplatesError}</p><Button type="button" onClick={onRetryCustomTemplates} disabled={applying} className="mt-1 underline">Retry</Button></div>}
    {templates.map((template: any) => <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />)}
    {isCustom && !customTemplatesLoading && !customTemplatesError && templates.length === 0 && <p className="px-2.5 py-1 text-ui-xs opacity-60">No custom templates are available.</p>}
  </>;
}

const applyButtonLabel = (applying: boolean, selectedTemplate: any) => {
  if (applying) return 'Applying…';
  return selectedTemplate ? 'Use this template' : 'Continue';
};

function ChooserFooter({ selectedTemplate, selectedTemplateId, keepExampleContent, onKeepExampleContentChange, onApply, onClose, applying, disabled, error, customPreviewLoading, customPreviewError, onRetryCustomPreview }: any) {
  const canApply = !applying && !disabled;
  const selectedIsCustom = Boolean(selectedTemplate?.customBoardId);
  const applyDisabled = !canApply || (selectedIsCustom && (customPreviewLoading || Boolean(customPreviewError)));
  return (
    <footer className="shrink-0 px-4 pb-3.5 pt-2.5">
      <Button
        type="button"
        disabled={applyDisabled}
        onClick={selectedTemplateId ? onApply : onClose}
        className="h-9 w-full cursor-pointer rounded-ui-xs px-3 text-ui-md font-semibold text-white transition-colors duration-fast hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
        style={{ backgroundColor: 'var(--mila-accent)' }}
      >
        {applyButtonLabel(applying, selectedTemplate)}
      </Button>
      {!selectedIsCustom && <label className={`mt-2.5 flex items-center justify-center gap-2 text-ui-xs ${selectedTemplate ? 'cursor-pointer opacity-80' : 'opacity-45'}`}>
        <Checkbox
          checked={keepExampleContent}
          onChange={event => onKeepExampleContentChange?.(event.target.checked)}
          disabled={!selectedTemplate || !canApply}
        />
        <span>Keep example content</span>
      </label>}
      {selectedIsCustom && customPreviewLoading && <p role="status" className="mt-1.5 text-center text-ui-xs opacity-70">Loading preview…</p>}
      {selectedIsCustom && customPreviewError && <div className="mt-1.5 text-center text-ui-xs text-danger-text"><p role="alert">{customPreviewError}</p><Button type="button" onClick={onRetryCustomPreview} disabled={applying} className="underline">Retry preview</Button></div>}
      {error && <p role="alert" className="mt-1.5 text-center text-ui-xs text-danger-text">{error}</p>}
    </footer>
  );
}

function TemplateChoice({ template, selected, onSelect, disabled = false }: any) {
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      title={template.description}
      aria-description={template.description}
      onClick={() => onSelect?.(template.id)}
      data-template-choice
      className={`flex h-7 w-full cursor-pointer items-center rounded-ui-xs px-2.5 text-left text-ui-md transition-colors duration-fast ${selected ? 'font-semibold' : 'opacity-90 hover:bg-hover-soft'}`}
      style={{ backgroundColor: selected ? 'var(--mila-hover-soft)' : undefined }}
    >
      {template.name}
    </Button>
  );
}
