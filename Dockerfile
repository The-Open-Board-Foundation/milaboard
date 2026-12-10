FROM oven/bun:1 AS build

WORKDIR /app
COPY package.json bun.lock ./
COPY patches ./patches
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1 AS runtime
ENV NODE_ENV=production \
    MILABOARD_HOST=0.0.0.0 \
    MILABOARD_ADMIN_HOST=0.0.0.0 \
    MILABOARD_DATABASE_PATH=/data/milaboard.sqlite \
    MILABOARD_FILE_STORAGE_PATH=/data/files \
    MILABOARD_BACKUP_DIR=/backups \
    MILABOARD_SUPERVISED=true
WORKDIR /app
COPY --from=build --chown=bun:bun /app/package.json /app/bun.lock ./
COPY --from=build --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/src ./src
COPY --from=build --chown=bun:bun /app/scripts/create-admin.ts ./scripts/create-admin.ts
COPY --from=build --chown=bun:bun /app/scripts/reset-password.ts ./scripts/reset-password.ts
COPY --from=build --chown=bun:bun /app/scripts/upgrade-db.ts ./scripts/upgrade-db.ts
COPY --from=build --chown=bun:bun /app/dist ./dist
RUN mkdir -p /data/files && chown -R bun:bun /data
USER bun
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["bun", "-e", "const host = new URL(Bun.env.MILABOARD_PUBLIC_ORIGIN || 'http://localhost').host; const response = await fetch('http://127.0.0.1:4000/api/health', { headers: { host } }); process.exit(response.ok ? 0 : 1);"]
CMD ["bun", "src/backend/server.ts"]
