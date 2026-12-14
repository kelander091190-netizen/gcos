# GCOS M1-A.1 — Testing Guide

> Discipline: only actual executed tests count. File review / static checks / AI self-assessment are not test passes. No fake results.

## Automated commands (from root)

| Command | What it checks | Verified result |
| --- | --- | --- |
| `pnpm verify:baseline` | SHA-256 of 21 frozen baseline files | PASS (21 files OK) |
| `pnpm typecheck` | strict TS across packages + 3 apps | PASS |
| `pnpm lint` | ESLint across api/web/worker | PASS |
| `pnpm format:check` | Prettier on engineering files | PASS |
| `pnpm test` | unit tests (shared 5, api 2, web 1, worker 1 = 9) | PASS |
| `pnpm build` | production builds (Next/Nest/Worker/packages) | PASS |

## API health (manual / CI)

Start API first (see DEVELOPMENT_SETUP.md), then:

```bash
curl -sS http://localhost:3001/api/v1/health/live
# {"ok":true,"status":"live","version":"0.1.0-m1a1","request_id":"..."}

curl -sS http://localhost:3001/api/v1/health/ready
# {"ok":true,...,"dependencies":{"database":"skipped","redis":"skipped"}}

curl -sS http://localhost:3001/api/v1/docs-json | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['paths'].keys())"
# dict_keys(['/api/v1/health/live','/api/v1/health/ready'])

node scripts/health-check.mjs   # exit 0 on ok:true
```

## Worker ↔ Redis integration (verified)

```bash
cd apps/worker
node -e "const {Queue}=require('bullmq');const q=new Queue('m1a1-health',{connection:{host:'localhost',port:6379}});q.add('probe',{probe:true,tenantId:'01ABCDEFGHJKMNPQRSTVWXYZ00'}).then(j=>console.log('enqueued '+j.id)).finally(()=>process.exit(0))"
docker exec gcos-m1a1-redis redis-cli zcard bull:m1a1-health:completed   # >= 1 after processing
```

## Compose lifecycle (verified)

`up -d` → both containers healthy → `down` → `up -d` → both healthy again (persistent volumes).

## Secret scan (verified)

`git grep -nE 'AKIA[0-9A-Z]{16}|sk_live_|whsec_|PRIVATE KEY'` → no hits.

## Scope note

No business E2E tests exist in M1-A.1 (no business workflows). E2E belongs to M2–M8 and is explicitly out of scope.
