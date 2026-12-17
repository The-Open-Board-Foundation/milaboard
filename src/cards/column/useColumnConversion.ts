import { useCallback, useRef } from 'react';
import { enumerateCommentReplyDraftScopesForItem, hasActiveCommentEditor } from '../comment/commentReplyDraftScopes';
import { useEditorDraftRecovery } from '../../frontend/features/notes/editorDraftRecovery';
import { selectBoardAutoColor } from '../../shared/domain/boardAutoColor';
import { chooseRandomBoardColorPalette, serializeBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';

export function useColumnConversion({ boardScope, stateRef, operationCoordinator, prepareNavigation, isNavigationCurrent, onClose, onNotice, onConverted }: any) {
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const guardMessageRef = useRef('');
  return useCallback(async (item: any) => {
    const source = stateRef.current;
    if (!source || source.isReadOnly || item?.type !== 'column') return false;
    const { actorIdentity, boardKey } = source;
    const column = source.allItems?.find((entry: any) => entry.id === item.id && entry.type === 'column');
    if (!column) return false;
    const columnSnapshot = JSON.stringify(column);
    const checkDraftScopes = (liveState: any) => {
      guardMessageRef.current = '';
      if (hasActiveCommentEditor(liveState)) {
        guardMessageRef.current = 'Close the active comment editor before converting this Column.';
        return false;
      }
      if (Object.hasOwn(column.data || {}, 'attachedComments')
          && (!Array.isArray(column.data.attachedComments) || column.data.attachedComments.length > 0)) {
        guardMessageRef.current = 'This Column has comment threads attached to it. Move those threads to a card before converting the Column.';
        return false;
      }
      const liveColumn = liveState?.allItems?.find((entry: any) => entry.id === item.id && entry.type === 'column');
      if (!liveColumn || JSON.stringify(liveColumn) !== columnSnapshot) {
        guardMessageRef.current = 'The Column changed before conversion. Reload the board and try again.';
        return false;
      }
      const sourceScopes = enumerateCommentReplyDraftScopesForItem(column, { boardScope });
      if (!sourceScopes) {
        guardMessageRef.current = 'The app could not verify comment draft scopes for this Column. Reload the board and try again.';
        return false;
      }
      const destinationScopes: any[] = [];
      for (const card of column.data?.cards || []) {
        const cardScopes = enumerateCommentReplyDraftScopesForItem(card, { boardScope: column.id });
        if (!cardScopes) {
          guardMessageRef.current = 'The app could not verify comment draft scopes for this Column. Reload the board and try again.';
          return false;
        }
        destinationScopes.push(...cardScopes);
      }
      if (!editorDraftRecovery?.actor || typeof editorDraftRecovery.hasUnresolvedCommentReplyDraft !== 'function') {
        guardMessageRef.current = 'The app cannot confirm that comment drafts are clear. Reload the board and try again.';
        return false;
      }
      try {
        if ([...sourceScopes, ...destinationScopes].some(scope => editorDraftRecovery.hasUnresolvedCommentReplyDraft(scope))) {
          guardMessageRef.current = 'Resolve or discard comment drafts on this Column before converting it.';
          return false;
        }
      } catch {
        guardMessageRef.current = 'The app cannot confirm that comment drafts are clear. Reload the board and try again.';
        return false;
      }
      return true;
    };
    if (!checkDraftScopes(source)) {
      onClose();
      onNotice(guardMessageRef.current);
      return false;
    }
    onClose();
    const ticket = await prepareNavigation();
    const isViewCurrent = () => Boolean(ticket && isNavigationCurrent(ticket)
      && stateRef.current?.actorIdentity === actorIdentity
      && stateRef.current?.boardKey === boardKey
      && stateRef.current?.boardLoaded && stateRef.current?.loadedBoardKey === boardKey);
    const isCurrent = () => isViewCurrent() && checkDraftScopes(stateRef.current);
    if (!isCurrent()) {
      if (ticket && isNavigationCurrent(ticket)) onNotice(guardMessageRef.current || 'The Column changed before conversion. Reload the board and try again.');
      return false;
    }
    try {
      const colorSelection = selectBoardAutoColor({ title: column.data.title,
        locale: source.locale, createdAt: source.createdAt, palette: source.defaultColorPalette,
        items: (source.allItems || source.items).filter((entry: any) => entry.id !== item.id) });
      await operationCoordinator.convertColumn(boardKey, item.id, { isCurrent, colorSelection,
        boardPaletteJson: serializeBoardColorPalette(chooseRandomBoardColorPalette()) });
      if (isViewCurrent()) onConverted(item.id);
      return true;
    } catch (error: any) {
      if (ticket && isNavigationCurrent(ticket)) onNotice(guardMessageRef.current || error.message || 'The Column could not be converted.');
      return false;
    }
  }, [boardScope, editorDraftRecovery, isNavigationCurrent, onClose, onConverted, onNotice, operationCoordinator, prepareNavigation, stateRef]);
}
