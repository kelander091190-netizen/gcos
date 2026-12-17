# Outbox v3 并发闭环 + HTTP 权限矩阵 + replay 审计链路

Work package: GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001 (P0, backend-lead)
Date: 2026-12-17. Real PostgreSQL 16 + real API process, isolated scratch DB and isolated port. No production, no git, no I: drive.

## 1. 结论

| Block | Status | Evidence |
| --- | --- | --- |
| A. Outbox v3 真实 PG16 并发 8 场景 | **PASS 28 / FAIL 0**, script exit 0 | `evidence/db/OUTBOX_CONCURRENCY_RAW.log`, `scripts/next_outbox_concurrency_verify.sh` |
| B. HTTP 权限矩阵（未登录 / 商户 / 平台 owner / 伪造 GUC） | **PASS**（按实测：商户会话得到 401 而非 403，见 §4） | `evidence/http/*`, `scripts/next_http_permissions_verify.sh` |
| C. replay 判权文档口径更正 | **DONE** | `REPLAY_V3_PRIVILEGE_SEMANTICS.md` |

All raw request/response files are stored verbatim; no expected value was inferred from mocks.

## 2. Environment

- PG16 container `gcos-phaseE-remediation-pg16` TCP `127.0.0.1:55435`.
- Scratch DB `gcos_b_outbox_2892`, created by the verification script, migrations 0001..0066 applied with the prescribed ordering (`0014a_*` rank 2, `*quote_access_write.patch*` rank 1); migration failures = 0. Roles present: `gcos_app` (merchant/shared pool), `gcos_platform_app` (platform pool).
- API: `pnpm --filter @gcos/api build` exit 0 (3m27s); started as `node apps/api/dist/main.js` from `apps/api` on port 3110 with `PLATFORM_DATABASE_URL=postgresql://gcos_platform_app:***@127.0.0.1:55435/gcos_b_outbox_2892`, `GCOS_DB_PROFILE=development`, `REDIS_HOST=127.0.0.1 REDIS_PORT=16381`, `RATE_LIMIT_KEY_SECRET` set. `GET /api/v1/health/live` → 200 live.
- Platform owner created in scratch DB via `apps/api/scripts/bootstrap-platform-owner.mjs` (only sanctioned path): `backend-owner@example.test`. Merchant owner created via public `POST /api/v1/auth/register`.

## 3. Task A — Outbox v3 concurrency (real SQL)

Script `scripts/next_outbox_concurrency_verify.sh` (repeatable, self-contained scratch DB). Final run `SUMMARY PASS=28 FAIL=0`, exit 0.

| # | Scenario | Real observation |
| --- | --- | --- |
| 1 | Two workers claim same entry | A=1 row, B=0 rows (`FOR UPDATE SKIP LOCKED` + live lease), owner/gen `workerA|2` |
| 2 | Lease expiry reclaim | B claims after `lease_until_ms+1`, owner/gen `workerB|3` |
| 3 | Stale generation `complete_v3` | SQLSTATE **40001** `OPS_OUTBOX_FENCED`, row still PENDING |
| 4 | Stale generation `fail_v3` | SQLSTATE **40001** |
| 5 | B completes, A late write | B→SENT; A→40001; row still SENT (no overwrite) |
| 6 | External success / DB finalize crash (simulated by dangling IN_PROGRESS attempt + expired lease) | D re-claims; two attempt rows; **one** distinct idempotency key (`gcos-outbox:<entryId>`); first attempt remains IN_PROGRESS (never falsely failed) |
| 7 | Dead letter → authorized replay | `fail_v3(max_attempts=1)`→DEAD_LETTER; platform-role replay with actor/role/request GUCs→PENDING, attempts 0; audit row `PLATFORM\|platform-owner@example.test\|req-outbox-concurrency-001\|REPLAY`, reason stored |
| 8 | Unauthorized `gcos_app` replay | SQLSTATE **42501**; row unchanged |
| 9 | Repeated replay | SQLSTATE **22023** `OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER`; audit row count stays 1 |

Scenario 6 is a database-level simulation of the crash window (the real process cannot be killed mid-transaction in this harness); it verifies the durable invariants the worker code relies on.

## 4. Task B — HTTP permission matrix (real process)

Run: `bash scripts/next_http_permissions_verify.sh` against `http://127.0.0.1:3110/api/v1`. Raw bodies/headers/status: `evidence/http/`.

| Probe | HTTP | Code / evidence |
| --- | --- | --- |
| `GET /platform/ops/outbox` no session | **401** | `PLATFORM_UNAUTHENTICATED` (`unauth_outbox.body`) |
| `GET /platform/media/overview` no session | **401** | `PLATFORM_UNAUTHENTICATED` (`unauth_media.body`) |
| Merchant owner session → `GET /platform/ops/outbox` | **401** | `PLATFORM_UNAUTHENTICATED` (`merchant_outbox.body`) — merchant `gcos_session` is a different cookie; `PlatformGuard` reads only `gcos_platform_session`, so the boundary rejects before permission check. **Reported as measured (401), not rewritten to 403.** |
| Merchant → `GET /platform/media/overview` | **401** | same (`merchant_media.body`) |
| Merchant → `POST /platform/ops/outbox/…/replay` | **401** | same (`merchant_replay.body`); no state change |
| Merchant + forged `x-platform-actor-id`, `x-platform-actor-role`, `x-app-platform-ops-scope` headers | **401** | `merchant_forged_guc.body`; headers cannot affect session resolution or GUCs |
| `POST /platform/auth/login` platform owner | **201** | `platform_login.body`, cookie `gcos_platform_session` HttpOnly/Secure/SameSite=Lax (`platform_login.headers`) |
| Platform owner → `GET /platform/ops/outbox` | **200** | `platform_outbox.body` (`ok:true,data:[]` — this list is the legacy in-memory notification outbox; the durable entries are read through detail/replay paths; known gap, not a permission failure) |
| Platform owner → `POST /platform/ops/outbox/000000000000000000000000H1/replay` with `{"reason":"verified via HTTP permission matrix"}` | **201** | `platform_replay.body`: `status PENDING`, `attempts 0`, `audit:{action:'OUTBOX_REPLAY',target:'…H1',reason:'…',result:'REPLAY',request_id:'0f092837-d98b-4645-b694-6ac7595a12c9'}` |

Audit chain (`evidence/http/audit_after.txt`, queried after the HTTP replay):
```
PLATFORM|00MXRG94XFD396683F8B729572|0f092837-d98b-4645-b694-6ac7595a12c9|REPLAY|000000000000000000000000H1|verified via HTTP permission matrix|2026-12-17 11:06:26.546403+00
PENDING|0
```
- `actor_scope='PLATFORM'` — the row was written by `gcos_platform_app` (gcos_app writing PLATFORM scope is rejected by 0066 RLS).
- `actor_id` is the real platform user id from the platform session (matches `platform_login.body.user_id`), **not** a client-supplied header.
- `request_id` equals the HTTP envelope `request_id` and the `audit.request_id` returned in the response body.
- `target`, `reason`, `result`, `created_at` all persisted.
- Merchant scenario performed no DB mutation: the DEAD_LETTER fixture created before the merchant probes was still DEAD_LETTER until the platform replay.

## 5. Task C — documentation correction

New authoritative note: `REPLAY_V3_PRIVILEGE_SEMANTICS.md`. Key point: in a `SECURITY DEFINER` function body, `current_user` is the function owner (`migadmin`), while `session_user` is the real login role; 0066 checks **`session_user <> 'gcos_platform_app'` → 42501** (`:215-216`). RLS policies still use `current_user='gcos_platform_app'`; the two must not be conflated. The note lists exact line corrections for `MIGRATION_0066_REPORT.md:15,25,51` and explains why `D001_IMPLEMENTATION_REPORT.md:17,34` (RLS role assertion) is correct as written. Those two files belong to another work package and were **not overwritten**.

## 6. Known gaps / not verified

- Merchant-boundary HTTP result is 401, not 403 (session-cookie separation); the requirement "403 or 401" is satisfied, but any UI expecting 403 should be adjusted outside my scope.
- `GET /platform/ops/outbox` still projects the in-memory notification outbox (`data: []`), not `ops_outbox_entry`; durable detail/replay paths are verified.
- File download 9 deny reasons and media transaction-boundary PG16 verification were not part of this P0 batch.
- API process was started on port 3110 against scratch DB; no shared/QA/production database was touched. Scratch DB retained for inspection.
