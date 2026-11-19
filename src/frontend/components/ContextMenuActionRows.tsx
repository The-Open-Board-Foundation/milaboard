import { Check } from 'lucide-react';
import { formatRelativeTime } from '../lib/time';
import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { ICON_SIZE } from '../lib/uiScale';

export const Kbd = ({ children }: any) => (
  <span className="rounded-ui-xs px-1.5 py-0.5" style={{ backgroundColor: 'var(--mila-ctx-kbd-bg)' }}>{children}</span>
);

export const PasteStylesRow = ({ available, onPasteStyles }: any) => {
  if (!available) return null;
  return (
    <ContextMenuRow onClick={onPasteStyles}>
      <span>Paste Styles</span>
      <span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>Alt</Kbd><Kbd>V</Kbd></span>
    </ContextMenuRow>
  );
};

export const ClipboardActionRows = ({ onCut, onCopy, onDuplicate, onCreateSyncedCopy = null, onDelete, canPasteStyles, onPasteStyles }: any) => (
  <>
    <ContextMenuRow onClick={onCut}><span>Cut</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>X</Kbd></span></ContextMenuRow>
    <ContextMenuRow onClick={onCopy}><span>Copy</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>C</Kbd></span></ContextMenuRow>
    <PasteStylesRow available={canPasteStyles} onPasteStyles={onPasteStyles} />
    <ContextMenuRow onClick={onDuplicate}><span>Duplicate</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>D</Kbd></span></ContextMenuRow>
    {onCreateSyncedCopy && <ContextMenuRow onClick={onCreateSyncedCopy}>Create Synced Copy</ContextMenuRow>}
    <ContextMenuRow onClick={onDelete}><span>Move to Trash</span><span className="ml-auto"><Kbd>Backspace</Kbd></span></ContextMenuRow>
  </>
);

export const RenameActionRow = ({ item, onRename }: any) => (
  <ContextMenuRow onClick={() => onRename(item)}><span>Rename</span><span className="ml-auto"><Kbd>Return</Kbd></span></ContextMenuRow>
);

export const LockActionRow = ({ locked, onToggleLock }: any) => (
  <ContextMenuRow role="menuitemcheckbox" aria-checked={Boolean(locked)} onClick={onToggleLock}>
    <span>Lock Position</span>{locked && <Check size={ICON_SIZE.md} className="ml-auto" aria-hidden="true" />}
  </ContextMenuRow>
);

export const FlatLayerActionRows = ({ selectionHasUnsorted, onSendToFront, onSendToBack }: any) => {
  if (selectionHasUnsorted) return null;
  return <>
    <ContextMenuDivider margin={4} />
    <ContextMenuRow onClick={onSendToFront}>Bring to Front</ContextMenuRow>
    <ContextMenuRow onClick={onSendToBack}>Send to Back</ContextMenuRow>
  </>;
};


export const ItemMetadataFooter = ({ data = {} }: {data?: Record<string, unknown>}) => {
  
  const validTimestamp = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const createdLabel = validTimestamp(data.createdAt) ? `Created ${formatRelativeTime(data.createdAt)}` : null;
  const modifiedLabel = validTimestamp(data.modifiedAt) ? `Last modified ${formatRelativeTime(data.modifiedAt)}` : null;
  if (!createdLabel && !modifiedLabel) return null;
  return (
    <>
      <ContextMenuDivider margin={4} />
      <div className="px-4 py-2 text-xs leading-4 opacity-70">
        {createdLabel && <div className="truncate">{createdLabel}</div>}
        {modifiedLabel && <div className="truncate">{modifiedLabel}</div>}
      </div>
    </>
  );
};

