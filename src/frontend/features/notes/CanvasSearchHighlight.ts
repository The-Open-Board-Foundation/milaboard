import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { compileCanvasSearchQuery, findCanvasSearchRanges } from '../search/canvasSearchQuery';

export const CANVAS_SEARCH_HIGHLIGHT_KEY = new PluginKey('canvasSearchHighlight');

const findDocumentRanges = (doc: any, query: any, mode: any) => {
  const regex = compileCanvasSearchQuery(query, mode, 'gi');
  if (!regex) return [];
  const ranges: any[] = [];
  let segments: any[] = [];
  let segmentText = '';
  const flush = () => {
    if (!segments.length) return;
    for (const match of findCanvasSearchRanges(segmentText, regex)) {
      segments.forEach(segment => {
        const from = Math.max(match.from, segment.textFrom);
        const to = Math.min(match.to, segment.textTo);
        if (from < to) ranges.push({ from: segment.docFrom + from - segment.textFrom, to: segment.docFrom + to - segment.textFrom });
      });
    }
    segments = [];
    segmentText = '';
  };

  doc.descendants((node: any, position: any) => {
    if (!node.isText) {
      flush();
      return true;
    }
    const textFrom = segmentText.length;
    const value = node.text || '';
    segmentText += value;
    segments.push({ docFrom: position, textFrom, textTo: segmentText.length });
    return false;
  });
  flush();
  return ranges;
};

export const CanvasSearchHighlight = Extension.create({
  name: 'canvasSearchHighlight',

  addProseMirrorPlugins() {
    return [new Plugin({
      key: CANVAS_SEARCH_HIGHLIGHT_KEY,
      state: {
        init: () => ({ query: '', mode: 'word', decorations: DecorationSet.empty }),
        apply: (transaction, previous, _oldState, nextState) => {
          const meta = transaction.getMeta(CANVAS_SEARCH_HIGHLIGHT_KEY);
          const query = meta && typeof meta.query === 'string' ? meta.query : previous.query;
          const mode = meta && ['phrase', 'word'].includes(meta.mode) ? meta.mode : previous.mode;
          if (!transaction.docChanged && query === previous.query && mode === previous.mode) return previous;
          const ranges = query ? findDocumentRanges(nextState.doc, query, mode) : [];
          const decorations = ranges.length
            ? DecorationSet.create(nextState.doc, ranges.map(range => Decoration.inline(range.from, range.to, { class: 'mila-search-text-match' })))
            : DecorationSet.empty;
          return { query, mode, decorations };
        }
      },
      props: {
        decorations(state) {
          return CANVAS_SEARCH_HIGHLIGHT_KEY.getState(state)?.decorations || DecorationSet.empty;
        }
      }
    })];
  }
});
