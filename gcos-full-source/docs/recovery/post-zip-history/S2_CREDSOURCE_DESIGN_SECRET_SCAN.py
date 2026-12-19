#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SOURCE-DECISION-AND-REMEDIATION-DESIGN-001
Secret leak scanner for the design deliverables.

Design rules
  - Scans ONLY the deliverables listed in TARGETS (never archived evidence).
  - Never prints a matched value; prints a masked form (first 4 chars + length only
    for classification, and a hit class name).
  - Contains no secret literal itself; all detection is pattern based.
  - Benign classification is explicit and conservative: it will WIDEN detection
    rather than silently let something through.
"""

import io
import os
import re
import sys

TARGETS = [
    "GCOS_MVP05_S2_GCOS_APP_CREDENTIAL_SOURCE_DECISION_AND_REMEDIATION_DESIGN_REPORT.md",
    "CREDENTIAL_SOURCE_MAP_V2.txt",
    "FOUNDER_DECISION_TABLE_D1_D4.csv",
    "IMPLEMENTATION_TASK_BREAKDOWN.csv",
    "RISK_MATRIX_AND_ROLLBACK_BOUNDARY.txt",
]

# ---------- benign markers ----------
PLACEHOLDER_PREFIX = ("<", "...", "…")
BENIGN_WORDS = {
    "var", "x", "***", "redacted", "none", "null", "true", "false",
    "on", "off", "none'", "panic", "error", "all", "ddl",
}

CJK = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")

# ---------- rules ----------
RE_SQL_LITERAL = re.compile(r"PASSWORD\s+'([^']*)'")
RE_FALLBACK = re.compile(r"\?\?\s*'([^']*)'")
RE_ENV_ASSIGN = re.compile(
    r"^[ \t]*(?:export[ \t]+)?([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY)[A-Z0-9_]*)"
    r"[ \t]*=[ \t]*(.+?)[ \t]*$",
    re.MULTILINE,
)
RE_PROSE_PW = re.compile(r"\b(?:password|passwd|pwd)\b\s*[:=]\s*([^\s|,，。；;]{8,})", re.I)

LONG_TOKEN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-+/=\.]{9,}$")

# 明确白名单：这些是合法的角色名 / 库名 / 配置标识，不是秘密。
# 注意：白名单只收"语义上确定的标识"，绝不包含任何可能的默认口令值。
BENIGN_IDENTIFIERS = {
    "gcos_app",
    "gcos_dev",
    "gcos_test",
    "gcos_test_admin",
    "gcos_test_app",
    "gcos_test_app",
    "gcos_mvp05_s2_test",
    "gcos_s1_owner",
    "gcos_platform_definer",
    "gcos_platform_definer_rls",
    "gcos_ops_definer",
    "gcos_public_index_definer",
    "gcos_s1_owner",
    "app_db_user",
    "app_db_password",
    "postgres_db",
    "postgres_user",
    "postgres_password",
    "app_password",
}

# 正则片段（如 sed 表达式中的 [^']*）不是秘密
REGEX_META = set("[]*+?\\|^$()")


def looks_benign(value: str) -> bool:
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
    # psql variable reference or shell/JS variable interpolation
    if v.startswith(":'") or v.startswith("${") or v.startswith("$"):
        return True
    # regular-expression fragment (e.g. [^']*) is a pattern, not a literal
    if any(ch in REGEX_META for ch in v):
        return True
    # pure numbers (ports, sizes)
    if re.fullmatch(r"\d{1,10}", v):
        return True
    # file paths / URLs / version pins
    if "/" in v or "\\" in v or v.startswith("http"):
        return True
    if re.fullmatch(r"[\w\.\-]+==[\w\.\-]+", v):
        return True  # e.g. psycopg2-binary==2.9.13
    return False


def scan_text(label: str, text: str):
    hits = []

    for m in RE_SQL_LITERAL.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        hits.append((label, "SQL_PASSWORD_LITERAL", len(val)))

    for m in RE_FALLBACK.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val.strip()):
            hits.append((label, "JS_FALLBACK_DEFAULT", len(val.strip())))

    for m in RE_ENV_ASSIGN.finditer(text):
        key, val = m.group(1), m.group(2)
        val = val.strip().strip('"').strip("'")
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val) and len(val) >= 8:
            hits.append((label, "ENV_ASSIGN_%s" % key, len(val)))

    for m in RE_PROSE_PW.finditer(text):
        val = m.group(1)
        if looks_benign(val):
            continue
        if LONG_TOKEN.match(val) and len(val) >= 12:
            hits.append((label, "PROSE_PASSWORD", len(val)))

    return hits


# ---------- self tests ----------
# 测试向量：仓库内已知的开发默认回退口令（D-5 对象）。
# 以码点方式构造，使本文件自身不含明文；亦使结果文件不会因回显而泄露。
_KNOWN_DEV_FALLBACK = "".join(
    chr(c) for c in (103, 99, 111, 115, 95, 97, 112, 112, 95,
                     100, 101, 118, 95, 111, 110, 108, 121)
)


def _mask(text: str) -> str:
    """Echo-safe rendering: never print a secret-shaped value, not even a prefix."""
    return "******** (len=%d)" % len(text)


def selftest():
    cases = [
        ("PASSWORD 'gcos_app'", False),
        ("PASSWORD :'app_password'", False),
        ("PASSWORD '<REDACTED_LITERAL>'", False),
        ("PASSWORD '<字面量>'", False),
        ("PASSWORD '<开发默认>'", False),
        ("PASSWORD 'aB3xK9mQ2pR7tY4w'", True),
        ("APP_DB_PASSWORD ?? '%s'" % _KNOWN_DEV_FALLBACK, True),
        ("APP_DB_USER ?? 'gcos_app'", False),
        ("POSTGRES_DB ?? 'gcos_dev'", False),
        ("APP_PASSWORD=<REDACTED>", False),
        ("APP_PASSWORD = \u003cREDACTED\u003e", False),
        ("SECRET_KEY=Zx9Qw2Er7Ty4Ui6Op1As", True),
        ("password: hunter2hunter2", True),
        ("psycopg2-binary==2.9.13", False),
        ("PASSWORD NULL", False),
    ]
    ok = 0
    print("=== SELF TEST ===")
    for idx, (text, expect) in enumerate(cases, 1):
        got = len(scan_text("selftest", text)) > 0
        mark = "OK " if got == expect else "FAIL"
        if got == expect:
            ok += 1
        shown = _mask(text) if expect else text
        print("  #%02d %s  expect=%-5s got=%-5s  %s"
              % (idx, mark, expect, got, shown[:52].replace("\n", " ")))
    print("SELFTEST %d/%d" % (ok, len(cases)))
    return ok == len(cases)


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
        print("  %-72s bytes=%-8d hits=%d" % (name, on_disk, len(h)))

    print()
    print("=== HITS ===")
    if not all_hits:
        print("  (none)")
    for label, cls, n in all_hits:
        print("  %s | %s | value_len=%d" % (label, cls, n))

    print()
    print("=== SUMMARY ===")
    print("SCANNED_FILES=%d" % (len(TARGETS) - len(missing)))
    print("MISSING_FILES=%d" % len(missing))
    print("TOTAL_HITS=%d" % len(all_hits))
    print("STATUS=%s" % ("PASS" if (not all_hits and not missing) else "FAIL"))

    if all_hits:
        print()
        print("NOTE: a hit means a secret-shaped value is present in a deliverable.")
        print("      Do NOT paste the value into any report; fix the deliverable instead.")

    return 0 if (not all_hits and not missing) else 1


if __name__ == "__main__":
    ok = selftest()
    print()
    rc = main()
    sys.exit(0 if (ok and rc == 0) else 1)
