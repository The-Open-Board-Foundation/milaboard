

export const escapeNotificationSelector = (value: any) => window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');

function hasMentionComment(host: any, target: any) {
  const isMessageInThread = (thread: any) => thread?.id === target.threadId
    && Array.isArray(thread.data?.messages)
    && thread.data.messages.some((message: any) => message?.id === target.contextId);
  const isCommentCard = host.type === 'comment' && isMessageInThread(host);
  const isAttachedComment = Array.isArray(host.data?.attachedComments)
    && host.data.attachedComments.some((thread: any) => isMessageInThread(thread)
      && (target.taskId ? thread.taskId === target.taskId : !thread.taskId));
  return isCommentCard || isAttachedComment;
}

function resolveMentionHost(allItems: any[], target: any) {
  const requestedColumn: any = typeof target.containerId === 'string'
    ? allItems.find((item: any) => item?.id === target.containerId && item.type === 'column')
    : null;
  const matchingColumn: any = requestedColumn?.data?.cards?.some((card: any) => card?.id === target.itemId)
    ? requestedColumn
    : allItems.find((item: any) => item?.type === 'column' && item.data?.cards?.some((card: any) => card?.id === target.itemId));
  const nestedHost = matchingColumn?.data?.cards?.find((card: any) => card?.id === target.itemId);
  const topLevelHost = allItems.find((item: any) => item?.id === target.itemId);
  const host = nestedHost || topLevelHost;
  const containingColumn: any = nestedHost ? matchingColumn : null;
  return { host, containingColumn };
}

export function resolveMentionTarget(allItems: any[], target: any) {
  const { host, containingColumn } = resolveMentionHost(allItems, target);
  if (!host) return;
  const taskId = target.contextType === 'task' ? target.contextId : target.taskId;
  const task = taskId && host.type === 'todo'
    ? host.data?.tasks?.find((entry: any) => entry?.id === taskId)
    : null;
  if (target.contextType === 'item' && target.contextId !== host.id) return;
  if ((target.contextType === 'task' || target.taskId) && !task) return;
  if (target.contextType === 'comment' && !hasMentionComment(host, target)) return;
  return { host, containingColumn, task };
}
