# Architecture

Milaboard is organized around feature boundaries and a framework-independent shared domain.

## Dependency direction

`src/shared/domain` contains canonical data shapes and pure transformations. It must not import React, browser APIs, Bun, HTTP, or SQLite.

The backend is layered as HTTP adapters -> feature services -> repositories -> database. SQL belongs in repositories, request parsing belongs in HTTP modules, and application decisions belong in services.

The frontend is layered as app composition -> feature components/hooks -> shared domain. Components should not issue raw requests; feature API modules own endpoints. High-frequency pointer state stays outside React until it produces visible state.

Cross-feature imports should use a feature's public module rather than reaching into implementation files.

## Composition roots

- `src/backend/server.js` starts the Bun server and composes backend features.
- `src/frontend/App.jsx` selects the authentication gate and composes the authenticated workspace.
- `src/frontend/tools/registry.jsx` is the board-tool extension point.

These files may wire features together, but should not accumulate domain algorithms.

## Board persistence

Board snapshots are saved serially and coalesced by board id. A newer queued snapshot must never be replaced by an older failed request. Cross-board transfers should be represented explicitly rather than as unrelated saves when atomicity matters.

## Adding functionality

Add domain behavior as a pure operation first, with a unit test. Add backend persistence through a repository and service. Add frontend behavior inside the owning feature. Only then connect it at a composition root.
