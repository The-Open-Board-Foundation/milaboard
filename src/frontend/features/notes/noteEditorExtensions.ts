import { Extension, Mark, Node as TiptapNode, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import { TextAlign } from '@tiptap/extension-text-align';
import { Link } from '@tiptap/extension-link';
import CodeBlock from '@tiptap/extension-code-block';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { isSafeNoteLink, isValidNoteMentionAttrs, NOTE_TEXT_COLORS, NOTE_HIGHLIGHT_COLORS } from '../../../shared/domain/noteContent';
import { getNoteMarkForeground } from './noteMarkStyles';
import { indentNoteText, newlineInNoteCode, removeNoteCodeIndent } from './codeIndentation';
import { createNoteQuoteDecoration } from './noteQuoteDecoration';
import { CALLOUT_INPUT_PATTERN, DEFAULT_CALLOUT_ICON, getCalloutIcon, getCalloutInputIcon } from '../../../shared/domain/noteCallout';

export const NOTE_CALLOUT_ICON_EVENT = 'milaboard:note-callout-icon';

export const NoteCodeBlock: any = CodeBlock.extend({
  marks: 'textColor highlight bold italic underline strike link',
  renderHTML({ node, HTMLAttributes }: any) {
    return [
      'pre',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes),
      [
        'code',
        {
          class: node.attrs.language ? this.options.languageClassPrefix + node.attrs.language : null,
          dir: 'auto'
        },
        ['span', { class: 'code-content' }, 0]
      ]
    ];
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() || []),
      new Plugin({
        key: new PluginKey('noteCodeBlockCaretScroll'),
        view: () => ({
          update: (view, previousState) => {
            if (!view.hasFocus()
              || (view.state.doc === previousState.doc
                && view.state.selection.eq(previousState.selection))) return;

            const { selection } = view.state;
            if (!selection.empty) return;
            if (selection.$head.parent.type.name !== 'codeBlock') return;

            const { node } = view.domAtPos(selection.head);
            const element = node instanceof Element ? node : node.parentElement;
            const code = element?.closest('code');
            if (!code || code.scrollWidth <= code.clientWidth) return;

            const caretLeft = view.coordsAtPos(selection.head).left;
            const codeRect = code.getBoundingClientRect();
            if (caretLeft < codeRect.left) {
              code.scrollLeft -= codeRect.left - caretLeft + 24;
            } else if (caretLeft > codeRect.right) {
              code.scrollLeft += caretLeft - codeRect.right + 24;
            }
          }
        })
      })
    ];
  },
  addCommands() {
    return {
      ...this.parent?.(),
      setCodeBlock: attributes => ({ commands, tr, dispatch }: any) => {
        const changed = commands.setNode(this.name, attributes);
        if (!changed || !dispatch) return changed;
        const boundaries: any[] = [];
        let previousEnd: any = null;
        const { from, to } = tr.selection;
        tr.doc.forEach((node: any, pos: any) => {
          if (pos >= to || pos + node.nodeSize <= from || node.type.name !== this.name) {
            previousEnd = null;
            return;
          }
          if (previousEnd === pos) boundaries.push(pos);
          previousEnd = pos + node.nodeSize;
        });
        for (const pos of boundaries.reverse()) tr.insertText('\n', pos - 1, pos + 1);
        return true;
      },
      toggleCodeBlock: attributes => ({ commands, editor, state }: any) => {
        const { $from, $to, empty } = state.selection;
        const partialText = !empty && $from.parent === $to.parent
          && ($from.parentOffset > 0 || $to.parentOffset < $from.parent.content.size);
        if (partialText) return commands.toggleCode();
        return editor.isActive(this.name)
          ? commands.toggleNode(this.name, 'paragraph', attributes)
          : commands.setCodeBlock(attributes);
      }
    };
  }
});

export type NoteTextStyle = 'normal'|'small'|'heading1'|'heading2'|'codeBlock'|'callout'|'blockquote';

const liftQuoteWrappers = (chain: any) => {
  let changed = false;
  for (const type of ['blockquote', 'callout']) {
    for (let depth = 0; depth < 32; depth += 1) {
      if (!chain().lift(type).run()) break;
      changed = true;
    }
  }
  return changed;
};

export const NoteParagraphStyle = Extension.create({
  name: 'noteParagraphStyle',
  addOptions() {
    return { toggleCodeBlockShortcuts: false };
  },
  addProseMirrorPlugins() {
    return this.options.toggleCodeBlockShortcuts ? [createNoteQuoteDecoration()] : [];
  },
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        size: {
          default: 'normal',
          parseHTML: (element) => element.getAttribute('data-size') === 'small' ? 'small' : 'normal',
          renderHTML: (attributes) => attributes.size === 'small' ? { 'data-size': 'small' } : {}
        }
      }
    }];
  },
  addCommands() {
    return {
      ...(this.options.toggleCodeBlockShortcuts ? {
        newlineInCode: () => ({ state, dispatch }: any) => newlineInNoteCode(state, dispatch)
      } : {}),
      toggleSmallText: () => ({ chain, state }: any) => {
        const parent = state.selection.$from.parent;
        const current = parent.type.name === 'paragraph' ? (parent.attrs.size || 'normal') : 'normal';
        liftQuoteWrappers(chain);
        return chain().setParagraph().updateAttributes('paragraph', { size: current === 'small' ? 'normal' : 'small' }).run();
      },
      setNoteTextStyle: (style) => ({ chain, editor }: any) => {
        if (style === 'normal' || style === 'small') {
          liftQuoteWrappers(chain);
          return chain().setParagraph().updateAttributes('paragraph', { size: style }).run();
        }
        if (style === 'heading1' || style === 'heading2') {
          liftQuoteWrappers(chain);
          return chain().setHeading({ level: style === 'heading1' ? 1 : 2 }).run();
        }
        if (style === 'codeBlock') {
          liftQuoteWrappers(chain);
          return chain().setCodeBlock().run();
        }
        if (style === 'blockquote' || style === 'callout') {
          const type = style === 'blockquote' ? 'blockquote' : 'callout';
          const alreadyActive = editor.isActive(type);
          liftQuoteWrappers(chain);
          const styleChain = chain().setParagraph();
          if (!alreadyActive) styleChain.toggleWrap(type);
          return styleChain.run();
        }
        return false;
      }
    };
  },
  addKeyboardShortcuts() {
    return {
      'Backspace': () => this.options.toggleCodeBlockShortcuts && removeNoteCodeIndent(this.editor),
      '}': () => this.options.toggleCodeBlockShortcuts && removeNoteCodeIndent(this.editor, '}'),
      ']': () => this.options.toggleCodeBlockShortcuts && removeNoteCodeIndent(this.editor, ']'),
      ')': () => this.options.toggleCodeBlockShortcuts && removeNoteCodeIndent(this.editor, ')'),
      'Mod-Shift-9': () => this.editor.commands.toggleSmallText(),
      'Mod-Shift-0': () => this.editor.commands.setNoteTextStyle('normal'),
      'Mod-Shift-1': () => this.editor.commands.setNoteTextStyle('heading1'),
      'Mod-Shift-2': () => this.editor.commands.setNoteTextStyle('heading2'),
      'Mod-Shift-6': () => this.editor.commands.setNoteTextStyle('callout'),
      'Mod-.': () => this.options.toggleCodeBlockShortcuts && this.editor.commands.toggleCodeBlock(),
      'Mod->': () => this.options.toggleCodeBlockShortcuts && this.editor.commands.toggleCodeBlock(),
      'Mod-Shift-.': () => this.options.toggleCodeBlockShortcuts
        ? this.editor.commands.toggleCodeBlock()
        : this.editor.commands.setNoteTextStyle('codeBlock'),
      "Mod-'": () => this.options.toggleCodeBlockShortcuts && this.editor.commands.setNoteTextStyle('blockquote'),
      'Mod-Shift-"': () => this.editor.commands.setNoteTextStyle('blockquote'),
      'Mod-j': () => this.editor.commands.toggleMark('highlight', { color: 'yellow' }),
      'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
      'Mod-Shift-u': () => this.editor.commands.toggleBulletList(),
      'Mod-Shift-o': () => this.editor.commands.toggleOrderedList(),
      'Mod-\\': () => this.editor.commands.setTextAlign(this.editor.isActive({ textAlign: 'center' }) ? 'left' : 'center'),
      'Mod-Shift-e': () => this.editor.commands.setTextAlign(this.editor.isActive({ textAlign: 'center' }) ? 'left' : 'center'),
      'Tab': () => (this.options.toggleCodeBlockShortcuts && indentNoteText(this.editor))
        || this.editor.commands.sinkListItem('listItem') || this.editor.commands.sinkListItem('taskItem'),
      'Shift-Tab': () => (this.options.toggleCodeBlockShortcuts && indentNoteText(this.editor, true))
        || this.editor.commands.liftListItem('listItem') || this.editor.commands.liftListItem('taskItem'),
      'Mod-k': () => {
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('milaboard:note-link', { detail: { editor: this.editor } }));
        return true;
      }
    };
  }
});

export const NoteTextAlign = TextAlign.configure({
  types: ['paragraph', 'heading'],
  alignments: ['left', 'center'],
  defaultAlignment: 'left'
});

export const NoteCallout = TiptapNode.create({
  name: 'callout',
  addOptions: () => ({ typingShortcuts: false, iconPicker: false }),
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    icon: {
      default: DEFAULT_CALLOUT_ICON,
      parseHTML: element => getCalloutIcon(element.getAttribute('data-callout-icon'))
    }
  }),
  parseHTML: () => [{
    tag: 'div[data-note-callout]',
    contentElement: element => element.querySelector(':scope > .note-callout-content') || element
  }],
  renderHTML: ({ node }: any) => ['div', { 'data-note-callout': '', 'data-callout-icon': getCalloutIcon(node.attrs.icon), class: 'note-callout' }, ['div', { class: 'note-callout-content' }, 0]],
  addNodeView() {
    return ({ node, view, getPos }: any) => {
      const dom = document.createElement('div');
      dom.className = 'note-callout';
      dom.setAttribute('data-note-callout', '');
      const iconControl = this.options.iconPicker ? document.createElement('button') : document.createElement('span');
      iconControl.className = 'note-callout-icon';
      if (iconControl instanceof HTMLButtonElement) {
        iconControl.contentEditable = 'false';
        iconControl.setAttribute('aria-label', `Change callout icon ${getCalloutIcon(node.attrs.icon)}`);
      } else iconControl.setAttribute('aria-hidden', 'true');
      const contentDOM = document.createElement('div');
      contentDOM.className = 'note-callout-content';
      dom.append(iconControl, contentDOM);

      const renderIcon = (current: any) => {
        const icon = getCalloutIcon(current.attrs.icon);
        dom.setAttribute('data-callout-icon', icon);
        iconControl.textContent = icon;
        if (iconControl instanceof HTMLButtonElement) {
          iconControl.setAttribute('aria-label', `Change callout icon ${icon}`);
          iconControl.disabled = !view.editable;
        }
      };
      const onPointerDown = (event: any) => {
        event.preventDefault();
        event.stopPropagation();
      };
      const onClick = (event: any) => {
        event.preventDefault();
        event.stopPropagation();
        if (!view.editable) return;
        const position = getPos();
        if (!Number.isInteger(position)) return;
        view.dom.ownerDocument.defaultView.dispatchEvent(new CustomEvent(NOTE_CALLOUT_ICON_EVENT, {
          detail: { editor: this.editor, getPos, position, anchor: iconControl }
        }));
      };
      if (iconControl instanceof HTMLButtonElement) {
        iconControl.addEventListener('pointerdown', onPointerDown);
        iconControl.addEventListener('click', onClick);
      }
      renderIcon(node);

      return {
        dom,
        contentDOM,
        update: (nextNode) => {
          if (nextNode.type !== this.type) return false;
          node = nextNode;
          renderIcon(nextNode);
          return true;
        },
        stopEvent: event => event.target instanceof Node && (event.target === iconControl || iconControl.contains(event.target)),
        ignoreMutation: mutation => (mutation.target instanceof Node
          && (mutation.target === iconControl || iconControl.contains(mutation.target)))
          || (mutation.type === 'attributes' && mutation.target === dom && mutation.attributeName === 'data-callout-icon'),
        destroy: () => {
          iconControl.removeEventListener('pointerdown', onPointerDown);
          iconControl.removeEventListener('click', onClick);
        }
      };
    };
  },
  addInputRules() {
    if (!this.options.typingShortcuts) return [];
    return [wrappingInputRule({
      find: text => {
        if (this.editor.state.selection.$from.parent.type.name !== 'paragraph'
          || this.editor.isActive('callout') || this.editor.isActive('blockquote')) return null;
        const match = CALLOUT_INPUT_PATTERN.exec(text);
        return match ? { index: 0, text, data: { icon: getCalloutInputIcon(match[1]) } } : null;
      },
      type: this.type,
      getAttributes: (match: any) => ({ icon: match.data.icon }),
      joinPredicate: () => false
    })];
  },
  addCommands() {
    return {
      toggleCallout: () => ({ commands }: any) => commands.setNoteTextStyle('callout')
    };
  }
});

export const NoteMention = TiptapNode.create({
  name: 'mention',
  inline: true,
  group: 'inline',
  atom: true,
  selectable: false,
  draggable: false,
  marks: '',
  addAttributes() {
    return {
      userId: { default: null },
      label: { default: null }
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-note-mention]', getAttrs: element => {
      const attrs = {
        userId: element.getAttribute('data-mention-user-id'),
        label: element.getAttribute('data-mention-label')
      };
      return isValidNoteMentionAttrs(attrs) ? attrs : false;
    } }];
  },
  renderHTML({ node }: any) {
    return ['span', {
      'data-note-mention': '',
      'data-mention-user-id': node.attrs.userId,
      'data-mention-label': node.attrs.label,
      class: 'note-mention',
      style: 'color:var(--mila-accent);font-weight:500'
    }, `@${node.attrs.label}`];
  },
  renderText({ node }: any) {
    return `@${node.attrs.label}`;
  },
  addCommands() {
    return {
      insertMention: (attrs, range) => ({ commands }: any) => {
        if (!isValidNoteMentionAttrs(attrs) || !Number.isSafeInteger(range?.from)
            || !Number.isSafeInteger(range?.to) || range.from < 0 || range.to < range.from) return false;
        return commands.insertContentAt(range, [
          { type: this.name, attrs },
          { type: 'text', text: ' ' }
        ]);
      }
    };
  }
});

export const NoteTextColor = Mark.create({
  name: 'textColor',
  addAttributes() {
    return { color: {
      default: null,
      parseHTML: element => {
        const color: any = element.getAttribute('data-note-color');
        return Object.hasOwn(NOTE_TEXT_COLORS, color) ? color : null;
      }
    } };
  },
  parseHTML: () => [{ tag: 'span[data-note-color]', getAttrs: element => {
    const color: any = element.getAttribute('data-note-color');
    return Object.hasOwn(NOTE_TEXT_COLORS, color) ? { color } : false;
  } }],
  renderHTML: ({ HTMLAttributes }: any) => ['span', { 'data-note-color': HTMLAttributes.color, style: `color:${(NOTE_TEXT_COLORS as any)[HTMLAttributes.color] || 'inherit'}` }, 0]
});

export const NoteHighlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return { color: {
      default: null,
      parseHTML: element => {
        const color: any = element.getAttribute('data-note-highlight');
        return Object.hasOwn(NOTE_HIGHLIGHT_COLORS, color) ? color : null;
      }
    } };
  },
  parseHTML: () => [{ tag: 'span[data-note-highlight]', getAttrs: element => {
    const color: any = element.getAttribute('data-note-highlight');
    return Object.hasOwn(NOTE_HIGHLIGHT_COLORS, color) ? { color } : false;
  } }],
  renderHTML: ({ HTMLAttributes }: any) => ['span', { 'data-note-highlight': HTMLAttributes.color, style: `background-color:${(NOTE_HIGHLIGHT_COLORS as any)[HTMLAttributes.color] || 'transparent'};color:${getNoteMarkForeground(null, HTMLAttributes.color) || 'inherit'}` }, 0]
});

export const SafeNoteLink = Link.extend({
  addAttributes() {
    return { href: { default: null, parseHTML: element => {
      const href = element.getAttribute('href');
      return isSafeNoteLink(href) ? href : null;
    } } };
  },
  parseHTML() {
    return [{ tag: 'a[href]', getAttrs: element => isSafeNoteLink(element.getAttribute('href')) ? null : false }];
  },
  renderHTML({ HTMLAttributes }: any) {
    return ['a', { href: isSafeNoteLink(HTMLAttributes.href) ? HTMLAttributes.href : null, target: '_blank', rel: 'noopener noreferrer' }, 0];
  }
}).configure({
  openOnClick: false,
  autolink: true,
  defaultProtocol: 'https',
  isAllowedUri: (url) => isSafeNoteLink(url),
  shouldAutoLink: (url) => isSafeNoteLink(url)
});
