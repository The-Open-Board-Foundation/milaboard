const STORAGE_KEY = 'milaboard.boardViewports.v1';
const MAX_SAVED_BOARDS = 100;

export function getBoardViewportStorageKey(actor: string, boardKey: string): string {
  return actor && boardKey ? JSON.stringify([actor, boardKey]) : '';
}

export interface SavedBoardViewport {
  x: number;
  y: number;
  scale: number;
}

interface StoredViewportEntry extends SavedBoardViewport {
  updatedAt: number;
}

const isValidViewport = (value: unknown): value is SavedBoardViewport => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.x === 'number' && Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' && Number.isFinite(candidate.y) &&
    typeof candidate.scale === 'number' && Number.isFinite(candidate.scale) &&
    candidate.scale > 0 && candidate.scale <= 4
  );
};

const readStore = (): Record<string, StoredViewportEntry> => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, StoredViewportEntry>;
  } catch {
    return {};
  }
};

export function loadSavedBoardViewport(boardKey: string): SavedBoardViewport | null {
  if (!boardKey) return null;
  const entry = readStore()[boardKey];
  if (!isValidViewport(entry)) return null;
  return { x: entry.x, y: entry.y, scale: entry.scale };
}

export function saveBoardViewport(boardKey: string, viewport: SavedBoardViewport): void {
  if (!boardKey || !isValidViewport(viewport)) return;
  try {
    const store = readStore();
    const previous = store[boardKey];
    if (previous?.x === viewport.x && previous.y === viewport.y && previous.scale === viewport.scale) return;
    store[boardKey] = {
      x: viewport.x,
      y: viewport.y,
      scale: viewport.scale,
      updatedAt: Date.now()
    };
    const keys = Object.keys(store);
    if (keys.length > MAX_SAVED_BOARDS) {
      keys.sort((a, b) => (store[a]?.updatedAt || 0) - (store[b]?.updatedAt || 0));
      for (const oldestKey of keys.slice(0, keys.length - MAX_SAVED_BOARDS)) {
        delete store[oldestKey];
      }
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function computeInitialBoardViewport(
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null,
  viewport: { width: number; height: number },
  scale: number
): SavedBoardViewport {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (!bounds || !Number.isFinite(viewport.width) || viewport.width <= 0
    || !Number.isFinite(viewport.height) || viewport.height <= 0) {
    return { x: 0, y: 0, scale: safeScale };
  }
  const contentWidth = (bounds.maxX - bounds.minX) * safeScale;
  const contentHeight = (bounds.maxY - bounds.minY) * safeScale;
  const x = contentWidth < viewport.width - 80
    ? Math.round((viewport.width - contentWidth) / 2 - bounds.minX * safeScale)
    : Math.round(40 - bounds.minX * safeScale);
  const y = contentHeight < viewport.height - 80
    ? Math.round((viewport.height - contentHeight) * 0.4 - bounds.minY * safeScale)
    : Math.round(28 - bounds.minY * safeScale);
  return { x, y, scale: safeScale };
}
