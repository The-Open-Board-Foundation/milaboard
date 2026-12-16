import { BookOpen, BriefcaseBusiness, CalendarDays, Camera, Folder, Gamepad2, GraduationCap, Home, LayoutTemplate, MapPin, Music2, Palette, PenSquare } from 'lucide-react';
import { BOARD_COLOR_OPTIONS, BOARD_ICON_OPTIONS, DEFAULT_BOARD_ICON } from '../../shared/domain/containerContent';

// Map shared icon definitions to UI components. The server uses the same choices.
const BOARD_ICON_MAP: Record<string, any> = {
  pen: PenSquare, folder: Folder, layout: LayoutTemplate, gamepad: Gamepad2,
  briefcase: BriefcaseBusiness, calendar: CalendarDays, palette: Palette, book: BookOpen,
  graduation: GraduationCap, map: MapPin, camera: Camera, music: Music2
};
export const boardIconOptions = BOARD_ICON_OPTIONS.map(option => ({ ...option, icon: BOARD_ICON_MAP[option.value] }));

export const boardColorOptions = BOARD_COLOR_OPTIONS;

// Lucide component for a board's `icon` field ('home' is the root board).
export const getBoardIcon = (icon: any) => icon === 'home' ? Home
  : Object.hasOwn(BOARD_ICON_MAP, icon) ? BOARD_ICON_MAP[icon] : BOARD_ICON_MAP[DEFAULT_BOARD_ICON];

const BOARD_ICON_HINTS: [string, RegExp][] = [
  ['briefcase', /\b(project|client|work|product)\b/i],
  ['calendar', /\b(schedule|calendar|meeting|weekly|events?)\b/i],
  ['palette', /\b(design|moodboard|creative|art)\b/i],
  ['book', /\b(book|reading|writing|story)\b/i],
  ['graduation', /\b(study|class|learning|course|research)\b/i],
  ['map', /\b(travel|trip|itinerary|places)\b/i],
  ['camera', /\b(photo|photography|film|camera)\b/i],
  ['music', /\b(music|audio|playlist|song)\b/i],
  ['gamepad', /\b(game|games|gaming)\b/i]
];

export const getSuggestedBoardIconOptions = (title: unknown) => {
  const suggested = typeof title === 'string'
    ? new Set(BOARD_ICON_HINTS.filter(([, pattern]) => pattern.test(title)).map(([value]) => value))
    : new Set<string>();
  if (!suggested.size) return boardIconOptions;
  return [...boardIconOptions.filter(option => suggested.has(option.value)),
    ...boardIconOptions.filter(option => !suggested.has(option.value))];
};
