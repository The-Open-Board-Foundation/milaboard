import { boardTrashItemPreviewPath } from '../../../shared/api/routes';
import { getNoteContent } from '../../../shared/domain/noteContent';
import { validateItemData } from '../../../shared/domain/itemValidation';
import { api } from '../../lib/api';
import { computeBoardClipboardFingerprint } from '../boards/boardClipboardTransport';

export type TrashClipboardIntent = 'cut' | 'copy';

type SimpleTrashItem = {
  id: string;
  type: 'note' | 'document' | 'color';
  x?: number;
  y?: number;
  data: Record<string, unknown>;
};

type TrashClipboardEntry = {
  boardId: string;
  deletedAt: string;
  actorId: string;
  itemId: string;
  itemType: SimpleTrashItem['type'];
};

export type TrashClipboardSource = TrashClipboardEntry & { fingerprint: string };

const SIMPLE_FIELDS = new Set([
  'text', 'content', 'title', 'width', 'height', 'widthGU', 'minHeight', 'minHeightGU', 'maxHeightGU',
  'autoHeight', 'backgroundColor', 'color', 'createdAt', 'modifiedAt', 'locked'
]);
const EMPTY_RELATION_FIELDS = new Set(['labels', 'attachedComments', 'reactions', 'gitAttachments']);
const SWATCH_FIELDS = new Set(['media', 'caption', 'captionModified', 'showCaption', 'showColorValue']);
const SIMPLE_TYPES = new Set(['note', 'document', 'color']);

function isSelfContainedContent(node: { type: string; marks?: { type: string }[]; content?: any[] }): boolean {
  return node.type !== 'boardLink' && node.type !== 'mention'
    && !node.marks?.some(mark => mark.type === 'link')
    && (!node.content || node.content.every(isSelfContainedContent));
}

function simpleItem(item: any): item is SimpleTrashItem {
  if (!item || !SIMPLE_TYPES.has(item.type) || !item.data || validateItemData(item)) return false;
  if (!Object.entries(item.data).every(([key, value]) => SIMPLE_FIELDS.has(key)
      || (item.type === 'color' && SWATCH_FIELDS.has(key))
      || (EMPTY_RELATION_FIELDS.has(key) && Array.isArray(value) && value.length === 0))) return false;
  if (item.type === 'color') {
    if (!Object.keys(item.data.media).every(key => key === 'width' || key === 'height')
        || !Object.keys(item.data.color).every(key => ['space', 'value', 'r', 'g', 'b', 'h', 's', 'l'].includes(key))) return false;
  }
  const content = getNoteContent(item.type === 'color' ? { content: item.data.caption } : item.data);
  return Boolean(content && isSelfContainedContent(content));
}

export function getTrashClipboardEntry(entry: any, boardId: string, actorId: string): TrashClipboardEntry | null {
  if (!entry || entry.namespace !== 'owner' || entry.boardId !== boardId || entry.deletedBy?.id !== actorId
      || entry.canDragRestore !== true || !SIMPLE_TYPES.has(entry.item?.type)
      || typeof entry.id !== 'string' || entry.item.id !== entry.id
      || typeof entry.deletedAt !== 'string' || !Number.isFinite(Date.parse(entry.deletedAt))) return null;
  return { boardId, actorId, itemId: entry.id, itemType: entry.item.type, deletedAt: entry.deletedAt };
}

export async function readTrashClipboardItem(entry: TrashClipboardEntry, signal: AbortSignal) {
  const preview = await api.get(boardTrashItemPreviewPath(false, entry.boardId, entry.itemId), { signal, cache: 'no-store' });
  if (preview?.namespace !== 'owner' || preview.boardId !== entry.boardId || preview.item?.id !== entry.itemId
      || preview.deletedByMe !== true || preview.deletedAt !== entry.deletedAt
      || preview.item.type !== entry.itemType || !preview.attachments || Object.keys(preview.attachments).length
      || !simpleItem(preview.item)) return null;
  const fingerprint = computeBoardClipboardFingerprint(preview.item);
  return fingerprint ? { item: preview.item as SimpleTrashItem, fingerprint } : null;
}
