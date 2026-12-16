import type { CardProps } from '../../tools/cardConfiguration';
import ItemReactionControl from './ItemReactionControl';
import { OwnerPreviewItemReactionControl } from '../public-sharing/OwnerPreviewControls';

export default function CardReactionControl({ item, ctx }: CardProps) {
  const readOnly = ctx.readOnly;
  const columnId = ctx.columnId || '';
  if (ctx.ownerPreviewReaction) {
    return <OwnerPreviewItemReactionControl key={`owner-preview:${ctx.itemPresentationKey}:${columnId}:${item.id}`}
      item={item} containerId={ctx.columnId || null} actions={ctx.ownerPreviewReaction} />;
  }
  const commentActions = ctx.commentActions;
  const scopeKey = `${commentActions?.scopeToken || ''}:${ctx.itemPresentationKey}:${columnId}:${item.id}`;
  const canReact = !readOnly && !ctx.isPreview && !ctx.isTrashPreview && commentActions?.canWriteItems === true;
  return <ItemReactionControl key={scopeKey}
    itemId={item.id} containerId={ctx.columnId || null} reactions={item.data?.reactions}
    actorId={commentActions?.actorId}
    canReact={canReact}
    pending={commentActions?.hasPending === true}
    scopeKey={scopeKey}
    showAdd={false}
    onToggleReaction={(emoji: string) => commentActions?.sendItemReaction?.({ itemId: ctx.columnId || item.id, cardId: ctx.columnId ? item.id : undefined, emoji })} />;
}
