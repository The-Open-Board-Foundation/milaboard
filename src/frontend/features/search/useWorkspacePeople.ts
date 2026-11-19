import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { searchPeoplePath } from '../../../shared/api/routes';

export function useWorkspacePeople({ actorKey, query, enabled }: any) {
  const normalizedQuery = useMemo(() => query.trim(), [query]);
  const [state, setState] = useState({ key: '', loading: false, error: '', people: [], hasMore: false });
  const key = `${actorKey || ''}\u0000${normalizedQuery}`;

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState({ key, loading: true, error: '', people: [], hasMore: false });
      const params = new URLSearchParams();
      if (normalizedQuery) params.set('q', normalizedQuery);
      try {
        const queryString = params.toString();
        const data = await api.get(`${searchPeoplePath}${queryString ? `?${queryString}` : ''}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setState({ key, loading: false, error: '', people: Array.isArray(data?.people) ? data.people : [], hasMore: data?.hasMore === true });
      } catch (error: any) {
        if (controller.signal.aborted) return;
        setState({ key, loading: false, error: error?.message || 'Could not load collaborators.', people: [], hasMore: false });
      }
    }, normalizedQuery ? 150 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, key, normalizedQuery]);

  if (!enabled) return { people: [], loading: false, error: '', hasMore: false };
  if (state.key !== key) return { people: [], loading: true, error: '', hasMore: false };
  return { people: state.people, loading: state.loading, error: state.error, hasMore: state.hasMore };
}
