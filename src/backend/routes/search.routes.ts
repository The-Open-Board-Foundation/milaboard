import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { json } from '../http/responses';
import { getBoardLinkMetadata, searchBoardLinkCandidates, searchBoardMatches, searchPeople, searchWorkspace } from '../search/search.service';

export function handleSearchRoutes(request: Request, url: URL) {
  if (url.pathname === '/api/search' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const labelScoped = url.searchParams.has('labelId');
    if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
    try {
      const result = searchWorkspace(user.user_id, {
        q: url.searchParams.get('q') ?? '',
        sort: url.searchParams.get('sort') ?? 'viewed',
        limit: url.searchParams.get('limit') ?? undefined,
        cursor: url.searchParams.get('cursor') ?? undefined,
        sharedWith: url.searchParams.get('sharedWith') ?? undefined,
        currentBoardId: url.searchParams.get('currentBoardId') ?? undefined,
        labelId: url.searchParams.get('labelId') ?? undefined
      });
      if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json(result, 200, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
    } catch (error: any) {
      if (error?.status) return json({ error: error.message }, error.status, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
      throw error;
    }
  }

  if (url.pathname === '/api/board-link-candidates' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    try {
      return json(searchBoardLinkCandidates(user.user_id, {
        q: url.searchParams.get('q') ?? '',
        limit: url.searchParams.get('limit') ?? undefined,
        cursor: url.searchParams.get('cursor') ?? undefined
      }));
    } catch (error: any) {
      if (error?.status) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  if (url.pathname === '/api/board-link-metadata' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    try {
      const values = url.searchParams.getAll('ids');
      if (values.length !== 1 || !values[0]) return json({ error: 'Board ids are invalid.' }, 400);
      return json(getBoardLinkMetadata(user.user_id, values[0].split(',')));
    } catch (error: any) {
      if (error?.status) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  if (url.pathname === '/api/search/matches' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const labelScoped = url.searchParams.has('labelId');
    if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
    try {
      const result = searchBoardMatches(user.user_id, {
        boardId: url.searchParams.get('boardId'),
        q: url.searchParams.get('q') ?? '',
        limit: url.searchParams.get('limit') ?? undefined,
        cursor: url.searchParams.get('cursor') ?? undefined,
        sharedWith: url.searchParams.get('sharedWith') ?? undefined,
        labelId: url.searchParams.get('labelId') ?? undefined
      });
      if (labelScoped && !getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      return json(result, 200, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
    } catch (error: any) {
      if (error?.status) return json({ error: error.message }, error.status, labelScoped ? { 'Cache-Control': 'no-store' } : undefined);
      throw error;
    }
  }

  if (url.pathname === '/api/search/people' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    try {
      return json(searchPeople(user.user_id, { q: url.searchParams.get('q') ?? '' }));
    } catch (error: any) {
      if (error?.status) return json({ error: error.message }, error.status);
      throw error;
    }
  }

}
