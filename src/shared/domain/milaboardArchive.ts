import { createId } from '../id';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON } from './containerContent';
import { normalizeItemContent } from './itemContent';
import { canBeColumnCard } from './itemTypes';
import { validateImportedItems } from './itemValidation';
import { LINE_WEIGHTS, MAX_LINE_LABEL_LENGTH } from './lineStyle';
import { MAX_ITEM_DATA_BYTES } from './limits';

export interface ConvertedChildBoard {
  boardId: string;
  title: string;
  items: any[];
}

export interface ConvertedArchiveResult {
  title: string;
  items: any[];
  childBoards: ConvertedChildBoard[];
  boardCount: number;
  itemCount: number;
}

export interface ArchiveConvertOptions {
  authorId?: string;
  authorName?: string;
  rootBoardId?: string;
}

const isObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const isMilaboardArchive = (value: unknown): value is Record<string, any> =>
  isObject(value)
  && value.format === 'milaboard-archive'
  && value.schemaVersion === 1
  && isObject(value.board)
  && Array.isArray(value.board.items);

const rgbToHex = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const match = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!match) return undefined;
  const hex = [match[1], match[2], match[3]]
    .map(part => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
};

const stripControlChars = (value: string): string => {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f))) {
      out += value[i];
    }
  }
  return out;
};

const sanitizeSingleLine = (value: unknown, maxLength: number): string => {
  if (typeof value !== 'string') return '';
  return stripControlChars(value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLength);
};

const textToNoteDoc = (rawText: unknown): { type: 'doc'; content: any[] } => {
  const cleaned = typeof rawText === 'string' ? stripControlChars(rawText).replace(/\r\n?/g, '\n') : '';
  if (!cleaned) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }
  const lines = cleaned.split('\n');
  const content = lines.map(line => (
    line.length > 0
      ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
      : { type: 'paragraph' }
  ));
  return { type: 'doc', content };
};

const pickLineWeight = (raw: unknown): number => {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : 2;
  let best: number = LINE_WEIGHTS[0];
  let bestDist = Math.abs(num - best);
  for (const candidate of LINE_WEIGHTS) {
    const dist = Math.abs(num - candidate);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
};

const validDimension = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;

const finiteNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

export const convertMilaboardArchive = (
  archive: Record<string, any>,
  options: ArchiveConvertOptions = {}
): ConvertedArchiveResult => {
  if (!isMilaboardArchive(archive)) {
    throw new Error('Invalid Milaboard archive file.');
  }

  const archiveBoards: Record<string, any> = isObject(archive.boards) ? archive.boards : {};
  const childBoards: ConvertedChildBoard[] = [];
  const visitedArchiveBoardIds = new Set<string>();
  const archiveBoardIdToNewBoardId = new Map<string, string>();
  let totalItemCount = 0;

  if (typeof archive.board.id === 'string' && typeof options.rootBoardId === 'string' && options.rootBoardId) {
    archiveBoardIdToNewBoardId.set(archive.board.id, options.rootBoardId);
  }

  const convertItem = (
    raw: any,
    idMap: Map<string, string>,
    nested: boolean,
    pendingChildren: Array<{ newBoardId: string; archiveBoardId: string }>,
    currentBoardContext: { archiveBoardId?: string; newBoardId?: string; title: string }
  ): any | null => {
    if (!isObject(raw) || typeof raw.type !== 'string') return null;
    const data = isObject(raw.data) ? raw.data : {};
    const newId = (typeof raw.id === 'string' && idMap.get(raw.id)) || createId();
    const x = finiteNumber(raw.x, 40);
    const y = finiteNumber(raw.y, 40);
    const width = validDimension(raw.width);
    const height = validDimension(raw.height);
    const base = nested ? { id: newId } : { id: newId, x, y };

    if (raw.type === 'note') {
      return {
        ...base,
        type: 'note',
        data: {
          content: textToNoteDoc(data.text),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
          autoHeight: true,
        },
      };
    }

    if (raw.type === 'board' || raw.type === 'shortcut') {
      const color = rgbToHex(data.iconBackgroundColor) || DEFAULT_BOARD_COLOR;
      const secondaryColor = rgbToHex(data.iconColor);
      const label = sanitizeSingleLine(data.title, 200);
      const explicitTarget = typeof data.targetBoardId === 'string' ? data.targetBoardId : undefined;
      const childBoardId = typeof data.childBoardId === 'string' ? data.childBoardId : undefined;

      // Resolve shortcuts pointing to an already-imported board or to the current board itself.
      let resolvedShortcutTargetId: string | undefined;
      if (explicitTarget) {
        resolvedShortcutTargetId = archiveBoardIdToNewBoardId.get(explicitTarget);
      } else if (childBoardId && archiveBoardIdToNewBoardId.has(childBoardId)) {
        resolvedShortcutTargetId = archiveBoardIdToNewBoardId.get(childBoardId);
      } else if (
        !childBoardId
        && currentBoardContext.newBoardId
        && label
        && label.toLowerCase() === currentBoardContext.title.trim().toLowerCase()
      ) {
        resolvedShortcutTargetId = currentBoardContext.newBoardId;
      }

      if (resolvedShortcutTargetId) {
        return {
          ...base,
          type: 'shortcut',
          data: {
            targetBoardId: resolvedShortcutTargetId,
            label,
            color,
            ...(secondaryColor ? { secondaryColor } : {}),
            icon: DEFAULT_BOARD_ICON,
            ...(width ? { width } : {}),
            ...(height ? { height } : {}),
          },
        };
      }

      if (childBoardId && archiveBoards[childBoardId]) {
        archiveBoardIdToNewBoardId.set(childBoardId, newId);
        pendingChildren.push({ newBoardId: newId, archiveBoardId: childBoardId });
      }
      return {
        ...base,
        type: 'board',
        data: {
          label,
          color,
          ...(secondaryColor ? { secondaryColor } : {}),
          icon: DEFAULT_BOARD_ICON,
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    if (raw.type === 'column' && !nested) {
      const rawCards = Array.isArray(data.cards) ? data.cards : [];
      const cards: any[] = [];
      for (const rawCard of rawCards) {
        const convertedCard = convertItem(rawCard, idMap, true, pendingChildren, currentBoardContext);
        if (convertedCard && canBeColumnCard(convertedCard)) {
          cards.push(convertedCard);
        }
      }
      return {
        ...base,
        type: 'column',
        data: {
          title: sanitizeSingleLine(data.title, 200),
          collapsed: Boolean(data.collapsed),
          cards,
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    if (raw.type === 'arrow' && !nested) {
      const startId = typeof data.startItemId === 'string' ? idMap.get(data.startItemId) ?? null : null;
      const endId = typeof data.endItemId === 'string' ? idMap.get(data.endItemId) ?? null : null;
      const startPoint = startId
        ? null
        : {
            x: x + finiteNumber(data.start?.x, 0),
            y: y + finiteNumber(data.start?.y, 0),
          };
      const endPoint = endId
        ? null
        : {
            x: x + finiteNumber(data.end?.x, 120),
            y: y + finiteNumber(data.end?.y, 0),
          };
      const label = sanitizeSingleLine(data.label, MAX_LINE_LABEL_LENGTH);
      return {
        ...base,
        type: 'arrow',
        data: {
          startId,
          startPoint,
          endId,
          endPoint,
          cpOffset: { x: 0, y: 0 },
          startArrow: false,
          endArrow: data.endMarker !== false,
          lineWeight: pickLineWeight(data.strokeWidth),
          ...(label ? { lineLabel: label, lineLabelEnabled: true } : {}),
        },
      };
    }

    if (raw.type === 'link') {
      const url = typeof data.url === 'string' ? data.url.trim() : '';
      const image = typeof data.image === 'string' ? data.image.trim() : '';
      const title = sanitizeSingleLine(data.title, 300);
      const description = sanitizeSingleLine(data.description, 1000);
      const siteName = sanitizeSingleLine(data.siteName, 200);
      const captionText = typeof data.caption === 'string' ? stripControlChars(data.caption).trim() : '';
      return {
        ...base,
        type: 'link',
        data: {
          url,
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(siteName ? { siteName } : {}),
          ...(image ? { image, mediaType: 'IMAGE', showMedia: true } : { mediaType: 'NO_MEDIA' }),
          ...(captionText ? { caption: textToNoteDoc(captionText), showCaption: true } : {}),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    if (raw.type === 'file') {
      const url = typeof data.url === 'string' ? data.url.trim() : '';
      const title = sanitizeSingleLine(data.filename || data.alt, 255);
      const captionText = typeof data.caption === 'string' ? stripControlChars(data.caption).trim() : '';
      if (url) {
        return {
          ...base,
          type: 'link',
          data: {
            url,
            image: url,
            mediaType: 'IMAGE',
            showMedia: true,
            ...(title ? { title } : {}),
            ...(captionText ? { caption: textToNoteDoc(captionText), showCaption: true } : {}),
            ...(width ? { width } : {}),
            ...(height ? { height } : {}),
          },
        };
      }
      return {
        ...base,
        type: 'file',
        data: {
          attachmentId: null,
          ...(title ? { title } : {}),
          ...(captionText ? { caption: textToNoteDoc(captionText), showCaption: true } : {}),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    if (raw.type === 'todo') {
      const rawTasks = Array.isArray(data.tasks) ? data.tasks : [];
      const tasks = rawTasks
        .map((task: any) => {
          const text = typeof task?.text === 'string' ? stripControlChars(task.text).trim() : '';
          if (!text) return null;
          return {
            id: createId(),
            text,
            completed: Boolean(task?.completed),
          };
        })
        .filter(Boolean);
      const title = sanitizeSingleLine(data.title, 200);
      return {
        ...base,
        type: 'todo',
        data: {
          tasks,
          ...(title ? { title, showTitle: true } : {}),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    if (raw.type === 'comment') {
      const rawMessages = Array.isArray(data.messages) && data.messages.length > 0
        ? data.messages
        : (typeof data.text === 'string' && data.text.trim() ? [data.text] : []);
      const commentText = rawMessages
        .map((msg: unknown) => (typeof msg === 'string' ? stripControlChars(msg).trim() : ''))
        .filter(Boolean)
        .join('\n\n');
      if (!commentText) return null;
      // Milaboard requires new comment threads to start empty and be populated via
      // server-authored comment.post operations, so import archived comments as notes.
      return {
        ...base,
        type: 'note',
        data: {
          content: textToNoteDoc(commentText),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
          autoHeight: true,
        },
      };
    }

    if (raw.type === 'color') {
      const hex = rgbToHex(data.hex || data.color);
      if (hex) {
        return {
          ...base,
          type: 'color',
          data: {
            color: hex,
            ...(typeof data.label === 'string' && data.label.trim() ? { label: sanitizeSingleLine(data.label, 120) } : {}),
            ...(width ? { width } : {}),
            ...(height ? { height } : {}),
          },
        };
      }
    }

    if (raw.type === 'document') {
      const title = sanitizeSingleLine(data.title, 200) || 'Untitled Document';
      return {
        ...base,
        type: 'document',
        data: {
          title,
          content: textToNoteDoc(data.text),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        },
      };
    }

    // Fallback for table, draw, or unknown types: preserve readable text as a note
    const fallbackText = typeof data.text === 'string'
      ? data.text
      : Array.isArray(data.rows)
        ? data.rows.map((row: unknown) => (Array.isArray(row) ? row.join(' | ') : '')).filter(Boolean).join('\n')
        : '';
    if (!fallbackText && raw.type !== 'note') return null;
    const clipped = fallbackText.slice(0, Math.floor(MAX_ITEM_DATA_BYTES / 2));
    return {
      ...base,
      type: 'note',
      data: {
        content: textToNoteDoc(clipped),
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        autoHeight: true,
      },
    };
  };

  const convertBoard = (
    sourceBoard: Record<string, any>,
    currentNewBoardId?: string
  ): { items: any[]; pendingChildren: Array<{ newBoardId: string; archiveBoardId: string }> } => {
    const rawItems = Array.isArray(sourceBoard.items) ? sourceBoard.items : [];
    const idMap = new Map<string, string>();
    for (const rawItem of rawItems) {
      if (isObject(rawItem) && typeof rawItem.id === 'string') {
        idMap.set(rawItem.id, createId());
      }
    }

    const currentBoardContext = {
      archiveBoardId: typeof sourceBoard.id === 'string' ? sourceBoard.id : undefined,
      newBoardId: currentNewBoardId,
      title: typeof sourceBoard.title === 'string' ? sourceBoard.title : '',
    };

    const pendingChildren: Array<{ newBoardId: string; archiveBoardId: string }> = [];
    const convertedItems: any[] = [];
    for (const rawItem of rawItems) {
      const item = convertItem(rawItem, idMap, false, pendingChildren, currentBoardContext);
      if (!item) continue;
      const normalized = normalizeItemContent(item);
      if (normalized) convertedItems.push(normalized);
    }

    // Create target items before arrows that reference them.
    convertedItems.sort((a, b) => (a.type === 'arrow' ? 1 : 0) - (b.type === 'arrow' ? 1 : 0));

    const validationError = validateImportedItems(convertedItems);
    if (validationError) {
      throw new Error(`Board "${sourceBoard.title || 'Untitled'}" failed validation: ${validationError}`);
    }

    totalItemCount += convertedItems.length;
    return { items: convertedItems, pendingChildren };
  };

  if (typeof archive.board.id === 'string') {
    visitedArchiveBoardIds.add(archive.board.id);
  }
  const rootResult = convertBoard(archive.board, options.rootBoardId);

  // BFS queue ensures parent boards are always created before their child boards.
  const queue = [...rootResult.pendingChildren];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (visitedArchiveBoardIds.has(next.archiveBoardId)) continue;
    const sourceChild = archiveBoards[next.archiveBoardId];
    if (!isObject(sourceChild)) continue;
    visitedArchiveBoardIds.add(next.archiveBoardId);

    const convertedChild = convertBoard(sourceChild, next.newBoardId);
    childBoards.push({
      boardId: next.newBoardId,
      title: typeof sourceChild.title === 'string' ? sourceChild.title : 'Untitled Board',
      items: convertedChild.items,
    });
    for (const grandchild of convertedChild.pendingChildren) {
      queue.push(grandchild);
    }
  }

  return {
    title: typeof archive.board.title === 'string' ? archive.board.title : 'Imported Board',
    items: rootResult.items,
    childBoards,
    boardCount: 1 + childBoards.length,
    itemCount: totalItemCount,
  };
};
