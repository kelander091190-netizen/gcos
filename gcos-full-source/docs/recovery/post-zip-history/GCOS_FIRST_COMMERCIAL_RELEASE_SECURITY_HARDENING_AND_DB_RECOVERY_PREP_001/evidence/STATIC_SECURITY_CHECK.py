from __future__ import annotations

import hashlib
import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
BACKUP = Path(
    r"<BACKUP_ROOT>/GCOS_BACKUP_20261201_154459/project_workspace/GCOS_WORKSPACE_20261127"
)
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_HARDENING_AND_DB_RECOVERY_PREP_001"
)
DB_REPAIR = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)

results: list[tuple[str, str, str]] = []


def add(name: str, status: str, detail: str) -> None:
    results.append((name, status, detail))


def text(rel: str) -> str:
    return (WORKSPACE / rel).read_text(encoding="utf-8")


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# 1. Frozen DB repair evidence and dependency integrity.
manifest = DB_REPAIR / "SHA256SUMS_V4.txt"
entries = []
for line in manifest.read_text(encoding="utf-8").splitlines():
    if not line or line.startswith("#"):
        continue
    digest, rel = line.split("  ", 1)
    entries.append((digest, rel))
matched = sum(1 for digest, rel in entries if sha(WORKSPACE / rel) == digest)
add(
    "DB_REPAIR_AUTHORITATIVE_MANIFEST",
    "PASS" if matched == len(entries) == 21 else "FAIL",
    f"{matched}/{len(entries)} MATCH",
)
for rel in ("package.json", "pnpm-lock.yaml", "apps/api/package.json"):
    same = (WORKSPACE / rel).read_bytes() == (BACKUP / rel).read_bytes()
    add(f"UNCHANGED::{rel}", "PASS" if same else "FAIL", "SAME" if same else "DIFFERENT")

# 2. Forbidden business modules.
for rel in ("apps/api/src/cart", "apps/api/src/quote"):
    cp, bp = WORKSPACE / rel, BACKUP / rel
    cur = {str(p.relative_to(cp)): sha(p) for p in cp.rglob("*") if p.is_file()}
    old = {str(p.relative_to(bp)): sha(p) for p in bp.rglob("*") if p.is_file()}
    add(f"UNCHANGED::{rel}", "PASS" if cur == old else "FAIL", f"files={len(cur)}")

# 3. Mock payment Fail Closed.
env_mod = text("apps/api/src/common/deployment-environment.ts")
add(
    "ENV_MISSING_CLASSIFIED_UNKNOWN",
    "PASS" if "return 'unknown'" in env_mod and "raw === undefined" in env_mod else "FAIL",
    "missing/empty/unrecognised -> unknown",
)
add(
    "MOCK_PAYMENT_EXPLICIT_DEV_AND_TRUE_ONLY",
    "PASS"
    if "resolveDeploymentEnvironment(env) !== 'development'" in env_mod
    and "return flag === 'true'" in env_mod
    else "FAIL",
    "non-development or flag != true -> false",
)
order = text("apps/api/src/order/order.service.ts")
add(
    "MOCK_PAYMENT_LOCAL_DEFAULT_REMOVED",
    "PASS"
    if "function mockPaymentAllowed(): boolean" not in order
    and "import { mockPaymentAllowed } from '../common/deployment-environment'" in order
    else "FAIL",
    "local default removed; shared guard imported",
)
config = text("apps/api/src/config.ts")
add(
    "NODE_ENV_DEFAULT_UNKNOWN",
    "PASS" if "requireEnv('NODE_ENV', 'unknown')" in config else "FAIL",
    "no generic development default",
)
env_test = text("apps/api/src/common/deployment-environment.test.ts")
for token in ("missing", "invalid", "explicit", "production"):
    add(f"MOCK_TEST_COVERAGE::{token}", "PASS" if token in env_test.lower() else "FAIL", "present")

# 4. Cookie security.
auth = text("apps/api/src/auth/auth.controller.ts")
platform_auth = text("apps/api/src/platform/platform-auth.controller.ts")
add(
    "COOKIE_SECURITY_SHARED_HELPER",
    "PASS"
    if "...sessionCookieSecurity()" in auth and "...sessionCookieSecurity()" in platform_auth
    else "FAIL",
    "merchant and platform session cookies use shared helper",
)
add(
    "COOKIE_NO_PROD_ONLY_CHECK",
    "PASS"
    if "process.env.NODE_ENV === 'production'" not in auth
    and "process.env.NODE_ENV === 'production'" not in platform_auth
    else "FAIL",
    "no production-only secure check remains",
)
add(
    "COOKIE_FAIL_CLOSED_ATTRIBUTES",
    "PASS"
    if "httpOnly: true" in env_mod
    and "sameSite: 'lax'" in env_mod
    and "secure: resolveDeploymentEnvironment(env) !== 'development'" in env_mod
    else "FAIL",
    "httpOnly=true; sameSite=lax; secure unless explicitly dev",
)

# 5. Rate limiting.
controllers = {
    "auth-register": auth,
    "auth-login": auth,
    "platform-login": platform_auth,
    "public-order-create": text("apps/api/src/order/public-order.controller.ts"),
    "public-order-pay": text("apps/api/src/order/public-order.controller.ts"),
}
for name, body in controllers.items():
    blocks = re.findall(r"@RateLimit\(\{(.*?)\}\)", body, re.S)
    ok = any(name in block and "failClosed: true" in block for block in blocks)
    add(f"RATE_LIMIT::{name}", "PASS" if ok else "FAIL", "failClosed=true" if ok else "missing")
add(
    "RATE_LIMIT_MODULE_REGISTERED",
    "PASS" if "RateLimitModule" in text("apps/api/src/app.module.ts") else "FAIL",
    "global module imported",
)
rule = text("apps/api/src/common/rate-limit/rate-limit-rule.ts")
add(
    "RATE_LIMIT_DIMENSIONS",
    "PASS"
    if all(x in rule for x in ("'ip'", "'principal'", "'endpoint'", "'business'"))
    else "FAIL",
    "ip/principal/endpoint/business",
)
add(
    "RATE_LIMIT_NO_RAW_IDENTIFIERS",
    "PASS"
    if "digest(resolveClientIp" in rule
    and "digest(normalizeEmail(email))" in rule
    and "digest(businessValue" in rule
    else "FAIL",
    "raw IP/email/order/slug not placed in key",
)
module = text("apps/api/src/common/rate-limit/rate-limit.module.ts")
add(
    "RATE_LIMIT_REUSE_IOREDIS",
    "PASS"
    if "from 'ioredis'" in module
    and "lazyConnect: true" in module
    and "enableOfflineQueue: false" in module
    else "FAIL",
    "existing ioredis; lazy; no offline queue",
)
store = text("apps/api/src/common/rate-limit/redis-rate-limit.store.ts")
add(
    "RATE_LIMIT_ATOMIC_LUA",
    "PASS" if "redis.call('INCR'" in store and "redis.call('PEXPIRE'" in store else "FAIL",
    "INCR + PEXPIRE in one Lua script",
)
main = text("apps/api/src/main.ts")
add(
    "TRUST_PROXY_EXPLICIT",
    "PASS" if "set('trust proxy', trustProxySetting())" in main else "FAIL",
    "default false unless explicitly configured",
)
all_controllers = "\n".join(
    (WORKSPACE / rel).read_text(encoding="utf-8")
    for rel in (
        "apps/api/src/auth/auth.controller.ts",
        "apps/api/src/platform/platform-auth.controller.ts",
        "apps/api/src/order/public-order.controller.ts",
    )
)
add(
    "PASSWORD_RESET_ENDPOINT",
    "SKIPPED" if "reset" not in all_controllers.lower() else "FAIL",
    "no password-reset endpoint exists in protected controllers",
)

# 6. No database or credential operations introduced by this task.
new_files = [
    rel
    for rel in (
        "apps/api/src/common/deployment-environment.ts",
        "apps/api/src/common/deployment-environment.test.ts",
        "apps/api/src/common/rate-limit/rate-limit-rule.ts",
        "apps/api/src/common/rate-limit/rate-limit-store.ts",
        "apps/api/src/common/rate-limit/rate-limit-tokens.ts",
        "apps/api/src/common/rate-limit/rate-limit.guard.ts",
        "apps/api/src/common/rate-limit/rate-limit.module.ts",
        "apps/api/src/common/rate-limit/rate-limit.test.ts",
        "apps/api/src/common/rate-limit/redis-rate-limit.store.ts",
    )
]
forbidden = re.compile(
    r"from\s+['\"]pg['\"]|new\s+(?:Pool|Client)\b|ALTER\s+ROLE|pg_advisory|password|verifier",
    re.I,
)
hits = [rel for rel in new_files if forbidden.search(text(rel))]
add("NO_DB_OR_CREDENTIAL_OPS_IN_NEW_CODE", "PASS" if not hits else "FAIL", f"hits={len(hits)}")

# 7. Explicitly not run in this task.
for name in (
    "REAL_GCOS_APP_AUTHENTICATION",
    "DATABASE_CONNECTION_OR_SQL",
    "MIGRATION_UP_DOWN",
    "REAL_PAYMENT",
    "CREDGEN_RESUME_T08_CREDENTIAL_PUBLISH",
):
    add(name, "NOT RUN", "out of authorized scope")

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001",
    "STAGE: POST_SOURCE_CHANGE_STATIC_SECURITY_CHECK",
    "",
    "CHECK|STATUS|DETAIL",
]
counts = {"PASS": 0, "FAIL": 0, "SKIPPED": 0, "NOT RUN": 0}
for name, status, detail in results:
    counts[status] += 1
    lines.append(f"{name}|{status}|{detail}")
lines.extend(
    [
        "",
        f"SUMMARY PASS={counts['PASS']} FAIL={counts['FAIL']} "
        f"SKIPPED={counts['SKIPPED']} NOT_RUN={counts['NOT RUN']}",
        f"RESULT: {'PASS' if counts['FAIL'] == 0 else 'FAIL'}",
        "SECRET_VALUES_READ: NO",
    ]
)
(DELIVER / "evidence" / "STATIC_SECURITY_CHECK_V2.txt").write_text(
    "\n".join(lines) + "\n", encoding="utf-8"
)
for name, status, detail in results:
    print(f"{name}|{status}|{detail}")
print(f"RESULT: {'PASS' if counts['FAIL'] == 0 else 'FAIL'}")
raise SystemExit(0 if counts["FAIL"] == 0 else 1)
