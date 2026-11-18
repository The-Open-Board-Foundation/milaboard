import { ContextMenuRow } from './ContextMenuPrimitives';

export default function BoardReferenceMenuRows({ item, available, onOpenInNewTab, onCopyBoardLink, onCreateShortcut = undefined, onFindOriginalBoard = undefined }: any) {
  return <>
    <ContextMenuRow disabled={!available} onClick={() => onOpenInNewTab(item)}>Open in New Tab</ContextMenuRow>
    {item?.type === 'shortcut' && onFindOriginalBoard && <ContextMenuRow onClick={() => onFindOriginalBoard(item)}>Find Original Board</ContextMenuRow>}
    {onCreateShortcut && <ContextMenuRow disabled={!available} onClick={() => onCreateShortcut(item)}>Create a Shortcut to This Board</ContextMenuRow>}
    <ContextMenuRow disabled={!available} onClick={() => onCopyBoardLink(item)}>Copy a Link to This Board</ContextMenuRow>
    {!available && <div role="note" className="px-[calc(10px*var(--mila-ui-scale))] py-2 text-xs leading-4 opacity-70">Board is not available.</div>}
  </>;
}
