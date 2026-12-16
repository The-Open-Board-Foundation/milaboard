import { useNoteToolbarPopup } from '../notes/noteToolbarPopups';
import { Plus, SmilePlus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import EmojiPicker from '../notes/LazyEmojiPicker';
import ReactionPillTooltip from './ReactionPillTooltip';
import { ICON_SIZE } from '../../lib/uiScale';

function getReactionGroups(reactions: any, actorId: any, mode: string) {
  const groups = (Array.isArray(reactions) ? reactions : [])
    .filter(group => typeof group?.emoji === 'string')
    .map(group => ({
      emoji: group.emoji,
      count: Number.isSafeInteger(group.count) ? group.count
        : Array.isArray(group.userIds) ? group.userIds.length : 0,
      userIds: Array.isArray(group.userIds) ? group.userIds : [],
      selected: Array.isArray(group.userIds) && Boolean(actorId) && group.userIds.includes(actorId)
    }))
    .filter(group => group.count > 0);
  return mode === 'inline' ? groups : [];
}

function showReactionButton(mode: string, showAdd: boolean) {
  return mode === 'toolbar' || showAdd;
}

export default function ItemReactionControl({
  itemId,
  containerId = null,
  reactions = [],
  actorId,
  canReact = false,
  pending = false,
  scopeKey = '',
  onToggleReaction,
  mode = 'inline',
  showAdd = false
}: any) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const [anchor, setAnchor] = useState(null);
  const [pickerScope, setPickerScope] = useState(null);
  const [focusRestoreRequest, setFocusRestoreRequest] = useState<any>(null);
  const [requestPending, setRequestPending] = useState(false);
  const [errorState, setErrorState] = useState<any>(null);
  const mountedRef = useRef(false);
  const focusChangeRef = useRef(0);
  const currentScopeRef = useRef(scopeKey);
  useLayoutEffect(() => { currentScopeRef.current = scopeKey; }, [scopeKey]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    if (!pickerOpen && !focusRestoreRequest) return undefined;
    const recordIntent = (event: any) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[role="dialog"][aria-label="React to item"]')) return;
      focusChangeRef.current += 1;
    };
    document.addEventListener('focusin', recordIntent, true);
    document.addEventListener('pointerdown', recordIntent, true);
    document.addEventListener('keydown', recordIntent, true);
    return () => {
      document.removeEventListener('focusin', recordIntent, true);
      document.removeEventListener('pointerdown', recordIntent, true);
      document.removeEventListener('keydown', recordIntent, true);
    };
  }, [focusRestoreRequest, pickerOpen]);
  useEffect(() => {
    if (!focusRestoreRequest || pending || requestPending) return undefined;
    const frame = requestAnimationFrame(() => {
      const { trigger, scope, focusVersion } = focusRestoreRequest;
      const active = document.activeElement;
      const focusIsUnclaimed = active === document.body || active === document.documentElement || active === trigger;
      if (mountedRef.current && focusVersion === focusChangeRef.current && focusIsUnclaimed
          && trigger?.isConnected && !trigger.disabled && scope === currentScopeRef.current) trigger.focus();
      setFocusRestoreRequest((current: any) => current === focusRestoreRequest ? null : current);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRestoreRequest, pending, requestPending, scopeKey]);

  const visibleGroups = getReactionGroups(reactions, actorId, mode);
  const pickerIsOpen = pickerOpen && pickerScope === scopeKey;
  const sendReaction = async (emoji: any) => {
    if (!canReact || pending || requestPending || typeof onToggleReaction !== 'function') return;
    setRequestPending(true);
    setErrorState(null);
    try {
      const accepted = await onToggleReaction(emoji);
      if (mountedRef.current && !accepted) setErrorState({ scope: scopeKey, message: 'The reaction was not confirmed. Try again.' });
    } catch (cause: any) {
      if (mountedRef.current) setErrorState({ scope: scopeKey, message: cause?.message || 'The reaction could not be saved.' });
    } finally {
      if (mountedRef.current) setRequestPending(false);
    }
  };
  const dismissPicker = () => {
    setPickerOpen(false);
    releasePopup();
    setAnchor(null);
    setPickerScope(null);
  };
  const closePicker = (restoreFocus: boolean) => {
    dismissPicker();
    if (restoreFocus && anchor) setFocusRestoreRequest({ trigger: anchor, scope: pickerScope, focusVersion: focusChangeRef.current });
  };
  const openPicker = (event: any) => {
    if (!claimPopup(dismissPicker)) return;
    setAnchor(event.currentTarget);
    setPickerScope(scopeKey);
    setPickerOpen(true);
    setErrorState(null);
  };
  const addControl = canReact && showReactionButton(mode, showAdd);
  if (!visibleGroups.length && !addControl) return null;

  const addButton = addControl && (
    <button type="button" aria-label={mode === 'toolbar' ? 'Reactions' : 'Add a reaction'}
      aria-haspopup="dialog" aria-expanded={pickerIsOpen} title={mode === 'toolbar' ? 'Reactions' : undefined}
      className={mode === 'toolbar'
        ? 'mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 disabled:opacity-50'
        : 'inline-flex h-5 w-5 items-center justify-center rounded-full border text-ui-2xs hover:bg-black/5 disabled:opacity-50'}
      style={mode === 'toolbar' ? undefined : { borderColor: 'var(--mila-card-border)', color: 'var(--mila-sidebar-label)' }}
      disabled={pending || requestPending}
      onClick={event => {
        if (pickerIsOpen) dismissPicker();
        else openPicker(event);
      }}>
      {mode === 'toolbar' ? <><span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center"><SmilePlus size={ICON_SIZE.lg} aria-hidden="true" /></span><span className="mila-link-toolbar-control-label mila-toolbar-label select-none">Reactions</span></>
        : <Plus size={ICON_SIZE.sm} aria-hidden="true" />}
    </button>
  );

  const renderPicker = () => pickerIsOpen && anchor && <EmojiPicker anchor={anchor} selectedIcon={null}
    ariaLabel="React to item" storagePrefix="mila:item-reaction-emoji" variant="reaction"
    onSelect={(emoji: any) => { void sendReaction(emoji); }}
    onClose={(reason: any) => closePicker(reason === 'escape')} />;
  const renderReactionError = () => errorState?.scope === scopeKey
    && <p role="alert" className="w-full text-ui-2xs text-danger-text">{errorState.message}</p>;

  return <div data-note-toolbar data-reaction-item-id={itemId} data-reaction-container-id={containerId || undefined}
    className={mode === 'toolbar' ? 'mila-link-toolbar-control-reaction w-full' : 'flex flex-wrap items-center gap-1'}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    {visibleGroups.map(group => <ReactionPillTooltip key={group.emoji} userIds={group.userIds} count={group.count} actorId={actorId}>
      <button type="button" aria-label={`${group.emoji} ${group.count} reaction${group.count === 1 ? '' : 's'}`}
      aria-pressed={group.selected}
      disabled={!canReact || pending || requestPending}
      className="inline-flex box-border min-w-8.75 items-center justify-center gap-0.3125 border-0 px-0.9375 leading-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--mila-accent)] focus-visible:outline-offset-1 disabled:opacity-60"
      style={{ height: 'calc(20px * var(--mila-ui-scale, 1))', borderRadius: 'calc(2.5px * var(--mila-ui-scale, 1))',
        background: group.selected ? 'color-mix(in srgb, var(--mila-accent) 14%, transparent)' : 'transparent',
        color: group.selected ? 'var(--mila-accent)' : 'var(--mila-card-text)', fontSize: 'calc(11px * var(--mila-ui-scale, 1))' }}
      onClick={() => { void sendReaction(group.emoji); }}>
      <span aria-hidden="true" style={{ fontSize: 'calc(16.25px * var(--mila-ui-scale, 1))' }}>{group.emoji}</span><span>{group.count}</span>
      </button>
    </ReactionPillTooltip>)}
    {addButton}
    {renderPicker()}
    {renderReactionError()}
  </div>;
}
