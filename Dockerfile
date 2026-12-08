# syntax=docker/dockerfile:1
# SENTINEL — single-service production image for Google Cloud Run.
# One Express process serves the API (/api/*) and the built React SPA.

# ---- build stage -----------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app

# Install dependencies first (cached unless manifests change).
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web apps/web

# shared -> web -> server, then drop dev dependencies from node_modules.
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- runtime stage ---------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    TRUST_PROXY=1
WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/package.json apps/web/
COPY --from=build /app/apps/web/dist apps/web/dist

# Run as the unprivileged user shipped with the Node image.
USER node
EXPOSE 8080
CMD ["node", "apps/server/dist/index.js"]
