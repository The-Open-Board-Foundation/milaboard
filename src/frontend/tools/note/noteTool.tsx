import { Type } from 'lucide-react';
import { getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { BoardTool } from '../BoardTool';
import NoteCard from '../../features/notes/NoteCard';
import { ICON_SIZE } from '../../lib/uiScale';

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={ICON_SIZE.xl} />);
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

  onDoubleClick(item: any, ctx: any) {
    ctx.setEditing(true);
  }

  render(item: any, ctx: any) {
    return <NoteCard item={item} ctx={ctx} />;
  }
}
