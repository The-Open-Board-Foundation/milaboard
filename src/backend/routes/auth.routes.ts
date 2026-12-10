export async function handleAuthRoutes(request: Request, url: URL, { DEFAULT_SETTINGS, adminStore, appleCallbackDestination, appleLinkCompletionDestination, appleLinkTicketCookie, appleRedirectUri, appleSignInEnabled, attachIdentity, boundedString, buildAuthPayload, clearAppleLinkTicketCookie, clearAppleStateCookie, clearGoogleStateCookie, clearRateLimit, clearSessionCookie, clientIp, config, confirmPasswordReset, consumeAppleLinkCompletion, createAppleLinkCompletion, createSession, currentUtcTimestamp, db, finishAppleAuthorization, finishGoogleAuthorization, getCurrentSessionUser, getIdentityForSubject, getSessionHash, getSessionUser, googleCallbackDestination, googleSignInEnabled, insertAccount, isIdentityUserLocked, isPasswordResetTokenValid, isRateLimited, json, jsonWithCookie, loginWithIdentity, oauthRegistrationAllowed, parseCookies, passwordResetEnabled, randomBytes, readAppleFormPost, readJson, registrationMode, requestPasswordReset, revalidateConnections, safeAppleReturnTo, safeAuthReturnTo, sendPasswordResetEmail, server, startAppleAuthorization, startGoogleAuthorization, validateEmail, validateFirstName }: any) {

    if (url.pathname === '/api/auth/password-reset/request' && request.method === 'POST') {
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
      return json({ ok: true }, 202, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    }

    if (url.pathname === '/api/auth/password-reset/confirm' && request.method === 'POST') {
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
      return json({ ok: true }, 200, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    }

    // ── Auth routes ─────────────────────────────────────────────────────────

    if (url.pathname === '/api/auth/apple/start' && request.method === 'GET') {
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

    if (url.pathname === '/api/auth/apple/callback') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      const parsedForm = await readAppleFormPost(request);
      const stateCookie = parseCookies(request.headers.get('cookie')).apple_oauth_state || '';
      const result = parsedForm.error
        ? { error: parsedForm.error }
        : await finishAppleAuthorization(parsedForm, stateCookie);
      if (!result.state || result.error) {
        const destination = appleCallbackDestination(result.state, result.error || 'invalid_response', url.origin);
        const headers = new Headers({
          Location: destination,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        });
        if (result.state) headers.append('Set-Cookie', clearAppleStateCookie());
        return new Response(null, { status: 303, headers });
      }

      const identity: any = result.identity;
      if (identity.email && validateEmail(identity.email)) {
        return new Response(null, { status: 303, headers: {
          Location: appleCallbackDestination(result.state, 'invalid_identity', url.origin),
          'Set-Cookie': clearAppleStateCookie(),
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        } });
      }

      if (result.state.purpose === 'link') {
        const completion = createAppleLinkCompletion({ state: result.state, identity });
        if (!completion) {
          return new Response(null, { status: 303, headers: {
            Location: appleCallbackDestination(result.state, 'unavailable', url.origin),
            'Set-Cookie': clearAppleStateCookie(),
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Frame-Options': 'DENY'
          } });
        }
        const headers = new Headers({
          Location: new URL('/api/auth/apple/link/complete', new URL(appleRedirectUri()).origin).href,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        });
        headers.append('Set-Cookie', appleLinkTicketCookie(completion.ticket, completion.maxAge));
        headers.append('Set-Cookie', clearAppleStateCookie());
        return new Response(null, { status: 303, headers });
      }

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
        return new Response(null, { status: 303, headers: {
          Location: appleCallbackDestination(result.state, outcome.kind, url.origin),
          'Set-Cookie': clearAppleStateCookie(),
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Frame-Options': 'DENY'
        } });
      }
      const headers = new Headers({
        Location: appleCallbackDestination(result.state, '', url.origin),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY'
      });
      headers.append('Set-Cookie', outcome.session.cookie);
      headers.append('Set-Cookie', clearAppleStateCookie());
      return new Response(null, { status: 303, headers });
    }

    if (url.pathname === '/api/auth/apple/link/complete' && request.method === 'GET') {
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

    if (url.pathname === '/api/auth/google/start' && request.method === 'GET') {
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

    if (url.pathname === '/api/auth/google/callback' && request.method === 'GET') {
      const result = await finishGoogleAuthorization(request);
      if (!result.state || result.error) {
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
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, 'invalid_identity', url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }

      if (result.state.purpose === 'link') {
        const linkedUser = getCurrentSessionUser(request, result.state.user_id);
        const sessionHash = getSessionHash(request);
        const account = db.query('SELECT password_hash, email FROM users WHERE id = ?').get(result.state.user_id);
        let linkResult = 'reauth_required';
        if (linkedUser && sessionHash === result.state.session_hash && account
            && account.password_hash === result.state.credential_hash && !isIdentityUserLocked(result.state.user_id)) {
          const emailOwner = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(identity.email);
          if (emailOwner && emailOwner.id !== result.state.user_id) linkResult = 'link_conflict';
          else {
            const attached = attachIdentity({ userId: result.state.user_id, provider: 'google', subject: identity.subject,
              now: currentUtcTimestamp(), sessionHash: result.state.session_hash, credentialHash: result.state.credential_hash });
            linkResult = attached === 'linked' || attached === 'already-linked' ? 'linked'
              : attached === 'reauth-required' ? 'reauth_required' : 'link_conflict';
          }
        }
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, linkResult, url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }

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
        return new Response(null, { status: 302, headers: {
          Location: googleCallbackDestination(result.state, outcome.kind, url.origin),
          'Set-Cookie': clearGoogleStateCookie(),
          'Cache-Control': 'no-store'
        } });
      }
      const headers = new Headers({
        Location: googleCallbackDestination(result.state, '', url.origin),
        'Cache-Control': 'no-store'
      });
      headers.append('Set-Cookie', outcome.session.cookie);
      headers.append('Set-Cookie', clearGoogleStateCookie());
      return new Response(null, { status: 302, headers });
    }

    // GET /api/auth/me
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      return json(buildAuthPayload(user));
    }

    // POST /api/auth/verify-password
    if (url.pathname === '/api/auth/verify-password' && request.method === 'POST') {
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

    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const mode = registrationMode();
      if (mode === 'closed') return json({ error: 'Registration is disabled.' }, 403);
      const rateLimitKey = `register:${clientIp(request, server)}`;
      if (isRateLimited(rateLimitKey)) {
        return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
      }
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const firstName = boundedString(body?.firstName, 50)?.trim() || '';
      const lastName = boundedString(body?.lastName, 50)?.trim() || '';
      const password = boundedString(body?.password) || '';
      const inviteCode = boundedString(body?.inviteCode, 64) || '';

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      const firstNameError = validateFirstName(firstName);
      if (firstNameError) return json({ error: firstNameError }, 400);
      if (lastName.length > 50) return json({ error: 'Last name must be 50 characters or fewer.' }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);
      if (password.length < 12) {
        return json({ error: 'Password must be at least 12 characters.' }, 400);
      }

      const existing = db.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
      if (existing) {
        return json({ error: 'An account with this email already exists.' }, 409);
      }

      const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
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
      return jsonWithCookie({ ok: true, ...buildAuthPayload({
        id: userId,
        email,
        first_name: firstName,
        last_name: lastName,
        settings: DEFAULT_SETTINGS,
        home_board_id: homeBoardId
      }) }, registration.cookie, 201);
    }

    // POST /api/auth/login
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const parsed = await readJson(request);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      const body = parsed.body;
      const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
      const password = boundedString(body?.password) || '';
      const rateLimitKey = `login:${clientIp(request, server)}:${email}`;
      if (isRateLimited(rateLimitKey)) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);

      const emailError = validateEmail(email);
      if (emailError) return json({ error: emailError }, 400);
      if (!password) return json({ error: 'Password is required.' }, 400);

      const user = db
        .query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
          (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
          users.settings_json FROM users WHERE email = ? COLLATE NOCASE
          AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1`)
        .get(email);

      if (!user) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const valid = await Bun.password.verify(password, user.password_hash);
      if (!valid) {
        return json({ error: 'Invalid email or password.' }, 401);
      }

      const login = db.transaction(() => {
        const current = db.query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
            (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
            users.settings_json FROM users WHERE id = ? AND password_hash = ? AND email = ? COLLATE NOCASE
            AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id)
          LIMIT 1`).get(user.id, user.password_hash, email);
        if (!current) return null;
        return { user: current, ...createSession(current.id) };
      }).immediate();
      if (!login) return json({ error: 'Invalid email or password.' }, 401);
      clearRateLimit(rateLimitKey);
      return jsonWithCookie({ ok: true, ...buildAuthPayload(login.user) }, login.cookie);
    }

    // POST /api/auth/logout
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const sessionHash = getSessionHash(request);
      if (sessionHash) {
        db.query('DELETE FROM sessions WHERE id = ?').run(sessionHash);
        revalidateConnections();
      }
      return jsonWithCookie({ ok: true }, clearSessionCookie());
    }
}
