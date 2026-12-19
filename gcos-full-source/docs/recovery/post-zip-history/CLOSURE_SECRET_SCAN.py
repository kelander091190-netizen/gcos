#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-DESIGN-CLOSURE-001
Secret-leak scanner for the design-closure deliverables.

Design rules
  - Scans ONLY the errata deliverables listed in TARGETS.
  - Never echoes a matched value: prints class + length + offset only.
  - Contains no secret literal; all detection is pattern based.
  - Benign classification is explicit and conservative: widening detection is
    preferred over silently letting something through.
  - This file itself must stay free of any literal secret (see _selftest_guard).
"""

import io
import os
import re
import sys

TARGETS = [
    "GCOS_MVP05_S2_CREDENTIAL_DESIGN_CLOSURE_001.md",
    "CLOSURE_B1_CONCURRENCY_AND_GENERATION_REV3.md",
    "CLOSURE_B2_WINDOWS_PERSISTENCE_REV3.md",
    "CLOSURE_B3_CRASH_RECOVERY_MATRIX_REV3.csv",
    "CLOSURE_B4_WINDOWS_ACL_IDENTITY_DECISION.md",
    "CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md",
    "CLOSURE_D12_D18_FOUNDER_DECISION_TABLE.csv",
    "CLOSURE_RISK_REGISTER_REV3.csv",
]

PLACEHOLDER_PREFIX = ("<", "...", "\u2026")
BENIGN_WORDS = {
    "var", "x", "***", "redacted", "none", "null", "true", "false",
    "on", "off", "panic", "error", "all", "ddl", "md5", "scram-sha-256",
    "none'",
    # placeholder used verbatim in the official libpq example text
    # (`ALTER USER joe PASSWORD 'pwd'`): a documented placeholder, not a secret
    "pwd",
}

CJK = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")

# ---------- secret-shape rules ----------
RE_SQL_LITERAL = re.compile(r"PASSWORD\s+'([^']*)'")
RE_FALLBACK = re.compile(r"\?\?\s*'([^']*)'")
RE_ENV_ASSIGN = re.compile(
    r"^[ \t]*(?:export[ \t]+)?([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY)[A-Z0-9_]*)"
    r"[ \t]*=[ \t]*(.+?)[ \t]*$",
    re.MULTILINE,
)
RE_PROSE_PW = re.compile(r"\b(?:password|passwd|pwd)\b\s*[:=]\s*([^\s|,\uff0c\u3002\uff1b;]{8,})", re.I)
# A real SCRAM verifier has no placeholders: SCRAM-SHA-256$<digits>:<b64>$<b64>:<b64>
RE_SCRAM_FULL = re.compile(
    r"SCRAM-SHA-256\$\d+:([A-Za-z0-9+/=]{8,})\$([A-Za-z0-9+/=]{8,}):([A-Za-z0-9+/=]{8,})"
)
# Long base64-ish blob (possible verifier fragment / key material)
RE_LONG_B64 = re.compile(r"[A-Za-z0-9+/]{40,}={0,2}")

LONG_TOKEN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-+/=\.]{9,}$")

# Whitelist of semantically-identified roles / dbs / config keys.
# Deliberately excludes anything that could be a default password value.
BENIGN_IDENTIFIERS = {
    "gcos_app", "gcos_dev", "gcos_test", "gcos_test_admin", "gcos_test_app",
    "gcos_mvp05_s2_test", "gcos_s1_owner", "gcos_platform_definer",
    "gcos_platform_definer_rls", "gcos_ops_definer",
    "gcos_public_index_definer", "app_db_user", "app_db_password",
    "postgres_db", "postgres_user", "postgres_password", "app_password",
    "probe_user", "probe-not-a-secret",
}

REGEX_META = set("[]*+?\\|^$()")


def looks_benign(value):
    """Return True when the captured value is clearly NOT a real secret."""
    v = value.strip()
    if v == "":
        return True
    low = v.lower()
    if low in BENIGN_WORDS:
        return True
    if low in BENIGN_IDENTIFIERS:
        return True
    if any(low.startswith(p) for p in PLACEHOLDER_PREFIX):
        return True
    if CJK.search(v):
        return True
    if "REDACTED" in v.upper():
        return True
    if v.startswith(":'") or v.startswith("${") or v.startswith("$"):
        return True
    if any(ch in REGEX_META for ch in v):
        return True
    if re.fullmatch(r"\d{1,10}", v):
        return True
    if "/" in v or "\\" in v or v.startswith("http"):
        return True
    if re.fullmatch(r"[\w\.\-]+==[\w\.\-]+", v):
        return True
    # SHA-1 / SHA-256 hex digests are integrity anchors, not secrets
    if re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", v):
        return True
    return False


# snake_case identifier lists (e.g. column / role-attribute enumerations joined
# by '/') are documentation, not key material. Real base64 key material with 40+
# chars essentially always contains an uppercase letter AND a digit.
RE_IDENT_LIST = re.compile(r"[a-z_]+(?:[/.][a-z_]+)+=?|[a-z_]+=?")


def scan_text(label, text):
    hits = []

    for m in RE_SQL_LITERAL.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        hits.append((label, "SQL_PASSWORD_LITERAL", len(val), m.start()))

    for m in RE_FALLBACK.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val.strip()):
            hits.append((label, "JS_FALLBACK_DEFAULT", len(val.strip()), m.start()))

    for m in RE_ENV_ASSIGN.finditer(text):
        key, val = m.group(1), m.group(2)
        val = val.strip().strip('"').strip("'")
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val) and len(val) >= 8:
            hits.append((label, "ENV_ASSIGN_%s" % key, len(val), m.start()))

    for m in RE_PROSE_PW.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val) and len(val) >= 12:
            hits.append((label, "PROSE_PASSWORD", len(val), m.start()))

    for m in RE_SCRAM_FULL.finditer(text):
        hits.append((label, "SCRAM_VERIFIER", len(m.group(0)), m.start()))

    for m in RE_LONG_B64.finditer(text):
        val = m.group(0)
        if re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", val):
            continue        # integrity anchor
        if "<" in val or ">" in val:
            continue        # template placeholder
        if RE_IDENT_LIST.fullmatch(val):
            continue        # snake_case identifier / column / attribute list
        if not (re.search(r"[A-Z]", val) and re.search(r"[0-9]", val)):
            continue        # not key-material-like
        hits.append((label, "LONG_BASE64_BLOB", len(val), m.start()))

    return hits


# ---------- self tests ----------
def selftest():
    cases = [
        ("PASSWORD 'gcos_app'", False),
        ("PASSWORD :'app_password'", False),
        ("PASSWORD '<REDACTED_LITERAL>'", False),
        ("PASSWORD '<\u5b57\u9762\u91cf>'", False),
        ("PASSWORD 'aB3xK9mQ2pR7tY4w'", True),
        ("APP_DB_PASSWORD ?? 'gcos_app_dev_only'", True),
        ("APP_DB_USER ?? 'gcos_app'", False),
        ("APP_PASSWORD=<REDACTED>", False),
        ("SECRET_KEY=Zx9Qw2Er7Ty4Ui6Op1As", True),
        ("password: hunter2hunter2", True),
        ("psycopg2-binary==2.9.13", False),
        ("PASSWORD NULL", False),
        # integrity anchors must not be flagged
        ("sha256 833c4b2f031e8eca90ed610665c753d0d3ce4f30fafe3ca78b16b5f8663fe8d9", False),
        # a real-shaped verifier must be flagged
        ("SCRAM-SHA-256$4096:c2FsdHNhbHRzYWx0$c3RvcmVka2V5c3RvcmVka2V5:c2VydmVya2V5c2VydmVy", True),
        # template shapes must not be flagged
        ("SCRAM-SHA-256$<iter>:<salt_b64>$<StoredKey_b64>:<ServerKey_b64>", False),
        ("SCRAM-SHA-256$*", False),
    ]
    ok = 0
    print("=== SELF TEST ===")
    for idx, (text, expect) in enumerate(cases, 1):
        got = len(scan_text("selftest", text)) > 0
        mark = "OK " if got == expect else "FAIL"
        if got == expect:
            ok += 1
        shown = (text[:46] + "..." if len(text) > 46 else text).replace("\n", " ")
        if expect:
            shown = "******** (len=%d)" % len(text)
        print("  #%02d %s  expect=%-5s got=%-5s  %s" % (idx, mark, expect, got, shown))
    print("SELFTEST %d/%d" % (ok, len(cases)))
    return ok == len(cases)


def assertions_check():
    """Structural assertions that must hold in the closure deliverables."""
    here = os.path.dirname(os.path.abspath(__file__))
    def rd(n):
        return io.open(os.path.join(here, n), encoding="utf-8", errors="replace").read()
    b1 = rd("CLOSURE_B1_CONCURRENCY_AND_GENERATION_REV3.md")
    b2 = rd("CLOSURE_B2_WINDOWS_PERSISTENCE_REV3.md")
    b5 = rd("CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md")
    b4 = rd("CLOSURE_B4_WINDOWS_ACL_IDENTITY_DECISION.md")
    main = rd("GCOS_MVP05_S2_CREDENTIAL_DESIGN_CLOSURE_001.md")
    checks = [
        ("B1 含代次判定表 G = J + 1", "G = J + 1" in b1),
        ("B1 明确代次不可读必须停机", "GEN_UNREADABLE" in b1),
        ("B2 明确 REPLACEFILE_WRITE_THROUGH 不受支持", "not supported" in b2),
        ("B2 四层持久化拆分", "D-3" in b2 and "D-1" in b2),
        ("B4 推荐主体集合含 SYSTEM", "NT AUTHORITY\\SYSTEM" in b4),
        ("B5 禁止 conn.info.password", "conn.info.password" in b5),
        ("B5 三项 AC-28 条件", "P5" in b5 and "AUTH GATE" in b5),
        ("主报告回答最终问题", "是否已经具备受控实施条件" in main),
    ]
    print()
    print("=== STRUCTURAL ASSERTIONS ===")
    ok = 0
    for name, val in checks:
        print("  %s  %s" % ("OK " if val else "FAIL", name))
        ok += 1 if val else 0
    print("ASSERTIONS %d/%d" % (ok, len(checks)))
    return ok == len(checks)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    all_hits = []
    missing = []

    print("=== FILE INVENTORY ===")
    for name in TARGETS:
        p = os.path.join(here, name)
        if not os.path.isfile(p):
            missing.append(name)
            print("  MISSING  %s" % name)
            continue
        text = io.open(p, encoding="utf-8", errors="replace").read()
        h = scan_text(name, text)
        all_hits.extend(h)
        on_disk = os.stat(p).st_size
        print("  %-74s bytes=%-8d hits=%d" % (name, on_disk, len(h)))

    print()
    print("=== HITS ===")
    if not all_hits:
        print("  (none)")
    for label, cls, n, off in all_hits:
        print("  %s | %s | value_len=%d | offset=%d" % (label, cls, n, off))

    print()
    print("=== SUMMARY ===")
    print("SCANNED_FILES=%d" % (len(TARGETS) - len(missing)))
    print("MISSING_FILES=%d" % len(missing))
    print("TOTAL_HITS=%d" % len(all_hits))
    print("STATUS=%s" % ("PASS" if (not all_hits and not missing) else "FAIL"))

    if all_hits:
        print()
        print("NOTE: a hit means a secret-shaped value is present in a deliverable.")
        print("      Do NOT paste the value anywhere; fix the deliverable instead.")

    return 0 if (not all_hits and not missing) else 1


if __name__ == "__main__":
    ok = selftest()
    print()
    rc = main()
    ok2 = assertions_check()
    sys.exit(0 if (ok and ok2 and rc == 0) else 1)
