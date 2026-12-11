# syntax=docker/dockerfile:1.7

# Personal CMS: production image (Next.js standalone output).
# Multi-stage: dependencies → build → minimal non-root runtime.

ARG NODE_IMAGE=node:24.24.0-trixie-slim

# ---------------------------------------------------------------- base
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# ---------------------------------------------------------------- deps
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---------------------------------------------------------------- build
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Inert placeholders so modules can be evaluated at build time. They exist only
# in this stage; real configuration is supplied to the runtime container.
RUN NODE_ENV=production \
    PAYLOAD_SECRET=build-time-placeholder-not-used-at-runtime \
    DATABASE_URL=postgres://build:build@127.0.0.1:5432/build \
    PUBLIC_SERVER_URL=http://localhost:3000 \
    pnpm build

# ---------------------------------------------------------------- runtime
FROM ${NODE_IMAGE} AS runner
LABEL org.opencontainers.image.title="personal-cms" \
      org.opencontainers.image.description="Personal headless CMS (Payload + Next.js + PostgreSQL)" \
      org.opencontainers.image.licenses="UNLICENSED"

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MEDIA_DIR=/app/media

WORKDIR /app

# Application files are owned by root and read-only for the runtime user. Only
# the media directory and Next's cache directory are writable.
RUN groupadd --system --gid 1001 cms \
 && useradd --system --uid 1001 --gid cms --no-create-home --shell /usr/sbin/nologin cms \
 && mkdir -p /app/media /app/.next/cache \
 && chown cms:cms /app/media /app/.next/cache

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

USER cms
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
