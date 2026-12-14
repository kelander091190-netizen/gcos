# GCOS Engineering Monorepo

> Scope: **M1-A.1 — Foundational engineering base (IN PROGRESS)**. Authorized by Founder engineering kickoff. This is NOT M1-A.2, M1-A.3, M1-B, or Production.

This repository contains the runnable, testable GCOS engineering foundation. It implements **no business workflows**: no real payments, no onboarding, no checkout, no delivery, no finance ledger, no real Provider connections. All business APIs remain in the frozen baseline contract (`docs/07_OPENAPI_P0.yaml`) and are disabled here.

## Architecture (frozen baseline)

- **Next.js** (`apps/web`): UI rendering only. No business rules, no DB access.
- **NestJS** (`apps/api`): the single business API. In M1-A.1 only health endpoints are enabled.
- **Worker** (`apps/worker`): BullMQ/Redis foundation; no business workflows.
- **packages/shared**: money (minor units), ULID, unified response/error types.
- **packages/contracts**: DTOs and the M1-A.1 OpenAPI 3.1 contract.

See `docs/PROJECT_STRUCTURE.md`. Baseline integrity is enforced by `pnpm verify:baseline`.

## Quick start

```bash
pnpm install
cp .env.example .env
docker compose -f infrastructure/docker/docker-compose.dev.yml up -d
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter @gcos/api start        # API on :3001
pnpm --filter @gcos/web dev          # Web on :3000
pnpm --filter @gcos/worker start     # Worker
```

Full steps: `docs/DEVELOPMENT_SETUP.md`. Status: `docs/M1A1_PROGRESS_REPORT.md`.

## Discipline

- Frozen baseline files are read-only; changes require a Decision Request.
- No real secrets in code or Git. `.env` is gitignored; only `.env.example` is committed.
- `DR-M1A-001` remains OPEN and does not affect M1-A.1 scope.
