import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { hasAuthoredQuoteMarks } from '../../../shared/domain/noteQuotes.js';

export function createNoteQuoteDecoration() {
  const collect = doc => {
    const decorations = [];
    doc.descendants((node, pos) => {
      if (node.type.name !== 'blockquote') return true;
      if (node.firstChild && node.lastChild && hasAuthoredQuoteMarks(node.firstChild.textContent, node.lastChild.textContent)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'note-authored-quotes' }));
      }
      return false;
    });
    return DecorationSet.create(doc, decorations);
  };
  const plugin = new Plugin({
    state: {
      init: (_, state) => collect(state.doc),
      apply: (transaction, previous) => transaction.docChanged ? collect(transaction.doc) : previous
    },
    props: { decorations: state => plugin.getState(state) }
  });
  return plugin;
}
