import { MapPinned, MoreHorizontal } from 'lucide-react';
import type { ElementType } from 'react';
import { ArrowTool, arrowSidebar, arrowToolbar } from './arrow/arrowTool';
import { BoardNodeTool, ShortcutTool, boardMenu, boardSidebar, boardToolbar, shortcutMenu } from './board/boardTool';
import { ColumnTool, columnSidebar, columnToolbar } from './column/columnTool';
import { CommentTool, commentSidebar, commentToolbar } from './comment/commentTool';
import { ColorTool, colorSidebar, colorToolbar } from './color/colorTool';
import { DrawTool, drawSidebar, drawToolbar, sketchToolbar } from './draw/drawTool';
import { DocumentTool, documentMenu, documentSidebar, documentToolbar } from './document/documentTool';
import { FileTool, fileSidebar, fileToolbar } from './file/fileTool';
import { LinkTool, linkMenu, linkSidebar, linkToolbar, audioToolbar, videoToolbar } from './link/linkTool';
import { NoteTool, noteMenu, noteSidebar, noteToolbar, headingToolbar } from './note/noteTool';
import { TodoTool, todoSidebar, todoToolbar } from './todo/todoTool';
import { TableTool, tableSidebar, tableToolbar } from './table/tableTool';
import { DEFAULT_TOOLBAR_VISIBLE_ITEMS } from '../../shared/domain/settings';
import type { CardMenuDefinition, CardSidebarDefinition } from './cardConfiguration';

export const cardSidebars: Record<string, CardSidebarDefinition> = {
  note: noteSidebar, link: linkSidebar, todo: todoSidebar, comment: commentSidebar,
  document: documentSidebar, file: fileSidebar, color: colorSidebar, table: tableSidebar,
  board: boardSidebar, shortcut: boardSidebar, column: columnSidebar, draw: drawSidebar, arrow: arrowSidebar
};
export const cardMenus: Record<string, CardMenuDefinition> = { board: boardMenu, shortcut: shortcutMenu, note: noteMenu, document: documentMenu, link: linkMenu };

type ToolbarDefinition = {
  id?: string;
  type: string;
  label?: string;
  icon?: ElementType;
  draggable?: boolean;
  available?: boolean;
  accent?: string;
  bareIcon?: boolean;
  action?: string;
  settingsGroup?: string;
  iconClass?: string;
  tileClass?: string;
  editOnCreate?: boolean;
};

// Assemble the card definitions used by the toolbar, creation menus, and canvas.
// Card modules provide toolbar entries and sidebar definitions.

const cardToolbars: ToolbarDefinition[] = [noteToolbar, linkToolbar, todoToolbar, arrowToolbar, boardToolbar, columnToolbar, commentToolbar, tableToolbar];
const editOnCreateTypes = new Set(cardToolbars.filter(item => item.editOnCreate).map(item => item.type));

export const tools = [
  new BoardNodeTool(),
  new NoteTool(),
  new LinkTool(),
  new TodoTool(),
  new ColumnTool(),
  new CommentTool(),
  new ColorTool(),
  new TableTool(),
  new DrawTool(),
  new FileTool(),
  new DocumentTool()
].map((tool: any) => {
  tool.editOnCreate = editOnCreateTypes.has(tool.type);
  return tool;
});

// Combine standard sidebar tools with hidden system tools: arrows (created
// via canvas drag) and shortcuts (created via the board node context menu).
// Neither gets a sidebar tile, a drag ghost, or a "New X" context-menu entry.
export const toolRegistry = {
  ...Object.fromEntries(tools.map((tool: any) => [tool.type, tool])),
  'arrow': new ArrowTool(),
  'shortcut': new ShortcutTool()
};

export const isToolbarItemVisible = (visibleItems: any, type: any) => Array.isArray(visibleItems)
  && visibleItems.includes(type);

// Resolve toolbar aliases to a concrete registered item and its initial data.
// Heading is a note with a heading block. Audio and Video are link variants.
export const resolveDropSpec = (type: any) => type === 'heading'
  ? {
    type: 'note',
    dataOverrides: {
      content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' } }] },
      backgroundColor: 'transparent'
    }
  }
  : type === 'audio' || type === 'video'
    ? { type: 'link', dataOverrides: { linkType: type, url: null as any, width: 338, widthGU: 34, height: 68, minHeight: 58 } }
    : ({ type, dataOverrides: {} });

const unsortedToolbarDropTypes = new Set<any>(['note', 'link', 'todo', 'board', 'column', 'comment', 'table', 'document', 'heading', 'color', 'audio', 'video']);
export const isSupportedUnsortedToolbarDrop = (type: any) => unsortedToolbarDropTypes.has(type)
  && Boolean(toolRegistry[resolveDropSpec(type).type]);

// Sidebar toolbar layout. `action` entries trigger app behavior instead of
// creating an item ('more' opens the overflow panel, 'draw' starts drawing).
export const sidebarToolbarItems: ToolbarDefinition[] = [
  ...cardToolbars,
  { type: 'more', label: '', icon: MoreHorizontal, draggable: false, accent: 'bg-n-600 text-white', action: 'more' },
  { type: 'divider' },
  fileToolbar,
  drawToolbar
];


// Overflow ("more") panel entries.
export const moreToolbarItems: ToolbarDefinition[] = [
  sketchToolbar,
  colorToolbar,
  documentToolbar,
  audioToolbar,
  { type: 'map', label: 'Map', icon: MapPinned, iconClass: 'text-tool-red', tileClass: 'bg-tool-yellow', available: false },
  videoToolbar,
  headingToolbar
];

export const isAvailableToolbarItem = (id: any) => {
  const sidebarItem = sidebarToolbarItems.find((item) => item.type === id);
  if (sidebarItem) return sidebarItem.available !== false && (sidebarItem.draggable || Boolean(sidebarItem.action));
  const moreItem = moreToolbarItems.find((item) => (item.id || item.type) === id);
  return Boolean(moreItem?.available);
};

const mainByType = Object.fromEntries(sidebarToolbarItems.map((item) => [item.type, item]));
const moreById = Object.fromEntries(moreToolbarItems.map((item) => [item.id || item.type, item]));

const responsiveToolbarDefinitions = [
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
  { id: 'upload', source: mainByType.upload, height: 'square', priority: 2, behavior: 'hide', action: true },
  { id: 'draw', source: mainByType.draw, height: 'square', priority: 2, behavior: 'hide', action: true }
];

const toolbarSizeMetrics: Record<string, any> = {
  small: { short: 35, square: 43, more: 14, divider: 1, padding: 13, trash: 40 },
  medium: { short: 38, square: 48, more: 16, divider: 1, padding: 18, trash: 45 },
  large: { short: 38, square: 48, more: 16, divider: 1, padding: 18, trash: 50 }
};

/** Return the native-order main and More lists for the current toolbar height. */

export function getResponsiveToolbarLayout(toolbarSize: any, visibleHeight: any, visibleItems: any): { mainItems: any[], moreItems: any[] } {
  const metrics = toolbarSizeMetrics[toolbarSize] || toolbarSizeMetrics.large;
  const selected = new Set<any>(Array.isArray(visibleItems) ? visibleItems : defaultToolbarVisibleItems);
  
  const entries: any[] = responsiveToolbarDefinitions.flatMap((definition, index) => {
    
    const item: any = definition.source;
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
    if (hasMore) rendered.push(entries.find(item => item.id === 'more'));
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
