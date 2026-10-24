import CommentCard from './CommentCard.jsx';

function AttachedCommentPin({ thread, hostItem, ctx }) {
  const target = {
    rootItemId: ctx.columnId || hostItem.id,
    ...(ctx.columnId ? { cardId: hostItem.id } : {}),
    hostItemId: hostItem.id,
    threadId: thread.id
  };
  const updateItemData = (_threadId, updater) => {
    ctx.updateItemData?.(hostItem.id, currentHostData => {
      const comments = Array.isArray(currentHostData.attachedComments) ? currentHostData.attachedComments : [];
      let changed = false;
      const attachedComments = comments.map(current => {
        if (current?.id !== thread.id || current.type !== 'comment') return current;
        const data = typeof updater === 'function' ? updater(current.data || {}) : updater;
        if (data === current.data) return current;
        changed = true;
        return { ...current, data };
      });
      return changed ? { ...currentHostData, attachedComments } : currentHostData;
    });
  };
  const removeAttachedThread = () => {
    const actions = ctx.commentActions;
    if (actions?.canWrite !== true || actions.hasPending === true || !actions.isCurrent?.() || thread.data?.creatorId !== actions.actorId
      || (Array.isArray(thread.data?.messages) && thread.data.messages.length > 0)) return false;
    ctx.updateItemData?.(hostItem.id, currentHostData => {
      if (actions.hasPending === true || !actions.isCurrent?.()) return currentHostData;
      const comments = Array.isArray(currentHostData.attachedComments) ? currentHostData.attachedComments : [];
      const currentThread = comments.find(current => current?.id === thread.id && current.type === 'comment');
      if (!currentThread || currentThread.data?.creatorId !== actions.actorId
        || !Array.isArray(currentThread.data?.messages) || currentThread.data.messages.length > 0) return currentHostData;
      return { ...currentHostData, attachedComments: comments.filter(current => current?.id !== thread.id) };
    });
    return true;
  };
  const x = Number.isFinite(thread.x) ? thread.x : null;
  const y = Number.isFinite(thread.y) ? thread.y : 20;
  const pinWidth = 19;
  return (
    <div className="absolute z-20" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      style={{ left: x === null ? 'max(0px, calc(100% - 20px))' : `max(0px, min(${x}px, 100%))`, top: `max(0px, min(${y}px, 100%))`, width: pinWidth, height: 23 }}>
      <CommentCard item={{ ...thread, data: { ...thread.data, collapsed: true } }} ctx={{
        ...ctx,
        attachedCommentTarget: target,
        itemPresentationKey: `attached-comment:${ctx.commentActions?.scopeKey || ''}:${target.rootItemId}:${target.hostItemId}:${thread.id}`,
        isColumnCard: false,
        isSelected: false,
        updateItemData,
        removeAttachedThread
      }} />
    </div>
  );
}

export default function AttachedComments({ item, ctx }) {
  if (ctx.isPreview || ctx.isTrashPreview) return null;
  const comments = Array.isArray(item.data?.attachedComments) ? item.data.attachedComments : [];
  const threads = comments.filter(thread => thread?.type === 'comment' && typeof thread.id === 'string');
  if (threads.length === 0) return null;
  return <div className="pointer-events-none absolute inset-0 z-20" aria-label="Attached comments">
    {threads.map(thread => <div key={thread.id} className="pointer-events-auto">
      <AttachedCommentPin thread={thread} hostItem={item} ctx={ctx} />
    </div>)}
  </div>;
}
