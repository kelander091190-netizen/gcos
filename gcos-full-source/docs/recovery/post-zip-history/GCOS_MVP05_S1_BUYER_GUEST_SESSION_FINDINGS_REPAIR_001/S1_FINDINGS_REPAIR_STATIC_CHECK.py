#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Offline static checks for GCOS-MVP05-S1-BUYER-GUEST-SESSION-FINDINGS-REPAIR-001.

Read-only: computes hashes and inspects source text. No DB, Redis, payment, or
Migration execution. Does not modify checked sources.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

WS = Path('<AUTHORITY_WORKSPACE>')
REPORT_DIR = WS / 'docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_FINDINGS_REPAIR_001'
BASELINE = REPORT_DIR / 'S1_FINDINGS_REPAIR_PRE_SHA256.txt'

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = '') -> None:
    results.append((name, bool(ok), detail))


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def read(rel: str) -> str:
    return (WS / rel).read_text(encoding='utf-8')


# 1. Frozen and pre-existing files unchanged from the pre-change baseline.
baseline: dict[str, str] = {}
for line in BASELINE.read_text(encoding='utf-8').splitlines():
    if not line or line.startswith('#'):
        continue
    digest, rel = line.split('  ', 1)
    baseline[rel] = digest
frozen_prefixes = (
    'infrastructure/db/0006_orders_delivery.sql',
    'docs/recovery/post-zip-history/GCOS_MVP05_BUYER_GUEST_CHECKOUT_FOUNDER_DECISIONS_RECORD_001/FOUNDER_DECISIONS_FINAL.md',
)
for rel, digest in baseline.items():
    if rel.startswith(frozen_prefixes) or rel.startswith(
        'docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_'
    ):
        current = sha(WS / rel) if (WS / rel).is_file() else 'MISSING'
        check(f'BASELINE_UNCHANGED {rel}', current == digest, f'{digest[:12]} -> {current[:12]}')

# 2. Frozen migration files are byte-identical to the S1 implementation baseline.
for rel in [
    'infrastructure/db/0013_quote_fee.sql',
    'infrastructure/db/0013_quote_access_write.patch.sql',
    'infrastructure/db/0014_cart.sql',
    'infrastructure/db/0016_buyer_session.sql',
    'infrastructure/db/0016_buyer_session.down.sql',
    'infrastructure/db/0017_buyer_identity.sql',
    'infrastructure/db/0017_buyer_identity.down.sql',
]:
    if rel in baseline:
        current = sha(WS / rel)
        check(f'MIGRATION_UNCHANGED {Path(rel).name}', current == baseline[rel])

new_migrations = sorted(
    p.name for p in (WS / 'infrastructure/db').glob('0018*')
)
check('NO_NEW_MIGRATION_FILE', not new_migrations, ','.join(new_migrations))

claim = read('apps/api/src/buyer/buyer-claim.service.ts')
session = read('apps/api/src/buyer/buyer-session.service.ts')
controller = read('apps/api/src/buyer/buyer.controller.ts')
claim_test = read('apps/api/src/buyer/buyer-claim.service.test.ts')
session_test = read('apps/api/src/buyer/buyer-session.service.test.ts')
http_test = read('apps/api/src/buyer/buyer-http-wiring.test.ts')

check('CLAIM_NO_DETERMINISTIC_HASH', 'claim:${buyerRef}:${orderNo}' not in claim)
check('CLAIM_REQUEST_BOUND_HASH', 'claim-token:${requestId}' in claim)
check('CLAIM_ADVISORY_LOCK', claim.count('pg_advisory_xact_lock') >= 2)
check('CLAIM_NO_ON_CONFLICT_DO_NOTHING', 'ON CONFLICT (buyer_ref) DO NOTHING' not in claim)
check(
    'CLAIM_NO_ON_CONFLICT_IDENTITY_LINK',
    not re.search(r'INSERT INTO buyer_identity_link[\s\S]{0,300}ON CONFLICT', claim),
)
check('CLAIM_UNIQUE_VIOLATION_MAPPED', "code === '23505'" in claim and 'BuyerDomainError' in claim)
check('CLAIM_IDEMPOTENT_REPLAY', 'BUYER_CLAIM_REQUEST_REPLAY' in claim)
check('CLAIM_NO_PLAINTEXT_IN_RESPONSE', 'return { requestId' in claim and 'code:' not in claim.split('return { requestId', 1)[1][:120])

rotate_match = re.search(r'async rotateSession[\s\S]*?\n  \}', session)
rotate = rotate_match.group(0) if rotate_match else ''
check('ROTATION_ATOMIC_UPDATE', 'UPDATE buyer_session' in rotate and 'token_hash = $1' in rotate)
check('ROTATION_EXPIRY_GUARD', 'expires_at > now()' in rotate and 'revoked_at IS NULL' in rotate)
check('ROTATION_INHERITS_EXPIRY', 'new Date(row.expires_at)' in rotate)
check('ROTATION_NO_TTL_RESET', 'Date.now() + BUYER_SESSION_TTL_MS' not in rotate)
check('ROTATION_NO_OLD_ROW_SELECT_THEN_INSERT', 'SELECT buyer_ref, app_user_id' not in rotate)

check('ACCOUNT_BOUNDARY_CONFIRM', 'Buyer principal is bound to a different account' in controller)
check('ACCOUNT_BOUNDARY_LINKS', 'Active Buyer account binding required' in controller)
check('NO_PLATFORMGUARD_ON_BUYER_ROUTES', 'PlatformGuard' not in controller)
check('NO_TENANT_ROLE_AS_BUYER_ID', 'req.auth!.tenantId' not in controller and 'req.auth!.role' not in controller)

check('HTTP_TEST_REAL_NEST_APP', 'Test.createTestingModule' in http_test and 'await app.listen(0)' in http_test)
check('HTTP_TEST_COOKIE_ISOLATION', 'SESSION_COOKIE' in http_test and 'BUYER_SESSION_COOKIE' in http_test)
check('HTTP_TEST_BOTH_COOKIE_REQUIRED', 'identity-links' in http_test)
check('CLAIM_TEST_LOCKS', 'pg_advisory_xact_lock' in claim_test)
check('CLAIM_TEST_RACE_SIMULATION', 'winner/loser' in claim_test)
check('SESSION_TEST_EXPIRY_INHERITANCE', 'expires_at' in session_test and 'getTime()' in session_test)
check('SESSION_TEST_CONCURRENT_LOSER', 'concurrent rotation loser' in session_test)

# 3. Scope guards: no forbidden runtime operations introduced into S1 sources.
s1_runtime = ''.join(
    read(f'apps/api/src/buyer/{name}')
    for name in [
        'buyer-claim.service.ts',
        'buyer-session.service.ts',
        'buyer.controller.ts',
    ]
)
for forbidden in [
    'pg_terminate_backend',
    'TRUNCATE',
    'DROP TABLE',
    'ALTER TABLE customer_order',
    'INSERT INTO customer_order',
    'USE Anything',
]:
    check(f'NO_FORBIDDEN_TOKEN {forbidden}', forbidden not in s1_runtime)

passed = sum(1 for _, ok, _ in results if ok)
failed = [name for name, ok, _ in results if not ok]
lines = [
    '# S1 FINDINGS REPAIR STATIC CHECK',
    f'CHECKS {len(results)} PASS {passed} FAIL {len(failed)}',
    'BAD ' + repr(failed),
    '',
]
for name, ok, detail in results:
    lines.append(f'[{"PASS" if ok else "FAIL"}] {name}' + (f' :: {detail}' if detail else ''))
(REPORT_DIR / 'S1_FINDINGS_REPAIR_STATIC_CHECK_FINAL.log').write_text('\n'.join(lines) + '\n', encoding='utf-8')
print('\n'.join(lines[:4]))
if failed:
    raise SystemExit(1)
