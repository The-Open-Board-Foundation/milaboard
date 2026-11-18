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
    MILABOARD_DATABASE_PATH=/data/milaboard.sqlite \
    MILABOARD_FILE_STORAGE_PATH=/data/files
WORKDIR /app
COPY --from=build --chown=bun:bun /app/package.json /app/bun.lock ./
COPY --from=build --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/src ./src
COPY --from=build --chown=bun:bun /app/scripts/reset-password.js ./scripts/reset-password.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-password-resets.js ./scripts/upgrade-password-resets.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-google-auth.js ./scripts/upgrade-google-auth.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-apple-auth.js ./scripts/upgrade-apple-auth.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-task-assignment-notifications.js ./scripts/upgrade-task-assignment-notifications.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-board-templates.js ./scripts/upgrade-board-templates.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-board-default-color-palettes.js ./scripts/upgrade-board-default-color-palettes.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-published-feedback.js ./scripts/upgrade-published-feedback.js
COPY --from=build --chown=bun:bun /app/scripts/upgrade-trash-purge-intents.js ./scripts/upgrade-trash-purge-intents.js
COPY --from=build --chown=bun:bun /app/dist ./dist
COPY --from=build --chown=bun:bun /app/public ./public
RUN mkdir -p /data/files && chown -R bun:bun /data
USER bun
EXPOSE 4000
CMD ["bun", "src/backend/server.js"]
