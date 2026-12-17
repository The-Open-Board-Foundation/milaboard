import type { BoardItem } from './boardTypes';
import { deepEqual as equal } from './deepEqual';
import { DEFAULT_ITEM_DIMENSIONS } from './itemGeometry';
import { itemSection } from './itemSections';
import { normalizeNoteData } from './noteContent';

type RevisionedItem = BoardItem & { revision?: number; data: { cards?: RevisionedItem[] } };

const content = ({ id, type, x, y, data, section }: RevisionedItem) => ({
  id, type, x, y, section: itemSection({ section }), data: data as Record<string, unknown> | null
});

function noteShell(item: RevisionedItem, data: Record<string, unknown>) {
  const { content: _content, modifiedAt: _modifiedAt, height, ...rest } = data;
  // The editor measures this field when it saves text. Model notes use
  // separate sizing fields, which still have to match.
  if (typeof rest.autoHeight !== 'boolean') rest.height = height ?? DEFAULT_ITEM_DIMENSIONS.note.height;
  return { ...content(item), data: rest };
}

function hasNoteReference(node: { type?: unknown; content?: unknown }): boolean {
  return node?.type === 'mention' || node?.type === 'boardLink'
    || (Array.isArray(node?.content) && node.content.some(hasNoteReference));
}

function isNoteContentEdit(base: RevisionedItem, local: RevisionedItem) {
  if (base.type !== 'note' || local.type !== 'note' || base.data?.locked || local.data?.locked
      || base.data?.syncedNote || local.data?.syncedNote
      || base.data?.syncDuplicatePrompt || local.data?.syncDuplicatePrompt) return false;
  const before = normalizeNoteData(base.data);
  const after = normalizeNoteData(local.data);
  return before && after && !equal(before.content, after.content)
    && equal(noteShell(base, before), noteShell(local, after))
    && !hasNoteReference(before.content) && !hasNoteReference(after.content);
}

function placementCounts(items: RevisionedItem[], counts = new Map<string, number>()) {
  for (const item of items) {
    counts.set(item.id, (counts.get(item.id) || 0) + 1);
    if (item.type === 'column' && Array.isArray(item.data?.cards)) placementCounts(item.data.cards, counts);
  }
  return counts;
}

function editedNoteIds(base: RevisionedItem, local: RevisionedItem): string[] {
  if (isNoteContentEdit(base, local)) return [base.id];
  if (base.type !== 'column' || local.type !== 'column' || base.data?.locked || local.data?.locked) return [];
  // Editing a child also updates the parent's timestamp.
  const { cards: before, modifiedAt: _beforeTime, ...baseData } = base.data || {};
  const { cards: after, modifiedAt: _afterTime, ...localData } = local.data || {};
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length
      || !equal({ ...content(base), data: baseData }, { ...content(local), data: localData })
      || before.some(item => ['note', 'document'].includes(item.type) && item.data?.syncedNote)) return [];
  const changed: string[] = [];
  for (const [index, child] of before.entries()) {
    if (equal(child, after[index])) continue;
    if (!isNoteContentEdit(child, after[index])) return [];
    changed.push(child.id);
  }
  return changed;
}

export function stageDisjointNoteEdits(base: RevisionedItem[], local: RevisionedItem[], saved: RevisionedItem[]) {
  if (!equal(base.map(item => item.id), local.map(item => item.id))) return null;
  const counts = [base, local, saved].map(items => placementCounts(items));
  const savedById = new Map(saved.map(item => [item.id, item]));
  const patches = new Map<string, RevisionedItem>();
  for (const [index, original] of base.entries()) {
    const edited = local[index];
    if (equal(content(original), content(edited))) continue;
    const noteIds = editedNoteIds(original, edited);
    const confirmed = savedById.get(original.id);
    if (!noteIds.length || !confirmed || !Number.isSafeInteger(original.revision)
        || original.revision !== confirmed.revision
        || ![original.id, ...noteIds].every(id => counts.every(count => count.get(id) === 1))) return null;
    // A column patch writes the whole parent. Its saved data must still
    // match, including its child order, sibling data, and timestamp.
    const before = content(original);
    const current = content(confirmed);
    if (original.type === 'note') {
      before.data = normalizeNoteData(before.data);
      current.data = normalizeNoteData(current.data);
    }
    if (!equal(before, current)) return null;
    patches.set(original.id, { ...confirmed, data: structuredClone(edited.data) });
  }
  return patches.size ? saved.map(item => patches.get(item.id) || structuredClone(item)) : null;
}
