import { Folder, Gamepad2, Home, LayoutTemplate, PenSquare } from 'lucide-react';
import { DEFAULT_BOARD_COLOR } from './colors.js';

// Single source of truth for the board accent choices. The context menu,
// breadcrumbs and board-node cards all map a board's `icon` field through here.
export const boardIconOptions = [
  { value: 'pen', label: 'Sketch', icon: PenSquare },
  { value: 'folder', label: 'Folder', icon: Folder },
  { value: 'layout', label: 'Board', icon: LayoutTemplate },
  { value: 'gamepad', label: 'Game', icon: Gamepad2 }
];

export const boardColorOptions = [DEFAULT_BOARD_COLOR, '#d15ce7', '#91bfd9', '#f0a08e', '#f59e0b', '#22c55e', '#3b82f6', '#64748b'];

const BOARD_ICON_MAP = Object.fromEntries(boardIconOptions.map((option) => [option.value, option.icon]));

// Lucide component for a board's `icon` field ('home' is the root board).
export const getBoardIcon = (icon) => (icon === 'home' ? Home : BOARD_ICON_MAP[icon] || PenSquare);
