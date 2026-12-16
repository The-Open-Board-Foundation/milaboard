import { useRef } from 'react';
import { ModalHeader, NavList, NavListItem, Select, useScrollSpy } from '@the-open-board-foundation/milaboard-design/react';
import { uiPx } from '../lib/uiScale';
import ModalShell from './ModalShell';

const SECTIONS = [
  {
    id: 'essential-shortcuts',
    label: 'Essential shortcuts',
    rows: [
      ['New note', 'Double-click the board'],
      ['Edit a focused or selected note', 'Enter'],
      ['Mention someone', 'Type @ while editing'],
      ['Add another note, board or column', 'Ctrl/Cmd + Enter'],
      ['Move around the board', 'Hold Space and drag'],
      ['Presentation mode', 'Ctrl/Cmd + Alt + P'],
      ['Search', 'Ctrl/Cmd + F'],
      ['Show or hide Unsorted', 'Ctrl/Cmd + \\'],
      ['Move object to Unsorted', 'Alt + `'],
      ['Open board in new tab', 'Ctrl/Cmd + Double-click'],
      ['Open board in new window', 'Ctrl/Cmd + Alt + Click'],
      ['Delete selected objects without note content', 'Delete or Backspace'],
      ['Nudge an object', 'Arrow keys'],
      ['Nudge an object further', 'Shift + Arrow keys'],
      ['Move selected rows in a column or Unsorted', 'Arrow keys'],
      ['Move selected rows to the start or end', 'Shift + Arrow keys']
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
      ['Underline', 'Ctrl/Cmd + U'],
      ['Bullet list', 'Ctrl/Cmd + Shift + U'],
      ['Numbered list', 'Ctrl/Cmd + Shift + O'],
      ['Hyperlink', 'Ctrl/Cmd + K'],
      ['Highlight', 'Ctrl/Cmd + J'],
      ['Strikethrough', 'Ctrl/Cmd + Shift + X'],
      ['Toggle code block in a note', 'Ctrl/Cmd + >, Ctrl/Cmd + . or Ctrl/Cmd + Shift + .'],
      ['Quote in a note', `Ctrl/Cmd + ' or Ctrl/Cmd + Shift + "`],
      ['Indent', 'Tab'],
      ['Un-indent', 'Shift + Tab'],
      ['Align center', 'Ctrl/Cmd + \\']
    ]
  },
  {
    id: 'todo-shortcuts',
    label: 'To-do lists',
    note: 'While editing a task.',
    rows: [
      ['Add or edit the list title', 'Alt + Enter'],
      ['Set the task due date', 'Ctrl/Cmd + Shift + 1'],
      ['Assign the task when available', 'Ctrl/Cmd + Shift + 2'],
      ['Add or split a task', 'Enter'],
      ['Indent a task', 'Tab'],
      ['Outdent a task', 'Shift + Tab']
    ]
  },
  {
    id: 'table-shortcuts',
    label: 'Tables',
    rows: [
      ['Move between cells', 'Arrow keys'],
      ['Extend the selection', 'Shift + Arrow keys'],
      ['Jump to the end of a row or column', 'Ctrl/Cmd + Arrow keys'],
      ['Extend the selection to the end of a row or column', 'Ctrl/Cmd + Shift + Arrow keys'],
      ['Insert a row or column', 'Alt + Arrow keys'],
      ['Edit the focused cell', 'Enter']
    ]
  },
  {
    id: 'markdown',
    label: 'Markdown',
    note: 'At the start of a new line in a note.',
    rows: [
      ['Large heading', '# then Space'],
      ['Normal heading', '## then Space'],
      ['Bullet list', '* then Space'],
      ['Numbered list', '1. then Space'],
      ['Quote', '> then Space'],
      ['Callout', '! then Space'],
      ['Checkbox', '[] then Space'],
      ['Divider', '---'],
      ['Code block', '``` then Space']
    ]
  },
  {
    id: 'drawing',
    label: 'Drawing',
    note: 'Escape first clears a selection or closes a popup. Otherwise, it discards drawing changes.',
    rows: [
      ['Start drawing', 'Shift + D'],
      ['Pick a screen color when supported', 'I'],
      ['Pen', 'D, M or B'],
      ['Selection tool', 'S or V'],
      ['Eraser', 'E'],
      ['Select pen and line weight', '1, 2, 3 or 4'],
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

const SECTION_IDS = SECTIONS.map(section => section.id);

export default function KeyboardShortcutsModal({ onClose }: any) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeSection = useScrollSpy(SECTION_IDS, { root: scrollRef, offset: 24 }) ?? SECTIONS[0].id;
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';

  const jumpToSection = (id: string) => {
    const scroll = scrollRef.current;
    const heading = scroll?.querySelector(`#${id}`);
    if (!scroll || !heading) return;
    scroll.scrollTo({ top: scroll.scrollTop + heading.getBoundingClientRect().top - scroll.getBoundingClientRect().top });
  };

  return (
    <ModalShell
      portal
      layer="menu"
      dimBackdrop={false}
      closeOnBackdrop={false}
      ariaLabelledBy="keyboard-shortcuts-title"
      onClose={onClose}
      style={{
        width: `min(${uiPx(650)}, calc(100vw - 24px))`,
        height: `min(${uiPx(700)}, calc(100dvh - 24px))`,
        borderRadius: uiPx(5),
        backgroundColor: 'var(--mila-ctx-bg)',
        borderColor: 'var(--mila-ctx-border)',
        color: 'var(--mila-ctx-text)'
      }}
    >
      {(requestClose) => <>
        <ModalHeader
          title="Keyboard shortcuts"
          titleId="keyboard-shortcuts-title"
          closeLabel="Close keyboard shortcuts"
          onClose={requestClose}
          className="mila-responsive-dialog-header"
          style={{ borderColor: 'var(--mila-ctx-divider)' }}
        />
        <div className="mila-section-dialog-body flex min-h-0 min-w-0 flex-1">
          <label className="mila-section-dialog-picker shrink-0 gap-1 px-3 pt-3 text-ui-sm font-medium">
            Shortcut section
            <Select value={activeSection} onChange={event => jumpToSection(event.target.value)} className="min-w-0">
              {SECTIONS.map(section => <option key={section.id} value={section.id}>{section.label}</option>)}
            </Select>
          </label>
          <NavList
            aria-label="Shortcut sections"
            className="mila-section-dialog-nav w-55.625 shrink-0 overflow-y-auto border-r p-2"
            style={{ borderColor: 'var(--mila-ctx-divider)' }}
          >
            {SECTIONS.map(section => (
              <NavListItem
                key={section.id}
                href={`#${section.id}`}
                current={activeSection === section.id ? 'location' : false}
                onClick={event => { event.preventDefault(); jumpToSection(section.id); }}
              >
                {section.label}
              </NavListItem>
            ))}
          </NavList>
          <div ref={scrollRef} role="region" aria-label="Shortcut list" tabIndex={0} className="mila-shortcuts-content min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4">
            {SECTIONS.map(section => (
              <section key={section.id} className="mb-8 last-of-type:min-h-full" aria-labelledby={section.id}>
                <h3 id={section.id} className="mb-3 text-ui-xl font-semibold">{section.label}</h3>
                {section.note && <p className="mb-3 text-sm opacity-70">{section.note}</p>}
                {section.rows.length > 0 && <dl className="space-y-2.5">
                  {section.rows.map(([label, shortcut]) => (
                    <div key={`${label}-${shortcut}`} className="flex items-start justify-between gap-4 text-ui-md">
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
      </>}
      </ModalShell>
  );
}
