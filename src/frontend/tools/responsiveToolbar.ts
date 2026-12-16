import { MoreHorizontal } from 'lucide-react';
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { CardToolbarActivation, ToolbarAppearance } from './cardConfiguration';

export interface ResponsiveToolbarEntry extends Partial<ToolbarAppearance> {
  id: string;
  type: string;
  action?: string;
  activate?: (context: CardToolbarActivation) => void;
  draggable?: boolean;
  keepVisible?: boolean;
  section: 'cards' | 'more' | 'actions' | 'layout';
  iconShape?: 'medium' | 'document';
  moreBefore?: string;
}

const moreTrigger: ResponsiveToolbarEntry = {
  id: 'more', type: 'more', icon: MoreHorizontal, accent: 'bg-n-600 text-white', action: 'more', section: 'layout'
};
const divider: ResponsiveToolbarEntry = { id: 'divider', type: 'divider', section: 'layout' };

const toolbarMetrics = {
  small: { mediumIcon: 24, largeIcon: 28, rowPadding: 10, listPadding: 8, more: 12, trash: 80 },
  medium: { mediumIcon: 28, largeIcon: 32, rowPadding: 17, listPadding: 10, more: 16, trash: 89 },
  large: { mediumIcon: 28, largeIcon: 32, rowPadding: 17, listPadding: 10, more: 16, trash: 89 }
};

export type ToolbarSize = keyof typeof toolbarMetrics;
// The measured rail excludes both board headers.
export const compactToolbarHeight = 750;
export const compactTrashHeight = 110;

function fitToolbar(toolbarEntries: readonly ResponsiveToolbarEntry[], size: ToolbarSize, height: number, selected: Set<string>, interfaceScale: number) {
  const metrics = toolbarMetrics[size];
  const main = new Set(toolbarEntries.filter(item => selected.has(item.id)));
  const extraCards = toolbarEntries.filter(item => item.section === 'more' && !main.has(item));
  for (const entry of [...extraCards]) {
    const target = extraCards.find(item => item.id === entry.moreBefore);
    if (!target || target === entry) continue;
    extraCards.splice(extraCards.indexOf(entry), 1);
    extraCards.splice(extraCards.indexOf(target), 0, entry);
  }
  const hiddenCards = toolbarEntries.filter(item => item.section === 'cards' && !main.has(item));
  const collapsed: ResponsiveToolbarEntry[] = [];
  const collapseOrder = [...main].reverse().sort((a, b) => Number(Boolean(a.keepVisible)) - Number(Boolean(b.keepVisible)));
  const renderMain = () => {
    const cards = [...main].filter(item => item.section !== 'actions');
    const actions = [...main].filter(item => item.section === 'actions');
    if (extraCards.length || hiddenCards.length || collapsed.length) cards.push(moreTrigger);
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
    collapsed.push(entry);
    mainItems = renderMain();
  }
  const moreItems = [
    ...extraCards,
    ...collapsed.filter(item => item.section !== 'actions'),
    ...hiddenCards,
    ...collapsed.filter(item => item.section === 'actions')
  ];
  return { mainItems, moreItems, fits: renderedHeight(mainItems) <= height };
}

/** Keep the preferred density and move trailing tools into More as space runs out. */
export function fitResponsiveToolbar(toolbarEntries: readonly ResponsiveToolbarEntry[], preferredSize: ToolbarSize, visibleHeight: number, visibleItems: unknown, interfaceScale = 1) {
  const selected = new Set<string>(Array.isArray(visibleItems) ? visibleItems : DEFAULT_TOOLBAR_VISIBLE_ITEMS);
  if (visibleHeight < compactToolbarHeight) preferredSize = 'small';
  const preferred = fitToolbar(toolbarEntries, preferredSize, visibleHeight, selected, interfaceScale);
  if (preferredSize !== 'small' && !preferred.fits) {
    const compact = fitToolbar(toolbarEntries, 'small', visibleHeight, selected, interfaceScale);
    return { mainItems: compact.mainItems, moreItems: compact.moreItems, toolbarSize: 'small' as const };
  }
  return { mainItems: preferred.mainItems, moreItems: preferred.moreItems, toolbarSize: preferredSize };
}
