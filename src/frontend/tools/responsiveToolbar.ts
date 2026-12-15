import { MoreHorizontal } from 'lucide-react';
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { ToolbarDefinition } from './cardConfiguration';

export interface ResponsiveToolbarEntry extends ToolbarDefinition {
  id: string;
  section: 'cards' | 'more' | 'actions' | 'layout';
  iconShape?: 'medium' | 'document';
  dragHint?: boolean;
  priority: number;
}

const moreTrigger: ResponsiveToolbarEntry = {
  id: 'more', type: 'more', icon: MoreHorizontal, accent: 'bg-n-600 text-white', action: 'more', section: 'layout', priority: 0
};
const divider: ResponsiveToolbarEntry = { id: 'divider', type: 'divider', section: 'layout', priority: 0 };

const toolbarMetrics = {
  small: { mediumIcon: 24, largeIcon: 28, rowPadding: 12, listPadding: 8, more: 12, trash: 80 },
  medium: { mediumIcon: 28, largeIcon: 32, rowPadding: 17, listPadding: 10, more: 16, trash: 89 },
  large: { mediumIcon: 28, largeIcon: 32, rowPadding: 17, listPadding: 10, more: 16, trash: 89 }
};

export type ToolbarSize = keyof typeof toolbarMetrics;
export const compactTrashHeight = 110;

function fitToolbar(toolbarEntries: readonly ResponsiveToolbarEntry[], size: ToolbarSize, height: number, selected: Set<string>, interfaceScale: number) {
  const metrics = toolbarMetrics[size];
  const main = new Set(toolbarEntries.filter(item => selected.has(item.id)));
  const moreItems = toolbarEntries.filter(item => item.section !== 'actions' && !main.has(item));
  const collapseOrder = [...main].reverse().sort((a, b) => b.priority - a.priority);
  const renderMain = () => {
    const cards = [...main].filter(item => item.section !== 'actions');
    const actions = [...main].filter(item => item.section === 'actions');
    if (moreItems.length) cards.push(moreTrigger);
    if (cards.length && actions.length) cards.push(divider);
    return [...cards, ...actions];
  };
  // The sidebar reduces trash padding when the normal controls would clip.
  const trashHeight = height < compactTrashHeight ? metrics.trash - (size === 'small' ? 37 : 42) : metrics.trash;
  const renderedHeight = (items: ResponsiveToolbarEntry[]) => items.reduce((total, item) => {
    if (item === moreTrigger) return total + metrics.more + metrics.rowPadding;
    if (item === divider) return total + 5 + metrics.rowPadding;
    const icon = item.iconShape === 'medium' ? metrics.mediumIcon : metrics.largeIcon;
    const label = item.label ? 10 + (item.draggable ? 6 * interfaceScale : 5) : 0;
    return total + icon + label + metrics.rowPadding;
  }, metrics.listPadding + trashHeight);
  let mainItems = renderMain();
  for (const entry of collapseOrder) {
    if (renderedHeight(mainItems) <= height) break;
    main.delete(entry);
    moreItems.push(entry);
    mainItems = renderMain();
  }
  return { mainItems, moreItems, fits: renderedHeight(mainItems) <= height };
}

/** Use the preferred size when it can keep as many controls in the main pane as the compact size. */
export function fitResponsiveToolbar(toolbarEntries: readonly ResponsiveToolbarEntry[], preferredSize: ToolbarSize, visibleHeight: number, visibleItems: unknown, interfaceScale = 1) {
  const selected = new Set<string>(Array.isArray(visibleItems) ? visibleItems : DEFAULT_TOOLBAR_VISIBLE_ITEMS);
  const preferred = fitToolbar(toolbarEntries, preferredSize, visibleHeight, selected, interfaceScale);
  if (preferredSize !== 'small') {
    const compact = fitToolbar(toolbarEntries, 'small', visibleHeight, selected, interfaceScale);
    if (!preferred.fits || compact.moreItems.length < preferred.moreItems.length) {
      return { mainItems: compact.mainItems, moreItems: compact.moreItems, toolbarSize: 'small' as const };
    }
  }
  return { mainItems: preferred.mainItems, moreItems: preferred.moreItems, toolbarSize: preferredSize };
}
