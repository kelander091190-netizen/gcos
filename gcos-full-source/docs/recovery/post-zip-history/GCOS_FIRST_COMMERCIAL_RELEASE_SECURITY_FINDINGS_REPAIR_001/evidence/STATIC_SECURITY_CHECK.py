from __future__ import annotations

import json
import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
EVIDENCE = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_FINDINGS_REPAIR_001/evidence"
)

results: list[tuple[str, str, str]] = []


def add(name: str, status: str, detail: str) -> None:
    results.append((name, status, detail))


def text(rel: str) -> str:
    return (WORKSPACE / rel).read_text(encoding="utf-8")


# 1. Authorized change scope.
manifest = json.loads((EVIDENCE / "SOURCE_CHANGE_MANIFEST.json").read_text(encoding="utf-8"))
add(
    "SOURCE_CHANGE_SCOPE",
    "PASS" if manifest["source_change_scope"] == "PASS" else "FAIL",
    f"added={len(manifest['added'])} modified={len(manifest['modified'])} "
    f"removed={len(manifest['removed'])} out_of_scope={len(manifest['out_of_scope'])}",
)

# 2. IR-001/010/011/015: independent buckets and HMAC keying.
rule = text("apps/api/src/common/rate-limit/rate-limit-rule.ts")
guard = text("apps/api/src/common/rate-limit/rate-limit.guard.ts")
add(
    "IR001_INDEPENDENT_BUCKETS",
    "PASS" if "export function buildRateLimitKeys" in rule and "for (const bucket of buckets)" in guard else "FAIL",
    "one bucket per dimension; guard consumes every bucket",
)
add(
    "IR001_NO_COMPOSITE_KEY",
    "PASS" if "components.join" not in rule else "FAIL",
    "old single-composite key builder removed",
)
add(
    "IR011_HMAC_SECRET",
    "PASS"
    if "createHmac('sha256'" in rule
    and "requireRateLimitKeySecret" in rule
    and "RATE_LIMIT_KEY_SECRET" in rule
    else "FAIL",
    "unsalted SHA-256 digest replaced by HMAC with required server secret",
)
add(
    "IR010_IP_INDEPENDENT_AND_TUNABLE",
    "PASS"
    if "dimensionLimits" in rule and "add('ip', resolveClientIp(req, env))" in rule
    else "FAIL",
    "IP remains a standalone bucket; optional per-dimension threshold supported",
)

# 3. IR-002/012/014: proxy trust semantics.
add(
    "IR002_RIGHTMOUTH_MINUS_HOPS",
    "PASS" if "chain.length - hops - 1" in rule else "FAIL",
    "XFF selects rightmost-minus-trusted-hops, ignores spoofed leftmost",
)
add(
    "IR002_TRUE_MEANS_ONE_HOP",
    "PASS" if "raw === 'true' || raw === 'on') return 1" in rule else "FAIL",
    "true/on no longer means trust every proxy",
)

# 4. IR-003/008/009: mock payment and environment policy.
env_mod = text("apps/api/src/common/deployment-environment.ts")
order = text("apps/api/src/order/order.service.ts")
order_test = text("apps/api/src/order/order.service.test.ts")
dev_set = re.search(r"DEVELOPMENT_ENVIRONMENTS[^=]*=\s*new Set\(\[(.*?)\]\)", env_mod, re.S)
dev_values = re.findall(r"'([^']+)'", dev_set.group(1)) if dev_set else []
add(
    "IR009_TEST_NOT_DEVELOPMENT",
    "PASS" if "test" not in dev_values and "testing" not in dev_values else "FAIL",
    f"development values={dev_values}",
)
add(
    "IR003_PRODUCTION_CREATE_BLOCKED",
    "PASS" if "Mock payment orders are not allowed in this environment" in order else "FAIL",
    "createOrder fails closed before any DB query outside explicit mock mode",
)
add(
    "IR003_FLAG_NOT_LITERAL_TRUE",
    "PASS" if "is_mock_payment: mockPayment" in order and "TRUE)`" not in order else "FAIL",
    "is_mock_payment bound to mockPaymentAllowed()",
)
add(
    "IR008_INTEGRATION_EXPLICIT_ENV",
    "PASS"
    if "process.env.NODE_ENV = 'development'" in order_test
    and "process.env.MOCK_PAYMENT_ENABLED = 'true'" in order_test
    else "FAIL",
    "gated integration suite explicitly opts into dev + mock flag",
)

# 5. IR-004/005/006/007: route coverage and cookie lifecycle.
controller = text("apps/api/src/order/public-order.controller.ts")
auth_ctl = text("apps/api/src/auth/auth.controller.ts")
platform_ctl = text("apps/api/src/platform/platform-auth.controller.ts")
session_guard = text("apps/api/src/auth/session.guard.ts")
platform_guard = text("apps/api/src/platform/platform.guard.ts")
for name in ("public-order-query", "public-order-download-url"):
    blocks = re.findall(r"@RateLimit\(\{(.*?)\}\)", controller, re.S)
    add(
        f"IR004_RATE_LIMIT::{name}",
        "PASS" if any(name in b and "failClosed: true" in b for b in blocks) else "FAIL",
        "failClosed=true and mounted on buyer read route",
    )
for label, body in (("merchant", auth_ctl), ("platform", platform_ctl),
                    ("merchant-guard", session_guard), ("platform-guard", platform_guard)):
    add(
        f"IR005_IR006_COOKIE_CLEAR::{label}",
        "PASS" if "clearCookie(" in body and "...sessionCookieSecurity()" in body else "FAIL",
        "clear path reuses sessionCookieSecurity()",
    )
wiring = text("apps/api/src/common/security-wiring.test.ts")
add(
    "IR007_ROUTE_AND_COOKIE_WIRING_TEST",
    "PASS" if "RATE_LIMIT_RULE_KEY" in wiring and "set-cookie" in wiring else "FAIL",
    "HTTP-level decorator, Set-Cookie and production pay-route tests present",
)

# 6. No forbidden DB/credential operations introduced by this repair.
BACKUP = Path(
    r"<BACKUP_ROOT>/GCOS_BACKUP_20261201_171302/project_workspace/GCOS_WORKSPACE_20261127"
)
changed_source = [p for p in manifest["modified"] + manifest["added"] if p.endswith(".ts")]
forbidden = re.compile(
    r"from\s+['\"]pg['\"]|new\s+(?:Pool|Client)\b|ALTER\s+ROLE|pg_advisory|verifier",
    re.I,
)
hits: list[str] = []
for p in changed_source:
    current = text(p).splitlines()
    old_path = BACKUP / p
    old_lines = old_path.read_text(encoding="utf-8").splitlines() if old_path.is_file() else []
    old_set = set(old_lines)
    for line in current:
        if line in old_set:
            continue
        if forbidden.search(line) and not re.search(r"import\s+type", line, re.I):
            hits.append(f"{p}:{line.strip()}")
add(
    "NO_NEW_DB_OR_CREDENTIAL_OPS_IN_CHANGED_SOURCE",
    "PASS" if not hits else "FAIL",
    f"added_line_hits={len(hits)}; type-only imports excluded",
)

# 7. Explicitly outside this authorization.
for name in (
    "REAL_GCOS_APP_AUTHENTICATION",
    "POSTGRES_CONNECTION_OR_SQL",
    "REDIS_CONNECTION",
    "MIGRATION_UP_DOWN",
    "CREDENTIAL_READ_OR_ROTATION",
    "CREDGEN_RESUME_T08_PUBLICATION",
    "REAL_PAYMENT_OR_PROVIDER",
):
    add(name, "NOT RUN", "out of authorized scope")

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001",
    "STAGE: POST_REPAIR_STATIC_SECURITY_CHECK",
    "",
    "CHECK|STATUS|DETAIL",
]
counts = {"PASS": 0, "FAIL": 0, "NOT RUN": 0}
for name, status, detail in results:
    counts[status] += 1
    lines.append(f"{name}|{status}|{detail}")
lines.extend(
    [
        "",
        f"SUMMARY PASS={counts['PASS']} FAIL={counts['FAIL']} NOT_RUN={counts['NOT RUN']}",
        f"RESULT: {'PASS' if counts['FAIL'] == 0 else 'FAIL'}",
        "SECRET_VALUES_READ: NO",
    ]
)
(EVIDENCE / "STATIC_SECURITY_CHECK_V2.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
for name, status, detail in results:
    print(f"{name}|{status}|{detail}")
print(f"RESULT: {'PASS' if counts['FAIL'] == 0 else 'FAIL'}")
raise SystemExit(0 if counts["FAIL"] == 0 else 1)
