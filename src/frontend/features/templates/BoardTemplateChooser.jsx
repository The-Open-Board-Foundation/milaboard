import { useMemo, useState } from 'react';

/** A local chooser. Selecting an entry only changes the canvas preview. */
/** @param {{ open: boolean, templates?: readonly any[], categories?: readonly any[], selectedTemplateId?: string|null, onSelectTemplate?: (id: string|null) => void, keepExampleContent?: boolean, onKeepExampleContentChange?: (value: boolean) => void, onApply?: () => void, onClose?: () => void, applying?: boolean, disabled?: boolean, error?: string, customTemplatesLoading?: boolean, customTemplatesError?: string, customPreviewLoading?: boolean, customPreviewError?: string, onRetryCustomTemplates?: () => void, onRetryCustomPreview?: () => void }} props */
export default function BoardTemplateChooser({
  open,
  templates = [],
  categories = [],
  selectedTemplateId = null,
  onSelectTemplate,
  keepExampleContent = false,
  onKeepExampleContentChange,
  onApply,
  onClose,
  applying = false,
  disabled = false,
  error = '',
  customTemplatesLoading = false,
  customTemplatesError = '',
  customPreviewLoading = false,
  customPreviewError = '',
  onRetryCustomTemplates,
  onRetryCustomPreview
}) {
  const [showMore, setShowMore] = useState(false);
  const [activeCategory, setActiveCategory] = useState(null);
  const quickTemplates = useMemo(() => templates.filter(template => template.quick), [templates]);
  const selectedTemplate = templates.find(template => template.id === selectedTemplateId);

  if (!open || disabled) return null;

  const canApply = !applying && !disabled;
  const categoryTemplates = activeCategory
    ? templates.filter(template => template.category === activeCategory)
    : [];
  const selectedIsCustom = Boolean(selectedTemplate?.customBoardId);
  const applyDisabled = !canApply || (selectedIsCustom && (customPreviewLoading || Boolean(customPreviewError)));

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="board-template-title"
      className="fixed bottom-3 right-3 z-[65] flex max-h-[min(calc(302px*var(--mila-ui-scale)),calc(100dvh-24px))] w-[min(calc(240px*var(--mila-ui-scale)),calc(100vw-24px))] flex-col overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border shadow-xl"
      style={{ backgroundColor: 'var(--mila-ctx-bg)', color: 'var(--mila-ctx-text)', borderColor: 'var(--mila-ctx-border)' }}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose?.();
        }
      }}
    >
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3" style={{ borderColor: 'var(--mila-ctx-border)' }}>
        <h2 id="board-template-title" className="text-[calc(13px*var(--mila-ui-scale))] font-semibold">Choose a template</h2>
        <button type="button" aria-label="Close template chooser" onClick={onClose} className="rounded px-1 text-base leading-none hover:bg-[var(--mila-ctx-hover)] focus-visible:outline focus-visible:outline-2">
          ×
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        <button
          type="button"
          disabled={applying}
          aria-pressed={!selectedTemplateId}
          onClick={() => onSelectTemplate?.(null)}
          data-template-choice
          className={`flex h-6 w-full items-center rounded px-2 text-left text-[calc(13px*var(--mila-ui-scale))] ${!selectedTemplateId ? 'font-semibold' : ''}`}
          style={{ backgroundColor: !selectedTemplateId ? 'var(--mila-ctx-hover)' : undefined }}
        >
          Empty board
        </button>

        {!showMore && quickTemplates.map(template => (
          <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />
        ))}
        {!showMore && (
          <button type="button" disabled={applying} data-template-choice onClick={() => setShowMore(true)} className="flex h-6 w-full items-center rounded px-2 text-left text-[calc(13px*var(--mila-ui-scale))] font-medium hover:bg-[var(--mila-ctx-hover)]">
            More templates
          </button>
        )}
        {showMore && (
          <button type="button" disabled={applying} data-template-choice onClick={() => { setShowMore(false); setActiveCategory(null); }} className="flex h-6 w-full items-center rounded px-2 text-left text-[calc(12px*var(--mila-ui-scale))] opacity-70 hover:bg-[var(--mila-ctx-hover)]">
            ‹ Quick templates
          </button>
        )}
        {showMore && !activeCategory && categories.map(category => (
          <button key={category.id} type="button" disabled={applying} data-template-choice onClick={() => setActiveCategory(category.id)} className="flex h-6 w-full items-center justify-between rounded px-2 text-left text-[calc(13px*var(--mila-ui-scale))] hover:bg-[var(--mila-ctx-hover)]">
            {category.name}<span className="flex items-center gap-1 opacity-60">{category.loading ? 'Loading…' : Number.isSafeInteger(category.count) ? category.count : null}<span aria-hidden="true">›</span></span>
          </button>
        ))}
        {showMore && activeCategory && (
          <>
            <button type="button" disabled={applying} data-template-choice onClick={() => setActiveCategory(null)} className="h-6 w-full rounded px-2 text-left text-[calc(12px*var(--mila-ui-scale))] opacity-70 hover:bg-[var(--mila-ctx-hover)]">‹ Back to categories</button>
            {activeCategory === 'custom' && <p className="px-2 py-1 text-[calc(10px*var(--mila-ui-scale))] opacity-60">Custom templates are available to board owners only.</p>}
            {activeCategory === 'custom' && customTemplatesLoading && <p role="status" className="px-2 py-1 text-[calc(11px*var(--mila-ui-scale))] opacity-70">Loading custom templates…</p>}
            {activeCategory === 'custom' && customTemplatesError && <div className="px-2 py-1 text-[calc(11px*var(--mila-ui-scale))] text-red-700"><p role="alert">{customTemplatesError}</p><button type="button" onClick={onRetryCustomTemplates} disabled={applying} className="mt-1 underline">Retry</button></div>}
            {categoryTemplates.map(template => <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />)}
            {activeCategory === 'custom' && !customTemplatesLoading && !customTemplatesError && categoryTemplates.length === 0 && <p className="px-2 py-1 text-[calc(11px*var(--mila-ui-scale))] opacity-60">No custom templates are available.</p>}
          </>
        )}
      </div>

      <footer className="shrink-0 border-t px-3 py-2" style={{ borderColor: 'var(--mila-ctx-border)' }}>
        <button
          type="button"
          disabled={applyDisabled}
          onClick={selectedTemplateId ? onApply : onClose}
          className="h-8 w-full rounded px-3 text-[calc(13px*var(--mila-ui-scale))] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
          style={{ backgroundColor: 'var(--mila-accent)' }}
        >
          {applying ? 'Applying…' : selectedTemplate ? 'Use this template' : 'Continue'}
        </button>
        {!selectedIsCustom && <label className={`mt-2 flex items-center gap-2 text-[calc(11px*var(--mila-ui-scale))] ${selectedTemplate ? 'cursor-pointer' : 'opacity-50'}`}>
          <input
            type="checkbox"
            checked={keepExampleContent}
            onChange={event => onKeepExampleContentChange?.(event.target.checked)}
            disabled={!selectedTemplate || !canApply}
          />
          <span>Keep example content</span>
        </label>}
        {selectedIsCustom && customPreviewLoading && <p role="status" className="mt-1 text-[calc(11px*var(--mila-ui-scale))] opacity-70">Loading preview…</p>}
        {selectedIsCustom && customPreviewError && <div className="mt-1 text-[calc(11px*var(--mila-ui-scale))] text-red-700"><p role="alert">{customPreviewError}</p><button type="button" onClick={onRetryCustomPreview} disabled={applying} className="underline">Retry preview</button></div>}
        {error && <p role="alert" className="mt-1 text-[calc(11px*var(--mila-ui-scale))] text-red-700">{error}</p>}
      </footer>
    </section>
  );
}

function TemplateChoice({ template, selected, onSelect, disabled = false }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onSelect?.(template.id)}
      data-template-choice
      title={template.description}
      className={`flex h-6 w-full items-center rounded px-2 text-left text-[calc(13px*var(--mila-ui-scale))] hover:bg-[var(--mila-ctx-hover)] ${selected ? 'font-semibold' : ''}`}
      style={{ backgroundColor: selected ? 'var(--mila-ctx-hover)' : undefined }}
    >
      {template.name}
    </button>
  );
}
