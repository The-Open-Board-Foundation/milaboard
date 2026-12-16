type EditorModule = typeof import('./NoteRichEditor');

let pending: Promise<EditorModule> | undefined;
let loaded: EditorModule | undefined;

export const getLoadedNoteRichEditor = () => loaded?.default;

export function loadNoteRichEditor() {
  pending ??= import('./NoteRichEditor').then(module => {
    loaded = module;
    return module;
  }).catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

export function preloadNoteRichEditor() {
  void loadNoteRichEditor().catch(() => undefined);
}
