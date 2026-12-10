# Sign in with Apple

Apple sign-in is optional. Set `MILABOARD_APPLE_CLIENT_ID`, `MILABOARD_APPLE_TEAM_ID`, `MILABOARD_APPLE_KEY_ID`, `MILABOARD_APPLE_PRIVATE_KEY_PATH`, and `MILABOARD_APPLE_REDIRECT_URI` through a protected deployment environment. The key path must point to a mounted `.p8` file outside the repository. Compose passes these values to the app, but it does not mount the private key. Use an operator-supplied Compose override to mount the external key read-only. Docker daemon administrators can inspect container environment values.

You can also enter the Services ID, team ID, key ID, private key, and an optional redirect URI in **Admin Panel > Integrations**. Paste the PEM text of the `.p8` file. You do not need to mount the key file. The key is encrypted in `admin.sqlite` and is never shown again. Changes apply at once, without a restart. When `MILABOARD_APPLE_CLIENT_ID` is set, the environment values take precedence and the panel fields are read-only.

Register the exact callback URL with Apple. It must use HTTPS, a public hostname, and end with `/api/auth/apple/callback`. Apple requires `form_post` when the sign-in request includes the `name` or `email` scope. The callback accepts only a bounded URL-encoded form. Its cross-site request guard exception is limited to POST requests at that exact callback path. When an Origin header is present, the callback requires `https://appleid.apple.com`.

The server uses Apple's fixed OpenID Connect issuer and Authorization Code flow. It checks one-use state, nonce, token signature, issuer, audience, and token times. It creates Apple's short-lived ES256 client-secret JWT from the external `.p8` key. It exchanges the code with the exact configured redirect URI. Apple discovery does not advertise PKCE, so this flow does not send a PKCE challenge.

The callback state cookie is HttpOnly, Secure, SameSite=None, and limited to the callback path. The normal Milaboard session cookie stays SameSite=Lax. Apple linking therefore returns through a one-use ticket cookie and a same-site GET. That route checks the existing session, current password hash, and account lock inside the same transaction that attaches the Apple identity. The ticket alone does not authorize account linking.

The server identifies accounts by Apple's stable subject. It does not log in or link an account by matching email. A new account requires a verified Apple email and enabled registration. Apple sends the profile name only on the first authorization. The server accepts bounded name fields for display, ignores the form's email field, and uses the signed verified email claim for account identity. If Apple does not send a usable name, the account name is `Apple user`.

## Database upgrade

Schema 29 widens the schema 28 identity provider constraint and adds Apple state and link-completion tables. The migration preserves existing Google identities. For a non-container deployment, run `bun scripts/upgrade-db.ts` and `bun scripts/upgrade-db.ts --apply`. For Compose, run `scripts/container-upgrade.sh` from the directory that contains `compose.yaml`. It creates a validated backup under the maintenance lock, applies pending migrations, and checks the app health. See [upgrading.md](upgrading.md) for the full upgrade procedure.
