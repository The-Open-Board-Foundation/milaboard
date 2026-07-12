import {
  ArrowUpRight, Brush, FileText, FileUp, Grid2X2, Heading1,
  Image as ImageIcon, Link2, ListChecks, MapPinned, Menu, MessageSquare,
  MoreHorizontal, Music, Palette, PanelTop, Pencil, Table2, Video
} from 'lucide-react';
import { ArrowTool } from './arrow/arrowTool.jsx';
import { BoardNodeTool, ShortcutTool } from './board/boardTool.jsx';
import { ColumnTool } from './column/columnTool.jsx';
import { DrawTool } from './draw/drawTool.jsx';
import { LinkTool } from './link/linkTool.jsx';
import { NoteTool } from './note/noteTool.jsx';
import { TodoTool } from './todo/todoTool.jsx';

// ────────────────────────────────────────────────────────────────────────────
// This module is the single source of truth for sidebar-creatable board item
// types. The sidebar toolbar, the canvas context menu, drag-and-drop, and the
// settings "toolbar options" tab all derive from the definitions here —
// adding a new card type should only require touching this file (and adding
// its type-specific tool module). Hidden system types that
// aren't user-creatable from the sidebar (arrows, shortcuts) are registered
// separately below.
// ────────────────────────────────────────────────────────────────────────────

export const tools = [
  new BoardNodeTool(),
  new NoteTool(),
  new LinkTool(),
  new TodoTool(),
  new ColumnTool(),
  new DrawTool()
];

// Combine standard sidebar tools with hidden system tools: arrows (created
// via canvas drag) and shortcuts (created via the board node context menu).
// Neither gets a sidebar tile, a drag ghost, or a "New X" context-menu entry.
export const toolRegistry = {
  ...Object.fromEntries(tools.map((tool) => [tool.type, tool])),
  'arrow': new ArrowTool(),
  'shortcut': new ShortcutTool()
};

// Item types that don't have a dedicated BoardTool yet. They create a note
// pre-filled with placeholder text instead. Give one a real implementation by
// adding a BoardTool class and deleting its entry here.
export const placeholderSpecs = {
  comment: { text: 'New Comment' },
  table: { text: 'New Table' },
  image: { text: 'Image Placeholder' },
  upload: { text: 'Upload Placeholder' }
};

// Resolve any toolbar/context-menu type to the concrete item it creates.
export const resolveDropSpec = (type) => (
  placeholderSpecs[type]
    ? { type: 'note', dataOverrides: { ...placeholderSpecs[type] } }
    : { type, dataOverrides: {} }
);

// Sidebar toolbar layout. `action` entries trigger app behavior instead of
// creating an item ('more' opens the overflow panel, 'draw' starts drawing).
export const sidebarToolbarItems = [
  { type: 'note', label: 'Note', icon: Menu, draggable: true },
  { type: 'link', label: 'Link', icon: Link2, draggable: true },
  { type: 'todo', label: 'To-do', icon: ListChecks, draggable: true },
  { type: 'arrow', label: 'Line', icon: ArrowUpRight, draggable: true, bareIcon: true },
  { type: 'board', label: 'Board', icon: Grid2X2, draggable: true, accent: 'bg-[#5d78ff] text-white' },
  { type: 'column', label: 'Column', icon: PanelTop, draggable: true },
  { type: 'comment', label: 'Comment', icon: MessageSquare, draggable: true, accent: 'text-[#7fa1ff]' },
  { type: 'table', label: 'Table', icon: Table2, draggable: true },
  { type: 'more', label: '', icon: MoreHorizontal, draggable: false, accent: 'bg-[#6b6b6b] text-white', action: 'more' },
  { type: 'divider' },
  { type: 'image', label: 'Add image', icon: ImageIcon, draggable: true },
  { type: 'upload', label: 'Upload', icon: FileUp, draggable: true },
  { type: 'draw', label: 'Draw', icon: Pencil, draggable: false, action: 'draw' }
];

// Overflow ("more") panel entries. Only 'sketch' has behavior today.
export const moreToolbarItems = [
  { type: 'sketch', label: 'Sketch', icon: Brush, iconClass: 'text-[#d8d8d8]', action: 'draw' },
  { type: 'color', label: 'Color', icon: Palette, iconClass: 'text-[#e55772]', tileClass: 'bg-[#4a4a4a]' },
  { type: 'document', label: 'Document', icon: FileText, iconClass: 'text-[#d8d8d8]' },
  { type: 'audio', label: 'Audio', icon: Music, iconClass: 'text-white', tileClass: 'bg-[#35bd74]' },
  { type: 'map', label: 'Map', icon: MapPinned, iconClass: 'text-[#ef5350]', tileClass: 'bg-[#f3d46b]' },
  { type: 'video', label: 'Video', icon: Video, iconClass: 'text-white', tileClass: 'bg-[#779ddc]' },
  { type: 'heading', label: 'Heading', icon: Heading1, iconClass: 'text-white', tileClass: 'bg-transparent border border-dashed border-[#8b8b8b]' }
];

// "New X" entries in the canvas right-click menu. `type: 'line'` is special-
// cased by the app (free-standing arrow); everything else goes through
// resolveDropSpec.
export const contextMenuCreatables = [
  { label: 'New Note', type: 'note' },
  { label: 'New Link', type: 'link' },
  { label: 'New To-do', type: 'todo' },
  { label: 'New Line', type: 'line' },
  { label: 'New Board', type: 'board', dataOverrides: { label: 'New Board' } },
  { label: 'New Column', type: 'column' },
  { label: 'New Comment', type: 'comment' },
  { label: 'New Table', type: 'table' }
];

// Which toolbar tiles are visible by default (Settings → Toolbar options).
export const defaultToolbarVisibleItems = [
  'note', 'link', 'todo', 'line', 'board', 'column',
  'comment', 'table', 'addImage', 'upload', 'draw'
];
