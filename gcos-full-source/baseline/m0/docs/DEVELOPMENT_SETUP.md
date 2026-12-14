# GCOS M1-A.1 — Development Setup

> Scope: M1-A.1 engineering base only. No business workflows. Verified on Node 22 / pnpm 10 / Docker 27.

## Prerequisites

- Node.js >= 22 (verified: v22.13.1)
- pnpm 10 (verified: 10.28.2; `packageManager` pinned in root `package.json`)
- Docker 27 + Docker Compose v2 (verified: 27.5.1 / v2.33.0)

## First-time setup

```bash
cd /workspace
pnpm install                 # installs all workspace deps (verified PASS)
cp .env.example .env         # local-only; .env is gitignored
pnpm verify:baseline         # SHA-256 check of all frozen baseline files (PASS: 21 files)
```

## Start local infrastructure

```bash
docker compose -f infrastructure/docker/docker-compose.dev.yml up -d
docker compose -f infrastructure/docker/docker-compose.dev.yml ps
# both gcos-m1a1-postgres and gcos-m1a1-redis must show (healthy)
```

- PostgreSQL 16.6 on `127.0.0.1:5432` (loopback only, not exposed publicly)
- Redis 7.4 on `127.0.0.1:6379` (loopback only)
- Data persisted in named volumes `pgdata` / `redisdata`

Stop: `docker compose -f infrastructure/docker/docker-compose.dev.yml down`

## Build & checks

```bash
pnpm typecheck     # strict TS across all packages/apps
pnpm lint          # ESLint
pnpm format:check  # Prettier
pnpm test          # unit tests (9 tests across 4 suites)
pnpm build         # production builds (Next.js, NestJS, Worker, packages)
```

## Run services (three separate terminals)

```bash
# API (NestJS, single business API) — :3001
API_PORT=3001 API_PREFIX=api/v1 node apps/api/dist/main.js

# Web (Next.js) — :3000  (run from apps/web so .next is found)
cd apps/web && node node_modules/next/dist/bin/next start -p 3000

# Worker (BullMQ) 
REDIS_HOST=localhost REDIS_PORT=6379 node apps/worker/dist/main.js
```

## Verify health

```bash
curl http://localhost:3001/api/v1/health/live     # {"ok":true,"status":"live",...}
curl http://localhost:3001/api/v1/health/ready    # dependencies database/redis = "skipped"
curl http://localhost:3001/api/v1/docs            # Swagger UI
curl http://localhost:3001/api/v1/docs-json       # generated OpenAPI (3.0.0, see note)
curl http://localhost:3000/                        # Next.js homepage
curl http://localhost:3000/health                  # frontend health
node scripts/health-check.mjs                      # optional probe helper
```

## Notes / known limitations

- **OpenAPI version**: `@nestjs/swagger` emits OpenAPI 3.0.0 at runtime. The authoritative 3.1.0 contract is the static file `packages/contracts/openapi.m1a1.yaml`. NestJS Swagger does not yet emit 3.1; this is recorded as a baseline difference, not a defect in M1-A.1 code.
- **Docker Hub access**: in this sandbox, direct registry-1.docker.io TLS timed out. A registry mirror (`mirror.ccs.tencentyun.com`) was configured in `/etc/docker/daemon.json` and images were pulled and tagged with official names. On a normal network the compose file pulls `postgres:16.6-alpine` / `redis:7.4-alpine` directly.
- **No business DB migration**: M1-A.1 creates no business tables; readiness reports DB/Redis as `skipped` rather than falsely claiming a live business DB.
