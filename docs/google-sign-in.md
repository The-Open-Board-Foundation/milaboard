# Google sign-in

Google sign-in is optional. Set `MILABOARD_GOOGLE_CLIENT_ID`, `MILABOARD_GOOGLE_CLIENT_SECRET`, and `MILABOARD_GOOGLE_REDIRECT_URI` to enable it. The redirect URI must exactly match the URI registered with Google and must end with `/api/auth/google/callback`. Production uses HTTPS and the URI must use `MILABOARD_PUBLIC_ORIGIN`. Keep the client secret outside the repository. Compose passes host environment values to the container. Docker daemon administrators can inspect container environment values.

You can also enter the client ID, client secret, and an optional redirect URI in **Admin Panel > Integrations**. Changes apply at once, without a restart. The default redirect URI is `MILABOARD_PUBLIC_ORIGIN` followed by `/api/auth/google/callback`. The client secret is encrypted in `admin.sqlite` and is never shown again. When `MILABOARD_GOOGLE_CLIENT_ID` is set, the environment values take precedence and the panel fields are read-only.

The server uses Google's OpenID Connect issuer and Authorization Code flow. Each sign-in uses one-use state, PKCE, and a nonce. The server validates the authorization response and ID token before it uses the verified subject and email. A Google identity is stored by its stable subject, not by its email address.

New Google accounts are created only when registration is enabled and Google reports a verified email. If that email already belongs to a Milaboard account, sign-in stops and directs the user to the existing account. Google sign-in does not link accounts by matching email. A signed-in user can link Google from account settings after entering the current password. The OAuth result must return to the same active session and the password must remain unchanged during the flow.

New Google accounts have an undisclosed random password hash. To set a password, the user must request a password reset. Configure the SMTP variables through a protected deployment environment source. Do not put SMTP credentials in project files. If password reset mail is not configured, the user can continue to sign in with Google but cannot set a password through recovery.

If the email address stored on Milaboard becomes inaccessible, sign-in with the same Google identity still works. Self-service password reset sends mail only to the stored Milaboard address. Changing the Milaboard email also requires the current password. Ask the administrator to use the operator password reset procedure in [Password reset](password-reset.md). Then sign in with the new password and change the Milaboard email.

## Database upgrade

Stop the service and back up the database. Run the upgrade check and apply commands:

```sh
bun scripts/upgrade-db.ts /absolute/path/to/milaboard.sqlite
bun scripts/upgrade-db.ts --apply /absolute/path/to/milaboard.sqlite
```

Schema 28 adds Google identity and short-lived OAuth state tables. Schema 29 widens the identity provider constraint and adds Apple state tables while preserving existing Google identity rows. Neither migration links existing email addresses.

For a Compose deployment, run `scripts/container-upgrade.sh` from the directory that contains `compose.yaml`. It stops the service, creates and validates a backup, applies pending migrations, and checks that the service starts. Keep the backup until sign-in works. See [upgrading.md](upgrading.md) for the full upgrade procedure.
