# Development

## Requirements

- Bun 1.x. The Docker image uses `oven/bun:1`.
- Node is not needed. The backend uses Bun features such as `bun:sqlite`.

## Install and run

```sh
bun install
cp .env.example .env
bun run dev:backend
bun run dev:frontend
```

Run the two dev commands in separate terminals. Both commands reload on file changes.

| Part | Default address | Setting |
| --- | --- | --- |
| Vite frontend | `http://localhost:6452` | `MILABOARD_FRONTEND_PORT` |
| Bun backend | `http://localhost:4000` | `PORT` |
| Admin panel | `http://localhost:4001` | `MILABOARD_ADMIN_PORT` |

Vite sends `/api` calls and WebSocket traffic to the backend. Both tools read
their default ports from `src/shared/config/ports.ts`.

Registration is off by default. For a first local account, set
`MILABOARD_ALLOW_REGISTRATION=true` in `.env`, register, then set it back to `false`.

## Commands

| Command | What it does |
| --- | --- |
| `bun run typecheck` | Runs `tsc --noEmit`. The project uses `strict` mode. |
| `bun run lint` | Runs ESLint. |
| `bun test` | Runs the tests. |
| `bun run build` | Builds the frontend into `dist/`. |
| `bun run check` | Runs typecheck, tests and build. |
| `bun run start` | Runs the production server. It needs the settings in the deployment guide. |

## Code layout

| Folder | Content |
| --- | --- |
| `src/backend` | HTTP routes, services, SQLite schema and repositories. |
| `src/frontend` | React app, hooks, tools and features. |
| `src/shared` | Code and constants used by both sides. |
| `scripts` | Database upgrade scripts and operator tools. |
| `docs` | Design notes and operator guides. |

All source files are TypeScript. Imports have no file extension.

## Styles

The frontend uses Tailwind CSS 4 with its Vite plugin. `src/frontend/styles.css`
lists the folders that Tailwind scans. Add a new source folder to the `@source`
rules there. Tailwind adds vendor prefixes, so the project has no PostCSS or
autoprefixer setup. The styles support Safari 16.4, Chrome 111 and Firefox 128 and newer.

## Settings

`.env.example` lists every setting with a short comment. Important settings:

| Setting | Meaning |
| --- | --- |
| `NODE_ENV` | `production` turns on strict host and origin checks and serves `dist/`. |
| `MILABOARD_HOST` | Address the backend binds to. |
| `LOG_LEVEL` | Minimum backend log level. Set `debug` to see routine HTTP requests and operation commits. Default `info`. |
| `LOG_FORMAT` | Backend log format on stderr. Use `pretty` for text or `json` for one JSON object per line. Default `pretty`. |
| `MILABOARD_PUBLIC_ORIGIN` | Public `https://` origin. Required in production. |
| `MILABOARD_DATABASE_PATH` | SQLite file. Use a new path for a new database. |
| `MILABOARD_FILE_STORAGE_PATH` | Folder for uploads. Keep it with the database. |
| `MAX_FILE_BYTES` | Largest upload. Default 25 MiB. |
| `MILABOARD_PEXELS_API_KEY` | Pexels API key for stock photos in the Add image menu. Leave it empty to hide stock photos. The server sends searches to Pexels. |
| `FILE_QUOTA_BYTES` | Upload quota for each account. Default 1 GiB. It must be at least `MAX_FILE_BYTES`. |
| `MILABOARD_ALLOW_REGISTRATION` | `true` allows new accounts. This is the starting value. The [admin panel](admin-panel.md) overrides it. |
| `MILABOARD_ADMIN_PASSWORD` | Turns on the [admin panel](admin-panel.md). |

Sign-in and email settings are in [Google sign-in](google-sign-in.md),
[Apple sign-in](apple-sign-in.md) and [email delivery and password reset](password-reset.md).

## Reset a development database

Stop every Milaboard process. Check the path. Delete the database and its
`-wal` and `-shm` files only when the data is disposable. A new path is safer.

## Colors and theming

All colors come from `src/frontend/styles.css`.

- Base colors (`--mila-white`, `--mila-n-*`, `--mila-c-*`, `--mila-ink`, `--mila-black`) are the only raw values.
- Semantic tokens (`--mila-page-bg`, `--mila-accent`, `--mila-danger`, and similar) reference the base colors. Dark values are set under `.dark`.
- `tailwind.config.ts` exposes the tokens as classes, for example `bg-accent`, `text-body`, `bg-ink`, `border-edge`.
- Use `var(--mila-*)` in CSS and inline styles. Do not write hex or `rgb()` values in components.
- `index.html` repeats the page background so the first paint matches the theme. Change it together with `--mila-page-bg`.
- `src/backend/admin/admin-page.ts` is a separate page and repeats the same values. Change it together with the base colors.

Run `bun run check:theme` to find raw colors. `bun run check` runs it. Files that handle user-chosen colors, palettes, or exports are listed in `scripts/check-theme.ts`.
