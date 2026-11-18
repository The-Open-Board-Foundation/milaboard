# Email delivery

Password reset mail and explicit board invitation email use the same SMTP transport. Mail is available when `MILABOARD_PUBLIC_ORIGIN`, `MILABOARD_SMTP_HOST`, and `MILABOARD_SMTP_FROM` are set. SMTP uses implicit TLS by default. Set `MILABOARD_SMTP_TLS=starttls` to require STARTTLS. Set `MILABOARD_SMTP_USER` and `MILABOARD_SMTP_PASSWORD` together when the server requires authentication. SMTP certificates are verified. `MILABOARD_SMTP_TLS_CA` can name a PEM certificate file for a private mail server CA.

Board invitation email is sent only after an owner explicitly requests it for an existing pending invite. A delivery failure does not revoke the invite. A successful SMTP response means the relay accepted the recipient. It does not confirm delivery to the recipient's inbox. If an invite changes while the relay is processing the message, the message cannot be recalled. Its link may no longer work, and the owner must check the invite status before retrying an unconfirmed send.

Password reset is available when the SMTP settings are complete. The reset link uses the configured public origin and places the token in the URL fragment. Tokens expire after 30 minutes. One account can receive one reset email every five minutes. A successful self-service reset revokes all sessions and preserves any account security lock. The operator-only `scripts/reset-password.js` procedure continues to clear a security lock as it did before, and it also invalidates pending reset tokens.

For a private SMTP server, set `MILABOARD_SMTP_TLS_CA` to its trusted CA file. In a container deployment, mount that file explicitly. For example, add `./smtp-ca:/run/smtp-ca:ro` to the app's volume list and set `MILABOARD_SMTP_TLS_CA=/run/smtp-ca/ca.pem`. Use a local SMTP sink for manual verification. Do not configure a relay to forward test messages to external addresses.

## Database upgrade

Schema 27 adds the password reset token and cooldown tables. Schema 28 adds Google identity and OAuth state tables. Schema 29 adds Apple identity and link-completion state. The service does not migrate an existing database at startup.

For a Docker Compose database at schema 26, run the upgrade wrapper from the repository directory:

```sh
scripts/container-upgrade-password-resets.sh
```

The wrapper acquires the shared `.milaboard-maintenance.lock` before it builds the current image. It stops the app, creates and validates a backup with the existing backup script in locked mode, checks and applies schema 26 to 27, 27 to 28, then 28 to 29. It recreates the app and checks its health. The app stays stopped from backup through all migrations. The wrapper releases the lock only after the app is healthy. If an upgrade or health check fails, it leaves the app stopped and the lock in place. Check `PRAGMA user_version` and the app logs. Start only an image compatible with that schema version. The backup remains schema 26. To restore it, start a schema 26 compatible image first, restore the archive, then run the schema 26 upgrade wrapper again. Do not start the current schema 29 image against a schema 26 restore.

For a Docker Compose database at schema 27, run `scripts/container-upgrade-google-auth.sh`. It uses the same maintenance lock, backup, stopped-service migrations, and health-check sequence to upgrade 27 through 28 to 29. For a schema 28 database, run `scripts/container-upgrade-apple-auth.sh` to upgrade 28 to 29.

Do not run commands that start the app while the upgrade wrapper is active. Compose uses the `unless-stopped` restart policy. A manually stopped app stays stopped when the Docker daemon restarts, but an explicit Compose start can restart it, as [Docker documents](https://docs.docker.com/engine/containers/start-containers-automatically/). If the wrapper exits with a lock in place, inspect the database version and app state first. Do not start an image until you confirm it supports the current schema. After no maintenance operation is active, remove the stale lock marker and directory with:

```sh
python3 -c 'from pathlib import Path; d=Path(".milaboard-maintenance.lock"); m=d/"owner"; assert d.is_dir() and not d.is_symlink() and not m.is_symlink(); m.unlink(missing_ok=True); d.rmdir()'
```

For a non-container deployment at schema 26, back up the database and stop the service and its restart manager. Run the dry check and apply commands for `scripts/upgrade-password-resets.js`, `scripts/upgrade-google-auth.js`, then `scripts/upgrade-apple-auth.js`. Start the updated build after all migrations finish. For schema 27, run the Google and Apple migrations. For schema 28, run only the Apple migration. Do not run another backup, restore, password reset, or upgrade at the same time. A fresh database uses schema 29 automatically.
