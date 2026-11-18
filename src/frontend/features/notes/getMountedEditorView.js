/** @param {import('@tiptap/core').Editor | null | undefined} editor */
export const getMountedEditorView = editor => {
  if (!editor || editor.isDestroyed) return null;
  try {
    const view = editor.view;
    return view?.dom?.isConnected ? view : null;
  } catch {
    return null;
  }
};
