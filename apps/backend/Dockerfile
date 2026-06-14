FROM node:20-slim AS base
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
RUN pnpm install --frozen-lockfile=false

FROM base AS build
COPY packages/shared packages/shared
COPY apps/backend apps/backend
RUN pnpm --filter @crq/shared build && pnpm --filter @crq/backend build

FROM node:20-slim AS runtime
RUN corepack enable
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=build /repo/apps/backend/dist ./apps/backend/dist
COPY --from=build /repo/apps/backend/drizzle ./apps/backend/drizzle
COPY --from=build /repo/apps/backend/package.json ./apps/backend/
WORKDIR /repo/apps/backend
CMD ["node", "dist/main.js"]
