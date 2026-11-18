import { Folder, Gamepad2, Home, LayoutTemplate, PenSquare } from 'lucide-react';
import { BOARD_COLOR_OPTIONS, BOARD_ICON_OPTIONS, DEFAULT_BOARD_ICON } from '../../shared/domain/containerContent';

// Map shared icon definitions to UI components. The server uses the same choices.
const BOARD_ICON_MAP: Record<string, any> = { pen: PenSquare, folder: Folder, layout: LayoutTemplate, gamepad: Gamepad2 };
export const boardIconOptions = BOARD_ICON_OPTIONS.map(option => ({ ...option, icon: BOARD_ICON_MAP[option.value] }));

export const boardColorOptions = BOARD_COLOR_OPTIONS;

// Lucide component for a board's `icon` field ('home' is the root board).
export const getBoardIcon = (icon: any) => icon === 'home' ? Home
  : Object.hasOwn(BOARD_ICON_MAP, icon) ? BOARD_ICON_MAP[icon] : BOARD_ICON_MAP[DEFAULT_BOARD_ICON];
