
export const getMountedEditorView = (editor: import('@tiptap/core').Editor | null | undefined) => {
  if (!editor || editor.isDestroyed) return null;
  try {
    const view = editor.view;
    return view?.dom?.isConnected ? view : null;
  } catch {
    return null;
  }
};
