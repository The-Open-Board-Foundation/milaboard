import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { activeDatabase, db } from '../database/connection';
import { getBoardAccess, resolveBoardForUser } from '../boards/access.service';
import { applyBoardOperations, ensureOperationEpoch } from '../boards/operation.service';
import { createQuickNote } from '../quick-notes/quick-notes.service';
import {
  fetchLinkPreview,
  releaseLinkPreviewRequest,
  reserveLinkPreviewRequest
} from '../link-previews/link-preview.service';
import { validateBoardId } from '../validation';
import { createId } from '../../shared/id';
import { createColorSwatchData } from '../../shared/domain/colorSwatch';
import {
  BOARD_COLOR_VALUES,
  BOARD_ICON_OPTIONS,
  DEFAULT_BOARD_ICON,
  getBoardTitle
} from '../../shared/domain/containerContent';
import {
  getDefaultItemDimensions,
  getNoteWidthFromGridUnits,
  NOTE_DEFAULT_WIDTH_GU
} from '../../shared/domain/itemGeometry';
import { MAX_FILE_CARD_TITLE_LENGTH } from '../../shared/domain/itemValidation';
import { isValidLinkImageSize } from '../../shared/domain/linkImage';
import { isValidLinkMedia } from '../../shared/domain/linkMedia';
import { MAX_ITEM_DATA_BYTES, MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import {
  createNoteContent,
  isSafeNoteLink,
  MAX_NOTE_NODES,
  validateNoteContent,
  type NoteDocument
} from '../../shared/domain/noteContent';
import { normalizeSearchQuery, normalizeSearchText } from '../../shared/domain/search';

const BOARD_ICONS = new Set<string>(BOARD_ICON_OPTIONS.map(option => option.value));
const BOARD_COLORS = new Set<string>(BOARD_COLOR_VALUES);
const VALID_CLIPPER_SECTIONS = new Set(['unsorted', 'canvas']);
const MAX_BOARD_LIST_LIMIT = 50;
const DEFAULT_BOARD_LIST_LIMIT = 25;
const MAX_URL_LENGTH = 4096;
const MAX_CLIP_TEXT_CHARS = 120_000;
const MAX_CLIP_CAPTION_CHARS = 32_000;
const MAX_CLIP_LINE_NODES = 1_500;
const MAX_CLIENT_LINK_URL_LENGTH = 2048;

const fail: (message: string, status?: number) => never = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const slugifyBoardTitle = (title: unknown) => {
  const slug = String(title || 'board')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'board';
};

export const buildBoardOpenPath = (boardId: string, title: string, kind: string, shared: boolean) => {
  if (shared) return `/shared/${encodeURIComponent(boardId)}`;
  if (kind === 'home') return `/${encodeURIComponent(boardId)}/home`;
  return `/${encodeURIComponent(boardId)}/${slugifyBoardTitle(title)}`;
};

const isoTime = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) ? new Date(value).toISOString() : null;

const isoDatabaseTime = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
};

const parseObject = (value: unknown) => {
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

function metadataForBoard(board: any, userId: string) {
  let icon = board.kind === 'home' ? 'home' : DEFAULT_BOARD_ICON;
  let color: string | null = null;
  let secondaryColor: string | null = null;
  if (board.kind === 'board' && board.parent_board_id) {
    const parent = db.query('SELECT id FROM boards_v2 WHERE id = ? AND owner_user_id = ?')
      .get(board.parent_board_id, board.owner_user_id) as { id: string } | null;
    const parentAccess = parent && getBoardAccess(userId, parent.id);
    if (parentAccess && !parentAccess.trashed) {
      const direct = db.query("SELECT data FROM board_items_v2 WHERE board_id = ? AND id = ? AND type = 'board'")
        .get(parent.id, board.id) as { data: string } | null;
      let data = direct ? parseObject(direct.data) : null;
      if (!data) {
        const nested = db.query(`SELECT card.value AS card_json FROM board_items_v2 i,
            json_each(CASE WHEN json_valid(i.data) THEN i.data ELSE '{"cards":[]}' END, '$.cards') card
          WHERE i.board_id = ? AND i.type = 'column'
            AND json_extract(card.value, '$.id') = ? AND json_extract(card.value, '$.type') = 'board' LIMIT 1`)
          .get(parent.id, board.id) as { card_json: string } | null;
        const card = nested && parseObject(nested.card_json);
        data = card && isPlainObject(card.data) ? card.data : null;
      }
      if (data) {
        icon = typeof data.icon === 'string' && BOARD_ICONS.has(data.icon) ? data.icon : icon;
        color = (typeof data.color === 'string' && (BOARD_COLORS.has(data.color) || /^#[0-9a-f]{6}$/i.test(data.color)))
          ? data.color
          : null;
        secondaryColor = typeof data.secondaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(data.secondaryColor)
          ? data.secondaryColor
          : null;
      }
    }
  }
  return { icon, color, secondaryColor };
}

function getBoardPathLabel(userId: string, board: any) {
  const parts: string[] = [];
  const visited = new Set<string>();
  let current = board;
  let truncated = false;
  for (let depth = 0; current && depth < MAX_CLONE_SUBTREE_DEPTH; depth += 1) {
    if (visited.has(current.id)) break;
    visited.add(current.id);
    parts.unshift(current.kind === 'home' ? 'Home' : getBoardTitle(current.title));
    if (!current.parent_board_id) break;
    const parent = db.query(`SELECT id, owner_user_id, parent_board_id, kind, title, trashed_at
      FROM boards_v2 WHERE id = ?`).get(current.parent_board_id) as any;
    if (!parent || parent.owner_user_id !== current.owner_user_id || parent.trashed_at
        || !['board', 'home'].includes(parent.kind)) break;
    const access = getBoardAccess(userId, parent.id);
    if (!access || access.trashed) break;
    if (depth + 1 === MAX_CLONE_SUBTREE_DEPTH) {
      truncated = true;
      break;
    }
    current = parent;
  }
  return `${truncated ? '... / ' : ''}${parts.join(' / ')}`;
}

const writableBoardStatements = new WeakMap<Database, ReturnType<Database['query']>>();

function queryWritableBoards(userId: string) {
  const database = activeDatabase();
  let statement = writableBoardStatements.get(database);
  if (!statement) {
    statement = database.query(`WITH RECURSIVE candidates(id) AS (
      SELECT id FROM boards_v2 WHERE owner_user_id = ?1
      UNION SELECT b.id FROM boards_v2 b JOIN board_members m ON m.board_id = b.id
        WHERE m.user_id = ?1 AND m.revoked_at IS NULL AND b.kind = 'board'
      UNION SELECT child.id FROM boards_v2 child JOIN candidates parent ON child.parent_board_id = parent.id
        WHERE child.kind = 'board'
    ), lineage(board_id, id, owner_id, parent_id, kind, trashed_at, depth, path, cycle) AS (
      SELECT b.id, b.id, b.owner_user_id, b.parent_board_id, b.kind, b.trashed_at, 0, json_array(b.id), 0
      FROM candidates c JOIN boards_v2 b ON b.id = c.id WHERE b.container_mode = 'board'
      UNION ALL
      SELECT l.board_id, p.id, p.owner_user_id, p.parent_board_id, p.kind, p.trashed_at,
        l.depth + 1, json_insert(l.path, '$[#]', p.id), EXISTS(SELECT 1 FROM json_each(l.path) WHERE value = p.id)
      FROM lineage l JOIN boards_v2 p ON p.id = l.parent_id WHERE l.cycle = 0 AND l.depth < ?2
    )
    SELECT b.id, b.owner_user_id, b.parent_board_id, b.kind, b.title, b.revision, b.updated_at,
      v.last_viewed_at AS lastViewedAt,
      MAX(CASE WHEN m.role = 'editor' THEN 2 WHEN m.role = 'viewer' THEN 1 ELSE 0 END) AS grant_rank
    FROM candidates c JOIN boards_v2 b ON b.id = c.id JOIN lineage l ON l.board_id = b.id
    LEFT JOIN board_members m ON m.board_id = l.id AND m.user_id = ?1 AND m.revoked_at IS NULL AND l.kind = 'board'
    LEFT JOIN user_board_views v ON v.board_id = b.id AND v.user_id = ?1
    WHERE b.container_mode = 'board' AND (b.kind = 'board' OR b.owner_user_id = ?1)
    GROUP BY b.id
    HAVING MAX(l.cycle OR l.owner_id != b.owner_user_id OR l.trashed_at IS NOT NULL
      OR (l.depth = ?2 AND l.parent_id IS NOT NULL)) = 0
      AND (b.owner_user_id = ?1 OR grant_rank = 2)
    ORDER BY b.id`);
    writableBoardStatements.set(database, statement);
  }
  return statement.all(userId, MAX_CLONE_SUBTREE_DEPTH) as any[];
}

const listClipperBoardsTx = db.transaction((userId: string, options: { q?: string; limit?: number } = {}) => {
  const query = normalizeSearchQuery(options.q ?? '');
  if (query.error) fail(query.error, 400);
  const rawLimit = options.limit ?? DEFAULT_BOARD_LIST_LIMIT;
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_BOARD_LIST_LIMIT) {
    fail(`Board limit must be between 1 and ${MAX_BOARD_LIST_LIMIT}.`, 400);
  }

  const rows = queryWritableBoards(userId);
  let boards = rows.map(row => {
    const shared = row.owner_user_id !== userId;
    const isHome = row.kind === 'home';
    const title = isHome ? 'Home' : getBoardTitle(row.title);
    const pathLabel = getBoardPathLabel(userId, row);
    const metadata = metadataForBoard(row, userId);
    return {
      boardId: row.id as string,
      title,
      pathLabel,
      isHome,
      namespace: shared ? 'shared' as const : 'owner' as const,
      icon: metadata.icon,
      color: metadata.color,
      secondaryColor: metadata.secondaryColor,
      openPath: buildBoardOpenPath(row.id, title, row.kind, shared),
      lastViewedAt: isoTime(row.lastViewedAt),
      updatedAt: isoDatabaseTime(row.updated_at),
      lastViewedAtMs: typeof row.lastViewedAt === 'number' ? row.lastViewedAt : null,
      updatedAtRaw: String(row.updated_at || '')
    };
  });

  if (query.terms.length > 0) {
    boards = boards.filter(board => {
      const searchable = `${normalizeSearchText(board.title)} ${normalizeSearchText(board.pathLabel)}`;
      return query.terms.every(term => searchable.includes(term));
    });
  }

  boards.sort((a, b) => {
    if (a.isHome !== b.isHome) return a.isHome ? -1 : 1;
    if (a.lastViewedAtMs !== b.lastViewedAtMs) {
      if (a.lastViewedAtMs === null) return 1;
      if (b.lastViewedAtMs === null) return -1;
      return b.lastViewedAtMs - a.lastViewedAtMs;
    }
    if (a.updatedAtRaw !== b.updatedAtRaw) return b.updatedAtRaw.localeCompare(a.updatedAtRaw);
    return a.boardId.localeCompare(b.boardId);
  });

  return {
    boards: boards.slice(0, rawLimit).map(({ lastViewedAtMs: _lv, updatedAtRaw: _ur, ...board }) => board),
    totalBoards: boards.length
  };
});

export const listClipperBoards = (userId: string, options: { q?: string; limit?: number } = {}) =>
  listClipperBoardsTx.immediate(userId, options);

export function resolveWritableClipperBoard(userId: string, requestedBoardId = 'home') {
  const targetId = typeof requestedBoardId === 'string' && requestedBoardId.trim() ? requestedBoardId.trim() : 'home';
  if (targetId !== 'home') {
    const idError = validateBoardId(targetId);
    if (idError) fail(idError, 400);
  }
  const ownerAccess = resolveBoardForUser(userId, targetId);
  const access = ownerAccess?.role === 'owner' ? ownerAccess : getBoardAccess(userId, targetId);
  if (!access) fail('Board was not found.', 404);
  if (access.trashed || access.readOnly || !['owner', 'editor'].includes(access.role) || access.containerMode !== 'board') {
    fail('You cannot add items to this board.', 403);
  }
  const row = db.query('SELECT id, title, kind, revision FROM boards_v2 WHERE id = ?').get(access.boardId) as {
    id: string;
    title: string;
    kind: string;
    revision: number;
  } | null;
  if (!row) fail('Board was not found.', 404);
  const shared = access.role !== 'owner';
  const isHome = row.kind === 'home';
  const title = isHome ? 'Home' : getBoardTitle(row.title);
  return {
    boardId: row.id,
    ownerId: access.ownerId as string,
    role: access.role as string,
    shared,
    isHome,
    title,
    openPath: buildBoardOpenPath(row.id, title, row.kind, shared),
    revision: row.revision
  };
}

function cleanTextLines(value: string, maxChars: number) {
  const normalized = value.replace(/\r\n?/g, '\n').slice(0, maxChars);
  const lines = normalized.split('\n');
  if (lines.length > MAX_CLIP_LINE_NODES) {
    return lines.slice(0, MAX_CLIP_LINE_NODES);
  }
  return lines;
}

function toParagraphNodes(lines: string[]) {
  const nodes: Array<{ type: 'paragraph'; content?: Array<{ type: 'text'; text: string }> }> = [];
  for (const line of lines) {
    const clean = Array.from(line, ch => {
      const code = ch.codePointAt(0) ?? 0;
      return (code <= 0x1f || code === 0x7f) ? ' ' : ch;
    }).join('');
    nodes.push(clean ? { type: 'paragraph', content: [{ type: 'text', text: clean }] } : { type: 'paragraph' });
  }
  return nodes;
}

function sanitizeHttpUrl(value: unknown, maxLength = MAX_URL_LENGTH) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return '';
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function sanitizeSingleLineText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return '';
  return Array.from(value, ch => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 || code === 127 ? ' ' : ch;
  }).join('').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function buildClippedNoteDocument({
  text = '',
  caption = '',
  sourceUrl = '',
  sourceTitle = '',
  asQuote = false
}: {
  text?: string;
  caption?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  asQuote?: boolean;
}): NoteDocument {
  const blocks: any[] = [];
  const trimmedText = typeof text === 'string' ? text.trim() : '';
  const trimmedCaption = typeof caption === 'string' ? caption.trim() : '';

  if (trimmedText) {
    const textParagraphs = toParagraphNodes(cleanTextLines(trimmedText, MAX_CLIP_TEXT_CHARS));
    if (asQuote) {
      blocks.push({ type: 'blockquote', content: textParagraphs });
    } else {
      blocks.push(...textParagraphs);
    }
  }

  if (trimmedCaption) {
    blocks.push(...toParagraphNodes(cleanTextLines(trimmedCaption, MAX_CLIP_CAPTION_CHARS)));
  }

  const safeSource = sanitizeHttpUrl(sourceUrl, MAX_CLIENT_LINK_URL_LENGTH);
  if (safeSource && isSafeNoteLink(safeSource)) {
    const hostLabel = (() => {
      try { return new URL(safeSource).hostname.replace(/^www\./i, ''); } catch { return 'Source'; }
    })();
    const linkLabel = sanitizeSingleLineText(sourceTitle, 180) || hostLabel;
    blocks.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'From ' },
        { type: 'text', text: linkLabel, marks: [{ type: 'link', attrs: { href: safeSource } }] }
      ]
    });
  }

  if (blocks.length === 0) {
    blocks.push({ type: 'paragraph' });
  }

  const doc: NoteDocument = { type: 'doc', content: blocks };
  const validationError = validateNoteContent(doc);
  if (validationError) {
    // Check node/byte bounds and return a clear 400 error if exceeded.
    if (Buffer.byteLength(JSON.stringify(doc), 'utf8') > MAX_ITEM_DATA_BYTES || blocks.length > MAX_NOTE_NODES) {
      fail('Clipped text is too large for a single card.', 400);
    }
    fail(validationError, 400);
  }
  return doc;
}

function findCanvasPlacement(boardId: string) {
  const rows = db.query("SELECT x, y FROM board_items_v2 WHERE board_id = ? AND section = 'canvas'")
    .all(boardId) as Array<{ x: number; y: number }>;
  const occupied = new Set(rows.map(row => `${Math.round(row.x / 60)}:${Math.round(row.y / 60)}`));
  for (let row = 0; row < 200; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const x = 100 + col * 360;
      const y = 100 + row * 140;
      const key = `${Math.round(x / 60)}:${Math.round(y / 60)}`;
      if (!occupied.has(key)) return { x, y };
    }
  }
  return { x: 100, y: 100 };
}

function parseClipperSection(value: unknown): 'unsorted' | 'canvas' {
  if (value === undefined || value === null || value === '') return 'unsorted';
  if (typeof value !== 'string' || !VALID_CLIPPER_SECTIONS.has(value)) {
    fail('Invalid destination section. Expected unsorted or canvas.', 400);
  }
  return value as 'unsorted' | 'canvas';
}

export function createClippedBoardItem(
  userId: string,
  targetBoardId: string,
  section: 'unsorted' | 'canvas',
  itemType: string,
  itemData: Record<string, unknown>
) {
  const target = resolveWritableClipperBoard(userId, targetBoardId);
  const { x, y } = section === 'canvas' ? findCanvasPlacement(target.boardId) : { x: 0, y: 0 };
  const itemId = createId();
  const epoch = ensureOperationEpoch();
  const mutationId = `${epoch}:${randomUUID()}`;
  const result = applyBoardOperations(
    userId,
    target.boardId,
    {
      mutationId,
      baseRevision: target.revision,
      operations: [
        {
          type: 'item.create',
          boardId: target.boardId,
          item: {
            id: itemId,
            type: itemType,
            x,
            y,
            section,
            data: itemData
          }
        }
      ]
    },
    { shared: target.shared }
  );
  return {
    ok: true,
    itemId,
    boardId: target.boardId,
    boardTitle: target.title,
    section,
    openPath: target.openPath,
    revision: result.revision
  };
}

export function clipNoteItem(userId: string, input: Record<string, unknown>) {
  const text = typeof input.text === 'string' ? input.text : '';
  const caption = typeof input.caption === 'string' ? input.caption : '';
  if (!text.trim() && !caption.trim()) {
    fail('Enter or select some text to save.', 400);
  }
  const doc = buildClippedNoteDocument({
    text,
    caption,
    sourceUrl: typeof input.sourceUrl === 'string' ? input.sourceUrl : '',
    sourceTitle: typeof input.sourceTitle === 'string' ? input.sourceTitle : '',
    asQuote: Boolean(input.asQuote && text.trim())
  });

  if (input.destination === 'quick-notes') {
    const created = createQuickNote(userId, {
      createKey: randomUUID(),
      contentType: 'note',
      content: doc
    });
    return {
      ok: true,
      itemId: created.item.id as string,
      destination: 'quick-notes' as const,
      boardId: null,
      boardTitle: 'Quick Notes',
      section: 'quick-notes' as const,
      openPath: '/quick-notes'
    };
  }

  const section = parseClipperSection(input.section);
  const boardId = typeof input.boardId === 'string' ? input.boardId : 'home';
  return createClippedBoardItem(userId, boardId, section, 'note', {
    content: doc,
    widthGU: NOTE_DEFAULT_WIDTH_GU,
    width: getNoteWidthFromGridUnits(NOTE_DEFAULT_WIDTH_GU),
    autoHeight: true
  });
}

export async function clipLinkItem(userId: string, input: Record<string, unknown>) {
  const rawUrl = sanitizeHttpUrl(input.url, MAX_URL_LENGTH);
  if (!rawUrl) fail('Enter a valid http:// or https:// web address.', 400);
  const section = parseClipperSection(input.section);
  const boardId = typeof input.boardId === 'string' ? input.boardId : 'home';
  const userCaption = typeof input.caption === 'string' ? input.caption.trim() : '';

  const fallbackTitle = sanitizeSingleLineText(input.title, 300);
  const fallbackDescription = sanitizeSingleLineText(input.description, 1000);
  const fallbackImage = sanitizeHttpUrl(input.image, MAX_CLIENT_LINK_URL_LENGTH);
  const fallbackIcon = sanitizeHttpUrl(input.icon, MAX_CLIENT_LINK_URL_LENGTH);
  const fallbackSiteName = sanitizeSingleLineText(input.siteName, 200);

  let preview: Record<string, any> | null = null;
  if (reserveLinkPreviewRequest(userId)) {
    try {
      preview = await fetchLinkPreview(rawUrl);
    } catch {
      preview = null;
    } finally {
      releaseLinkPreviewRequest(userId);
    }
  }

  const hostname = new URL(rawUrl).hostname.replace(/^www\./i, '');
  const title = sanitizeSingleLineText(preview?.title, 300) || fallbackTitle || hostname;
  const description = sanitizeSingleLineText(preview?.description, 1000) || fallbackDescription;
  const siteName = sanitizeSingleLineText(preview?.siteName, 200) || fallbackSiteName || hostname;
  const isRich = preview?.mediaType === 'RICH' && isValidLinkMedia(preview?.media);
  const image = sanitizeHttpUrl(preview?.image, MAX_URL_LENGTH) || fallbackImage;
  const icon = sanitizeHttpUrl(preview?.icon, MAX_URL_LENGTH) || fallbackIcon;

  const linkData: Record<string, unknown> = {
    ...getDefaultItemDimensions('link'),
    url: rawUrl,
    title,
    description,
    siteName,
    image,
    icon
  };

  if (isRich) {
    linkData.mediaType = 'RICH';
    linkData.media = preview!.media;
  } else {
    linkData.mediaType = image ? 'IMAGE' : 'NO_MEDIA';
    linkData.media = null;
    linkData.imageFrameSize = null;
    if (image && isValidLinkImageSize(preview?.imageSize)) {
      linkData.imageSize = preview!.imageSize;
    }
  }

  if (userCaption) {
    const captionDoc = createNoteContent(userCaption.slice(0, MAX_CLIP_CAPTION_CHARS));
    if (validateNoteContent(captionDoc)) fail('Link caption is invalid.', 400);
    linkData.caption = captionDoc;
    linkData.showCaption = true;
  } else if (description && !isRich) {
    const captionDoc = createNoteContent(description);
    if (!validateNoteContent(captionDoc)) {
      linkData.caption = captionDoc;
      linkData.showCaption = true;
    } else {
      linkData.showCaption = false;
    }
  } else {
    linkData.showCaption = false;
  }

  return createClippedBoardItem(userId, boardId, section, 'link', linkData);
}

export function clipColorItem(userId: string, input: Record<string, unknown>) {
  const swatchData = createColorSwatchData(input.color, 'HEX') as Record<string, unknown> | null;
  if (!swatchData) fail('Enter a valid HEX, RGB, or HSL color.', 400);
  const label = sanitizeSingleLineText(input.label ?? input.caption, 200);
  if (label) {
    const captionDoc = createNoteContent(label);
    if (!validateNoteContent(captionDoc)) {
      swatchData.caption = captionDoc;
      swatchData.captionModified = true;
    }
  }
  const section = parseClipperSection(input.section);
  const boardId = typeof input.boardId === 'string' ? input.boardId : 'home';
  return createClippedBoardItem(userId, boardId, section, 'color', swatchData);
}

export function clipImageItem(
  userId: string,
  {
    boardId = 'home',
    section: rawSection = 'unsorted',
    attachment,
    title = '',
    naturalWidth,
    naturalHeight,
    caption = '',
    sourceUrl = '',
    sourceTitle = ''
  }: {
    boardId?: string;
    section?: unknown;
    attachment: { id: string; name: string; size: number; mimeType: string; createdAt: string | null };
    title?: string;
    naturalWidth?: number;
    naturalHeight?: number;
    caption?: string;
    sourceUrl?: string;
    sourceTitle?: string;
  }
) {
  const section = parseClipperSection(rawSection);
  const cleanTitle = sanitizeSingleLineText(title || attachment.name, MAX_FILE_CARD_TITLE_LENGTH);
  const fileData: Record<string, unknown> = {
    attachmentId: attachment.id,
    title: cleanTitle
  };

  if (typeof naturalWidth === 'number' && Number.isFinite(naturalWidth) && naturalWidth > 0 && naturalWidth <= 32_768
      && typeof naturalHeight === 'number' && Number.isFinite(naturalHeight) && naturalHeight > 0 && naturalHeight <= 32_768) {
    const aspectRatio = naturalWidth / naturalHeight;
    const width = Math.max(80, Math.min(338, naturalWidth));
    fileData.width = width;
    fileData.height = width / aspectRatio;
    fileData.imageAspectRatio = aspectRatio;
  } else {
    fileData.width = 338;
    fileData.height = 103;
  }

  const trimmedCaption = typeof caption === 'string' ? caption.trim() : '';
  const safeSource = sanitizeHttpUrl(sourceUrl, MAX_CLIENT_LINK_URL_LENGTH);
  if (trimmedCaption || safeSource) {
    fileData.caption = buildClippedNoteDocument({
      text: trimmedCaption,
      sourceUrl: safeSource,
      sourceTitle: typeof sourceTitle === 'string' ? sourceTitle : '',
      asQuote: false
    });
    fileData.showCaption = true;
  }

  const created = createClippedBoardItem(userId, boardId, section, 'file', fileData);
  return { ...created, attachment };
}
