import { NOTE_HIGHLIGHT_COLORS, NOTE_TEXT_COLORS } from '../../../shared/domain/noteContent.js';

export function getNoteMarkForeground(textColor, highlight) {
  const explicit = textColor && NOTE_TEXT_COLORS[textColor];
  if (explicit) return explicit;
  if (!highlight || !NOTE_HIGHLIGHT_COLORS[highlight]) return undefined;
  return highlight === 'darkgrey' ? '#fff' : '#323b4a';
}
