import { boardTrashItemPreviewPath } from '../../../shared/api/routes';
import { collectFileAttachmentIds } from '../../../shared/domain/attachmentReferences';
import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { BOARD_ITEM_TYPE_SET, ITEM_TYPES, type BoardItemType } from '../../../shared/domain/itemTypes';
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { api } from '../../lib/api';
import { computeBoardClipboardFingerprint } from '../boards/boardClipboardTransport';

export type TrashClipboardIntent = 'cut' | 'copy';

type TrashItem = Parameters<typeof walkBoardItemTree>[0][number];

type TrashClipboardEntry = {
  boardId: string;
  deletedAt: string;
  actorId: string;
  itemId: string;
  itemType: BoardItemType;
};

export type TrashClipboardSource = TrashClipboardEntry & {
  fingerprint: string | null;
  canCopy: boolean;
};

const COPY_TYPES = new Set<string>([
  ITEM_TYPES.NOTE, ITEM_TYPES.DOCUMENT, ITEM_TYPES.COLOR, ITEM_TYPES.TABLE, ITEM_TYPES.DRAW,
  ITEM_TYPES.TODO, ITEM_TYPES.COLUMN, ITEM_TYPES.FILE, ITEM_TYPES.LINK
]);

const RELATION_FIELDS = new Set([
  'labels', 'attachedComments', 'reactions', 'gitAttachments', 'assigneeIds', 'attachmentId', 'coverAttachmentId',
  'targetBoardId', 'sourceBoardId', 'sourceItemId', 'parentItemId', 'startId', 'endId'
]);

const EMPTY_RELATION = (value: unknown) => value == null || (Array.isArray(value) && value.length === 0);

// Models validate card data and table-local IDs. Reject fields that require work
// outside the cloned item tree, including rich text references in cells and tasks.
function hasExternalDependency(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasExternalDependency);
  const object = value as Record<string, unknown>;
  if (object.type === 'boardLink' || object.type === 'mention' || object.type === 'link') return true;
  return Object.entries(object).some(([key, child]) =>
    (RELATION_FIELDS.has(key) && !EMPTY_RELATION(child))
    || hasExternalDependency(child)
  );
}

function isUrlOnlyLink(data: TrashItem['data']) {
  if (typeof data.url !== 'string' || data.image || data.icon || data.media || data.git
      || data.mapLocation || data.linkType || (data.mediaType !== undefined && data.mediaType !== 'NO_MEDIA')) return false;
  try {
    const url = new URL(data.url);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname)
      && !url.username && !url.password && url.origin !== globalThis.location?.origin;
  } catch {
    return false;
  }
}

function isIndependentCopy(item: TrashItem) {
  // A deleted column card can be pasted at the top level, where coordinates are required.
  if (validateImportedItems([{ ...item, x: 0, y: 0 }]) || collectFileAttachmentIds([item]).size) return false;
  for (const { item: child } of walkBoardItemTree([item])) {
    const { cards: _cards, syncedNote, syncDuplicatePrompt, ...data } = child.data;
    if (!COPY_TYPES.has(child.type) || syncedNote !== undefined || syncDuplicatePrompt !== undefined
        || (child.type === ITEM_TYPES.LINK && !isUrlOnlyLink(data)) || hasExternalDependency(data)) return false;
  }
  return true;
}

export function getTrashClipboardEntry(entry: any, boardId: string, actorId: string): TrashClipboardEntry | null {
  if (!entry || entry.namespace !== 'owner' || entry.boardId !== boardId || entry.deletedBy?.id !== actorId
      || entry.canDragRestore !== true || !BOARD_ITEM_TYPE_SET.has(entry.item?.type)
      || typeof entry.id !== 'string' || entry.item.id !== entry.id
      || typeof entry.deletedAt !== 'string' || !Number.isFinite(Date.parse(entry.deletedAt))) return null;
  return { boardId, actorId, itemId: entry.id, itemType: entry.item.type, deletedAt: entry.deletedAt };
}

export async function readTrashClipboardItem(entry: TrashClipboardEntry, signal: AbortSignal, checkCopy = true) {
  const preview = await api.get(boardTrashItemPreviewPath(false, entry.boardId, entry.itemId), { signal, cache: 'no-store' });
  if (preview?.namespace !== 'owner' || preview.boardId !== entry.boardId || preview.item?.id !== entry.itemId
      || preview.deletedByMe !== true || preview.deletedAt !== entry.deletedAt
      || preview.item.type !== entry.itemType) return null;
  const item: TrashItem = preview.item;
  const fingerprint = computeBoardClipboardFingerprint(item);
  const canCopy = checkCopy && Boolean(fingerprint && preview.attachments
    && Object.keys(preview.attachments).length === 0 && isIndependentCopy(item));
  return { item, fingerprint, canCopy };
}
