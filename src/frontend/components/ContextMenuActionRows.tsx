import { useState } from 'react';
import { Check } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow } from './ContextMenuPrimitives';
import { ICON_SIZE, uiPx } from '../lib/uiScale';

export const Kbd = ({ children }: any) => <kbd className="mila-context-key">{children}</kbd>;

export const PasteStylesRow = ({ available, onPasteStyles }: any) => {
  if (!available) return null;
  return (
    <ContextMenuRow onClick={onPasteStyles}>
      <span>Paste Styles</span>
      <span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>Alt</Kbd><Kbd>V</Kbd></span>
    </ContextMenuRow>
  );
};

export const ClipboardActionRows = ({ onCut, onCopy, onDuplicate, onCreateSyncedCopy = null, onMoveToBoard = undefined, onDelete, showTrashShortcut = false, canPasteStyles, onPasteStyles, cutDisabled }: any) => (
  <>
    <ContextMenuRow disabled={cutDisabled} onClick={onCut}><span>Cut</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>X</Kbd></span></ContextMenuRow>
    <ContextMenuRow onClick={onCopy}><span>Copy</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>C</Kbd></span></ContextMenuRow>
    <PasteStylesRow available={canPasteStyles} onPasteStyles={onPasteStyles} />
    <ContextMenuRow onClick={onDuplicate}><span>Duplicate</span><span className="ml-auto flex gap-1 text-xs"><Kbd>Ctrl</Kbd><Kbd>D</Kbd></span></ContextMenuRow>
    {onCreateSyncedCopy && <ContextMenuRow onClick={onCreateSyncedCopy}>Create Synced Copy</ContextMenuRow>}
    {onMoveToBoard && <ContextMenuRow onClick={onMoveToBoard}>Move to Board</ContextMenuRow>}
    <ContextMenuRow onClick={onDelete}><span>Move to Trash</span>{showTrashShortcut && onDelete && <span className="ml-auto text-xs"><Kbd>Backspace</Kbd></span>}</ContextMenuRow>
  </>
);

export const RenameActionRow = ({ item, onRename }: any) => (
  <ContextMenuRow onClick={() => onRename(item)}><span>Rename</span><span className="ml-auto"><Kbd>Return</Kbd></span></ContextMenuRow>
);

export const LockActionRow = ({ locked, disabled, onToggleLock, lockedLabel }: any) => (
  <ContextMenuRow role="menuitemcheckbox" aria-checked={Boolean(locked)} disabled={disabled} onClick={onToggleLock}>
    <span>{locked && lockedLabel ? lockedLabel : 'Lock Position'}</span>{locked && <Check size={ICON_SIZE.md} className="ml-auto" aria-hidden="true" />}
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


const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const exactTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' });
const timeUnits = [
  ['year', 365 * 86400], ['month', 30 * 86400], ['day', 86400],
  ['hour', 3600], ['minute', 60], ['second', 1]
] as const;

function MetadataTime({ label, value, now }: { label: string; value: unknown; now: number }) {
  if (typeof value !== 'number' || value <= 0) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const seconds = (value - now) / 1000;
  const [unit, divisor] = timeUnits.find(([, size]) => Math.abs(seconds) >= size) ?? timeUnits[5];
  return <div className="truncate">{label} <time dateTime={date.toISOString()} title={exactTime.format(date)}>
    {relativeTime.format(Math.trunc(seconds / divisor) || 0, unit)}
  </time></div>;
}

export const ItemMetadataFooter = ({ data = {} }: { data?: Record<string, unknown> }) => {
  const [now] = useState(Date.now);
  const hasTimestamp = [data.createdAt, data.modifiedAt].some(value =>
    typeof value === 'number' && value > 0 && Number.isFinite(new Date(value).getTime()));
  if (!hasTimestamp) return null;
  return <>
    <ContextMenuDivider margin={4} />
    <div className="px-3 py-2 text-ui-xs" style={{ color: 'var(--mila-text-muted-ink)', lineHeight: uiPx(18) }}>
      <MetadataTime label="Created" value={data.createdAt} now={now} />
      <MetadataTime label="Modified" value={data.modifiedAt} now={now} />
    </div>
  </>;
};
