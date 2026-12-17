import { createContext, useContext, useState, type ReactNode } from 'react';
import { getNoteText } from '../../shared/domain/noteContent';
import type { ToolItem } from '../../frontend/tools/cardConfiguration';

const LONG_NOTE_CHARACTERS = 1200;

interface SuggestionContext {
  enabled: boolean;
  canSuggest: (id: string) => boolean;
  dismiss: (id: string) => void;
  convert: (item: ToolItem) => Promise<boolean>;
}

const LongNoteSuggestionContext = createContext<SuggestionContext | null>(null);

export function LongNoteSuggestionProvider({
  enabled, scope, onConvert, children
}: {
  enabled: boolean;
  scope: string;
  onConvert: (item: ToolItem) => Promise<boolean>;
  children: ReactNode;
}) {
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const keyFor = (id: string) => JSON.stringify([scope, id]);
  const dismiss = (id: string) => setDismissed(previous => new Set([...previous, keyFor(id)]));
  const convert = async (item: ToolItem) => {
    const accepted = await onConvert(item);
    // Keep the suggestion dismissed when Undo restores the original note.
    if (accepted) dismiss(item.id);
    return accepted;
  };
  return <LongNoteSuggestionContext.Provider value={{
    enabled, canSuggest: id => !dismissed.has(keyFor(id)), dismiss, convert
  }}>{children}</LongNoteSuggestionContext.Provider>;
}

export default function LongNoteSuggestion({ item }: { item: ToolItem }) {
  const controls = useContext(LongNoteSuggestionContext);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!controls?.enabled || !controls.canSuggest(item.id)
      || getNoteText(item.data).trim().length < LONG_NOTE_CHARACTERS) return null;
  return (
    <div data-note-toolbar className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1 text-ui-xs text-body"
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}>
      <span>Convert this long note to a document?</span>
      <button type="button" className="font-semibold underline" disabled={saving} onClick={async () => {
        setSaving(true);
        setError('');
        try {
          if (!await controls.convert(item)) setError('The note could not be converted. Finish any pending changes and try again.');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'The note could not be converted.');
        } finally { setSaving(false); }
      }}>{saving ? 'Converting…' : 'Convert'}</button>
      <button type="button" className="underline" disabled={saving} onClick={() => controls.dismiss(item.id)}>Dismiss</button>
      {error && <span role="alert" className="basis-full">{error}</span>}
    </div>
  );
}
