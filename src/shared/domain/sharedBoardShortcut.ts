export interface SharedBoardShortcutData {
  isSharedShortcut?: boolean;
  remoteUrl?: string;
  remoteOrigin?: string;
  sharedByName?: string;
  targetBoardId?: string;
}

export function isSharedBoardShortcut(item: { type?: string; data?: { isSharedShortcut?: unknown; remoteUrl?: unknown } } | null | undefined): boolean {
  return item?.type === 'board' && Boolean(item.data?.isSharedShortcut || item.data?.remoteUrl);
}

export function remoteBoardUrl(value: unknown, development: boolean): string | null {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:' || (development && url.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return url.href;
  } catch {
    return null;
  }
  return null;
}
