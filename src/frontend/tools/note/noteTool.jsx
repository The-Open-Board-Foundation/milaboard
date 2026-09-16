import { useLayoutEffect, useRef } from 'react';
import { Type } from 'lucide-react';
import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

const NoteEditor = ({ text, onChange, onBlur, onEmptyBackspace }) => {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor) return;
    editor.textContent = text;
    editor.focus();

    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);

    onChange(text, editor.scrollHeight);
    // Initialization is intentionally mount-only. React must not rewrite the
    // contenteditable DOM while the browser owns its caret and line breaks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      data-placeholder="Start typing..."
      className="note-card-editor w-full min-h-[24px] outline-none text-sm whitespace-pre-wrap break-words select-text"
      style={{ color: 'var(--mila-card-text)', lineHeight: '24px' }}
      onInput={(event) => onChange(event.currentTarget.innerText.replace(/\n$/, ''), event.currentTarget.scrollHeight)}
      onKeyDown={(event) => {
        if (event.key === 'Backspace' && !event.currentTarget.textContent) {
          if (onEmptyBackspace) {
            event.preventDefault();
            event.stopPropagation();
          }
          event.currentTarget.blur();
          onEmptyBackspace?.();
        }
      }}
      onBlur={onBlur}
      onPointerDown={(event) => event.stopPropagation()}
    />
  );
};

const NoteCard = ({ item, ctx }) => {
  const { isSelected, isEditing, setEditing, updateItemData, onResizeStart, onLinkStart, onDelete, isColumnCard, readOnly } = ctx;
  const text = item.data.text || '';

  const updateTextAndHeight = (nextText, contentHeight) => {
    // The first 24px line is centered in the 68px default card, leaving 22px
    // above and below it. Preserve those insets as lines are added so the first
    // line stays fixed and the card grows only downward instead of recentering
    // the whole text block upward.
    const nextHeight = Math.max(68, contentHeight + 44);
    if (nextText !== text || nextHeight !== item.data.height) {
      updateItemData(item.id, { ...item.data, text: nextText, height: nextHeight });
    }
  };

  useLayoutEffect(() => {
    const hasOldDefaultSize = (item.data.width === 288 || item.data.width === 336) && item.data.height === 72;
    if (hasOldDefaultSize) {
      updateItemData(item.id, { ...item.data, width: 338, height: 68 });
    }
  }, [item.id, item.data, updateItemData]);

  return (
    <div
      className={`relative box-border overflow-hidden border shadow-sm ${isSelected ? 'ring-2 ring-white shadow-lg' : ''}`}
      style={{ width: item.data.width, height: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: 'var(--mila-card-border)' }}
    >
      {isEditing && !readOnly ? (
        <div className="h-full flex items-center px-6">
          <NoteEditor
            text={text}
            onChange={updateTextAndHeight}
            onBlur={() => setEditing(false)}
            onEmptyBackspace={onDelete}
          />
        </div>
      ) : (
        <div className="h-full flex items-center px-6 cursor-pointer overflow-hidden select-none">
          <div
            className="w-full min-h-[24px] text-sm whitespace-pre-wrap break-words"
            style={{ color: 'var(--mila-card-text)', lineHeight: '24px' }}
          >
            {text || <span style={{ color: 'var(--mila-card-placeholder)' }}>Start typing...</span>}
          </div>
        </div>
      )}

      {isSelected && !isEditing && onLinkStart && !readOnly && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {!readOnly && !isColumnCard && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e) => onResizeStart(e, item)} />}
    </div>
  );
};

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={20} />);
  }

  getInitialData() {
    return { text: '', width: 338, height: 68 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    return <NoteCard item={item} ctx={ctx} />;
  }
}
