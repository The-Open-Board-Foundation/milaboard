import { GitBranch, MapPinned, MoreHorizontal } from 'lucide-react';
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
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ItemData, ToolbarDefinition } from './cardConfiguration';

// Each card type exports one CardDefinition from its tool file. Everything
// below is derived from this list.
const cardDefinitions: CardDefinition[] = [
  noteCard, linkCard, todoCard, commentCard, documentCard, fileCard, colorCard, tableCard,
  boardCard, shortcutCard, columnCard, drawCard, arrowCard
];

export const cardSidebars: Record<string, CardSidebarDefinition> = Object.fromEntries(cardDefinitions.map(card => [card.type, card.sidebar]));
export const cardMenus: Record<string, CardMenuDefinition> = Object.fromEntries(cardDefinitions.filter(card => card.menu).map(card => [card.type, card.menu as CardMenuDefinition]));

// Assemble the card definitions used by the toolbar, creation menus, and canvas.
// Card modules provide toolbar entries and sidebar definitions.

const toolOrder = ['board', 'note', 'link', 'todo', 'column', 'comment', 'color', 'table', 'draw', 'file', 'document'];

const cardToolbars: ToolbarDefinition[] = [noteCard, linkCard, todoCard, arrowCard, boardCard, columnCard, commentCard, tableCard]
  .map(card => card.toolbar as ToolbarDefinition);
const editOnCreateTypes = new Set(cardToolbars.filter(item => item.editOnCreate).map(item => item.type));

export const tools = cardDefinitions
  .filter(card => !card.hidden)
  .sort((a, b) => toolOrder.indexOf(a.type) - toolOrder.indexOf(b.type))
  .map(card => {
    const tool = card.createTool();
    tool.component = card.component;
    tool.unsortedComponent = card.unsortedComponent;
    tool.editOnCreate = editOnCreateTypes.has(tool.type);
    return tool;
  });

// Combine standard sidebar tools with hidden system tools: arrows (created
// via canvas drag) and shortcuts (created via the board node context menu).
// Neither gets a sidebar tile, a drag ghost, or a "New X" context-menu entry.
export const toolRegistry = {
  ...Object.fromEntries(tools.map(tool => [tool.type, tool])),
  ...Object.fromEntries(cardDefinitions.filter(card => card.hidden).map(card => [card.type, (() => { const tool = card.createTool(); tool.component = card.component; tool.unsortedComponent = card.unsortedComponent; return tool; })()]))
};

export const getCardTool = (type: string) => toolRegistry[type as keyof typeof toolRegistry];

export const isToolbarItemVisible = (visibleItems: unknown, type: string) => Array.isArray(visibleItems)
  && visibleItems.includes(type);

// Resolve toolbar aliases to a concrete registered item and its initial data.
// Heading is a note with a heading block. Audio and Video are link variants.
export const resolveDropSpec = (type: string): { type: string; dataOverrides: ItemData } => type === 'heading'
  ? {
    type: 'note',
    dataOverrides: {
      content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' } }] },
      backgroundColor: 'transparent'
    }
  }
  : type === 'audio' || type === 'video'
    ? { type: 'link', dataOverrides: { linkType: type, url: null, width: 338, widthGU: 34, height: 68, minHeight: 58 } }
    : ({ type, dataOverrides: {} });

const unsortedToolbarDropTypes = new Set<string>(['note', 'link', 'todo', 'board', 'column', 'comment', 'table', 'document', 'heading', 'color', 'audio', 'video']);
export const isSupportedUnsortedToolbarDrop = (type: string) => unsortedToolbarDropTypes.has(type)
  && Boolean(toolRegistry[resolveDropSpec(type).type]);

// Sidebar toolbar layout. `action` entries trigger app behavior instead of
// creating an item ('more' opens the overflow panel, 'draw' starts drawing).
const githubToolbar: ToolbarDefinition = {
  type: 'github', label: 'GitHub', icon: GitBranch, draggable: false, action: 'github', available: true, settingsGroup: 'actions'
};

export const sidebarToolbarItems: ToolbarDefinition[] = [
  ...cardToolbars,
  { type: 'more', label: '', icon: MoreHorizontal, draggable: false, accent: 'bg-n-600 text-white', action: 'more' },
  { type: 'divider' },
  imageToolbar as ToolbarDefinition,
  fileCard.toolbar as ToolbarDefinition,
  drawCard.toolbar as ToolbarDefinition,
  githubToolbar
];


// Overflow ("more") panel entries.
const moreOrder = ['sketch', 'color', 'document', 'audio', 'map', 'video', 'heading'];
const mapToolbar: ToolbarDefinition = { type: 'map', label: 'Map', icon: MapPinned, iconClass: 'text-tool-red', tileClass: 'bg-tool-yellow', available: false };
export const moreToolbarItems: ToolbarDefinition[] = [...cardDefinitions.flatMap(card => card.moreToolbars ?? []), mapToolbar]
  .sort((a, b) => moreOrder.indexOf(a.id || a.type) - moreOrder.indexOf(b.id || b.type));

export const isAvailableToolbarItem = (id: string) => {
  const sidebarItem = sidebarToolbarItems.find((item) => item.type === id);
  if (sidebarItem) return sidebarItem.available !== false && (sidebarItem.draggable || Boolean(sidebarItem.action));
  const moreItem = moreToolbarItems.find((item) => (item.id || item.type) === id);
  return Boolean(moreItem?.available);
};

const mainByType = Object.fromEntries(sidebarToolbarItems.map((item) => [item.type, item]));
const moreById = Object.fromEntries(moreToolbarItems.map((item) => [item.id || item.type, item]));

type ToolbarHeightKind = 'short' | 'square' | 'more' | 'divider';

interface ResponsiveToolbarDefinition {
  id: string;
  source: ToolbarDefinition | undefined;
  height: ToolbarHeightKind;
  priority: number;
  behavior?: 'hide';
  action?: boolean;
}

/** A toolbar tile with the values that decide where it goes. */
export interface ResponsiveToolbarEntry extends ToolbarDefinition {
  heightKind: ToolbarHeightKind;
  collapsePriority: number;
  collapseBehavior: string;
  canonicalIndex: number;
}

const responsiveToolbarDefinitions: ResponsiveToolbarDefinition[] = [
  { id: 'note', source: mainByType.note, height: 'short', priority: 100 },
  { id: 'link', source: mainByType.link, height: 'short', priority: 100 },
  { id: 'todo', source: mainByType.todo, height: 'short', priority: 100 },
  { id: 'arrow', source: mainByType.arrow, height: 'square', priority: 100 },
  { id: 'board', source: mainByType.board, height: 'square', priority: 10 },
  { id: 'column', source: mainByType.column, height: 'square', priority: 100 },
  { id: 'comment', source: mainByType.comment, height: 'square', priority: 100 },
  { id: 'table', source: mainByType.table, height: 'square', priority: 100 },
  { id: 'sketch', source: moreById.sketch, height: 'square', priority: 10000 },
  { id: 'color', source: moreById.color, height: 'square', priority: 10000 },
  { id: 'document', source: moreById.document, height: 'square', priority: 10000 },
  { id: 'audio', source: moreById.audio, height: 'square', priority: 10000 },
  { id: 'map', source: moreById.map, height: 'square', priority: 10000 },
  { id: 'video', source: moreById.video, height: 'square', priority: 10000 },
  { id: 'heading', source: moreById.heading, height: 'short', priority: 10000 },
  { id: 'more', source: mainByType.more, height: 'more', priority: 0 },
  { id: 'divider', source: mainByType.divider, height: 'divider', priority: 0 },
  { id: 'image', source: mainByType.image, height: 'square', priority: 2, behavior: 'hide', action: true },
  { id: 'upload', source: mainByType.upload, height: 'square', priority: 2, behavior: 'hide', action: true },
  { id: 'draw', source: mainByType.draw, height: 'square', priority: 2, behavior: 'hide', action: true },
  { id: 'github', source: mainByType.github, height: 'square', priority: 2, action: true }
];

interface ToolbarSizeMetrics {
  short: number;
  square: number;
  more: number;
  divider: number;
  padding: number;
  trash: number;
}

const toolbarSizeMetrics: Record<string, ToolbarSizeMetrics> = {
  small: { short: 35, square: 43, more: 14, divider: 1, padding: 13, trash: 40 },
  medium: { short: 38, square: 48, more: 16, divider: 1, padding: 18, trash: 45 },
  large: { short: 38, square: 48, more: 16, divider: 1, padding: 18, trash: 50 }
};

/** Return the native-order main and More lists for the current toolbar height. */

export function getResponsiveToolbarLayout(toolbarSize: string, visibleHeight: number, visibleItems: unknown): { mainItems: ResponsiveToolbarEntry[], moreItems: ResponsiveToolbarEntry[] } {
  const metrics = toolbarSizeMetrics[toolbarSize] || toolbarSizeMetrics.large;
  const selected = new Set<string>(Array.isArray(visibleItems) ? visibleItems : defaultToolbarVisibleItems);
  
  const entries: ResponsiveToolbarEntry[] = responsiveToolbarDefinitions.flatMap((definition, index) => {
    const item = definition.source;
    if (!item) return [];
    if (definition.action && !selected.has(definition.id)) return [];
    const preferred = selected.has(definition.id);
    const priority = definition.id === 'more' || definition.id === 'divider'
      ? 0
      : definition.priority >= 10000
      ? (preferred ? 99 : 10000)
      : (preferred ? Math.min(definition.priority, 99) : 10000);
    return [{ ...item, id: definition.id, heightKind: definition.height, collapsePriority: priority,
      collapseBehavior: definition.behavior || 'collapse', canonicalIndex: index }];
  });

  const initiallyCollapsed = entries.filter(item => item.collapsePriority >= 10000 && item.collapseBehavior === 'collapse');
  let main = entries.filter(item => item.collapsePriority < 10000);
  const collapsed = [...initiallyCollapsed];
  const collapsible = entries.filter(item => item.collapsePriority > 0)
    .sort((a, b) => b.collapsePriority - a.collapsePriority || b.canonicalIndex - a.canonicalIndex);
  const getRendered = () => {
    const collapsedForMore = collapsed.filter(item => item.collapseBehavior === 'collapse');
    const hasMore = collapsedForMore.length > 0;
    const rendered = main.filter(item => item.id !== 'more');
    const moreEntry = entries.find(item => item.id === 'more');
    if (hasMore && moreEntry) rendered.push(moreEntry);
    return { rendered, collapsedForMore, hasMore };
  };
  const getHeight = () => getRendered().rendered.reduce((height, item) => (
    height + metrics[item.heightKind] + metrics.padding
  ), 0);
  const budget = Math.max(0, visibleHeight - metrics.trash);
  while (getHeight() > budget) {
    const next = collapsible.find(item => main.some(mainItem => mainItem.id === item.id));
    if (!next) break;
    main = main.filter(item => item.id !== next.id);
    collapsed.push(next);
  }

  const { rendered, collapsedForMore } = getRendered();
  const mainItems = rendered.sort((a, b) => a.canonicalIndex - b.canonicalIndex);
  return { mainItems, moreItems: collapsedForMore };
}

export const toolbarSettingsItems = [
  ...sidebarToolbarItems.filter((item) => item.type !== 'more' && item.type !== 'divider').map((item) => ({
    id: item.type,
    type: item.type,
    label: item.label,
    icon: item.icon,
    available: isAvailableToolbarItem(item.type),
    settingsGroup: item.settingsGroup || 'main'
  })),
  ...moreToolbarItems.map((item) => ({ ...item, id: item.id || item.type, available: isAvailableToolbarItem(item.id || item.type), settingsGroup: 'main' }))
];

// "New X" entries in the canvas right-click menu.
export const contextMenuCreatables = sidebarToolbarItems
  .filter((item) => item.draggable && item.available !== false && toolRegistry[item.type])
  .map((item) => ({
    label: `New ${item.label}`,
    type: item.type
  }));

export const filePlaceholderMenuAction = {
  label: 'New Image/File Placeholder',
  type: 'file',
  selectOnCreate: false,
  data: { width: 338, height: 198 }
};

// Which toolbar tiles are visible by default (Settings → Toolbar options).
export const defaultToolbarVisibleItems = DEFAULT_TOOLBAR_VISIBLE_ITEMS;
