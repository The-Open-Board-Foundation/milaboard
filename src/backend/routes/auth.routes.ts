import { authFederatedStartPath, authFederatedCallbackPath } from '../../shared/api/routes';
import { federationAccount } from '../auth/federation-account';
import { clearFederatedStateCookie, completeFederatedLogin, FederatedInviteRequiredError, startFederatedLogin } from '../auth/federation-rp.service';
import { createLogger } from '../utils/logger';

const logger = createLogger('auth');
async function requestReset(request: Request, { boundedString, clientIp, isRateLimited, json, passwordResetEnabled, readJson, requestPasswordReset, sendPasswordResetEmail, server, validateEmail }: any) {
  const ip = clientIp(request, server);
  const limited = isRateLimited(`password-reset:${ip}`);
  const parsed = await readJson(request, 8 * 1024);
  const email = parsed.error ? '' : boundedString(parsed.body?.email, 254)?.trim().toLowerCase() || '';
  if (!limited && passwordResetEnabled() && validateEmail(email) === null) {
    setTimeout(() => {
      try {
        const reset = requestPasswordReset(email);
        if (reset) void sendPasswordResetEmail({ email: reset.email, rawToken: reset.rawToken, tokenHash: reset.tokenHash }).catch(() => {});
      } catch {
        // Keep request behavior independent of account and mail state.
      }
    }, 0);
  }
  if (limited) logger.warn('Password reset request rate limited');
  else logger.info('Password reset requested');
  return json({ ok: true }, 202, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
}

async function confirmReset(request: Request, { boundedString, clientIp, confirmPasswordReset, isPasswordResetTokenValid, isRateLimited, json, passwordResetEnabled, readJson, revalidateConnections, server }: any) {
  const limited = isRateLimited(`password-reset-confirm:${clientIp(request, server)}`);
  if (limited) return json({ ok: false }, 429, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const parsed = await readJson(request, 8 * 1024);
  if (parsed.error) return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const token = boundedString(parsed.body?.token, 64) || '';
  const password = boundedString(parsed.body?.password, 128) || '';
  if (!passwordResetEnabled() || !isPasswordResetTokenValid(token)
      || password.length < 12 || password.length > 128) {
    return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  }
  const resetUserId = await confirmPasswordReset(token, password);
  if (!resetUserId) return json({ ok: false }, 400, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  revalidateConnections();
  logger.info('Password reset completed');
  return json({ ok: true }, 200, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
}

async function startAppleSignIn(request: Request, url: URL, { appleSignInEnabled, clientIp, config, isRateLimited, safeAppleReturnTo, server, startAppleAuthorization }: any) {
  if (!appleSignInEnabled()) return Response.redirect(new URL('/login?appleError=unavailable', config.publicOrigin || url.origin), 302);
  const rateLimitKey = `apple-start:${clientIp(request, server)}`;
  if (isRateLimited(rateLimitKey)) return Response.redirect(new URL('/login?appleError=rate_limited', config.publicOrigin || url.origin), 302);
  try {
    const authorization = await startAppleAuthorization({
      returnTo: safeAppleReturnTo(url.searchParams.get('returnTo') || '/')
    });
    return new Response(null, { status: 302, headers: {
      Location: authorization.authorizationUrl,
      'Set-Cookie': authorization.cookie,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    } });
  } catch {
    return Response.redirect(new URL('/login?appleError=unavailable', config.publicOrigin || url.origin), 302);
  }
}

function appleSeeOther(location: string, cookies: string[]) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY'
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function finishAppleLinkSignIn(state: any, identity: any, origin: string, { appleCallbackDestination, appleLinkTicketCookie, appleRedirectUri, clearAppleStateCookie, createAppleLinkCompletion }: any) {
  const completion = createAppleLinkCompletion({ state, identity });
  if (!completion) return appleSeeOther(appleCallbackDestination(state, 'unavailable', origin), [clearAppleStateCookie()]);
  return appleSeeOther(
    new URL('/api/auth/apple/link/complete', new URL(appleRedirectUri()).origin).href,
    [appleLinkTicketCookie(completion.ticket, completion.maxAge), clearAppleStateCookie()]
  );
}

async function finishAppleLoginSignIn(state: any, identity: any, origin: string, { appleCallbackDestination, clearAppleStateCookie, getIdentityForSubject, loginWithIdentity, oauthRegistrationAllowed, randomBytes }: any) {
  let outcome: any;
  try {
    const passwordHash = !identity.email || !oauthRegistrationAllowed() || getIdentityForSubject('apple', identity.subject)
      ? null
      : await Bun.password.hash(randomBytes(32).toString('base64url'), { algorithm: 'argon2id' });
    outcome = loginWithIdentity({ provider: 'apple', identity, passwordHash, registrationAllowed: oauthRegistrationAllowed() });
  } catch {
    outcome = { kind: 'unavailable' };
  }
  if (outcome.kind !== 'login') {
    logger.warn('OAuth sign-in failed', { provider: 'apple', reason: outcome.kind });
    return appleSeeOther(appleCallbackDestination(state, outcome.kind, origin), [clearAppleStateCookie()]);
  }
  logger.info('OAuth sign-in completed', { provider: 'apple', accountCreated: outcome.created === true });
  return appleSeeOther(appleCallbackDestination(state, '', origin), [outcome.session.cookie, clearAppleStateCookie()]);
}

async function finishAppleSignIn(request: Request, url: URL, deps: any) {
  const { appleCallbackDestination, clearAppleStateCookie, finishAppleAuthorization, json, parseCookies, readAppleFormPost, validateEmail } = deps;
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const parsedForm = await readAppleFormPost(request);
  const stateCookie = parseCookies(request.headers.get('cookie')).apple_oauth_state || '';
  const result = parsedForm.error
    ? { error: parsedForm.error }
    : await finishAppleAuthorization(parsedForm, stateCookie);
  if (!result.state || result.error) {
    logger.warn('OAuth callback rejected', { provider: 'apple', reason: 'invalid_response' });
    const destination = appleCallbackDestination(result.state, result.error || 'invalid_response', url.origin);
    return appleSeeOther(destination, result.state ? [clearAppleStateCookie()] : []);
  }

  const identity: any = result.identity;
  if (identity.email && validateEmail(identity.email)) {
    logger.warn('OAuth callback rejected', { provider: 'apple', reason: 'invalid_identity' });
    return appleSeeOther(appleCallbackDestination(result.state, 'invalid_identity', url.origin), [clearAppleStateCookie()]);
  }
  if (result.state.purpose === 'link') return finishAppleLinkSignIn(result.state, identity, url.origin, deps);
  return finishAppleLoginSignIn(result.state, identity, url.origin, deps);
}

function completeAppleLink(request: Request, { appleLinkCompletionDestination, attachIdentity, clearAppleLinkTicketCookie, consumeAppleLinkCompletion, currentUtcTimestamp, db, getCurrentSessionUser, getSessionHash, isIdentityUserLocked, parseCookies }: any) {
  const ticket = parseCookies(request.headers.get('cookie')).apple_link_ticket || '';
  const completion = consumeAppleLinkCompletion(ticket, new Date().toISOString());
  let linkResult = 'reauth_required';
  if (completion) {
    const sessionHash = getSessionHash(request);
    const sessionUser = getCurrentSessionUser(request, completion.user_id);
    const account = db.query('SELECT password_hash FROM users WHERE id = ?').get(completion.user_id);
    if (sessionUser && sessionHash === completion.session_hash && account
        && account.password_hash === completion.credential_hash && !isIdentityUserLocked(completion.user_id)) {
      const emailOwner = completion.email
        ? db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(completion.email)
        : null;
      if (emailOwner && emailOwner.id !== completion.user_id) linkResult = 'link_conflict';
      else {
        const attached = attachIdentity({ userId: completion.user_id, provider: 'apple', subject: completion.subject,
          now: currentUtcTimestamp(), sessionHash: completion.session_hash, credentialHash: completion.credential_hash });
        linkResult = attached === 'linked' || attached === 'already-linked' ? 'linked'
          : attached === 'reauth-required' ? 'reauth_required' : 'link_conflict';
      }
    }
  }
  const destination = appleLinkCompletionDestination(completion?.return_to || '/', linkResult);
  return new Response(null, { status: 303, headers: {
    Location: destination,
    'Set-Cookie': clearAppleLinkTicketCookie(),
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY'
  } });
}

async function startGoogleSignIn(request: Request, url: URL, { clientIp, config, googleSignInEnabled, isRateLimited, safeAuthReturnTo, server, startGoogleAuthorization }: any) {
  if (!googleSignInEnabled()) return Response.redirect(new URL('/login?googleError=unavailable', config.publicOrigin || url.origin), 302);
  const rateLimitKey = `google-start:${clientIp(request, server)}`;
  if (isRateLimited(rateLimitKey)) return Response.redirect(new URL('/login?googleError=rate_limited', config.publicOrigin || url.origin), 302);
  try {
    const authorization = await startGoogleAuthorization({
      returnTo: safeAuthReturnTo(url.searchParams.get('returnTo') || '/')
    });
    return new Response(null, { status: 302, headers: {
      Location: authorization.authorizationUrl,
      'Set-Cookie': authorization.cookie,
      'Cache-Control': 'no-store'
    } });
  } catch {
    return Response.redirect(new URL('/login?googleError=unavailable', config.publicOrigin || url.origin), 302);
  }
}

function finishGoogleLink(request: Request, url: URL, state: any, identity: any, {
  attachIdentity, clearGoogleStateCookie, currentUtcTimestamp, db, getCurrentSessionUser,
  getSessionHash, googleCallbackDestination, isIdentityUserLocked
}: any) {
  const linkedUser = getCurrentSessionUser(request, state.user_id);
  const sessionHash = getSessionHash(request);
  const account = db.query('SELECT password_hash, email FROM users WHERE id = ?').get(state.user_id);
  let linkResult = 'reauth_required';
  if (linkedUser && sessionHash === state.session_hash && account
      && account.password_hash === state.credential_hash && !isIdentityUserLocked(state.user_id)) {
    const emailOwner = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(identity.email);
    if (emailOwner && emailOwner.id !== state.user_id) linkResult = 'link_conflict';
    else {
      const attached = attachIdentity({ userId: state.user_id, provider: 'google', subject: identity.subject,
        now: currentUtcTimestamp(), sessionHash: state.session_hash, credentialHash: state.credential_hash });
      linkResult = attached === 'linked' || attached === 'already-linked' ? 'linked'
        : attached === 'reauth-required' ? 'reauth_required' : 'link_conflict';
    }
  }
  return new Response(null, { status: 302, headers: {
    Location: googleCallbackDestination(state, linkResult, url.origin),
    'Set-Cookie': clearGoogleStateCookie(),
    'Cache-Control': 'no-store'
  } });
}

async function finishGoogleSignIn(request: Request, url: URL, dependencies: any) {
  const { clearGoogleStateCookie, finishGoogleAuthorization, getIdentityForSubject, googleCallbackDestination,
    loginWithIdentity, oauthRegistrationAllowed, randomBytes, validateEmail, validateFirstName } = dependencies;
  const result = await finishGoogleAuthorization(request);
  if (!result.state || result.error) {
    logger.warn('OAuth callback rejected', { provider: 'google', reason: 'invalid_response' });
    const error = result.error || 'invalid_response';
    const destination = googleCallbackDestination(result.state, error, url.origin);
    return new Response(null, { status: 302, headers: {
      Location: destination,
      'Set-Cookie': clearGoogleStateCookie(),
      'Cache-Control': 'no-store'
    } });
  }

  const identity: any = result.identity;
  const emailError = validateEmail(identity.email);
  const firstNameError = validateFirstName(identity.firstName);
  if (emailError || firstNameError) {
    logger.warn('OAuth callback rejected', { provider: 'google', reason: 'invalid_identity' });
    return new Response(null, { status: 302, headers: {
      Location: googleCallbackDestination(result.state, 'invalid_identity', url.origin),
      'Set-Cookie': clearGoogleStateCookie(),
      'Cache-Control': 'no-store'
    } });
  }

  if (result.state.purpose === 'link') return finishGoogleLink(request, url, result.state, identity, dependencies);

  let outcome: any;
  try {
    const passwordHash = !oauthRegistrationAllowed() || getIdentityForSubject('google', identity.subject)
      ? null
      : await Bun.password.hash(randomBytes(32).toString('base64url'), { algorithm: 'argon2id' });
    outcome = loginWithIdentity({ provider: 'google', identity, passwordHash, registrationAllowed: oauthRegistrationAllowed() });
  } catch {
    outcome = { kind: 'unavailable' };
  }
  if (outcome.kind !== 'login') {
    logger.warn('OAuth sign-in failed', { provider: 'google', reason: outcome.kind });
    return new Response(null, { status: 302, headers: {
      Location: googleCallbackDestination(result.state, outcome.kind, url.origin),
      'Set-Cookie': clearGoogleStateCookie(),
      'Cache-Control': 'no-store'
    } });
  }
  logger.info('OAuth sign-in completed', { provider: 'google', accountCreated: outcome.created === true });
  const headers = new Headers({
    Location: googleCallbackDestination(result.state, '', url.origin),
    'Cache-Control': 'no-store'
  });
  headers.append('Set-Cookie', outcome.session.cookie);
  headers.append('Set-Cookie', clearGoogleStateCookie());
  return new Response(null, { status: 302, headers });
}

function getCurrentAccount(request: Request, { buildAuthPayload, getSessionUser, json }: any) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  return json({ ...buildAuthPayload(user), ...federationAccount(user.user_id, request) });
}

async function verifyAccountPassword(request: Request, { boundedString, clearRateLimit, clientIp, db, getCurrentSessionUser, getSessionUser, isRateLimited, json, readJson, server }: any) {
  const sessionUser = getSessionUser(request);
  if (!sessionUser) return json({ error: 'Unauthorized' }, 401);

  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
  const body = parsed.body;
  const password = boundedString(body?.password) || '';
  if (!password) {
    return json({ error: 'Password is required.' }, 400);
  }
  const rateLimitKey = `verify:${clientIp(request, server)}:${sessionUser.user_id}`;
  if (isRateLimited(rateLimitKey)) {
    return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
  }

  const user = db
    .query('SELECT password_hash FROM users WHERE id = ? LIMIT 1')
    .get(sessionUser.user_id);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const valid = await Bun.password.verify(password, user.password_hash);
  if (!valid) {
    return json({ error: 'Incorrect password.' }, 401);
  }

  if (!getCurrentSessionUser(request, sessionUser.user_id)) return json({ error: 'Unauthorized' }, 401);
  const current = db.query('SELECT password_hash FROM users WHERE id = ?').get(sessionUser.user_id);
  if (!current || current.password_hash !== user.password_hash) return json({ error: 'Incorrect password.' }, 401);

  clearRateLimit(rateLimitKey);
  return json({ ok: true });
}

function parseRegistrationInput(body: any, { boundedString, validateEmail, validateFirstName }: any) {
  const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
  const firstName = boundedString(body?.firstName, 50)?.trim() || '';
  const lastName = boundedString(body?.lastName, 50)?.trim() || '';
  const password = boundedString(body?.password) || '';
  const inviteCode = boundedString(body?.inviteCode, 64) || '';

  const emailError = validateEmail(email);
  if (emailError) return { error: emailError };
  const firstNameError = validateFirstName(firstName);
  if (firstNameError) return { error: firstNameError };
  if (lastName.length > 50) return { error: 'Last name must be 50 characters or fewer.' };
  if (!password) return { error: 'Password is required.' };
  if (password.length < 12) {
    return { error: 'Password must be at least 12 characters.' };
  }

  return { email, firstName, lastName, password, inviteCode };
}

async function registerAccount(request: Request, dependencies: any) {
  const { clientIp, db, isRateLimited, json, readJson, registrationMode, server } = dependencies;
  const mode = registrationMode();
  if (mode === 'closed') return json({ error: 'Registration is disabled.' }, 403);
  const rateLimitKey = `register:${clientIp(request, server)}`;
  if (isRateLimited(rateLimitKey)) {
    return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
  }
  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const input = parseRegistrationInput(parsed.body, dependencies);
  if ('error' in input) return json({ error: input.error }, 400);
  const { email, password } = input;
  const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
  if (existing) {
    return json({ error: 'An account with this email already exists.' }, 409);
  }

  const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
  return finishRegistration(request, input, hash, dependencies);
}

function finishRegistration(request: Request, input: { email: string; firstName: string; lastName: string; inviteCode: string }, hash: string, {
  DEFAULT_SETTINGS, adminStore, buildAuthPayload, createSession, db, insertAccount, json, jsonWithCookie, registrationMode
}: any) {
  const { email, firstName, lastName, inviteCode } = input;
  // The mode can change while the password hashes, so check it again.
  const currentMode = registrationMode();
  if (currentMode === 'closed') return json({ error: 'Registration is disabled.' }, 403);
  const needsCode = currentMode === 'code';
  if (needsCode && !adminStore.redeemCode(inviteCode)) {
    return json({ error: 'The registration code is not valid.' }, 403);
  }
  let registration: any;
  let userId = '';
  let homeBoardId = '';
  try {
    registration = db.transaction(() => {
      const duplicate = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      if (duplicate) return null;
      const created = insertAccount({ email, firstName, lastName, passwordHash: hash });
      userId = created.userId;
      homeBoardId = created.homeBoardId;
      return createSession(userId);
    }).immediate();
  } catch (error) {
    if (needsCode) adminStore.releaseCode(inviteCode);
    throw error;
  }
  if (!registration) {
    if (needsCode) adminStore.releaseCode(inviteCode);
    return json({ error: 'An account with this email already exists.' }, 409);
  }
  adminStore.audit({ actor: 'system', action: 'user.register', target: email, detail: needsCode ? 'with code ' + inviteCode.replace(/^([A-Za-z0-9]{4}).*([A-Za-z0-9]{4})$/, '$1-****-$2') : 'open registration' });
  logger.info('Account registered');
  return jsonWithCookie({ ok: true, ...buildAuthPayload({
    id: userId,
    email,
    first_name: firstName,
    last_name: lastName,
    settings: DEFAULT_SETTINGS,
    home_board_id: homeBoardId
  }), ...federationAccount(userId, request) }, registration.cookie, 201);
}

async function loginAccount(request: Request, { boundedString, buildAuthPayload, clearRateLimit, clientIp, createSession, db, isRateLimited, json, jsonWithCookie, readJson, server, validateEmail }: any) {
  const reject = (reason: string, message: string, status: number) => {
    logger.warn('Password sign-in rejected', { reason });
    return json({ error: message }, status);
  };
  const parsed = await readJson(request);
  if (parsed.error) return reject('invalid_request', parsed.error, parsed.status);
  const body = parsed.body;
  const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
  const password = boundedString(body?.password) || '';
  const rateLimitKey = `login:${clientIp(request, server)}:${email}`;
  if (isRateLimited(rateLimitKey)) return reject('rate_limit', 'Too many attempts. Try again in a few minutes.', 429);

  const emailError = validateEmail(email);
  if (emailError) return reject('invalid_input', emailError, 400);
  if (!password) return reject('invalid_input', 'Password is required.', 400);

  const user = db
    .query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
      (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
      users.settings_json FROM users WHERE email = ? COLLATE NOCASE AND users.account_type = 'local'
      AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1`)
    .get(email);

  if (!user) {
    return reject('credentials_or_lock', 'Invalid email or password.', 401);
  }

  const valid = await Bun.password.verify(password, user.password_hash);
  if (!valid) {
    return reject('credentials', 'Invalid email or password.', 401);
  }

  const login = db.transaction(() => {
    const current = db.query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
        (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
        users.settings_json FROM users WHERE id = ? AND password_hash = ? AND email = ? COLLATE NOCASE AND users.account_type = 'local'
        AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id)
      LIMIT 1`).get(user.id, user.password_hash, email);
    if (!current) return null;
    return { user: current, ...createSession(current.id) };
  }).immediate();
  if (!login) return reject('account_changed', 'Invalid email or password.', 401);
  clearRateLimit(rateLimitKey);
  logger.info('Password sign-in completed');
  return jsonWithCookie({ ok: true, ...buildAuthPayload(login.user), ...federationAccount(login.user.id, request) }, login.cookie);
}

function logoutAccount(request: Request, { clearSessionCookie, db, getSessionHash, jsonWithCookie, revalidateConnections }: any) {
  const sessionHash = getSessionHash(request);
  if (sessionHash) {
    db.query('DELETE FROM sessions WHERE id = ?').run(sessionHash);
    revalidateConnections();
  }
  logger.info('Sign-out requested', { hadSession: Boolean(sessionHash) });
  return jsonWithCookie({ ok: true }, clearSessionCookie());
}

function handlePasswordRoutes(request: Request, url: URL, dependencies: any) {
  if (url.pathname === '/api/auth/password-reset/request' && request.method === 'POST') return requestReset(request, dependencies);
  if (url.pathname === '/api/auth/password-reset/confirm' && request.method === 'POST') return confirmReset(request, dependencies);
  if (url.pathname === '/api/auth/verify-password' && request.method === 'POST') return verifyAccountPassword(request, dependencies);
}

async function startFederatedSignIn(request: Request, { clientIp, server, isRateLimited, json, jsonWithCookie, readJson }: any) {
  if (isRateLimited('federated-start:' + clientIp(request, server))) return json({ error: 'Too many attempts.' }, 429);
  const parsed = await readJson(request, 8192);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  try {
    const { authorizeUrl, setCookieHeader } = await startFederatedLogin(parsed.body, request);
    return jsonWithCookie({ authorizeUrl }, setCookieHeader);
  } catch {
    return json({ error: 'Federated sign-in is unavailable.' }, 400);
  }
}

async function finishFederatedSignIn(request: Request) {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Set-Cookie': clearFederatedStateCookie(request) });
  try {
    const { cookie, returnTo } = await completeFederatedLogin(request);
    headers.set('Location', returnTo);
    headers.append('Set-Cookie', cookie);
  } catch (error) {
    const code = error instanceof FederatedInviteRequiredError ? 'federated_invite_required' : 'invalid_response';
    headers.set('Location', '/login?federationError=' + code);
  }
  return new Response(null, { status: 302, headers });
}

function handleOAuthRoutes(request: Request, url: URL, dependencies: any) {
  if (url.pathname === authFederatedStartPath && request.method === 'POST') return startFederatedSignIn(request, dependencies);
  if (url.pathname === authFederatedCallbackPath && request.method === 'GET') return finishFederatedSignIn(request);
  if (url.pathname === '/api/auth/apple/start' && request.method === 'GET') return startAppleSignIn(request, url, dependencies);
  if (url.pathname === '/api/auth/apple/link/complete' && request.method === 'GET') return completeAppleLink(request, dependencies);
  if (url.pathname === '/api/auth/google/start' && request.method === 'GET') return startGoogleSignIn(request, url, dependencies);
  if (url.pathname === '/api/auth/google/callback' && request.method === 'GET') return finishGoogleSignIn(request, url, dependencies);
  if (url.pathname === '/api/auth/apple/callback') return finishAppleSignIn(request, url, dependencies);
}

export async function handleAuthRoutes(request: Request, url: URL, dependencies: any) {
  const response = handlePasswordRoutes(request, url, dependencies) ?? handleOAuthRoutes(request, url, dependencies);
  if (response) return response;

  if (url.pathname === '/api/auth/me' && request.method === 'GET') return getCurrentAccount(request, dependencies);
  if (url.pathname === '/api/auth/register' && request.method === 'POST') return registerAccount(request, dependencies);
  if (url.pathname === '/api/auth/login' && request.method === 'POST') return loginAccount(request, dependencies);
  if (url.pathname === '/api/auth/logout' && request.method === 'POST') return logoutAccount(request, dependencies);
}
