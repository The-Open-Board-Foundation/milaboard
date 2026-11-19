import { Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { isValidNoteBoardLinkAttrs } from '../../../shared/domain/noteContent';
import BoardLinkNodeView from './NoteBoardLinkNodeView';

export const NoteBoardLink = Node.create({
  name: 'boardLink',
  inline: true,
  group: 'inline',
  atom: true,
  marks: '',
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      boardId: { default: null },
      label: { default: null },
      href: { default: null }
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-board-id][data-board-link]', getAttrs: element => {
      const attrs = {
        boardId: element.getAttribute('data-board-id'),
        label: element.getAttribute('data-board-label'),
        href: element.getAttribute('data-board-href')
      };
      return isValidNoteBoardLinkAttrs(attrs) ? attrs : false;
    } }];
  },
  renderHTML({ node }: any) {
    const attrs = { boardId: node.attrs.boardId, label: node.attrs.label, href: node.attrs.href };
    if (!isValidNoteBoardLinkAttrs(attrs)) return ['span', { class: 'node-inlineBoardLink', contenteditable: 'false' }, node.attrs.label || 'Board'];
    return ['span', {
      class: 'node-inlineBoardLink',
      'data-board-link': '',
      'data-board-id': attrs.boardId,
      'data-board-label': attrs.label,
      'data-board-href': attrs.href,
      contenteditable: 'false'
    }, ['http://www.w3.org/2000/svg svg', { class: 'node-inlineBoardLink-icon', width: '16', height: '17', viewBox: '0 0 16 17', 'aria-hidden': 'true', focusable: 'false' },
      ['path', { d: 'M2.25 3.25h11.5v10.5H2.25z', fill: 'none', stroke: 'var(--mila-c-300)', 'stroke-width': '1.5' }],
      ['path', { d: 'M5.25 3.25v10.5m5.5-10.5v10.5', fill: 'none', stroke: 'var(--mila-c-300)', 'stroke-width': '1.2' }]],
    ['span', { class: 'node-inlineBoardLink-title' }, attrs.label]];
  },
  renderText({ node }: any) {
    return node.attrs.label || 'Board';
  },
  addNodeView() {
    return ReactNodeViewRenderer(BoardLinkNodeView);
  }
});
