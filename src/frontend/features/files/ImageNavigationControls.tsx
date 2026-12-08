import { MediaNavigation } from '@the-open-board-foundation/milaboard-design/react';

export default function ImageNavigationControls({ canNavigate = false, onNavigate }: any) {
  return <MediaNavigation canNavigate={canNavigate} onNavigate={onNavigate} className="text-white/75" />;
}
