# Milaboard
An open-source self-hosted board app with a Bun backend and React frontend.

A glorious demonstration of Milaboards abilities:
![pic2](assets/pic2.png)

## Local Development

Install dependencies:

```sh
bun install
```

Run the backend and frontend in separate terminals:

```sh
bun run dev:backend
bun run dev:frontend
```

Copy `.env.example` to `.env` to configure the backend locally. Registration
is disabled by default; set `MILABOARD_ALLOW_REGISTRATION=true` only during a
controlled first-account setup.

The Vite frontend runs on `http://localhost:5173` and proxies `/api` calls to
the Bun backend on `http://localhost:4000`. If the backend development port
changes, update the Vite proxy in `vite.config.js`.

## Self-Hosting

Build the frontend and serve it with the Bun backend:

```sh
bun run build
NODE_ENV=production \
MILABOARD_HOST=127.0.0.1 \
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com \
MILABOARD_DATABASE_PATH=/var/lib/milaboard/data/milaboard.sqlite \
bun run start
```

Set `PORT` in the service environment when a different HTTP port is required.
Keep the database path explicit when you change the port.

For production, put the backend behind an HTTPS reverse proxy. Keep the
SQLite file and its `-wal` and `-shm` sidecars outside the web server's public
directory. Do not expose the Vite development server. The production service
must run as an unprivileged account and bind only to the private interface
used by the reverse proxy. Set these values in the service environment:

```text
NODE_ENV=production
PORT=4000
MILABOARD_HOST=127.0.0.1
MILABOARD_PUBLIC_ORIGIN=https://milaboard.example.com
MILABOARD_DATABASE_PATH=/var/lib/milaboard/data/milaboard.sqlite
```

Create the parent data directory before starting the service. It must be
owned and writable by the application OS user, with directory mode `0700` or
`0750`. Keep SQLite files in that private directory with mode `0600`; protect
them from web-server access. The loopback example assumes the reverse proxy
runs on the same host. The reverse proxy must forward the original host name,
which must match `MILABOARD_PUBLIC_ORIGIN`. For a separate proxy, bind to a
private interface and allow the proxy address through the firewall.

Registration is disabled unless `MILABOARD_ALLOW_REGISTRATION=true` is set.
For a first local account, use the same database path as the planned
production service, unset `NODE_ENV` and `MILABOARD_PUBLIC_ORIGIN`, start a
loopback-only instance with that variable, register one account, stop it, and
restart production with the variable unset. Use a local browser or an SSH
tunnel for remote access. Do not enable registration on a public service.

Account locks are applied by an operator after an incident. They are not
detected automatically. Run the offline reset command as the service user from
a protected terminal. The command reads the new password without echoing it,
requires a TTY, enforces 12 to 128 characters, and removes that account's lock
and sessions. From the project directory, run the command as the same OS user
that runs the backend so SQLite WAL files keep the correct ownership:

```sh
bun scripts/reset-password.js \
  --db /var/lib/milaboard/data/milaboard.sqlite \
  --email account@example.com
```

Do not pass passwords on the command line or store them in service files.

If a database or source file was exposed, stop the server, preserve logs, and
rotate any credentials that may have been stored in the database or environment.
Remove the exposed files from public hosting and review proxy and access logs.

Health checks are available at `/api/health`.
