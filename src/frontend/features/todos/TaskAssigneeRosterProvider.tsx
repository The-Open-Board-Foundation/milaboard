import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { TaskAssigneeRosterContext } from './taskAssigneeRosterContext';
import { boardAssigneesPath } from '../../../shared/api/routes';

const CACHE_TTL_MS = 30_000;

export function TaskAssigneeRosterProvider({ boardId, boardKey, actorKey, boardLoaded = false, children }: any) {
  const scope = boardLoaded && boardId && boardKey
    ? `${actorKey || ''}\u0000${boardKey}\u0000${boardId}` : '';
  const scopeRef = useRef(scope);
  const requestRef = useRef<any>(null);
  const mountedRef = useRef(false);
  const [state, setState] = useState<any>({ scope: '', people: [], loading: false, error: null, loadedAt: 0 });
  const cacheRef = useRef(state);
  useEffect(() => { cacheRef.current = state; }, [state]);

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

  const loadRoster = useCallback(({ force = false }: any = {}) => {
    if (!scope) return Promise.resolve([]);
    const cached = cacheRef.current;
    if (!force && cached.scope === scope && cached.loadedAt && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
      return Promise.resolve(cached.people);
    }
    if (requestRef.current?.scope === scope) return requestRef.current.promise;
    requestRef.current?.controller.abort();
    const controller = new AbortController();
    const requestedScope = scope;
    const request = { scope: requestedScope, controller, promise: null as any };
    setState((previous: any) => ({
      scope: requestedScope,
      people: previous.scope === requestedScope ? previous.people : [],
      loading: true,
      error: null,
      loadedAt: previous.scope === requestedScope ? previous.loadedAt : 0
    }));
    request.promise = api.get(boardAssigneesPath(boardId), {
      signal: controller.signal,
      cache: 'no-store'
    }).then(data => {
      const people = Array.isArray(data?.assignees) ? data.assignees.filter((person: any) => (
        person && typeof person.userId === 'string'
        && (typeof person.firstName === 'string' || typeof person.lastName === 'string')
      )) : [];
      if (mountedRef.current && scopeRef.current === requestedScope && !controller.signal.aborted) {
        setState({ scope: requestedScope, people, loading: false, error: null, loadedAt: Date.now() });
      }
      return people;
    }).catch((): any => {
      if (mountedRef.current && scopeRef.current === requestedScope && !controller.signal.aborted) {
        setState({
          scope: requestedScope,
          people: [],
          loading: false,
          error: 'Assignees are unavailable. Try again.',
          loadedAt: 0
        });
      }
      return [];
    }).finally(() => {
      if (requestRef.current === request) requestRef.current = null;
    });
    requestRef.current = request;
    return request.promise;
  }, [boardId, scope]);

  const value = useMemo(() => ({
    people: scope && state.scope === scope ? state.people : [],
    loading: Boolean(scope && state.scope === scope && state.loading),
    error: scope && state.scope === scope ? state.error : null,
    loadRoster
  }), [loadRoster, scope, state.error, state.loading, state.people, state.scope]);

  return <TaskAssigneeRosterContext.Provider value={value}>{children}</TaskAssigneeRosterContext.Provider>;
}
