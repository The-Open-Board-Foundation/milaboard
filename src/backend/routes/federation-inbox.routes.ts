import { getFederationConfig } from '../auth/federation-config';
import { receiveBoardShare, verifyBoardShare } from '../auth/federation-inbox.service';
import { readJson } from '../http/request';
import { json } from '../http/responses';

export const federationInboxPath = '/api/federation/inbox';

export async function handleFederationInbox(request: Request, ip: string, isRateLimited: (key: string) => boolean) {
  if (!getFederationConfig().enabled) return json({ error: 'Federation is disabled.' }, 404);
  if (isRateLimited('federation-inbox:' + ip)) return json({ error: 'Too many requests.' }, 429);
  const parsed = await readJson(request, 16 * 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (typeof parsed.body?.token !== 'string') return json({ error: 'Missing token.' }, 400);
  let share;
  try {
    share = await verifyBoardShare(request, parsed.body.token);
  } catch {
    return json({ error: 'Invalid federation message.' }, 401);
  }
  receiveBoardShare(share);
  return json({ ok: true }, 202);
}
