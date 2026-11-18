import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { uiPx } from '../lib/uiScale';

const SECTIONS = [
  {
    id: 'essential-shortcuts',
    label: 'Essential shortcuts',
    rows: [
      ['New note', 'Double-click the board'],
      ['Mention someone', 'Type @ while editing'],
      ['Add another note, board or column', 'Ctrl/Cmd + Enter'],
      ['Move around the board', 'Hold Space and drag'],
      ['Presentation mode', 'Ctrl/Cmd + Alt + P'],
      ['Search', 'Ctrl/Cmd + F'],
      ['Move object to unsorted notes', 'Alt + `'],
      ['Open board in new tab', 'Ctrl/Cmd + Double-click'],
      ['Open board in new window', 'Ctrl/Cmd + Alt + Click'],
      ['Delete object', 'Delete or Backspace'],
      ['Nudge an object', 'Arrow keys'],
      ['Nudge an object further', 'Shift + Arrow keys']
    ]
  },
  {
    id: 'the-basics',
    label: 'The basics',
    rows: [
      ['Cut', 'Ctrl/Cmd + X'],
      ['Copy', 'Ctrl/Cmd + C'],
      ['Paste', 'Ctrl/Cmd + V'],
      ['Paste styles', 'Ctrl/Cmd + Alt + V'],
      ['Undo', 'Ctrl/Cmd + Z'],
      ['Redo', 'Ctrl/Cmd + Shift + Z'],
      ['Select all', 'Ctrl/Cmd + A'],
      ['Duplicate', 'Ctrl/Cmd + D or hold Alt while dragging'],
      ['Send back', 'Ctrl/Cmd + Shift + ↓'],
      ['Bring forward', 'Ctrl/Cmd + Shift + ↑']
    ]
  },
  {
    id: 'text-formatting',
    label: 'Text formatting',
    rows: [
      ['Large heading', 'Ctrl/Cmd + Shift + 1'],
      ['Normal heading', 'Ctrl/Cmd + Shift + 2'],
      ['Normal text', 'Ctrl/Cmd + Shift + 0'],
      ['Small text', 'Ctrl/Cmd + Shift + 9'],
      ['Bold', 'Ctrl/Cmd + B'],
      ['Italic', 'Ctrl/Cmd + I'],
      ['Bullet list', 'Ctrl/Cmd + Shift + U'],
      ['Numbered list', 'Ctrl/Cmd + Shift + O'],
      ['Hyperlink', 'Ctrl/Cmd + K'],
      ['Highlight', 'Ctrl/Cmd + J'],
      ['Strikethrough', 'Ctrl/Cmd + Shift + X'],
      ['Toggle code block in a note', 'Ctrl/Cmd + . or Ctrl/Cmd + Shift + .'],
      ['Quote', 'Ctrl/Cmd + Shift + "'],
      ['Indent', 'Tab'],
      ['Un-indent', 'Shift + Tab'],
      ['Align center', 'Ctrl/Cmd + \\']
    ]
  },
  {
    id: 'markdown',
    label: 'Markdown',
    note: 'At the start of a new line',
    rows: [
      ['Large heading', '# then Space'],
      ['Normal heading', '## then Space'],
      ['Bullet list', '* then Space'],
      ['Numbered list', '1. then Space'],
      ['Quote', '> then Space'],
      ['Code block', '``` then Space']
    ]
  },
  {
    id: 'drawing',
    label: 'Drawing',
    note: 'Escape first clears a selection or closes a popup. Otherwise, it discards drawing changes.',
    rows: [
      ['Pen', 'D, M or B'],
      ['Selection tool', 'S or V'],
      ['Eraser', 'E'],
      ['Line weight', '1, 2, 3 or 4'],
      ['Open color palette (Pen)', 'C'],
      ['Switch to previous color', 'X'],
      ['Save drawing', 'Ctrl/Cmd + S'],
      ['Discard drawing changes', 'Escape']
    ]
  },
  {
    id: 'navigation',
    label: 'Navigation',
    rows: [
      ['Search all boards', 'Ctrl/Cmd + F'],
      ['Go back', 'Ctrl/Cmd + ['],
      ['Go forward', 'Ctrl/Cmd + ]'],
      ['Go to parent board', 'Ctrl/Cmd + U']
    ]
  },
  {
    id: 'appearance',
    label: 'Appearance',
    rows: [
      ['Toggle dark mode', 'Ctrl/Cmd + Shift + D'],
      ['Smaller interface', 'Ctrl/Cmd + Shift + <'],
      ['Larger interface', 'Ctrl/Cmd + Shift + >']
    ]
  },
  {
    id: 'zoom',
    label: 'Zoom',
    rows: [
      ['Scale to fit', 'Z'],
      ['Zoom in', 'Ctrl/Cmd + +'],
      ['Zoom out', 'Ctrl/Cmd + -'],
      ['Reset to 100%', 'Ctrl/Cmd + 0']
    ]
  }
];

const getFocusable = (root: any) => root
  ? [...root.querySelectorAll('button:not(:disabled), a[href]')].filter(element => element.getClientRects().length > 0)
  : [];

export default function KeyboardShortcutsModal({ onClose }: any) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef<any>(null);
  const scrollRef = useRef(null);
  const returnFocusRef = useRef<any>(null);
  const restoreFrameRef = useRef<any>(null);
  const [activeSection, setActiveSection] = useState(SECTIONS[0].id);
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';

  useEffect(() => {
    if (restoreFrameRef.current !== null) {
      cancelAnimationFrame(restoreFrameRef.current);
      restoreFrameRef.current = null;
    }
    if (!returnFocusRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      restoreFrameRef.current = requestAnimationFrame(() => {
        restoreFrameRef.current = null;
        if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus({ preventScroll: true });
        returnFocusRef.current = null;
      });
    };
  }, []);

  const jumpToSection = (event: any, id: any) => {
    event.preventDefault();
    const scroll: any = scrollRef.current;
    const heading = scroll?.querySelector(`#${id}`);
    if (!scroll || !heading) return;
    scroll.scrollTo({ top: scroll.scrollTop + heading.getBoundingClientRect().top - scroll.getBoundingClientRect().top, behavior: 'smooth' });
    setActiveSection(id);
  };

  const handleKeyDown = (event: any) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = getFocusable(dialogRef.current);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center" onPointerDown={event => event.stopPropagation()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
        className="flex max-h-[calc(100vh-24px)] max-w-[calc(100vw-24px)] flex-col overflow-hidden border shadow-2xl"
        style={{
          width: `min(${uiPx(650)}, calc(100vw - 24px))`,
          height: `min(${uiPx(700)}, calc(100vh - 24px))`,
          borderRadius: uiPx(5),
          backgroundColor: 'var(--mila-ctx-bg)',
          borderColor: 'var(--mila-ctx-border)',
          color: 'var(--mila-ctx-text)'
        }}
        onKeyDown={handleKeyDown}
      >
        <header className="flex shrink-0 items-center justify-between border-b px-5" style={{ height: uiPx(72.5), borderColor: 'var(--mila-ctx-divider)' }}>
          <h2 id="keyboard-shortcuts-title" className="text-lg font-semibold">Keyboard shortcuts</h2>
          <button ref={closeButtonRef} type="button" aria-label="Close keyboard shortcuts" className="rounded p-1 opacity-70 hover:bg-white/10 hover:opacity-100" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 max-[600px]:flex-col">
          <nav aria-label="Shortcut sections" className="flex w-[calc(222.5px*var(--mila-ui-scale))] shrink-0 flex-col gap-1 overflow-y-auto border-r p-2 max-[600px]:grid max-[600px]:w-full max-[600px]:grid-cols-2 max-[600px]:border-r-0 max-[600px]:border-b" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
            {SECTIONS.map(section => (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-current={activeSection === section.id ? 'location' : undefined}
                className={`flex min-h-[calc(32.5px*var(--mila-ui-scale))] items-center rounded px-2.5 text-[calc(12px*var(--mila-ui-scale))] leading-tight ${activeSection === section.id ? 'bg-white/10 font-semibold' : 'opacity-75 hover:bg-white/5 hover:opacity-100'}`}
                onClick={event => jumpToSection(event, section.id)}
              >{section.label}</a>
            ))}
          </nav>
          <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4 max-[600px]:px-3" onScroll={() => {
            const scroll: any = scrollRef.current;
            if (!scroll) return;
            if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2) {
              setActiveSection(SECTIONS[SECTIONS.length - 1].id);
              return;
            }
            const scrollTop = scroll.getBoundingClientRect().top;
            const headingTop = scroll.querySelector('h3')?.getBoundingClientRect().top ?? scrollTop;
            const threshold = scrollTop + Math.max(16, headingTop - scrollTop);
            const visible = SECTIONS.filter(section => {
              const heading = scroll.querySelector(`#${section.id}`);
              return heading && heading.getBoundingClientRect().top <= threshold;
            });
            if (visible.length) setActiveSection(visible[visible.length - 1].id);
          }}>
            {SECTIONS.map(section => (
              <section key={section.id} className="mb-8 scroll-mt-4" aria-labelledby={section.id}>
                <h3 id={section.id} className="mb-3 text-[calc(16px*var(--mila-ui-scale))] font-semibold">{section.label}</h3>
                {section.note && <p className="mb-3 text-sm opacity-70">{section.note}</p>}
                {section.rows.length > 0 && <dl className="space-y-2.5">
                  {section.rows.map(([label, shortcut]) => (
                    <div key={`${label}-${shortcut}`} className="flex items-start justify-between gap-4 text-[calc(13px*var(--mila-ui-scale))]">
                      <dt className="min-w-0">{label}</dt>
                      <dd className="max-w-[58%] break-words text-right opacity-70">{shortcut.replaceAll('Ctrl/Cmd', modifier)}</dd>
                    </div>
                  ))}
                </dl>}
              </section>
            ))}
            <p className="border-t pt-3 text-xs opacity-65" style={{ borderColor: 'var(--mila-ctx-divider)' }}>Press / to show shortcuts</p>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
