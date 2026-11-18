import { createTableContent } from '../../../shared/domain/tableContent';
import { BoardTool } from '../BoardTool';
import TablePreview from './TablePreview';
import LazyTableCardRenderer from '../../features/tables/LazyTableCard';

export class TableTool extends BoardTool {
  constructor() {
    super('table', 'Table', null);
  }

  getInitialData() {
    return createTableContent();
  }

  onDoubleClick(_item, ctx) {
    if (!ctx?.readOnly) ctx?.setEditing?.(true);
  }

  render(item, ctx) {
    if (ctx?.isTrashPreview) return <TablePreview item={item} ctx={ctx} />;
    if (ctx?.isPreview) return <TablePreview item={item} ctx={ctx} ghost />;
    return <LazyTableCardRenderer item={item} ctx={ctx} />;
  }
}
