# syntax=docker/dockerfile:1.7
# ---------------------------------------------------------------------------
# RouteSphere API image (Express + PostgreSQL + BullMQ worker share this image)
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t routesphere-api .
# ---------------------------------------------------------------------------
FROM node:22-alpine AS base
WORKDIR /repo
RUN apk add --no-cache libc6-compat

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace @routesphere/api --include-workspace-root

FROM base AS build
COPY --from=deps /repo/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/api ./apps/api
RUN npm run build --workspace @routesphere/api

FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --omit=dev --workspace @routesphere/api --include-workspace-root

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache libc6-compat
COPY --chown=node:node --from=prod-deps /repo/node_modules ./node_modules
COPY --chown=node:node --from=build /repo/apps/api/dist ./dist
COPY --chown=node:node apps/api/db ./db
COPY --chown=node:node docs/openapi.yaml ./docs/openapi.yaml
COPY --chown=node:node apps/api/package.json ./package.json
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
