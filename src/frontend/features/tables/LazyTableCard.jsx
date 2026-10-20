import { lazy, Suspense } from 'react';
import TablePreview from '../../tools/table/TablePreview.jsx';

const LazyTableCard = lazy(() => import('./TableCard.jsx').then(module => ({ default: module.TableCard })));

/** Load the full table editor only when a real table is visible. */
export default function LazyTableCardRenderer({ item, ctx }) {
  return <Suspense fallback={<TablePreview item={item} ctx={ctx} />}>
    <LazyTableCard item={item} ctx={ctx} />
  </Suspense>;
}
