import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../../frontend/lib/api';
import { TaskAssigneeRosterContext, type RosterPerson } from './taskAssigneeRosterContext';
import { boardAssigneesPath } from '../../shared/api/routes';

const CACHE_TTL_MS = 30_000;

type RosterState = {
  scope: string;
  people: RosterPerson[];
  loading: boolean;
  error: string | null;
  loadedAt: number | null;
};

const emptyRoster: RosterState = { scope: '', people: [], loading: false, error: null, loadedAt: null };

function isRosterPerson(value: unknown): value is RosterPerson {
  if (!value || typeof value !== 'object') return false;
  const person = value as Partial<RosterPerson>;
  return typeof person.userId === 'string' && person.userId.length > 0
    && (person.firstName === undefined || typeof person.firstName === 'string')
    && (person.lastName === undefined || typeof person.lastName === 'string')
    && (person.role === undefined || typeof person.role === 'string');
}

export function TaskAssigneeRosterProvider({ boardId, boardKey, actorKey, boardLoaded = false, children }: {
  boardId?: string;
  boardKey?: string;
  actorKey?: string | null;
  boardLoaded?: boolean;
  children: ReactNode;
}) {
  const scope = boardLoaded && boardId && boardKey
    ? `${actorKey || ''}\u0000${boardKey}\u0000${boardId}` : '';
  const scopeRef = useRef(scope);
  const requestRef = useRef<{ scope: string; controller: AbortController; promise: Promise<RosterPerson[]> } | null>(null);
  const mountedRef = useRef(false);
  const [state, setState] = useState(emptyRoster);
  const cacheRef = useRef(emptyRoster);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current?.controller.abort();
      requestRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    scopeRef.current = scope;
    if (requestRef.current?.scope !== scope) {
      requestRef.current?.controller.abort();
      requestRef.current = null;
    }
  }, [scope]);

  const loadRoster = useCallback(({ force = false } = {}) => {
    if (!scope || scopeRef.current !== scope) return Promise.resolve([]);
    if (requestRef.current?.scope === scope) return requestRef.current.promise;
    const cached = cacheRef.current;
    if (!force && cached.scope === scope && cached.loadedAt !== null && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
      return Promise.resolve(cached.people);
    }

    const controller = new AbortController();
    const updateRoster = (next: RosterState) => {
      cacheRef.current = next;
      setState(next);
    };
    const isCurrent = () => mountedRef.current && scopeRef.current === scope && !controller.signal.aborted;
    updateRoster({ ...emptyRoster, scope, loading: true });
    const promise = api.get(boardAssigneesPath(boardId), {
      signal: controller.signal,
      cache: 'no-store'
    }).then(data => {
      const people: unknown = data?.assignees;
      if (!Array.isArray(people) || !people.every(isRosterPerson)) throw new Error('Invalid board roster.');
      if (isCurrent()) updateRoster({ ...emptyRoster, scope, people, loadedAt: Date.now() });
      return people;
    }).catch(() => {
      if (isCurrent()) updateRoster({ ...emptyRoster, scope, error: 'Assignees are unavailable. Try again.' });
      return [];
    }).finally(() => {
      if (requestRef.current?.controller === controller) requestRef.current = null;
    });
    requestRef.current = { scope, controller, promise };
    return promise;
  }, [boardId, scope]);

  const activeState = scope && state.scope === scope ? state : emptyRoster;
  const value = useMemo(() => ({
    scope,
    people: activeState.people,
    ready: activeState.loadedAt !== null,
    loading: activeState.loading,
    error: activeState.error,
    loadRoster
  }), [activeState, loadRoster, scope]);

  return <TaskAssigneeRosterContext.Provider value={value}>{children}</TaskAssigneeRosterContext.Provider>;
}
