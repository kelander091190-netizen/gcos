import csv
import os

out_dir = r'<AUTHORITY_WORKSPACE>\docs\recovery\post-zip-history\GCOS_MVP05_S1_BUYER_GUEST_SESSION_INDEPENDENT_REVIEW_001'

findings_header = [
    'Finding ID', 'Severity', 'Category', 'File Path and Lines', 'Source Evidence',
    'Attack or Failure Scenario', 'Commercial Impact', 'Recommended Fix Scope',
    'Blocks S1 Acceptance', 'Status'
]

findings = [
    [
        'IR-S1-001', 'P0', 'Identity / Claim / IDOR',
        'apps/api/src/buyer/buyer.controller.ts:123-127; apps/api/src/buyer/buyer-claim.service.ts:144-176,228-306; apps/api/src/buyer/buyer.dto.ts:11-19',
        'orderNo and email come directly from ClaimRequestDto. requestClaim only formats them, inserts claim_token and sends the code to dto.email. confirmClaim only queries claim_token and buyer_identity_link; it never queries an order or checks ownership, unclaimed state, risk state, or email association.',
        'Any caller with an anonymous Buyer Session can request a code for any real or invented orderNo to an attacker-controlled email. After a real notifier is connected, this enables false claims, order-number enumeration, audit pollution and possible entitlement abuse.',
        'The claim evidence chain is invalid. If S2+ uses buyer_identity_link as purchase or entitlement proof, digital goods and services can be obtained without a real purchase relationship.',
        'Add server-side order existence, ownership, unclaimed state, email association and risk checks in requestClaim and confirmClaim, inside the same transaction as identity binding. Derive email from the order rather than trusting dto.email.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-002', 'P0', 'Identity / Concurrency',
        'apps/api/src/buyer/buyer-claim.service.ts:271-294; apps/api/src/buyer/buyer-session.service.ts:251-256; infrastructure/db/0017_buyer_identity.sql:15',
        'SELECT app_user_id FROM buyer_identity_link WHERE buyer_ref=$1 has no FOR UPDATE or advisory lock. INSERT uses ON CONFLICT (buyer_ref) DO NOTHING. bindIdentityOnClient unconditionally updates buyer_session.app_user_id for all active sessions of buyer_ref.',
        'Two confirmations for the same buyer_ref using different orderNo rows can lock different claim_token rows, both read unbound, both update buyer_session, while one identity_link INSERT is silently discarded. Both calls can return success.',
        'buyer_identity_link and buyer_session can point to different app_user_id values, causing account ownership disputes, incorrect entitlement attachment and false claim audit records.',
        'Serialize per buyer_ref with a transactional lock; reject ON CONFLICT instead of DO NOTHING; make bindIdentityOnClient conditional on app_user_id IS NULL OR equal to the caller; roll back on any conflict.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-003', 'P1', 'Session / D-2',
        'apps/api/src/buyer/buyer-session.service.ts:181-209,225-230; docs/recovery/post-zip-history/GCOS_MVP05_BUYER_GUEST_CHECKOUT_FOUNDER_DECISIONS_RECORD_001/FOUNDER_DECISIONS_FINAL.md:47,76',
        'rotateSession reads existing row without expires_at, then INSERT uses new Date(Date.now() + BUYER_SESSION_TTL_MS) and returns a freshly computed 30-day expiry.',
        'A holder of a valid old token can rotate every 29 days and keep the temporary credential alive indefinitely. This directly violates the approved absolute 30-day expiry.',
        'The compliance/risk boundary for temporary buyer credentials is broken; a risk-flagged principal can remain active by rotating.',
        'Select expires_at from the existing row, reuse it for the replacement session and returned value; add a test proving rotation never moves expiry later.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-004', 'P1', 'Session / Concurrency',
        'apps/api/src/buyer/buyer-session.service.ts:176-224',
        'resolveSession runs outside the transaction. rotateSession SELECTs the old row, INSERTs a new row, UPDATEs revoked_at without checking rowCount, and COMMITs unconditionally.',
        'Two concurrent rotations with the same old token can both pass validation and create two active new tokens. The old token is revoked, but two replacements remain valid.',
        'Single-point revocation and risk containment can be bypassed because more than one valid replacement credential exists.',
        'Atomically claim the old session with UPDATE ... WHERE id=$1 AND revoked_at IS NULL RETURNING expires_at, then insert the new row only when the update affected exactly one row; otherwise roll back.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-005', 'P1', 'Claim / Availability',
        'apps/api/src/buyer/buyer-claim.service.ts:89-91,157-173; infrastructure/db/0017_buyer_identity.sql:30; apps/api/src/buyer/buyer.errors.ts:36-39',
        'tokenHash is deterministic claim:<buyerRef>:<orderNo>. claim_token.token_hash is UNIQUE. requestClaim consumes order/IP rate before a bare INSERT with no conflict handling; a pg unique violation maps to generic INTERNAL_ERROR 500.',
        'A user double-clicking send-code or an attacker repeatedly submitting the same pair receives 500 responses and burns the order/IP quota, locking out legitimate users.',
        'Claim availability and supportability degrade; legitimate buyers may be rate-limited and see opaque errors.',
        'Make claim request idempotent or include a random nonce; handle unique conflict explicitly; move rate consumption after successful validation or inside the same transaction.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-006', 'P2', 'Identity / Merchant coupling',
        'apps/api/src/buyer/buyer.controller.ts:135-173; apps/api/src/auth/session.guard.ts:79-115; apps/api/src/buyer/buyer-session.guard.ts:23',
        'confirmClaim and identity-links use BuyerSessionGuard plus Merchant SessionGuard. Controller reads only req.auth.userId, but SessionGuard enforces membership and active tenant before the handler.',
        'A Guest without a Merchant account cannot complete account binding; a user whose tenant is suspended is blocked from Buyer identity linking. The code also relies on BuyerSessionGuard clearing req.auth and SessionGuard repopulating it in declaration order.',
        'Guest conversion can fail and buyer identity becomes coupled to merchant tenant health.',
        'Introduce a dedicated account-principal guard that validates gcos_session and yields only appUserId without merchant tenant/membership policy, or document and approve the coupling explicitly.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-007', 'P2', 'Identity / Correlation',
        'apps/api/src/buyer/buyer.controller.ts:145-151,164-169; apps/api/src/buyer/buyer-session.service.ts:275-278',
        'confirmClaim uses buyerRef from req.buyer and appUserId from req.auth without checking an existing binding. identity-links ignores req.buyer and queries only req.auth.userId.',
        'A Buyer Principal already bound to account X can be used by a caller with account Y session to trigger claim/confirm semantics; identity-links then reports only Y links. No cross-account data read was found, but event attribution is ambiguous.',
        'Audit attribution and identity correlation become unreliable in disputes.',
        'If req.buyer.appUserId is already set, require it to equal req.auth.userId; either correlate req.buyer in identity-links or remove the redundant BuyerSessionGuard and document the route as account-scoped.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-008', 'P2', 'Availability / Audit',
        'apps/api/src/buyer/buyer.controller.ts:37-39; apps/api/src/buyer/buyer-session.service.ts:85-98; apps/api/src/buyer/buyer.rate-limit.ts:9-23',
        'POST /buyer/session has no Guard and no RateLimit. createSession writes buyer_session and buyer_audit_log as two independent pool.query calls without BEGIN/COMMIT.',
        'An anonymous caller can loop session creation to grow DB rows and audit noise. If the audit insert fails after session insert, the audit chain has a gap.',
        'Resource exhaustion and incomplete D-13 audit history.',
        'Add fail-closed IP/device rate limiting to session creation and put session insert plus audit insert in one transaction.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-009', 'P2', 'Migration / D-2 enforcement',
        'apps/api/src/buyer/buyer.constants.ts:6-18; infrastructure/db/0016_buyer_session.sql:23; infrastructure/db/0017_buyer_identity.sql:46-47',
        'D-2 TTL values exist only in application constants. buyer_session.expires_at has no CHECK; claim_token only checks relative ordering, not 10 minutes and 30 minutes absolute upper bounds.',
        'A future code change or direct INSERT with gcos_app privileges can create 1-year claim tokens or sessions, defeating the approved TTL without changing the source constants.',
        'Frozen D-2 parameters are not durably enforced at the database layer.',
        'Add CHECK constraints for absolute TTL upper bounds and expires_at > created_at in a separately authorized migration change.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-010', 'P1', 'Test quality / Guard wiring',
        'apps/api/src/buyer/buyer-wiring.test.ts:51-56,74-104; apps/api/src/buyer/buyer.controller.ts:137,165',
        'Tests instantiate BuyerController directly with vi.fn services. No Test.createTestingModule, createNestApplication or HTTP request exists in buyer tests; @UseGuards metadata is never executed.',
        'A future guard-order change or guard metadata regression can break confirmClaim/identity-links while all 42 tests remain green.',
        'The claim/account bridge can fail in production or become untestable at runtime, causing customer-visible binding errors.',
        'Add a buyer-specific Nest TestingModule/HTTP test covering all seven /buyer routes, actual guard execution order, req.buyer/req.auth final state and fail-closed paths.',
        'YES', 'OPEN'
    ],
    [
        'IR-S1-011', 'P2', 'Test evidence grading',
        'apps/api/src/buyer/buyer-test-utils.ts:15-60; apps/api/src/buyer/buyer-migrations.static.test.ts:43-54; docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_IMPLEMENTATION_AUTHORIZED_001/S1_ACCEPTANCE_MATRIX.md:63,82-83',
        'Fake Pool records SQL strings; static tests assert file text. The acceptance matrix marks transaction rollback, atomic upsert and FOR UPDATE as PASS or PASS (STATIC).',
        'Stakeholders may treat offline string-level evidence as database runtime acceptance, hiding constraint or isolation errors until production.',
        'Overstated assurance and incorrect release decisions.',
        'Relabel fake/static evidence as OFFLINE/STATIC and add real DB runtime tests in a separately authorized phase.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-012', 'P2', 'Migration execution path',
        'infrastructure/db/postgres_migration_ledger_control.sql:26-27,153-157,523-557; docs/MIGRATION_EXECUTION_LEDGER.md',
        'The migration registry and execution ledger stop at 0015. There are no 0016/0017 entries or SHA registrations.',
        'A future authorized migration run would fail MIGRATION_NOT_REGISTERED; bypassing the ledger would break checksum governance.',
        'S1 files are created but cannot be legally executed without a separate registry change.',
        'In a separately authorized change, add 0016/0017 SHAs and step_order to the registry and ledger before execution.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-013', 'P3', 'Observability',
        'apps/api/src/buyer/buyer.controller.ts:43',
        'createSession sets const reqId = unknown instead of using the requestId injected by RequestIdMiddleware.',
        'Session creation failures cannot be correlated with gateway or later logs.',
        'Reduced incident traceability.',
        'Use req.requestId ?? unknown and pass @Req into createSession.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-014', 'P3', 'Information exposure',
        'apps/api/src/common/all-exceptions.filter.ts:48',
        'Unhandled exceptions are logged as String(exception), which may include SQL text, constraint names or parameter values.',
        'A duplicate-key or DB error from buyer flows writes internal schema details into logging platforms.',
        'Internal information leakage through logs and compliance noise.',
        'Log exception class/code plus requestId only, with a whitelist for safe messages.',
        'NO', 'OPEN'
    ],
    [
        'IR-S1-015', 'P3', 'Migration performance / constraint',
        'infrastructure/db/0016_buyer_session.sql:23,49-59',
        'buyer_session.expires_at lacks CHECK (expires_at > created_at). buyer_audit_log has only a primary key and no actor_buyer_ref/created_at index.',
        'Bad inserts can create immediately expired sessions; audit queries by actor will full-scan as data grows.',
        'Low: troubleshooting and audit query performance degradation.',
        'Add expires_at > created_at CHECK and a (actor_buyer_ref, created_at) index in a separately authorized migration change.',
        'NO', 'OPEN'
    ]
]

route_header = [
    'HTTP Method', 'Route', 'Guards in Declaration Order', 'Identity Sources',
    'Tenant / Membership Use', 'Buyer Principal Source', 'Account Source',
    'Risk / Findings', 'Verdict', 'Evidence'
]

routes = [
    ['POST', '/buyer/session', 'NONE', 'Anonymous; optional email in body', 'NONE', 'Server-derived buyerRef', 'NONE',
     'No rate limit; non-transactional audit; reqId unknown (IR-S1-008/013)', 'PASS WITH FINDINGS',
     'buyer.controller.ts:37-57; buyer-session.service.ts:85-98'],
    ['GET', '/buyer/session', 'BuyerSessionGuard', 'gcos_buyer_session', 'NONE', 'req.buyer', 'NONE',
     'No Merchant fallback observed', 'PASS', 'buyer.controller.ts:59-69; buyer-session.guard.ts:16-30'],
    ['POST', '/buyer/session/logout', 'BuyerSessionGuard, BuyerCsrfGuard', 'Buyer session cookie + CSRF cookie/header', 'NONE', 'req.buyer', 'NONE',
     'Revoke is terminal; no hard delete', 'PASS', 'buyer.controller.ts:71-89; buyer-session.service.ts:155-172'],
    ['POST', '/buyer/session/rotate', 'BuyerSessionGuard, BuyerCsrfGuard', 'Buyer session cookie + CSRF cookie/header', 'NONE', 'req.buyer / cookie token', 'NONE',
     'Extends absolute expiry; concurrent rotation can fork sessions (IR-S1-003/004)', 'FAIL',
     'buyer.controller.ts:91-112; buyer-session.service.ts:175-238'],
    ['POST', '/buyer/claim/request', 'BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard', 'Buyer session + CSRF + client IP', 'NONE', 'req.buyer.buyerRef', 'NONE',
     'orderNo and email are client-supplied; duplicate request 500 (IR-S1-001/005)', 'FAIL',
     'buyer.controller.ts:114-133; buyer-claim.service.ts:144-203'],
    ['POST', '/buyer/claim/:orderNo/confirm', 'BuyerSessionGuard, SessionGuard, BuyerCsrfGuard, RateLimitGuard', 'Buyer session + Merchant gcos_session + CSRF + IP', 'SessionGuard enforces membership and active tenant at guard layer; controller does not use tenantId', 'req.buyer.buyerRef', 'req.auth.userId only',
     'No order ownership check; concurrent binding divergence; merchant coupling; no runtime guard test (IR-S1-001/002/006/007/010)', 'FAIL',
     'buyer.controller.ts:135-162; session.guard.ts:79-115; buyer-claim.service.ts:205-313'],
    ['GET', '/buyer/identity-links', 'BuyerSessionGuard, SessionGuard', 'Buyer session + Merchant gcos_session', 'SessionGuard enforces membership and active tenant at guard layer', 'req.buyer present but unused', 'req.auth.userId only',
     'Buyer/account correlation absent; no runtime guard test (IR-S1-006/007/010)', 'PASS WITH FINDINGS',
     'buyer.controller.ts:164-173; buyer-session.service.ts:266-286'],
    ['GLOBAL', 'Platform routes', 'PlatformGuard on platform controllers only', 'gcos_platform_session', 'Platform authorization from DB function', 'NONE', 'Platform principal',
     'No PlatformGuard on Buyer routes; no global guard', 'PASS', 'app.module.ts:20-44; platform.guard.ts:19; buyer.module.ts:10-23']
]

with open(os.path.join(out_dir, 'S1_FINDINGS_REGISTER.csv'), 'w', encoding='utf-8', newline='') as f:
    writer = csv.writer(f, lineterminator='\n')
    writer.writerow(findings_header)
    writer.writerows(findings)

with open(os.path.join(out_dir, 'S1_ROUTE_GUARD_AUTH_MATRIX.csv'), 'w', encoding='utf-8', newline='') as f:
    writer = csv.writer(f, lineterminator='\n')
    writer.writerow(route_header)
    writer.writerows(routes)

print('FINDINGS_ROWS', len(findings))
print('ROUTE_ROWS', len(routes))
