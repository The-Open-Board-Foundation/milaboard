import { useId } from 'react';
import { Button, ModalHeader } from '@the-open-board-foundation/milaboard-design/react';
import ToolbarModal from './ToolbarModal';

export default function WorkspaceGuide({ onClose }: { onClose: () => void }) {
  const guideId = useId();
  return <ToolbarModal label="Workspace guide" labelId={guideId} onClose={onClose}
    surfaceClass="mila-modal m-auto w-[min(30rem,calc(100vw-24px))] backdrop:bg-black/25">
    <div className="flex items-center justify-between gap-2 px-4 py-2">
      <ModalHeader title="Workspace guide" titleId={guideId} />
      <Button type="button" variant="ghost" data-toolbar-modal-close onClick={onClose}>Close</Button>
    </div>
    <div className="grid max-h-[65dvh] gap-4 overflow-y-auto p-5 text-sm">
      <section>
        <h2 className="font-semibold">Add to a board</h2>
        <p>Click a card tool to add a card, or drag the tool to a position on the board. Open More tools to find the other card types.</p>
      </section>
      <section>
        <h2 className="font-semibold">Edit a note</h2>
        <p>Double-click a note to edit it. Use Text style to change the format. Use Insert to add an emoji, a divider, a board link, or a mention.</p>
      </section>
      <section>
        <h2 className="font-semibold">Use a table</h2>
        <p>Select the table, then select a cell. Double-click to edit the cell. Select Formula to start a calculation. Press Escape to discard your edit.</p>
      </section>
      <section>
        <h2 className="font-semibold">Find keyboard shortcuts</h2>
        <p>Press <kbd>/</kbd> on the board to open the shortcut list.</p>
      </section>
    </div>
  </ToolbarModal>;
}
