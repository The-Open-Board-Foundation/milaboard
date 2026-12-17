import { Captions, Image } from 'lucide-react';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import type { SidebarControlProps, CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

function DocumentDisplayModeControl({ presentation, disabled }: SidebarControlProps) {
  return <SidebarActionControl label="Display mode" Icon={Image} active={presentation.detailView} title="Display mode" disabled={disabled} onToggle={presentation.toggleDisplayMode} dataDocumentModeToggle />;
}

function DocumentCaptionControl({ presentation, disabled }: SidebarControlProps) {
  return presentation.detailView ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled} onToggle={presentation.toggleCaption} /> : null;
}

export function DocumentSelectedSidebar(slots: CardSidebarSlots) {
  return <>{slots.color}<DocumentDisplayModeControl presentation={slots.presentation} disabled={slots.disabled} /><DocumentCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.shared}</>;
}

export function DocumentEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.color}{slots.shared}<DocumentDisplayModeControl presentation={slots.presentation} disabled={slots.disabled} /><DocumentCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.formatting}</>;
}
