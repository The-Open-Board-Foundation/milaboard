import { ICON_SIZE } from '../lib/uiScale';
import { Forward, UserRound } from 'lucide-react';

export default function SharedBoardBadges() {
  return <>
    <span className="mila-shared-board-badge -left-1" title="Shortcut"><Forward size={ICON_SIZE.sm} strokeWidth={2.5} /></span>
    <span className="mila-shared-board-badge -right-1" title="Shared board"><UserRound size={ICON_SIZE.sm} strokeWidth={2.5} /></span>
  </>;
}
