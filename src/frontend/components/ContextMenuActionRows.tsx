import { Check } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { ICON_SIZE, uiPx } from '../lib/uiScale';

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

export const ClipboardActionRows = ({ onCut, onCopy, onDuplicate, onCreateSyncedCopy = null, onMoveToBoard = undefined, onDelete, canPasteStyles, onPasteStyles }: any) => (
  <>
    <ContextMenuRow onClick={onCut}><span>Cut</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>X</Kbd></span></ContextMenuRow>
    <ContextMenuRow onClick={onCopy}><span>Copy</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>C</Kbd></span></ContextMenuRow>
    <PasteStylesRow available={canPasteStyles} onPasteStyles={onPasteStyles} />
    <ContextMenuRow onClick={onDuplicate}><span>Duplicate</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>D</Kbd></span></ContextMenuRow>
    {onCreateSyncedCopy && <ContextMenuRow onClick={onCreateSyncedCopy}>Create Synced Copy</ContextMenuRow>}
    {onMoveToBoard && <ContextMenuRow onClick={onMoveToBoard}>Move to Board</ContextMenuRow>}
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


const formatFooterDate = (value: number) => new Date(value)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Footer lines match the reference menu: 12px text, 18px lines, muted ink. */
export const ItemMetadataFooter = ({ data = {} }: {data?: Record<string, unknown>}) => {
  const validTimestamp = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const createdLabel = validTimestamp(data.createdAt) ? `Created ${formatFooterDate(data.createdAt)}` : null;
  const modifiedLabel = validTimestamp(data.modifiedAt) ? `modified ${formatFooterDate(data.modifiedAt)}` : null;
  if (!createdLabel && !modifiedLabel) return null;
  return (
    <>
      <ContextMenuDivider margin={4} />
      <div className="px-3 py-2 text-ui-xs" style={{ color: 'var(--mila-text-muted-ink)', lineHeight: uiPx(18) }}>
        {createdLabel && <div className="truncate">{createdLabel}</div>}
        {modifiedLabel && <div className="truncate">{modifiedLabel}</div>}
      </div>
    </>
  );
};

