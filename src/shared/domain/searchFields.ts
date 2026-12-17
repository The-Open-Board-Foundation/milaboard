import { getCommentText } from './commentContent';

export const asText = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export function withComments(content: string, data: Record<string, unknown>) {
  const comments = Array.isArray(data.attachedComments)
    ? data.attachedComments.filter(thread => thread && typeof thread === 'object' && !Array.isArray(thread) && thread.type === 'comment').map(thread => getCommentText(thread.data))
    : [];
  return [content, ...comments].filter(Boolean).join(' ');
}

export const boundedLabel = (value: unknown) => {
  const label = asText(value).split(/\r?\n/, 1)[0];
  return label.length <= 200 ? label : `${label.slice(0, 197).trimEnd()}…`;
};
