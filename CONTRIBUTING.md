# Contributing to Milaboard

Milaboard uses Bun, React, TypeScript, Tailwind CSS 4, and SQLite.

## Local setup

1. Install Bun 1.x. Node is not required.
2. Install dependencies and create your local environment file:

   ```sh
   bun install
   cp .env.example .env
   ```

3. Start the backend and frontend in separate terminals:

   ```sh
   bun run dev:backend
   bun run dev:frontend
   ```

See [docs/development.md](docs/development.md) for default ports, environment variables, and database reset instructions.

## Verification commands

Run these checks before opening a pull request:

```sh
bun run check
bun run lint
```

What each script checks:

| Command | Purpose |
| --- | --- |
| `bun run typecheck` | TypeScript strict type check (`tsc --noEmit`). |
| `bun run lint` | ESLint across the repository. |
| `bun test` | Existing test suite. |
| `bun run check:theme` | Rejects raw hex or `rgb()` colors outside allowed theme files. |
| `bun run check:routes` | Validates route definitions. |
| `bun run check:cards` | Verifies every card type has a complete `CardDefinition`. |
| `bun run build` | Type check, card check, and Vite production build into `dist/`. |
| `bun run check` | Runs typecheck, theme, routes, cards, tests, and build together. |

## Code layout and boundaries

- `src/shared/domain`: Pure domain logic, types, and validation shared by frontend and backend. Do not import React, browser APIs, Bun, HTTP, or SQLite here.
- `src/backend`: HTTP routes, WebSocket realtime, services, SQLite schema, and repositories. Keep access control checks server-side.
- `src/frontend`: React components, hooks, tools, and features.
- `scripts`: Database upgrade scripts, operator scripts, and static checks.

Key conventions:

- All source files are TypeScript. Do not add file extensions to imports.
- Card types are registered once in `src/frontend/tools/registry.tsx`. See [docs/card-system.md](docs/card-system.md) before adding or modifying a card type.
- Colors must use the semantic CSS variables from `src/frontend/styles.css` or Tailwind tokens from `tailwind.config.ts`. See [docs/development.md](docs/development.md#colors-and-theming).
- Board writes go through the operation coordinator and revision-checked operations. See [docs/architecture.md](docs/architecture.md) and [docs/persistence.md](docs/persistence.md).
- Database schema changes require an explicit upgrade script and an entry in [docs/upgrading.md](docs/upgrading.md). The server does not auto-migrate on startup.

## Documentation and pull requests

- Keep [README.md](README.md) concise. Put setup, deployment, and design details under [docs/](docs/README.md).
- Keep documentation focused on current behavior, limits, and verified state.
- Keep pull requests focused on one clear change. Describe what changed and which checks you ran.
