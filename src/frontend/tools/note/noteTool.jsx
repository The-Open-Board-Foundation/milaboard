import { Type } from 'lucide-react';
import { getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry.js';
import { createNoteContent } from '../../../shared/domain/noteContent.js';
import { BoardTool } from '../BoardTool.js';
import NoteCard from '../../features/notes/NoteCard.jsx';

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={20} />);
  }

  getInitialData() {
    return {
      content: createNoteContent(),
      ...getDefaultItemDimensions(this.type),
      width: 338,
      widthGU: NOTE_DEFAULT_WIDTH_GU,
      autoHeight: true
    };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    return <NoteCard item={item} ctx={ctx} />;
  }
}
