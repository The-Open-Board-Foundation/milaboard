import { MoreHorizontal } from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

export default function SidebarMoreIcon() {
  return <span className="mila-toolbar-more-trigger-icon flex items-center justify-center rounded-ui-sm bg-n-600 text-white">
    <MoreHorizontal size={ICON_SIZE.xl} strokeWidth={2} aria-hidden="true" />
  </span>;
}
