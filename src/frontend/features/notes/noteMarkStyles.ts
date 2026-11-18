import { NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent';

export function getNoteMarkForeground(textColor: any, highlight: any) {
  const explicit = textColor && (NOTE_TEXT_COLORS as any)[textColor];
  if (explicit) return explicit;
  if (!highlight || !(NOTE_HIGHLIGHT_COLORS as any)[highlight]) return undefined;
  return highlight === 'darkgrey' ? '#fff' : '#323b4a';
}
