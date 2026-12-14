# GCOS M1-A.1 — Local Database

> M1-A.1 creates NO business database tables and NO business migrations. PostgreSQL runs only as local infrastructure so the environment is ready for later slices. Readiness reports `database: skipped` intentionally.

## Start / stop

```bash
docker compose -f infrastructure/docker/docker-compose.dev.yml up -d
docker compose -f infrastructure/docker/docker-compose.dev.yml down      # keeps volumes
docker compose -f infrastructure/docker/docker-compose.dev.yml down -v   # DELETES volumes (data loss)
```

## Connection (local dev only)

```
Host: 127.0.0.1   Port: 5432   User: gcos   Password: gcos_dev_only   DB: gcos_dev
```

The port is bound to `127.0.0.1` only — the DB is never exposed to a public network and never connects to a Production database.

## Health

```bash
docker inspect --format='{{.State.Health.Status}}' gcos-m1a1-postgres   # healthy
docker exec gcos-m1a1-postgres pg_isready -U gcos -d gcos_dev           # accepting connections
```

## Persistence

Named volumes `gcos-m1a1-dev_pgdata` (Postgres) and `gcos-m1a1-dev_redisdata` (Redis) survive `down` without `-v`. Verified: after `down` then `up -d`, both containers returned to `healthy`.

## Images

- `postgres:16.6-alpine` (pinned version)
- `redis:7.4-alpine` (pinned version)

In this sandbox, images were pulled via a registry mirror and tagged with the official names because direct Docker Hub TLS timed out; the compose file references the official names unchanged.

## Future (NOT in M1-A.1)

Business migrations must carry version, checksum, preconditions, result verification, rollback analysis, and forward-fix for irreversible operations (Proposal §7). Production Database is forbidden in M1-A.1.
