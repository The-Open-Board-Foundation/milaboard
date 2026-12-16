import { useId, useState } from 'react';
import { Button, Input, ModalHeader } from '@the-open-board-foundation/milaboard-design/react';
import ToolbarModal from './ToolbarModal';

const topics = [
  {
    title: 'Add to a board',
    terms: 'create toolbar more upload image draw sketch',
    text: 'Click a card tool to add a card, or drag the tool to a position on the board. Open More tools for more card types.'
  },
  {
    title: 'Edit a note',
    terms: 'format text heading bold emoji mention divider',
    text: 'Double-click a note to edit it. Use Text style to change the format. Use Insert to add an emoji, a divider, a board link, or a mention.'
  },
  {
    title: 'Use a table',
    terms: 'spreadsheet rows columns sum if range paste values',
    text: 'Select the table, then select a cell. Double-click to edit the cell. Select Formula to start a calculation. Press Escape to discard your edit.'
  },
  {
    title: 'Change the board view',
    terms: 'scale zoom fit reset presentation full screen',
    text: 'Open View to reset the zoom or fit the board to the window. Select Present for a full-screen view with the toolbar and dot grid hidden.'
  },
  {
    title: 'Export a board',
    terms: 'download pdf png markdown docx word text layout subboards',
    text: 'Open Export to save the current layout as a PDF or PNG. Use a linear document format for text and select Include sub-boards if you need their contents.'
  },
  {
    title: 'Find keyboard shortcuts',
    terms: 'keys hotkeys copy paste select navigation',
    text: 'Press / on the board to open the shortcut list. You can also select Keyboard shortcuts in the Help menu.'
  }
];

export default function WorkspaceGuide({ onClose }: { onClose: () => void }) {
  const guideId = useId();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const words = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const matches = topics.filter(({ title, terms, text }) => {
    const searchable = `${title} ${terms} ${text}`.toLocaleLowerCase();
    return words.every(word => searchable.includes(word));
  });

  return <ToolbarModal label="Workspace guide" labelId={guideId} onClose={onClose}
    surfaceClass="mila-modal m-auto w-[min(30rem,calc(100vw-24px))] backdrop:bg-black/25">
    <div className="flex items-center justify-between gap-2 px-4 py-2">
      <ModalHeader title="Workspace guide" titleId={guideId} />
      <Button type="button" variant="ghost" data-toolbar-modal-close onClick={onClose}>Close</Button>
    </div>
    <div className="grid gap-1 px-5 pb-2">
      <label htmlFor={searchId} className="text-sm font-medium">Search help</label>
      <Input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)}
        placeholder="Search topics" maxLength={100} />
      {words.length > 0 && <p role="status" className="text-ui-xs opacity-70">
        {matches.length === 0 ? 'No topics match your search.' : `${matches.length} ${matches.length === 1 ? 'topic' : 'topics'} found.`}
      </p>}
    </div>
    <div className="grid max-h-[55dvh] gap-4 overflow-y-auto p-5 text-sm" tabIndex={0} aria-label="Help topics">
      {matches.map(topic => <section key={topic.title}>
        <h2 className="font-semibold">{topic.title}</h2>
        <p>{topic.text}</p>
      </section>)}
    </div>
  </ToolbarModal>;
}
