from pathlib import Path
import csv
import hashlib
import re
import sys

ROOT = Path(
    "<AUTHORITY_WORKSPACE>"
)
HISTORY = ROOT / "docs" / "recovery" / "post-zip-history"
BEFORE = HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_BEFORE"
EVIDENCE = HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_EVIDENCE"

SOURCE_FILES = [
    "apps/api/src/cart/cart.postgres.integration.harness.ts",
    "apps/api/src/cart/cart.postgres.integration.test.ts",
    "apps/api/src/db/test-db.config.ts",
    "apps/api/src/db/test-db.config.test.ts",
]
NEW_FILES = [
    "apps/api/src/cart/cart.postgres.integration.harness.test.ts",
]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def strip_ts_comments(src: str) -> str:
    src = re.sub(r"/\*[\s\S]*?\*/", "", src)
    src = re.sub(r"//[^\n]*", "", src)
    return src


checks = []


def check(name: str, ok: bool, detail: str = "") -> None:
    checks.append((name, bool(ok), detail))


# 1. Before-copy integrity against the recorded baseline CSV.
recorded = {}
with (BEFORE / "BEFORE_SHA256.csv").open(newline="", encoding="utf-8") as fh:
    for row in csv.DictReader(fh):
        recorded[row["path"]] = row["sha256"]
for rel in SOURCE_FILES:
    before_path = BEFORE / rel
    before_rel = str(before_path.relative_to(ROOT)).replace("\\", "/")
    expected = recorded.get(before_rel)
    actual = sha256(before_path) if before_path.exists() else "<missing>"
    check(f"BEFORE copy intact: {rel}", expected == actual, f"expected={expected} actual={actual}")

# 2. After-state SHA inventory.
after_rows = []
for rel in SOURCE_FILES + NEW_FILES:
    path = ROOT / rel
    after_rows.append((rel, sha256(path), path.stat().st_size))
with (EVIDENCE / "AFTER_SHA256.csv").open("w", newline="", encoding="utf-8") as fh:
    writer = csv.writer(fh)
    writer.writerow(["path", "sha256", "bytes"])
    writer.writerows(after_rows)

# 3. public_store_index exact cleanup / residual checks.
harness = (ROOT / SOURCE_FILES[0]).read_text(encoding="utf-8")
harness_code = strip_ts_comments(harness)

check(
    "harness exports exact run-scoped index targets",
    "export function fixtureStoreIndexTargets" in harness_code,
)
check(
    "cleanup deletes public_store_index",
    "DELETE FROM public_store_index WHERE ${PUBLIC_STORE_INDEX_CLEANUP_WHERE}" in harness_code,
)
for needle in [
    "slug = $1 AND tenant_id = $2 AND store_id = $3",
    "slug = $4 AND tenant_id = $5 AND store_id = $6",
    "slug = $7 AND tenant_id = $8 AND store_id = $9",
]:
    check(f"cleanup exact triple: {needle}", needle in harness_code)
cleanup_where_match = re.search(
    r"const PUBLIC_STORE_INDEX_CLEANUP_WHERE = `([\s\S]*?)`;", harness_code
)
cleanup_where = cleanup_where_match.group(1) if cleanup_where_match else ""
check(
    "cleanup WHERE has no broad match operators",
    cleanup_where_match is not None
    and not re.search(r"\b(?:LIKE|ANY|TRUNCATE)\b", cleanup_where),
)
check(
    "no TRUNCATE in executable harness code",
    not re.search(r"\bTRUNCATE\b", harness_code),
)
check(
    "index cleanup precedes store cleanup",
    harness_code.index("DELETE FROM public_store_index")
    < harness_code.index("DELETE FROM store"),
)
check(
    "residual probe reports public_store_index_by_this_run",
    "public_store_index_by_this_run" in harness_code,
)
for needle in [
    "slug = $8 AND tenant_id = $9 AND store_id = $10",
    "slug = $11 AND tenant_id = $12 AND store_id = $13",
    "slug = $14 AND tenant_id = $15 AND store_id = $16",
]:
    check(f"residual exact triple: {needle}", needle in harness_code)

# 4. Integration suite residual assertion + env loader wiring.
integration_test = (ROOT / SOURCE_FILES[1]).read_text(encoding="utf-8")
integration_code = strip_ts_comments(integration_test)
check(
    "integration suite loads TEST_DB_ENV_FILE when provided",
    "loadTestDbEnvFile(envFile)" in integration_code,
)
after_each_match = re.search(
    r"afterEach\(async \(\) => \{([\s\S]*?)\n  \}\);", integration_code
)
after_each = after_each_match.group(1) if after_each_match else ""
check(
    "afterEach probes residual after cleanup",
    "await cleanupFixtures(" in after_each
    and "await detectFixtureResidual(" in after_each
    and after_each.index("await cleanupFixtures(")
    < after_each.index("await detectFixtureResidual("),
)
check(
    "residual assertion fails closed on nonzero",
    "expect(nonzero).toEqual([])" in integration_code,
)

# 5. CRLF/LF env loader safety.
config = (ROOT / SOURCE_FILES[2]).read_text(encoding="utf-8")
config_code = strip_ts_comments(config)
check(
    "loader normalizes CRLF/CR to LF",
    r".replace(/\r\n?/g, '\n')" in config_code,
)
parse_fn_match = re.search(
    r"export function parseTestDbEnvFile\([\s\S]*?\n\}", config_code
)
parse_fn_body = parse_fn_match.group(0) if parse_fn_match else ""
check(
    "loader extracts value without trim",
    "const value = line.slice(separator + 1);" in parse_fn_body
    and "value.trim(" not in parse_fn_body,
)
check(
    "loader never logs",
    "console." not in config_code,
)
check(
    "loader recognizes APP_PASSWORD alias",
    "APP_PASSWORD: 'APP_DB_PASSWORD'" in config_code,
)
check(
    "loader error message excludes path and contents",
    "TEST_DB_ENV_FILE could not be read." in config_code
    and "filePath)" not in config_code,
)

# 6. New pure/mocked harness test must not open a connection.
harness_test = (ROOT / NEW_FILES[0]).read_text(encoding="utf-8")
harness_test_code = strip_ts_comments(harness_test)
check(
    "harness unit test uses fake Pool only",
    "new Pool(" not in harness_test_code and "createHarnessPools(" not in harness_test_code,
)
check(
    "harness unit test covers cleanup ordering",
    "storePosition).toBeGreaterThan(publicIndexPosition)" in harness_test_code,
)

lines = [
    "GCOS-MVP05-S2-T1-T12-HARNESS-CLEANUP-REPAIR-003 STATIC ACCEPTANCE",
    "SCOPE: static source checks only. No PostgreSQL connection, SQL, Migration or T1-T12 execution.",
    "",
]
failed = 0
for name, ok, detail in checks:
    status = "PASS" if ok else "FAIL"
    if not ok:
        failed += 1
    lines.append(f"[{status}] {name}" + (f" | {detail}" if detail else ""))
lines += [
    "",
    f"SUMMARY: {len(checks) - failed} passed, {failed} failed, {len(checks)} total",
    f"FINAL: {'PASS' if failed == 0 else 'FAIL'}",
]
(EVIDENCE / "STATIC_ACCEPTANCE.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines[-4:]))
sys.exit(1 if failed else 0)
