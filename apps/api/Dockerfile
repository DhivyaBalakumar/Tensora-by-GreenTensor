# ─────────────────────────────────────────────
# Tensora API Gateway — Multi-stage Dockerfile
# ─────────────────────────────────────────────

# Base image
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

# ─────────────────────────────────────────────
# Dependencies stage
# ─────────────────────────────────────────────
FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api/package.json ./apps/api/
COPY packages/ ./packages/
RUN pnpm install --frozen-lockfile --filter @tensora/api...

# ─────────────────────────────────────────────
# Development stage (hot reload via tsx watch)
# ─────────────────────────────────────────────
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY tsconfig.base.json ./
COPY apps/api ./apps/api
COPY packages ./packages
EXPOSE 3001
CMD ["pnpm", "--filter", "@tensora/api", "dev"]

# ─────────────────────────────────────────────
# Build stage
# ─────────────────────────────────────────────
FROM deps AS builder
COPY tsconfig.base.json ./
COPY apps/api ./apps/api
COPY packages ./packages
RUN pnpm --filter @tensora/api build

# ─────────────────────────────────────────────
# Production stage
# ─────────────────────────────────────────────
FROM node:20-alpine AS production
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

# Only production dependencies
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api/package.json ./apps/api/
RUN pnpm install --frozen-lockfile --prod --filter @tensora/api

COPY --from=builder /app/apps/api/dist ./apps/api/dist

# Non-root user for security
RUN addgroup -S tensora && adduser -S tensora -G tensora
USER tensora

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/health || exit 1

CMD ["node", "apps/api/dist/index.js"]
