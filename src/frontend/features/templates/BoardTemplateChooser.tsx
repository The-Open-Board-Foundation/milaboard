import { useMemo, useState } from 'react';
import { Button, Checkbox } from '@the-open-board-foundation/milaboard-design/react';

/** A local chooser. Selecting an entry only changes the canvas preview. */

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
}: { open: boolean, templates?: readonly any[], categories?: readonly any[], selectedTemplateId?: string|null, onSelectTemplate?: (id: string|null) => void, keepExampleContent?: boolean, onKeepExampleContentChange?: (value: boolean) => void, onApply?: () => void, onClose?: () => void, applying?: boolean, disabled?: boolean, error?: string, customTemplatesLoading?: boolean, customTemplatesError?: string, customPreviewLoading?: boolean, customPreviewError?: string, onRetryCustomTemplates?: () => void, onRetryCustomPreview?: () => void }) {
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
      className="mila-popover-enter fixed bottom-5 right-5 z-dialog flex max-h-[min(calc(360px*var(--mila-ui-scale)),calc(100dvh-32px))] w-[min(calc(264px*var(--mila-ui-scale)),calc(100vw-32px))] flex-col overflow-hidden rounded-ui-lg border"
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

        {!showMore && quickTemplates.map(template => (
          <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />
        ))}
        {!showMore && (
          <Button type="button" disabled={applying} data-template-choice onClick={() => setShowMore(true)} className="mt-1 flex h-7 w-full cursor-pointer items-center justify-between rounded-ui-xs px-2.5 text-left text-ui-md opacity-70 transition-colors duration-fast hover:bg-hover-soft hover:opacity-100">
            <span>More templates…</span>
            <span aria-hidden="true">›</span>
          </Button>
        )}
        {showMore && (
          <Button type="button" disabled={applying} data-template-choice onClick={() => { setShowMore(false); setActiveCategory(null); }} className="flex h-7 w-full cursor-pointer items-center rounded-ui-xs px-2.5 text-left text-ui-sm opacity-70 transition-colors duration-fast hover:bg-hover-soft">
            ‹ Quick templates
          </Button>
        )}
        {showMore && !activeCategory && categories.map(category => (
          <Button key={category.id} type="button" disabled={applying} data-template-choice onClick={() => setActiveCategory(category.id)} className="flex h-7 w-full cursor-pointer items-center justify-between rounded-ui-xs px-2.5 text-left text-ui-md transition-colors duration-fast hover:bg-hover-soft">
            {category.name}<span className="flex items-center gap-1 opacity-60">{category.loading ? 'Loading…' : Number.isSafeInteger(category.count) ? category.count : null}<span aria-hidden="true">›</span></span>
          </Button>
        ))}
        {showMore && activeCategory && (
          <>
            <Button type="button" disabled={applying} data-template-choice onClick={() => setActiveCategory(null)} className="h-7 w-full cursor-pointer rounded-ui-xs px-2.5 text-left text-ui-sm opacity-70 transition-colors duration-fast hover:bg-hover-soft">‹ Back to categories</Button>
            {activeCategory === 'custom' && <p className="px-2.5 py-1 text-ui-2xs opacity-60">Custom templates are available to board owners only.</p>}
            {activeCategory === 'custom' && customTemplatesLoading && <p role="status" className="px-2.5 py-1 text-ui-xs opacity-70">Loading custom templates…</p>}
            {activeCategory === 'custom' && customTemplatesError && <div className="px-2.5 py-1 text-ui-xs text-danger-text"><p role="alert">{customTemplatesError}</p><Button type="button" onClick={onRetryCustomTemplates} disabled={applying} className="mt-1 underline">Retry</Button></div>}
            {categoryTemplates.map(template => <TemplateChoice key={template.id} template={template} selected={selectedTemplateId === template.id} onSelect={onSelectTemplate} disabled={applying} />)}
            {activeCategory === 'custom' && !customTemplatesLoading && !customTemplatesError && categoryTemplates.length === 0 && <p className="px-2.5 py-1 text-ui-xs opacity-60">No custom templates are available.</p>}
          </>
        )}
      </div>

      <footer className="shrink-0 px-4 pb-3.5 pt-2.5">
        <Button
          type="button"
          disabled={applyDisabled}
          onClick={selectedTemplateId ? onApply : onClose}
          className="h-9 w-full cursor-pointer rounded-ui-xs px-3 text-ui-md font-semibold text-white transition-colors duration-fast hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          style={{ backgroundColor: 'var(--mila-accent)' }}
        >
          {applying ? 'Applying…' : selectedTemplate ? 'Use this template' : 'Continue'}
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
    </section>
  );
}

function TemplateChoice({ template, selected, onSelect, disabled = false }: any) {
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => onSelect?.(template.id)}
      data-template-choice
      className={`flex h-7 w-full cursor-pointer items-center rounded-ui-xs px-2.5 text-left text-ui-md transition-colors duration-fast ${selected ? 'font-semibold' : 'opacity-90 hover:bg-hover-soft'}`}
      style={{ backgroundColor: selected ? 'var(--mila-hover-soft)' : undefined }}
    >
      {template.name}
    </Button>
  );
}
