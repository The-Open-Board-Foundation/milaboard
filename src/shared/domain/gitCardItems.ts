import { isValidGitAttachments, isValidGitCardData } from './gitCard';
import type { GitCardData } from './gitCard';
import { supportsGitAttachments } from './itemTypes';

type GitItem = { type: string; data: Record<string, unknown> };

export function updateGitCardItem<T extends GitItem>(
  item: T,
  resolve: (git: GitCardData, url: string) => GitCardData | undefined,
  respectLocks = false
): T {
  if (!item) return item;
  const { type, data } = item;
  if (!data || (respectLocks && data.locked)) return item;
  if (type === 'column' && Array.isArray(data.cards)) {
    const previous = data.cards;
    const cards = previous.map(card => updateGitCardItem(card, resolve, respectLocks));
    if (cards.some((card, index) => card !== previous[index])) {
      return { ...item, data: { ...data, cards } };
    }
  } else if (type === 'link' && isValidGitCardData(data.git) && typeof data.url === 'string') {
    const git = resolve(data.git, data.url);
    if (git) return { ...item, data: { ...data, title: git.title, description: git.description, git } };
  } else if (supportsGitAttachments(type) && isValidGitAttachments(data.gitAttachments)) {
    let changed = false;
    const gitAttachments = data.gitAttachments.map(attachment => {
      const git = resolve(attachment.git, attachment.url);
      if (!git) return attachment;
      changed = true;
      return { ...attachment, git };
    });
    if (changed) return { ...item, data: { ...data, gitAttachments } };
  }
  return item;
}
