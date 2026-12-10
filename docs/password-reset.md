# Email delivery

Password reset mail and explicit board invitation email use the same SMTP transport. Mail is available when `MILABOARD_PUBLIC_ORIGIN`, `MILABOARD_SMTP_HOST`, and `MILABOARD_SMTP_FROM` are set. SMTP uses implicit TLS by default. Set `MILABOARD_SMTP_TLS=starttls` to require STARTTLS. Set `MILABOARD_SMTP_USER` and `MILABOARD_SMTP_PASSWORD` together when the server requires authentication. SMTP certificates are verified. `MILABOARD_SMTP_TLS_CA` can name a PEM certificate file for a private mail server CA.

You can also enter the SMTP host, port, TLS mode, from address, username, password, and an optional CA certificate PEM in **Admin Panel > Integrations**. Changes apply at once, without a restart. The password and CA certificate are encrypted in `admin.sqlite` and are never shown again. `MILABOARD_PUBLIC_ORIGIN` is still required. When `MILABOARD_SMTP_HOST` is set, the environment values take precedence and the panel fields are read-only.

Board invitation email is sent only after an owner explicitly requests it for an existing pending invite. A delivery failure does not revoke the invite. A successful SMTP response means the relay accepted the recipient. It does not confirm delivery to the recipient's inbox. If an invite changes while the relay is processing the message, the message cannot be recalled. Its link may no longer work, and the owner must check the invite status before retrying an unconfirmed send.

Password reset is available when the SMTP settings are complete. The reset link uses the configured public origin and places the token in the URL fragment. Tokens expire after 30 minutes. One account can receive one reset email every five minutes. A successful self-service reset revokes all sessions and preserves any account security lock. The operator-only `scripts/reset-password.ts` procedure continues to clear a security lock as it did before, and it also invalidates pending reset tokens.

For a private SMTP server, set `MILABOARD_SMTP_TLS_CA` to its trusted CA file. In a container deployment, mount that file explicitly. For example, add `./smtp-ca:/run/smtp-ca:ro` to the app's volume list and set `MILABOARD_SMTP_TLS_CA=/run/smtp-ca/ca.pem`. Use a local SMTP sink for manual verification. Do not configure a relay to forward test messages to external addresses.

## Database upgrade

Schema 27 adds the password reset token and cooldown tables. Schema 28 adds Google identity and OAuth state tables. Schema 29 adds Apple identity and link-completion state. The service does not migrate an existing database at startup.

For a Docker Compose deployment, run `scripts/container-upgrade.sh` from the directory that contains `compose.yaml`. It acquires `.milaboard-maintenance.lock`, stops the app, creates and validates a backup, checks and applies pending migrations, recreates the app, and checks its health.

For a non-container deployment, back up the database, stop the service, and run `bun scripts/upgrade-db.ts /absolute/path/to/milaboard.sqlite` followed by `bun scripts/upgrade-db.ts --apply /absolute/path/to/milaboard.sqlite`. See [upgrading.md](upgrading.md) for the full upgrade procedure.
