import { Captions, Type } from 'lucide-react';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import type { SidebarPresentation } from '../../frontend/tools/cardConfiguration';

export default function TableMetadataToolbar({ presentation }: { presentation: SidebarPresentation }) {
  if (presentation.type !== 'table') return null;
  return (
    <div className="mila-table-rail" role="group" aria-label="Table title and caption tools">
      <SidebarActionControl label="Title" title="Title" Icon={Type} active={presentation.titleVisible}
        disabled={typeof presentation.toggleTitle !== 'function'} preserveFocus onToggle={presentation.toggleTitle} />
      <SidebarActionControl label="Caption" title="Caption" Icon={Captions} active={presentation.captionVisible}
        disabled={typeof presentation.toggleCaption !== 'function'} preserveFocus onToggle={presentation.toggleCaption} />
    </div>
  );
}
