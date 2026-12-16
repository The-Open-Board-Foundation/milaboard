import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { readJson } from '../http/request';
import { json } from '../http/responses';
import { integrationsStore } from '../integrations/integrations-instance';
import { notificationEmailAvailable, notificationEmailText, sendNotificationEmail } from '../notifications/email-message';
import { emailKinds, type EmailPreferences } from '../notifications/email-store';

function parsePreferences(value: unknown): EmailPreferences | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  return Object.keys(fields).length === emailKinds.length
    && emailKinds.every(kind => typeof fields[kind] === 'boolean') ? fields as EmailPreferences : null;
}

export async function handleNotificationEmailRoutes(
  request: Request,
  isRateLimited: (key: string) => boolean
) {
  if (!['GET', 'POST', 'PUT'].includes(request.method)) {
    return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST, PUT' });
  }
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const { user_id: userId, email } = user;
  const store = integrationsStore().notificationEmail;
  const status = () => {
    const row = store.get(userId, email);
    return json({
      available: notificationEmailAvailable(email),
      verified: row?.verified === 1,
      preferences: Object.fromEntries(emailKinds.map(kind => [kind, Boolean(row?.verified && row[kind])])),
      pending: Boolean(row?.digest && row.expires > Date.now())
    });
  };
  if (request.method === 'GET') return status();

  const parsed = await readJson(request, 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const current = () => getCurrentSessionUser(request, userId)?.email === email;
  const sessionChanged = () => getCurrentSessionUser(request, userId)
    ? json({ error: 'Your email address changed. Refresh your notification settings.' }, 409)
    : json({ error: 'Unauthorized' }, 401);
  if (!current()) return sessionChanged();

  const unavailable = () => json({ error: 'Email notifications are unavailable.' }, 503);
  const rateLimited = () => json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
  if (request.method === 'PUT') {
    const preferences = parsePreferences(parsed.body?.preferences);
    if (!preferences) return json({ error: 'Email notification preferences are invalid.' }, 400);
    if (isRateLimited(`notification-email-preferences:${userId}`)) return rateLimited();
    const result = store.setPreferences(userId, email, preferences, notificationEmailAvailable(email), new Date().toISOString());
    if (result === 'unverified') return json({ error: 'Verify your email address first.' }, 409);
    if (result === 'unavailable') return unavailable();
    return status();
  }

  if (parsed.body?.action === 'request') {
    if (!notificationEmailAvailable(email)) return unavailable();
    if (store.get(userId, email)?.verified) return status();
    if (isRateLimited(`notification-email-request:${userId}`)) return rateLimited();
    const proof = await store.request(userId, email, current);
    if (!current()) return sessionChanged();
    if (!proof) return json({ error: 'Wait one minute before requesting another code.' }, 429);
    try {
      await sendNotificationEmail(email, 'Milaboard email verification', notificationEmailText(
        `Your verification code is ${proof.code}. It expires in 10 minutes. If you did not request it, you can ignore this message.`
      ));
    } catch {
      store.cancel(userId, proof.digest);
      return json({ error: 'Could not send a verification code. Try again in one minute.' }, 503);
    }
    return current() ? status() : sessionChanged();
  }

  if (parsed.body?.action === 'verify' && typeof parsed.body.code === 'string'
      && parsed.body.code.length === 8 && /^\d+$/.test(parsed.body.code)) {
    if (isRateLimited(`notification-email-verify:${userId}`)) return rateLimited();
    const verified = await store.verify(userId, email, parsed.body.code, current);
    if (!current()) return sessionChanged();
    return verified ? status() : json({ error: 'The verification code is invalid or expired.' }, 400);
  }
  return json({ error: 'Email verification request is invalid.' }, 400);
}
