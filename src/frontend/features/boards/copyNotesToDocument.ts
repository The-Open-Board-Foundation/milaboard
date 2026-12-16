import { createId } from '../../../shared/id';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { MAX_ITEM_DATA_BYTES } from '../../../shared/domain/limits';
import { getNoteContent, MAX_NOTE_NODES, type NoteDocument, validateNoteContent } from '../../../shared/domain/noteContent';
import type { ToolItem } from '../../tools/toolContext';

export function canCopyNotesToDocument(notes: readonly ToolItem[], inColumn = false) {
  return notes.length > 1 && notes.every(item => item.type === 'note' && (inColumn ||
    itemSection(item) === SECTION_UNSORTED
    || (itemSection(item) === SECTION_CANVAS && Number.isFinite(item.x) && Number.isFinite(item.y))
  ));
}

export function createDocumentFromNotes(notesInBoardOrder: readonly ToolItem[], inColumn = false) {
  if (!canCopyNotesToDocument(notesInBoardOrder, inColumn)) throw new Error('Select at least two notes.');
  const notes = inColumn ? notesInBoardOrder : [...notesInBoardOrder].sort((a, b) => {
    const aOnCanvas = itemSection(a) === SECTION_CANVAS;
    const bOnCanvas = itemSection(b) === SECTION_CANVAS;
    if (aOnCanvas !== bOnCanvas) return aOnCanvas ? -1 : 1;
    return aOnCanvas ? (a.y! - b.y!) || (a.x! - b.x!) : 0;
  });
  const encoder = new TextEncoder();
  const content: NoteDocument = { type: 'doc', content: [] };
  let totalBytes = 0;
  for (const note of notes) {
    const body = getNoteContent(note.data);
    if (!body) throw new Error('A selected note contains invalid rich text.');
    totalBytes += encoder.encode(JSON.stringify(body)).length;
    if (totalBytes > MAX_ITEM_DATA_BYTES || content.content.length + body.content.length >= MAX_NOTE_NODES) {
      throw new Error('The selected notes are too large for one document.');
    }
    for (const block of body.content) content.content.push(block);
  }
  const error = validateNoteContent(content);
  if (error) throw new Error(error);
  const data = {
    title: 'New Document',
    content: structuredClone(content),
    ...getDefaultItemDimensions('document'),
    createdAt: Date.now()
  };
  if (encoder.encode(JSON.stringify(data)).length > MAX_ITEM_DATA_BYTES) {
    throw new Error('The selected notes are too large for one document.');
  }
  return { id: createId(), type: 'document', section: SECTION_UNSORTED, x: 0, y: 0, data };
}
