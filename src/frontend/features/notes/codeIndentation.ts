import { TextSelection } from '@tiptap/pm/state';

const INDENT_SIZE = 4;
const TRAILING_INDENT = /[ \t\u00a0\u1680\u180e\u2000-\u200a\u202f\u205f\u3000]*$/u;

export function newlineInNoteCode(state: any, dispatch: any) {
  const { $from, $to, empty } = state.selection;
  if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return false;
  const text = $from.parent.textContent;
  const lineStart = text.slice(0, $from.parentOffset).lastIndexOf('\n') + 1;
  const indentation = text.slice(lineStart).match(/^[^\S\n\r]*/u)?.[0].length || 0;
  const previousCharacter = text[$from.parentOffset - 1];
  const extra = empty && ['{', '[', '('].includes(previousCharacter) ? detectCodeIndent(text) : 0;
  if (dispatch) dispatch(state.tr.insertText(`\n${' '.repeat(indentation + extra)}`).scrollIntoView());
  return true;
}

// Count indentation changes. Repeated levels break ties between equally common steps.
export function detectCodeIndent(text: any) {
  const counts = new Map<any, any>();
  let previousWidth = 0;
  let previousKind = '';
  let lastStep;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const prefix = line.match(/^( +|\t+)/)?.[0];
    if (!prefix) {
      previousWidth = 0;
      previousKind = '';
      continue;
    }
    const kind = prefix[0];
    if (kind !== previousKind) previousWidth = 0;
    const difference = Math.abs(prefix.length - previousWidth);
    previousWidth = prefix.length;
    previousKind = kind;
    if (difference) lastStep = `${kind}:${difference}`;
    const entry = counts.get(lastStep);
    if (entry) {
      entry.uses += 1;
      if (!difference) entry.repeats += 1;
    } else counts.set(lastStep, { amount: difference, uses: 1, repeats: 0 });
  }
  let best = { amount: 0, uses: 0, repeats: 0 };
  for (const entry of counts.values()) {
    if (entry.uses > best.uses || entry.uses === best.uses && entry.repeats > best.repeats) best = entry;
  }
  return best.amount || INDENT_SIZE;
}

export function removeNoteCodeIndent(editor: any, replacement = '') {
  const { state } = editor;
  const { empty, $head } = state.selection;
  if (!editor.isEditable || !empty || $head.parent.type.name !== 'codeBlock') return false;
  const text = $head.parent.textContent;
  const whitespace = text.slice(0, $head.parentOffset).match(TRAILING_INDENT)?.[0].length || 0;
  if (!whitespace) return false;
  const step = detectCodeIndent(text);
  const count = whitespace % step || step;
  editor.view.dispatch(state.tr.insertText(replacement, $head.pos - count, $head.pos).scrollIntoView());
  return true;
}

function buildIndentTransaction(state: any, edits: { pos: number; count: number }[], decrease: boolean) {
  const tr = state.tr;
  for (const { pos, count } of decrease ? edits.reverse() : edits) {
    const mapped = tr.mapping.map(pos);
    if (decrease) tr.delete(mapped, mapped + count);
    else tr.insertText(' '.repeat(count), mapped);
  }
  if (!decrease && tr.selection instanceof TextSelection && tr.selection.anchor > tr.selection.head) {
    tr.setSelection(TextSelection.create(tr.doc, tr.selection.from, tr.selection.to));
  }
  return tr;
}

function collectIndentLines(doc: any, from: number, to: number, supported: Set<string>) {
  let eligible = false;
  const leadingSpaces = (text: any) => text.length - text.trimStart().length;
  const lines: any[] = [];
  doc.nodesBetween(from, to - 1, (node: any, start: any) => {
    if (!supported.has(node.type.name)) return false;
    eligible = true;
    if (node.type.name === 'codeBlock') {
      const codeLines = [...node.textContent.matchAll(/^[^\S\n\r]*/gm)]
        .map(match => ({ pos: start + match.index, spaces: match[0].length }));
      const preceding = codeLines.filter(line => line.pos < from).at(-1);
      if (preceding) lines.push(preceding);
      lines.push(...codeLines.filter(line => line.pos >= from && line.pos < to - 1));
      return false;
    }
    // Formatting boundaries matter: only the first text segment supplies
    // indentation, including on lines that follow a soft break.
    let currentLine = { pos: start, spaces: leadingSpaces(node.firstChild?.textContent || '') };
    const limit = Math.min(start + node.nodeSize - 1, to - 1) - start - 1;
    node.nodesBetween(0, limit, (child: any, offset: any, parent: any, index: any) => {
      if (child.type.name !== 'hardBreak') return false;
      let followingText;
      for (let next = index; next < node.childCount; next += 1) {
        if (node.child(next).isText) {
          followingText = node.child(next).textContent;
          break;
        }
      }
      if (followingText === undefined) return false;
      const line = { pos: start + offset + 1, spaces: leadingSpaces(followingText) };
      if (line.pos < from) currentLine = line;
      else lines.push(line);
      return false;
    });
    lines.push(currentLine);
    return false;
  });
  return { lines, eligible };
}

function collectIndentEdits(state: any, decrease: boolean, supported: Set<any>) {
  const { from, to, empty, $from } = state.selection;
  const edits: any[] = [];
  if (empty && !decrease) {
    edits.push({ pos: from, count: INDENT_SIZE });
    return { edits, eligible: true };
  }
  const before = empty ? state.doc.textBetween($from.start(), from, '', '') : '';
  const trailing = before.match(TRAILING_INDENT)?.[0].length || 0;
  if (empty && trailing > 1) {
    const count = Math.min(trailing, INDENT_SIZE);
    edits.push({ pos: from - count, count });
    return { edits, eligible: true };
  }
  const collected = collectIndentLines(state.doc, from, to, supported);
  for (const { pos, spaces } of collected.lines) {
    const count = decrease ? spaces % INDENT_SIZE || Math.min(spaces, INDENT_SIZE)
      : INDENT_SIZE - spaces % INDENT_SIZE;
    if (count) edits.push({ pos: pos + 1, count });
  }
  return { edits, eligible: empty || collected.eligible };
}

/** Apply one indentation step to selected note text lines, in one transaction. */
export function indentNoteText(editor: any, decrease = false) {
  if (!editor.isEditable || editor.isActive('listItem') || editor.isActive('taskItem')) return false;
  const { state } = editor;
  const { empty, $from } = state.selection;
  const supported = new Set<any>(['paragraph', 'heading', 'codeBlock']);
  if (empty && !supported.has($from.parent.type.name)) return false;
  const { edits, eligible } = collectIndentEdits(state, decrease, supported);
  if (!edits.length) return eligible;
  const tr = buildIndentTransaction(state, edits, decrease);
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}
