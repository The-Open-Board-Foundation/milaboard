import { getBundledToolbarAction } from './actions/bundledActions';
import { fitResponsiveToolbar, type ResponsiveToolbarEntry, type ToolbarSize } from './responsiveToolbar';
export type { ResponsiveToolbarEntry } from './responsiveToolbar';
import { arrowCard } from './arrow/arrowTool';
import { boardCard, shortcutCard } from './board/boardTool';
import { columnCard } from './column/columnTool';
import { commentCard } from './comment/commentTool';
import { colorCard } from './color/colorTool';
import { drawCard } from './draw/drawTool';
import { documentCard } from './document/documentTool';
import { fileCard, imageToolbar } from './file/fileTool';
import { linkCard } from './link/linkTool';
import { noteCard } from './note/noteTool';
import { todoCard } from './todo/todoTool';
import { tableCard } from './table/tableTool';
import { hasItemCapability } from '../../shared/domain/itemTypes';
import { TOOLBAR_PLACEMENTS } from '../../shared/domain/toolbar';
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, CardTool, ItemData, ToolbarDefinition } from './cardConfiguration';

// Each card type exports one CardDefinition from its tool file. Everything
// below is derived from this list.
const cardDefinitions: CardDefinition[] = [
  noteCard, linkCard, todoCard, commentCard, documentCard, fileCard, colorCard, tableCard,
  boardCard, shortcutCard, columnCard, drawCard, arrowCard
];

export const cardSidebars: Record<string, CardSidebarDefinition> = Object.fromEntries(cardDefinitions.map(card => [card.type, card.sidebar]));
export const cardMenus: Record<string, CardMenuDefinition> = Object.fromEntries(cardDefinitions.filter(card => card.menu).map(card => [card.type, card.menu as CardMenuDefinition]));

const registeredTools = cardDefinitions.map(card => {
  const tool = card.createTool();
  tool.component = card.component;
  tool.unsortedComponent = card.unsortedComponent;
  tool.editOnCreate = card.toolbar?.editOnCreate ?? tool.editOnCreate;
  return { card, tool };
});

export const tools = registeredTools.filter(({ card }) => !card.hidden).map(({ tool }) => tool);
export const toolRegistry: Record<string, CardTool> = Object.assign(
  Object.create(null),
  Object.fromEntries(registeredTools.map(({ card, tool }) => [card.type, tool]))
);

export const getCardTool = (type: string) => toolRegistry[type];

export const isToolbarItemVisible = (visibleItems: unknown, type: string) => Array.isArray(visibleItems)
  && visibleItems.includes(type);

const standaloneToolbarDefinitions = [imageToolbar];
const toolbarDefinitions: ToolbarDefinition[] = [
  ...cardDefinitions.flatMap(card => [...(card.toolbar ? [card.toolbar] : []), ...(card.moreToolbars ?? [])]),
  ...standaloneToolbarDefinitions
];
const definitionsById = new Map(toolbarDefinitions.map(item => [item.id ?? item.type, item]));

export const defaultToolbarVisibleItems = DEFAULT_TOOLBAR_VISIBLE_ITEMS;

const placementsById = new Map(TOOLBAR_PLACEMENTS.map(placement => [placement.id, placement]));
export const resolveDropSpec = (type: string): { type: string; dataOverrides: ItemData } => {
  const drop = placementsById.get(type)?.drop;
  return drop ? { type: drop.type, dataOverrides: drop.dataOverrides() } : { type, dataOverrides: {} };
};

export const toolbarVariantPreviews = TOOLBAR_PLACEMENTS
  .filter(placement => placement.variantPreview)
  .map(placement => placement.id);

export const isSupportedUnsortedToolbarDrop = (type: string) => {
  const target = placementsById.get(type)?.drop?.type ?? type;
  return Boolean(toolRegistry[target]) && hasItemCapability(target, 'unsorted');
};

const toolbarEntries: ResponsiveToolbarEntry[] = TOOLBAR_PLACEMENTS.flatMap(({ id, section, iconShape, dragHint, priority }) => {
  const plugin = getBundledToolbarAction(id);
  const item: ToolbarDefinition | undefined = plugin
    ? { type: id, label: plugin.label, icon: plugin.icon, action: id, available: plugin.available }
    : definitionsById.get(id);
  if (!item || item.available === false || (!item.draggable && !item.action)) return [];
  return [{ ...item, id, section, iconShape, dragHint, priority: priority ?? (section === 'actions' ? 2 : 100) }];
});

export const isAvailableToolbarItem = (id: string) => toolbarEntries.some(item => item.id === id);

export function getResponsiveToolbarLayout(preferredSize: ToolbarSize, visibleHeight: number, visibleItems: unknown, interfaceScale = 1) {
  return fitResponsiveToolbar(toolbarEntries, preferredSize, visibleHeight, visibleItems, interfaceScale);
}

export const toolbarSettingsItems = toolbarEntries.map(item => ({
  id: item.id,
  type: item.type,
  label: item.label,
  icon: item.icon,
  available: true,
  settingsGroup: item.section === 'actions' ? 'actions' : 'main'
}));

export const contextMenuCreatables = toolbarEntries
  .filter(item => item.section === 'cards' && item.draggable && toolRegistry[item.type])
  .map(item => ({ label: `New ${item.label}`, type: item.type }));

export const filePlaceholderMenuAction = {
  label: 'New Image/File Placeholder',
  type: 'file',
  selectOnCreate: false,
  data: { width: 338, height: 198 }
};
