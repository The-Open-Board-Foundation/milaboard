# Milaboard
An open-source Milaboard alternative with a Bun backend and React frontend.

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

The Vite frontend runs on `http://localhost:5173` and proxies `/api` calls to the Bun backend on `http://localhost:4000` (set `PORT` in `.env`).

## Self-Hosting

Build the frontend and serve it with the Bun backend:

```sh
bun run build
bun run start
```

Set `PORT` to choose the HTTP port:

```sh
PORT=8080 bun run start
```

Health checks are available at `/api/health`.