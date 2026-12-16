import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Users } from 'lucide-react';
import { Button, EmptyState, Input } from '@the-open-board-foundation/milaboard-design/react';
import { useMentionPickerContext } from '../mentions/MentionPickerContext';
import { MAX_TODO_ASSIGNEES } from '../../../shared/domain/todoContent';
import { useTaskAssigneeRoster } from './useTaskAssigneeRoster';
import { ICON_SIZE } from '../../lib/uiScale';
import type { RosterPerson } from './taskAssigneeRosterContext';

interface MentionPickerContextValue {
  boardLoaded?: boolean;
  boardId?: string;
  boardKey?: string;
  actorKey?: string;
  readOnly?: boolean;
}

interface TaskAssignmentControlProps {
  taskId: string;
  assigneeIds?: string[];
  canAssign?: boolean;
  pending?: boolean;
  scopeKey?: string;
  onSetAssignees?: (assigneeIds: string[], showAssignments: boolean, expectedAssigneeIds: string[]) => unknown;
  onActivate?: () => void;
  mode?: 'inline' | 'toolbar';
}

interface MenuPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

const personLabel = (person: Partial<RosterPerson> | null | undefined) => `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Board member';

function getMenuPosition(anchor: HTMLElement | null): MenuPosition | null {
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(1, Math.min(272, window.innerWidth - 16));
  const height = Math.max(1, Math.min(320, window.innerHeight - 16));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const below = rect.bottom + 6;
  const top = below + height <= window.innerHeight - 8
    ? below
    : Math.max(8, rect.top - height - 6);
  return { left, top, width, maxHeight: height };
}

function getAssignmentScope(context: MentionPickerContextValue | null, scopeKey: string) {
  const rosterScope = context?.boardLoaded && context.boardId && context.boardKey
    ? `${context.actorKey || ''}\u0000${context.boardKey}\u0000${context.boardId}` : '';
  const currentScope = rosterScope && !context?.readOnly ? `${rosterScope}\u0000${scopeKey}` : '';
  return { rosterScope, currentScope };
}

export default function TaskAssignmentControl({
  taskId,
  assigneeIds = [],
  canAssign = false,
  pending = false,
  scopeKey = '',
  onSetAssignees,
  onActivate,
  mode = 'inline'
}: TaskAssignmentControlProps) {
  const context: MentionPickerContextValue | null = useMentionPickerContext();
  const roster = useTaskAssigneeRoster();
  const { rosterScope, currentScope } = getAssignmentScope(context, scopeKey);
  const rosterMatches = Boolean(rosterScope && roster.scope === rosterScope);
  const rosterReady = rosterMatches && roster.ready;
  const loading = rosterMatches && roster.loading;
  const loadError = rosterMatches ? roster.error : null;
  const people = rosterReady ? roster.people : [];
  const { loadRoster } = roster;
  const currentScopeRef = useRef('');
  const mountedRef = useRef(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const focusIntentRef = useRef(0);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [baselineIds, setBaselineIds] = useState<string[]>([]);
  const savingRef = useRef(false);
  const selectedIds = Array.isArray(assigneeIds)
    ? [...new Set<string>(assigneeIds.filter(id => typeof id === 'string' && id.length > 0))]
    : [];
  const draftSet = new Set(draftIds);
  const changed = draftIds.length !== baselineIds.length || baselineIds.some(id => !draftSet.has(id));
  const rosterById = new Map<string, RosterPerson>(people.map((person: RosterPerson) => [person.userId, person]));
  const selectedPeople = selectedIds.map(id => rosterById.get(id)
    ?? (rosterReady ? { userId: id, firstName: 'Former', lastName: 'member' } : { userId: id }));
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const former = rosterReady ? selectedPeople.filter(person => !rosterById.has(person.userId)) : [];
  const filteredPeople = [...people, ...former]
    .filter((person: RosterPerson) => personLabel(person).toLocaleLowerCase().includes(normalizedQuery));

  useLayoutEffect(() => {
    currentScopeRef.current = currentScope;
  }, [currentScope]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!open || (canAssign && currentScope)) return undefined;
    const frame = requestAnimationFrame(() => setOpen(false));
    return () => cancelAnimationFrame(frame);
  }, [canAssign, currentScope, open]);

  useEffect(() => {
    if (assigneeIds.length && rosterMatches) void loadRoster();
  }, [assigneeIds.length, loadRoster, rosterMatches]);

  const updatePosition = useCallback(() => setPosition(getMenuPosition(anchor)), [anchor]);
  useEffect(() => {
    if (!open || !anchor) return undefined;
    const frame = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchor, open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: Event) => {
      focusIntentRef.current += 1;
      const target = event.target;
      if (savingRef.current || (target instanceof Node && (popupRef.current?.contains(target) || openerRef.current?.contains(target)))) return;
      setOpen(false);
      setAnchor(null);
      setQuery('');
      setSaveError(null);
    };
    const onFocusIn = () => { focusIntentRef.current += 1; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (savingRef.current) return;
      const focusIntent = focusIntentRef.current;
      const opener = openerRef.current;
      setOpen(false);
      setAnchor(null);
      setQuery('');
      setSaveError(null);
      requestAnimationFrame(() => {
        const active = document.activeElement;
        const focusIsUnclaimed = active === document.body || active === document.documentElement;
        if (mountedRef.current && focusIntentRef.current === focusIntent && focusIsUnclaimed
            && opener?.isConnected && !opener.disabled && currentScopeRef.current === currentScope) opener.focus();
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [currentScope, open]);

  const assignmentDisabled = !canAssign || pending || saving;
  const isCurrentScope = (scope: string) => mountedRef.current && currentScopeRef.current === scope;

  const saveAssignees = async () => {
    if (assignmentDisabled || savingRef.current || !changed || (draftIds.length > 0 && !rosterReady)
        || typeof onSetAssignees !== 'function') return;
    if (selectedIds.length !== baselineIds.length || baselineIds.some(id => !selectedIds.includes(id))) {
      setSaveError('The assignment changed. Reopen the picker to see the current assignees.');
      return;
    }
    if (draftIds.some(id => !rosterById.has(id))) {
      setSaveError('Remove former members before saving.');
      return;
    }
    savingRef.current = true;
    const requestedScope = currentScope;
    const focusIntent = focusIntentRef.current;
    const opener = openerRef.current;
    setSaving(true);
    setSaveError(null);
    try {
      const accepted = await onSetAssignees(draftIds, draftIds.length > 0, baselineIds);
      if (isCurrentScope(requestedScope) && !accepted) {
        setSaveError('The assignment was not confirmed. Try again.');
      } else if (isCurrentScope(requestedScope) && accepted) {
        setOpen(false);
        setAnchor(null);
        setQuery('');
        setSaveError(null);
        requestAnimationFrame(() => {
          const active = document.activeElement;
          const focusIsUnclaimed = active === document.body || active === document.documentElement
            || popupRef.current?.contains(active) || active === opener;
          if (!mountedRef.current || focusIntentRef.current !== focusIntent || !focusIsUnclaimed
              || currentScopeRef.current !== requestedScope) return;
          const target = opener?.isConnected ? opener
            : rootRef.current?.querySelector<HTMLButtonElement>('[data-task-assignment-trigger]');
          if (target?.isConnected && !target.disabled) target.focus();
        });
      }
    } catch (error) {
      if (isCurrentScope(requestedScope)) {
        setSaveError(error instanceof Error ? error.message : 'The assignment could not be saved.');
      }
    } finally {
      savingRef.current = false;
      if (isCurrentScope(requestedScope)) setSaving(false);
    }
  };

  const closeWithoutSaving = () => {
    const requestedScope = currentScope;
    const focusIntent = focusIntentRef.current;
    const opener = openerRef.current;
    setOpen(false);
    setAnchor(null);
    setQuery('');
    setSaveError(null);
    requestAnimationFrame(() => {
      const active = document.activeElement;
      const focusIsUnclaimed = active === document.body || active === document.documentElement
        || popupRef.current?.contains(active) || active === opener;
      if (!mountedRef.current || focusIntentRef.current !== focusIntent || !focusIsUnclaimed
          || currentScopeRef.current !== requestedScope) return;
      if (opener?.isConnected && !opener.disabled) opener.focus();
    });
  };

  const openPicker = (event: MouseEvent<HTMLButtonElement>) => {
    if (!canAssign || !currentScope || pending || saving) return;
    if (open && event.currentTarget === anchor) {
      closeWithoutSaving();
      return;
    }
    onActivate?.();
    openerRef.current = event.currentTarget;
    setAnchor(event.currentTarget);
    setPosition(getMenuPosition(event.currentTarget));
    setOpen(true);
    setBaselineIds(selectedIds);
    setDraftIds(selectedIds);
    setQuery('');
    setSaveError(null);
    void loadRoster();
  };

  const toggleAssignee = (userId: string) => {
    if (!draftSet.has(userId) && draftIds.length >= MAX_TODO_ASSIGNEES) {
      setSaveError(`A task can have up to ${MAX_TODO_ASSIGNEES} assignees.`);
      return;
    }
    setSaveError(null);
    setDraftIds(current => current.includes(userId) ? current.filter(id => id !== userId) : [...current, userId]);
  };

  const renderPicker = () => open && anchor && position && createPortal(
    <div ref={popupRef} role="dialog" aria-label="Assign task" data-note-toolbar
      className="fixed z-menu-high flex flex-col overflow-hidden rounded-xl border shadow-xl"
      style={{ ...position, backgroundColor: 'var(--mila-surface)', borderColor: 'var(--mila-sidebar-border)', color: 'var(--mila-text)' }}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onBlur={event => {
        if (savingRef.current || !event.relatedTarget || event.currentTarget.contains(event.relatedTarget)
            || openerRef.current?.contains(event.relatedTarget)) return;
        setOpen(false);
        setAnchor(null);
      }}>
      <label className="border-b px-3 py-2 text-xs font-medium" style={{ borderColor: 'var(--mila-sidebar-border)' }}>
        Assign to
        <Input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search people" aria-label="Search assignees"
          className="mt-1.5 w-full rounded border px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
          style={{ backgroundColor: 'var(--mila-input-bg)', borderColor: 'var(--mila-sidebar-border)', color: 'var(--mila-text)' }} />
      </label>
      <fieldset className="min-h-0 flex-1 overflow-y-auto">
        <legend className="sr-only">Board members</legend>
        {loading && <p role="status" className="px-3 py-2 text-xs opacity-70">Loading people…</p>}
        {loadError && <p role="alert" className="px-3 py-2 text-xs text-danger-text">
          {loadError} <button type="button" className="underline" onClick={() => { void loadRoster({ force: true }); }}>Retry</button>
        </p>}
        {rosterReady && filteredPeople.map((person: RosterPerson) => {
          const selected = draftSet.has(person.userId);
          const isFormer = !rosterById.has(person.userId);
          return <label key={person.userId} className="flex items-center gap-2 px-3 py-2 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-accent">
            <input type="checkbox" checked={selected} disabled={assignmentDisabled || (isFormer && !selected)}
              onChange={() => toggleAssignee(person.userId)} />
            <span className="min-w-0 flex-1 truncate">{personLabel(person)}</span>
            {person.role && <span className="text-ui-2xs opacity-60">{person.role}</span>}
          </label>;
        })}
        {rosterReady && filteredPeople.length === 0 && <EmptyState title="No people found." className="px-3 py-2 text-xs opacity-70" />}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-3 border-t px-3 py-2 text-xs" style={{ borderColor: 'var(--mila-sidebar-border)' }}>
        {draftIds.length > 0 && <button type="button" disabled={assignmentDisabled} className="mr-auto underline" onClick={() => { setSaveError(null); setDraftIds([]); }}>Clear</button>}
        <button type="button" disabled={saving} className="underline" onClick={closeWithoutSaving}>Cancel</button>
        <button type="button" disabled={assignmentDisabled || !changed || Boolean(draftIds.length && !rosterReady)}
          className="font-semibold underline disabled:opacity-50" onClick={() => { void saveAssignees(); }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      {saveError && <p role="alert" className="px-3 py-2 text-xs text-danger-text">{saveError}</p>}
    </div>, document.body
  );

  return (
    <div ref={rootRef} data-note-toolbar data-task-assignment-control data-task-id={taskId}
      className={mode === 'toolbar' ? 'mila-link-toolbar-control-reaction w-full' : 'mt-1 flex flex-wrap items-center gap-1'}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      {mode === 'toolbar' ? <Button type="button" variant="ghost" size="small" aria-label="Assign task" title="Assign"
        data-task-assignment-trigger
        aria-haspopup="dialog" aria-expanded={open} disabled={assignmentDisabled}
        className="mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
        onPointerDown={event => event.preventDefault()}
        onClick={openPicker}>
        <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center"><Users size={ICON_SIZE.lg} aria-hidden="true" /></span>
        <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">Assign</span>
      </Button> : selectedPeople.length ? selectedPeople.map(person => (
        <Button key={person.userId} type="button" variant="secondary" size="small" aria-label={rosterReady ? `Assign to ${personLabel(person)}` : 'Change task assignment'}
          data-task-assignment-trigger
          aria-haspopup="dialog" aria-expanded={open} disabled={assignmentDisabled}
          className="inline-flex h-4.5 box-border items-center rounded-ui-sm px-1.5 focus-visible:outline focus-visible:outline-2 disabled:opacity-60"
          style={{ backgroundColor: 'color-mix(in srgb, var(--mila-accent) 14%, transparent)', color: 'var(--mila-accent)', fontSize: '11px', lineHeight: '16px' }}
          onClick={openPicker}>
          @{person.firstName || person.lastName || 'Member'}
        </Button>
      )) : <Button type="button" variant="secondary" size="small" aria-label="Assign to" aria-haspopup="dialog" aria-expanded={open}
        data-task-assignment-trigger
        disabled={assignmentDisabled}
        className="inline-flex min-h-5 items-center rounded-ui-sm px-1.5 text-ui-xs leading-4 focus-visible:outline focus-visible:outline-2 disabled:opacity-60"
        style={{ backgroundColor: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-column-subtitle)' }}
        onClick={openPicker}>Assign to</Button>}
      {renderPicker()}
    </div>
  );
}
