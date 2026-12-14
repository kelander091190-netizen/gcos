# GCOS M1-A.1 — Project Structure

```
gcos/
├─ package.json                  root scripts; packageManager=pnpm@10.28.2; engines node>=22
├─ pnpm-workspace.yaml           apps/* + packages/*; onlyBuiltDependencies (esbuild/@nestjs/core/msgpackr-extract)
├─ tsconfig.base.json            strict TS baseline (noUnusedLocals/Parameters)
├─ .env.example                  all env vars, dev placeholders only (NO real secrets)
├─ .gitignore                    ignores .env, *.pem/*.key, secrets/, build output
├─ .prettierrc.json / .prettierignore
├─ scripts/
│  ├─ verify-baseline.mjs        recompute SHA-256 for all frozen baseline files (read-only gate)
│  └─ health-check.mjs           optional HTTP health probe
├─ apps/
│  ├─ web/                       Next.js 15 — UI rendering ONLY
│  │  └─ src/app/                App Router: /, /health; layout.tsx; globals.css
│  │     src/lib/api-client.ts   thin client -> NestJS API only (no business rules, no DB)
│  │     src/env.ts              NEXT_PUBLIC_* env management
│  ├─ api/                       NestJS 10 — THE single business API
│  │  └─ src/main.ts             global prefix, ValidationPipe, ExceptionFilter, Swagger
│  │     src/config.ts           env validation (API_PORT/PREFIX/VERSION)
│  │     src/common/             RequestIdMiddleware, AllExceptionsFilter
│  │     src/health/             HealthController/Service/Module (healthLive/healthReady)
│  └─ worker/                    BullMQ 5 + ioredis 5 — async foundation
│     └─ src/connections.ts      Redis config (maxRetriesPerRequest:null)
│        src/worker.ts           GcosWorker: probe job only; rejects non-probe; no business workflows
│        src/main.ts             lifecycle + SIGTERM/SIGINT shutdown
├─ packages/
│  ├─ shared/                    @gcos/shared
│  │  └─ src/response.ts         unified ok()/err() envelope (docs/07 Error schema)
│  │     src/money.ts            integer minor-unit helpers (no IEEE-754)
│  │     src/ulid.ts             ULID validate/generate (Crockford, 26 chars)
│  └─ contracts/                 @gcos/contracts
│     └─ src/health.ts           HealthLiveDto/HealthReadyDto
│        openapi.m1a1.yaml        OpenAPI 3.1.0 contract (health only; 3.1 authoritative)
├─ infrastructure/
│  ├─ docker/docker-compose.dev.yml  PostgreSQL 16.6 + Redis 7.4 (loopback, healthcheck, volumes)
│  └─ ci/                        (reserved for CI helpers; workflow in .github/workflows)
├─ tests/
│  ├─ unit/                      (reserved; unit tests currently colocated with source)
│  └─ integration/               (reserved for future API integration tests)
├─ .github/workflows/ci.yml      install/baseline/typecheck/lint/format/test/build/secret-scan
└─ docs/                         frozen baseline (01–16, 17–19 REVIEW_RECORD) + M1-A docs + this guide
```

## Boundary rules (from frozen architecture 03 §7)

- Next.js: presentation only; no authoritative money/rate/tenant/authorization decisions; no direct DB; no secrets.
- NestJS: the ONLY business API; no separate BFF implementing business rules.
- Worker: jobs carry tenantId; M1-A.1 registers only a no-op probe processor; no business workflows.
- Shared money uses integer minor units; no floating-point amounts.

## What is intentionally absent in M1-A.1

No business tables/migrations, no payment/onboarding/store/catalog/checkout/order/delivery/finance modules, no Mock Provider (that is M1-A.2), no real Provider connection, no Production config.
