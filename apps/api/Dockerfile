# syntax=docker/dockerfile:1.7
# Imagem única da API (ADR-019): o mesmo artefato roda os processos api, worker e migrate.
# Build a partir da raiz do repositório:  docker build -f apps/api/Dockerfile -t barber-api .
# Montada no GitHub Actions; a VPS só faz pull (ADR-029).

FROM node:22-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @barber/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
# Pasta autocontida só com dependências de produção (inclui @barber/shared).
RUN pnpm --filter @barber/api deploy --prod --legacy /out && rm -rf /out/test /out/vitest.config.ts

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# Processo sem privilégios de root.
USER node
EXPOSE 3333
# Padrão: API. Worker: `node --import tsx src/worker.ts`. Migrations: `node --import tsx src/infra/db/migrate.ts`.
CMD ["node", "--import", "tsx", "src/main.ts"]
