import { getNoteContent } from '../../shared/domain/noteContent';

export const hasNoteContent = (item: any): boolean => {
  if (item?.type !== 'note') return false;
  const content = getNoteContent(item.data);
  if (!content) return Boolean(item.data?.content || item.data?.text);
  const hasContent = (node: NonNullable<typeof content>['content'][number]): boolean => (
    Boolean(node.text?.trim()) || ['horizontalRule', 'mention', 'boardLink', 'callout'].includes(node.type)
    || Boolean(node.content?.some(hasContent))
  );
  return content.content.some(hasContent);
};

export const hasProtectedNoteContent = (item: any): boolean =>
  hasNoteContent(item) || (item?.type === 'column' && Array.isArray(item.data?.cards) && item.data.cards.some(hasNoteContent));
