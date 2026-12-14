# GCOS M1-A.1 — Environment Variables

All configuration is via environment variables. Copy `.env.example` to `.env` for local use. **Never commit `.env` or real secrets.**

| Variable | Default | Used by | Description |
| --- | --- | --- | --- |
| `API_PORT` | `3001` | api | TCP port for NestJS API |
| `API_PREFIX` | `api/v1` | api | Global API version prefix (no leading/trailing slash) |
| `API_VERSION` | `0.1.0-m1a1` | api | Reported by health endpoints and Swagger |
| `NODE_ENV` | `development` | api | Node environment |
| `WEB_PORT` | `3000` | web | Next.js port |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:3001/api/v1` | web | Base URL for API client (client-safe) |
| `NEXT_PUBLIC_APP_VERSION` | `0.1.0-m1a1` | web | Version shown in homepage/health |
| `POSTGRES_HOST` | `localhost` | (future) | DB host |
| `POSTGRES_PORT` | `5432` | docker compose | DB port (bound to 127.0.0.1 only) |
| `POSTGRES_USER` | `gcos` | docker compose | DB user (dev placeholder) |
| `POSTGRES_PASSWORD` | `gcos_dev_only` | docker compose | DB password (dev placeholder, NOT a real secret) |
| `POSTGRES_DB` | `gcos_dev` | docker compose | DB name |
| `REDIS_HOST` | `localhost` | worker | Redis host |
| `REDIS_PORT` | `6379` | worker / docker compose | Redis port (bound to 127.0.0.1 only) |
| `WORKER_CONCURRENCY` | `1` | worker | BullMQ worker concurrency |
| `PROVIDER_MODE` | `mock` | (documentation) | Provider mode; M1-A.1 has no Provider code |
| `B_PATH_ENABLED` | `false` | (documentation) | Airwallex B path; must remain false |

## Secret policy

- Placeholder/dev values only in `.env.example`. Real keys, Client Secrets, Webhook Secrets, bank data or KYB files must never enter code, Git, logs or AI conversations (baseline invariant).
- `.gitignore` excludes `.env`, `.env.*.local`, `*.pem`, `*.key`, `secrets/`.
- CI secret scan greps for `AKIA…`, `sk_live_`, `whsec_`, `PRIVATE KEY` and fails on any hit.
