import { lazy, Suspense } from 'react';
import TablePreview from '../../../cards/table/TablePreview';
import type { CardProps } from '../../tools/cardConfiguration';

const LazyTableCard = lazy(() => import('./TableCard').then(module => ({ default: module.TableCard })));

/** Load the full table editor only when a real table is visible. */
export default function LazyTableCardRenderer({ item, ctx }: CardProps) {
  return <Suspense fallback={<TablePreview item={item} ctx={ctx} />}>
    <LazyTableCard item={item} ctx={ctx} />
  </Suspense>;
}
