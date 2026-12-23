FROM oven/bun:1 AS deps

WORKDIR /app
COPY package.json bun.lock ./
COPY patches ./patches

FROM deps AS prod-deps
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production

FROM deps AS build
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
COPY . .
RUN bun run build
# Keep the directory names used by server-side card discovery.
RUN mkdir /cards && cd src/cards && cp --parents */shared.ts table/tableCellValues.ts table/tableCellFormatting.ts /cards/

FROM oven/bun:1-slim AS runtime
ENV NODE_ENV=production \
    MILABOARD_HOST=0.0.0.0 \
    MILABOARD_ADMIN_HOST=0.0.0.0 \
    MILABOARD_DATABASE_PATH=/data/milaboard.sqlite \
    MILABOARD_FILE_STORAGE_PATH=/data/files \
    MILABOARD_BACKUP_DIR=/backups \
    MILABOARD_SUPERVISED=true
WORKDIR /app
COPY --from=deps --chown=bun:bun /app/package.json /app/bun.lock ./
COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun src/backend ./src/backend
COPY --chown=bun:bun src/shared ./src/shared
COPY --from=build --chown=bun:bun /cards ./src/cards
COPY --from=build --chown=bun:bun /app/scripts/create-admin.ts ./scripts/create-admin.ts
COPY --from=build --chown=bun:bun /app/scripts/reset-password.ts ./scripts/reset-password.ts
COPY --from=build --chown=bun:bun /app/scripts/upgrade-db.ts ./scripts/upgrade-db.ts
COPY --from=build --chown=bun:bun /app/dist ./dist
RUN mkdir -p /data/files && chown -R bun:bun /data
ARG MILABOARD_VERSION
ARG MILABOARD_BUILD_NUMBER
ARG MILABOARD_COMMIT
ARG MILABOARD_BUILD_DATE
ENV MILABOARD_VERSION=$MILABOARD_VERSION \
    MILABOARD_BUILD_NUMBER=$MILABOARD_BUILD_NUMBER \
    MILABOARD_COMMIT=$MILABOARD_COMMIT \
    MILABOARD_BUILD_DATE=$MILABOARD_BUILD_DATE
USER bun
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["bun", "-e", "const host = new URL(Bun.env.MILABOARD_PUBLIC_ORIGIN || 'http://localhost').host; const response = await fetch('http://127.0.0.1:4000/api/health', { headers: { host } }); process.exit(response.ok ? 0 : 1);"]
CMD ["bun", "src/backend/server.ts"]
