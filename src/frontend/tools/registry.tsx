import { registerBundledCards } from './bundledCardRegistry';
import { fitResponsiveToolbar, type ToolbarSize } from './responsiveToolbar';
export type { ResponsiveToolbarEntry } from './responsiveToolbar';
import { arrowCard } from './arrow/arrowTool';
import { boardCard, shortcutCard } from './board/boardTool';
import { columnCard } from './column/columnTool';
import { commentCard } from './comment/commentTool';
import { colorCard } from './color/colorTool';
import { drawCard } from './draw/drawTool';
import { documentCard } from './document/documentTool';
import { fileCard } from './file/fileTool';
import { linkCard } from './link/linkTool';
import { noteCard } from './note/noteTool';
import { todoCard } from './todo/todoTool';
import { tableCard } from './table/tableTool';
import { hasItemCapability } from '../../shared/domain/itemTypes';
import { validateItemData } from '../../shared/domain/itemValidation';
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, CardTool, ItemData } from './cardConfiguration';

// Each card type exports one CardDefinition from its tool file. Everything
// below is derived from this list.
const cardDefinitions: CardDefinition[] = [
  noteCard, linkCard, todoCard, commentCard, documentCard, fileCard, colorCard, tableCard,
  boardCard, shortcutCard, columnCard, drawCard, arrowCard
];

export const cardSidebars: Record<string, CardSidebarDefinition> = Object.fromEntries(cardDefinitions.map(card => [card.type, card.sidebar]));
export const cardMenus: Record<string, CardMenuDefinition> = Object.fromEntries(cardDefinitions.filter(card => card.menu).map(card => [card.type, card.menu as CardMenuDefinition]));

const registration = registerBundledCards(cardDefinitions);
const { creations, toolbarEntries } = registration;
export const tools = cardDefinitions.filter(card => !card.hidden).map(card => registration.tools.get(card.type)!);
export const toolRegistry: Record<string, CardTool> = Object.assign(Object.create(null), Object.fromEntries(registration.tools));

export const getCardTool = (type: string) => toolRegistry[type];

export const isToolbarItemVisible = (visibleItems: unknown, type: string) => Array.isArray(visibleItems)
  && visibleItems.includes(type);

export const defaultToolbarVisibleItems = DEFAULT_TOOLBAR_VISIBLE_ITEMS;

export const resolveDropSpec = (id: string): { type: string; dataOverrides: ItemData } => {
  const creation = creations.get(id);
  if (!creation) return { type: id, dataOverrides: {} };
  const { toolbar, tool } = creation;
  const dataOverrides = toolbar.createData?.() ?? {};
  if (toolbar.createData) {
    const data = { ...tool.getInitialData(), ...dataOverrides };
    const error = validateItemData({ id: 'toolbar-variant', type: tool.type, x: 0, y: 0, data });
    if (error) throw new Error(`Invalid creation data for ${id}: ${error}`);
  }
  return { type: tool.type, dataOverrides };
};

export const toolbarVariantPreviews = [...creations].filter(([, entry]) => entry.toolbar.createData).map(([id]) => id);

export const isSupportedUnsortedToolbarDrop = (id: string) => {
  const target = creations.get(id)?.tool.type ?? id;
  return Boolean(toolRegistry[target]) && hasItemCapability(target, 'unsorted');
};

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
  .filter(item => (item.section === 'cards' || item.section === 'more') && item.draggable)
  .map(item => ({ label: item.label, type: item.type }));

export const filePlaceholderMenuAction = {
  label: 'New Image/File Placeholder',
  type: 'file',
  selectOnCreate: false,
  data: { width: 338, height: 198 }
};
