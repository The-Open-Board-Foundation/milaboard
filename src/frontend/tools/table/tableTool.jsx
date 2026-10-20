import { createTableContent } from '../../../shared/domain/tableContent.js';
import { BoardTool } from '../BoardTool.js';
import TablePreview from './TablePreview.jsx';
import LazyTableCardRenderer from '../../features/tables/LazyTableCard.jsx';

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
