import TableCellToolbar from '../../frontend/features/tables/TableCellToolbar';
import TableMetadataToolbar from '../../frontend/features/tables/TableMetadataToolbar';
import TablePreview from './TablePreview';
import LazyTableCardRenderer from '../../frontend/features/tables/LazyTableCard';
import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import { NoteToolbarPopupScope } from '../../frontend/features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';
import type { CardProps, CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

export function TableCardView({ item, ctx }: CardProps) {
  if (ctx?.isTrashPreview) return <TablePreview item={item} ctx={ctx} />;
  if (ctx?.isPreview) return <TablePreview item={item} ctx={ctx} ghost />;
  return <LazyTableCardRenderer item={item} ctx={ctx} />;
}

export function TableSelectedSidebar(slots: CardSidebarSlots) {
  if (slots.presentation.cellSelected) return <TableCellToolbar presentation={slots.presentation}
    EditorFormatMenu={slots.TableEditorFormatMenu} />;
  return <NoteToolbarPopupScope><TableCardRail {...slots} /></NoteToolbarPopupScope>;
}

function TableCardRail(slots: CardSidebarSlots) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return <div className="mila-table-rail">
    {slots.noteActions?.labels}{slots.reaction}{slots.noteActions?.comment}
    <TableMetadataToolbar presentation={slots.presentation} />
    <button type="button" className="mila-sidebar-more-button" data-note-toolbar
      title="More table actions" aria-label="More table actions" aria-haspopup="menu" disabled={slots.disabled}
      onClick={event => { if (dismissPopup?.() !== false) slots.onMore(event, true); }}><SidebarMoreIcon /></button>
  </div>;
}

export function TableEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.mode === 'table-title' && <TableMetadataToolbar presentation={slots.presentation} />}
    {slots.mode === 'table' && <TableCellToolbar presentation={slots.presentation} EditorFormatMenu={slots.TableEditorFormatMenu} />}
    {!slots.presentation.cellSelected && slots.reaction}{slots.formatting}</>;
}
