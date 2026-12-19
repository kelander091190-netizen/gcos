import hashlib
import json
import os
import re

root = r'<AUTHORITY_WORKSPACE>'
buyer = os.path.join(root, 'apps/api/src/buyer')
report_dir = os.path.join(
    root,
    'docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_IMPLEMENTATION_AUTHORIZED_001',
)
baseline = os.path.join(report_dir, 'S1_PRE_IMPLEMENTATION_SHA256.txt')
allowed_changed = {
    'apps/api/src/app.module.ts',
    'apps/api/src/common/api-error.ts',
}

frozen = []
for line in open(baseline, encoding='utf-8'):
    match = re.match(r'^([0-9a-f]{64}) \*(.+)$', line.rstrip('\n'))
    if match:
        frozen.append((match.group(2), match.group(1)))

changed = []
unexpected = []
for rel, expected in frozen:
    path = os.path.join(root, rel.replace('/', os.sep))
    actual = hashlib.sha256(open(path, 'rb').read()).hexdigest() if os.path.isfile(path) else 'MISSING'
    if actual != expected:
        changed.append([rel, 'EXPECTED' if rel in allowed_changed else 'UNEXPECTED'])
        if rel not in allowed_changed:
            unexpected.append(rel)

ts_files = sorted(f for f in os.listdir(buyer) if f.endswith('.ts'))
runtime_files = [
    f for f in ts_files
    if not f.endswith('.test.ts') and f != 'buyer-test-utils.ts'
]
migration_files = [
    'infrastructure/db/0016_buyer_session.sql',
    'infrastructure/db/0016_buyer_session.down.sql',
    'infrastructure/db/0017_buyer_identity.sql',
    'infrastructure/db/0017_buyer_identity.down.sql',
]

secret_patterns = [
    r"password\s*[:=]\s*['\"][^'\"]+",
    r'postgres(?:ql)?://',
    r'redis://',
    r'console\.(log|debug|info|warn|error)',
    r'new\s+Pool\s*\(',
    r'new\s+Client\s*\(',
]
secret_hits = []
for name in runtime_files:
    text = open(os.path.join(buyer, name), encoding='utf-8').read()
    for pattern in secret_patterns:
        if re.search(pattern, text, re.I):
            secret_hits.append([name, pattern])

migration_forbidden = [
    r'GRANT\s+DELETE',
    r'ON\s+DELETE\s+CASCADE',
    r'SECURITY\s+DEFINER',
    r'ALTER\s+ROLE',
    r'SUPERUSER',
    r'BYPASSRLS',
    r'ALTER\s+SYSTEM',
    r'TRUNCATE',
]
down_allowed_drop = {
    'buyer_session',
    'buyer_claim_rate',
    'buyer_identity_link',
    'claim_token',
}
migration_hits = []
for rel in migration_files:
    text = open(os.path.join(root, rel.replace('/', os.sep)), encoding='utf-8').read()
    for pattern in migration_forbidden:
        if re.search(pattern, text, re.I):
            migration_hits.append([rel, pattern])
    dropped = re.findall(
        r'DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?public\.([a-z_][a-z0-9_]*)',
        text,
        re.I,
    )
    for table in dropped:
        allowed = rel.endswith('.down.sql') and table in down_allowed_drop
        if table == 'buyer_audit_log' or not allowed:
            migration_hits.append([rel, 'DROP_TABLE:' + table])
    if 'NOT EXECUTED' not in text:
        migration_hits.append([rel, 'MISSING_NOT_EXECUTED'])

app_module = open(os.path.join(root, 'apps/api/src/app.module.ts'), encoding='utf-8').read()
api_error = open(os.path.join(root, 'apps/api/src/common/api-error.ts'), encoding='utf-8').read()

result = {
    'FROZEN_BASELINE_FILES': len(frozen),
    'INTENDED_CHANGED': changed,
    'UNEXPECTED_FROZEN_CHANGES': unexpected,
    'BUYER_TS_FILES': len(ts_files),
    'BUYER_RUNTIME_TS_FILES': len(runtime_files),
    'NEW_MIGRATION_FILES': len(migration_files),
    'SECRET_OR_LOG_HITS': secret_hits,
    'MIGRATION_FORBIDDEN_HITS': migration_hits,
    'APP_MODULE_HAS_BUYER_MODULE': 'BuyerModule' in app_module,
    'API_ERROR_HAS_BUYER_CODES': 'BUYER_SESSION_INVALID' in api_error,
}
result['RESULT'] = (
    'PASS'
    if not unexpected
    and not secret_hits
    and not migration_hits
    and result['APP_MODULE_HAS_BUYER_MODULE']
    and result['API_ERROR_HAS_BUYER_CODES']
    else 'FAIL'
)
print(json.dumps(result, ensure_ascii=False, indent=2))
