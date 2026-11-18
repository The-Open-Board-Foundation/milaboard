import { Fragment, Slice } from '@tiptap/pm/model';
import { MAX_NOTE_DEPTH, MAX_NOTE_NODES } from '../../../shared/domain/noteContent';

/** Flatten parsed block content to one inline task paragraph, keeping ProseMirror marks. */
export function flattenTaskPasteSlice(slice: any, schema: any) {
  if (!slice?.content || !schema?.nodes?.hardBreak) return null;

  const segments: any[] = [];
  let inlineSegment: any[] = [];
  let visited = 0;

  const flushInline = () => {
    if (inlineSegment.length) {
      segments.push(inlineSegment);
      inlineSegment = [];
    }
  };

  const stack: any[] = [];
  for (let index = slice.content.childCount - 1; index >= 0; index -= 1) {
    stack.push({ node: slice.content.child(index), depth: 1 });
  }
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    visited += 1;
    if (visited > MAX_NOTE_NODES || depth > MAX_NOTE_DEPTH) return null;
    if (node.isTextblock) {
      flushInline();
      const children = node.content.content.slice();
      visited += children.length;
      if (visited > MAX_NOTE_NODES || (children.length && depth + 1 > MAX_NOTE_DEPTH)) return null;
      segments.push(children);
      continue;
    }
    if (node.isInline) {
      inlineSegment.push(node);
      continue;
    }
    for (let index = node.childCount - 1; index >= 0; index -= 1) {
      stack.push({ node: node.child(index), depth: depth + 1 });
    }
  }
  flushInline();

  const content: any[] = [];
  segments.forEach((segment, index) => {
    if (index > 0) content.push(schema.nodes.hardBreak.create());
    content.push(...segment);
  });
  return new Slice(Fragment.fromArray(content), 0, 0);
}
