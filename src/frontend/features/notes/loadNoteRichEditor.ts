let pending: Promise<typeof import('./NoteRichEditor')> | undefined;

export function loadNoteRichEditor() {
  pending ??= import('./NoteRichEditor').catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

export function preloadNoteRichEditor() {
  void loadNoteRichEditor().catch(() => undefined);
}
