# Admin panel

The admin panel is for the person who runs the server. By default, it uses
a separate port for private access and recovery. You can also enable `/admin`
on the app origin.

## What it does

- Sets the registration mode: closed, code only, or open.
- Creates and deletes registration codes. A code can have a use limit and an
 expiry time.
- Lists users, with a search box. Each row links to a page for that user.
- Adds a user.
- Shows an audit log of all actions.

- Sets up backups: on or off, how often, how many copies to keep, and where to
 save them (see [Backups](container-deployment.md#backups)).

The panel has seven tabs. They are Users, Registration, Backups, Integrations, Public reports, Audit log, and About.
The address keeps the tab, for example `#/registration`.

### User page

Open it with "Manage" in the user list, at `#/users/<id>`. It shows and changes:

- **Profile.** Edit the first name, last name and email. A new email must not
 belong to another account. A change of email does not sign the user out.
- **Account actions.** Set a new password, sign the user out everywhere, give or
 remove admin rights, lock (with an optional reason) or unlock, and delete the
 account with all its boards and files.
- **Sign-in methods.** Shows linked Google or Apple accounts and unlinks them.
 An account that has no usable password cannot sign in after you unlink its
 only method.
- **Sessions.** Lists active sessions and ends one at a time.
- **Storage.** Number of files and bytes used, compared with the quota.
- **Boards.** The boards the user owns, with member counts. It shows the first
 200. This list is read only.
- **Shared with this user.** The boards of other people that the user can open.

A mode change applies at once. A password change, a lock and a sign-out end the
sessions of that user at once.

## Registration modes

| Mode | Behavior |
| --- | --- |
| Closed | Nobody can register. You add users in the panel. |
| Code only | A new user must enter a valid registration code. Google and Apple sign-in cannot create new accounts. They still work for accounts that exist. |
| Open | Anyone who can reach the sign-in page can register. |

A code works while it has uses left and has not expired. A failed account
creation gives the use back. The register endpoint has a rate limit of 10
attempts in 5 minutes for each address.

Before the first change in the panel, the mode comes from
`MILABOARD_ALLOW_REGISTRATION`. After that, the panel setting wins.

## Create the first admin

Run this on the server, from the folder that has `compose.yaml`:

```sh
sudo scripts/container-create-admin.sh --email you@example.com
```

For a new email, the script asks for a first name, a last name and a password
(twice, without echo). It creates the account and gives it admin rights. For an
email that already has an account, it only gives admin rights and does not
change the password. Like the other maintenance scripts, it makes a backup,
takes the maintenance lock, stops the app, and starts it again afterward. The
audit log names the actor "cli".

You can also use the operator password. Sign in with it, add a user or pick an
existing one, then press "Make admin".

## Who can sign in

The separate port supports two sign-in methods. Only the second works at `/admin`.

- **Operator password.** Leave the email field empty and enter
 `MILABOARD_ADMIN_PASSWORD`. This is optional. Keep it as a recovery path. The
 audit log names this actor "operator".
- **Admin account.** Enter the email and password of a user that has admin
 rights. The audit log names the account. Several people can have admin rights.

Admin rights are a flag on the account. Only an admin or the operator can change
it. An account session in the panel ends at once when the account loses admin
rights, is locked or is deleted. An admin cannot delete, lock or remove admin
rights from their own account. This keeps one admin from locking themselves out.
Another admin or the operator can do these actions.

An admin account has the same access to every other user as the operator
password, apart from the sign-in itself. Give admin rights only to people you
trust with all user data on the server.

## Backups tab

- **Status.** Shows the last backup, the next planned backup, and a warning if the
 backup folder is not writable or the last backup failed.
- **Back up now.** Starts a backup at once.
- **Schedule.** Every hour, 6 hours, 12 hours, day or week. Daily and weekly
 backups use a time in UTC. A missed backup, for example while the server was
 off, runs when the app starts again.
- **Keep.** The newest 3 to 365 copies stay. Older copies are removed.
- **Cloud upload.** Optional. Works with any S3-compatible service. The secret
 key is write-only: the panel never shows it again.
- **Saved copies.** Download, restore or delete each copy. Restore is described
 in [container-deployment.md](container-deployment.md#restore-from-the-admin-panel).
- **Recent runs.** Result and details of the last 15 runs.

After a failed backup the app tries again after 15 minutes, and then every hour
after three failures. The audit log records settings changes, runs, failures,
downloads, deletions and restores. A restore replaces all data. The panel makes a
safety backup first.

## Public reports tab

Open **Public reports** to review reports about currently active public links.
The panel shows the board name and ID, the report reason, and the time. Select
**Mark resolved** after review. This changes the report status only.

The panel shows up to 100 reports and lists open reports first. Milaboard
groups reports for the same link and reason within 24 hours. It keeps up to
1,000 reports in `admin.sqlite` and removes reports older than 30 days when
the list is opened or a new report arrives. Reports for revoked links, removed
boards, or earlier restore epochs do not appear in the panel. Reports contain
no public tokens or reporter details. A report does not send mail, change
permissions, or block the board.

## Audit log

The panel records each action with the time, who did it, the target and some
detail. It records:

- Sign-ins, failed sign-ins (with the address) and sign-outs.
- Registration mode changes.
- Code creation and deletion. Only the first and last 4 characters of a code are
 stored.
- User creation, deletion, password changes, locks, unlocks and forced sign-outs.
- Admin rights given or removed.
- New accounts created through the sign-in page. The actor is "system".

Passwords are never recorded. The log keeps the latest 5000 entries. The panel
shows 100 at a time. Deleting a user does not delete the log entries about them.

## Turn it on

The admin server starts when at least one of these is true at startup:

- `MILABOARD_ADMIN_PASSWORD` is set. It needs 12 or more characters.
- At least one account has admin rights.

```dotenv
MILABOARD_ADMIN_PASSWORD=choose-a-long-password
```

With no operator password, only admin accounts can sign in. After a change to
`.env`, run `docker compose up -d`. Admin rights given in the panel apply
at once, but a panel that did not start needs a restart.

| Setting | Default | Meaning |
| --- | --- | --- |
| `MILABOARD_ADMIN_PASSWORD` | none | Operator password. Optional if an account has admin rights. |
| `MILABOARD_ADMIN_PORT` | `4001` | Port inside the process. Compose fixes it at 4001. |
| `MILABOARD_ADMIN_HOST` | `127.0.0.1` | Address the process binds to. Compose sets `0.0.0.0` inside the container. |
| `MILABOARD_ADMIN_HTTP_PORT` | `6453` | Host port that Compose publishes. |
| `MILABOARD_ADMIN_BIND_ADDRESS` | `127.0.0.1` | Host address that Compose publishes on. |
| `MILABOARD_ADMIN_EMBEDDED` | `false` | Set to `true` to enable the app route and its API. |
| `MILABOARD_ADMIN_URL` | none | Separate panel address. Any nonempty value disables the app route. |
| `MILABOARD_ADMIN_ALLOWED_HOSTS` | none | Extra host names that the panel accepts, separated by commas. |

## Account menu shortcut

The shortcut and `/admin` are off by default, including after an upgrade.
For access by SSH tunnel only, leave both settings below unset.

To share the app origin, put these settings in `.env` and recreate the container
with `docker compose up -d --force-recreate app`.

```dotenv
MILABOARD_ADMIN_EMBEDDED=true
MILABOARD_ADMIN_URL=
```

Select **Admin panel** next to **Settings** to open `/admin` in a
new tab. No extra DNS record, port or proxy rule is necessary. Sign in again
with the same account email and local password. The operator password works
only on the separate listener.

The server checks the app session and admin rights on each request. The panel
cookie applies only to `/admin` and is bound to that app session. Panel sign-out
keeps the app open. App sign-out also ends access to the panel.

After a restore, sign in to the app again. Then open the panel and sign in
there. To disable the app route and its API, set `MILABOARD_ADMIN_EMBEDDED=false`.
The separate listener stays available.

### Separate panel address

To use an existing private HTTPS proxy, set its browser address in `.env`.
An invalid address hides the shortcut and keeps `/admin` disabled.

```dotenv
MILABOARD_ADMIN_URL=https://admin.example.com
MILABOARD_ADMIN_ALLOWED_HOSTS=admin.example.com
```

Replace the example name with the private DNS name. Keep any other allowed
names in the comma-separated list. Use a separate host from the app.
Include a nonstandard HTTPS port in the URL only. Do not add a path, query,
fragment, or credentials.

Keep the Compose port on loopback. Restrict proxy access to trusted clients,
for example through a VPN. On the same host, proxy the entire site to
`http://127.0.0.1:6453`. Preserve the browser's Host header, including any
nonstandard port, and its Origin header. Recreate the app container with
`docker compose up -d --force-recreate app`.

Only accounts with admin rights see the shortcut. It opens the panel in a
new tab. The panel still requires a separate sign-in. The app does not check
network access to the proxy.
For local development, you can set `MILABOARD_ADMIN_URL=http://127.0.0.1:4001`.

## Open the separate listener

By default the separate port is reachable only from the server itself:
`http://127.0.0.1:6453`. From another computer, use an SSH tunnel:

```sh
ssh -L 6453:127.0.0.1:6453 user@server
```

Then open `http://127.0.0.1:6453` on your computer.

To reach the panel over the local network, set `MILABOARD_ADMIN_BIND_ADDRESS` to
a private address of the server. Add that address to
`MILABOARD_ADMIN_ALLOWED_HOSTS`, and allow the port for your computer only in your host
firewall. The panel uses plain HTTP, so use this only on a
network you trust. Do not forward the admin port through the public reverse
proxy.

## Security

- The app checks its own host and origin for `/admin`. The separate listener rejects requests whose `Host` header is not `localhost`,
 `127.0.0.1`, `::1` or a name in `MILABOARD_ADMIN_ALLOWED_HOSTS`. This blocks
 DNS rebinding.
- Changes must come from a page of the panel itself. The `Origin` header is
 checked, and the session cookie uses `SameSite=Strict`.
- Sign-in attempts have a rate limit of 10 in 5 minutes for each address. The
 response time does not show whether an email exists.
- A panel session lasts 8 hours and is kept in memory. A restart signs you out.
- Deleting a user needs the exact email address, typed in a dialog.

## Storage

Panel settings, codes, admin rights, the backup history and the audit log are in `admin.sqlite`,
next to the main database. In
Docker this is `./data/admin.sqlite`. The backup and restore scripts include it.
It is a separate file, so the main database schema is unchanged. Admin rights
are stored by user id in this file.

A backup made before this feature has no `admin.sqlite`. After a restore from
such a backup, the mode starts from `MILABOARD_ALLOW_REGISTRATION`, the codes
and the audit log are empty, and no account has admin rights. Sign in with the
operator password to give them again.
