#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
S2B_SECRET_SCAN.py
任务: GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2B-TECHNICAL-VERIFICATION-001

只读扫描本轮交付物, 判断是否含"真实秘密"(明文口令 / 可用验证器)。
原则:
  - 只输出 文件:行号:类别, 绝不输出命中内容(避免二次泄露)。
  - 占位符(含 < > 包裹 / REDACTED / ... / %s)一律判为良性。
  - 判定从严。

用法:
  python S2B_SECRET_SCAN.py            # 扫描交付物
  python S2B_SECRET_SCAN.py --selftest # 用合成样本验证扫描器有判别力
"""
import os
import re
import sys

FILES = [
    "GCOS_MVP05_S2_S2B_TECHNICAL_VERIFICATION_REPORT.md",
    "S2B_LIBPQ_VERIFIER_DESIGN.md",
    "S2B_SECRET_TRANSPORT_SPEC.md",
    "S2B_SECURITY_RISK_MATRIX.md",
    "GCOS_APP_CREDENTIAL_SYNC_IMPLEMENTATION_DRAFT_S2B.md",
    "S2B_SOURCE_EVIDENCE_INDEX.txt",
]

# 真实 SCRAM 验证器: SCRAM-SHA-256$<iter>:<salt_b64>$<StoredKey_b64>:<ServerKey_b64>
RE_SCRAM = re.compile(r"SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]{8,}\$[A-Za-z0-9+/=]{8,}:[A-Za-z0-9+/=]{8,}")
RE_MD5 = re.compile(r"\bmd5[0-9a-f]{32}\b")
RE_SQL_PWD = re.compile(r"PASSWORD\s+'([^']*)'")
RE_ENV = re.compile(r"\b(APP_PASSWORD|APP_DB_PASSWORD)\s*=\s*(\S+)")

BENIGN_TOKENS = ("<", ">", "REDACTED", "...", "…", "%s", "%d", "__", "$APP_PASSWORD", "${APP_PASSWORD}")


def benign(s):
    if s is None:
        return True
    t = s.strip()
    if t == "":
        return True
    for tok in BENIGN_TOKENS:
        if tok in t:
            return True
    return False


def hit_of(text):
    """返回命中的类别名, 未命中返回 None。供扫描与自测共用, 保证口径一致。"""
    if RE_SCRAM.search(text):
        return "REAL_SCRAM_VERIFIER"
    if RE_MD5.search(text):
        return "MD5_HASH_LITERAL"
    m = RE_SQL_PWD.search(text)
    if m and not benign(m.group(1)):
        return "SQL_PASSWORD_LITERAL"
    m = RE_ENV.search(text)
    if m and not benign(m.group(2)):
        return "ENV_SECRET_ASSIGN"
    return None


def selftest():
    cases = [
        # (样本, 期望是否命中)
        ("SCRAM-SHA-256$4096:AAAAAAAAAAAAAAAAAAAAAA==$" + "B" * 43 + "=:" + "C" * 43 + "=", True),
        ("md5" + "0123456789abcdef" * 2, True),
        ("ALTER ROLE gcos_app WITH PASSWORD 'hunter2';", True),
        ("ALTER ROLE gcos_app WITH PASSWORD '<验证器>';", False),
        ("SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>", False),
        ("SCRAM-SHA-256$%d:%s$%s:%s", False),
        ('^SCRAM-SHA-256\\$[1-9][0-9]{0,8}:[A-Za-z0-9+/]{22}==\\$[A-Za-z0-9+/]{43}=:'
         '[A-Za-z0-9+/]{43}=$', False),
        ("APP_PASSWORD=<REDACTED>", False),
        ("APP_PASSWORD=$APP_PASSWORD", False),
    ]
    ok = 0
    for text, expect in cases:
        got = hit_of(text) is not None
        good = (got == expect)
        ok += 1 if good else 0
        print("SELFTEST %-8s expect_hit=%s got_hit=%s cat=%s" %
              ("OK" if good else "MISMATCH", expect, got, hit_of(text)))
    print("SELFTEST_RESULT=%d/%d %s" % (ok, len(cases), "PASS" if ok == len(cases) else "FAIL"))
    return 0 if ok == len(cases) else 1


def scan():
    base = os.path.dirname(os.path.abspath(__file__))
    hits = []
    scanned = 0
    for name in FILES:
        path = os.path.join(base, name)
        if not os.path.isfile(path):
            print("MISSING_FILE: %s" % name)
            return 2
        scanned += 1
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                cat = hit_of(line)
                if cat:
                    hits.append((name, lineno, cat))
    print("SCAN_SCOPE=SCOPE-A (this task's new deliverables + source evidence index)")
    print("SCANNED_FILES=%d" % scanned)
    print("TOTAL_HITS=%d" % len(hits))
    for name, lineno, cat in hits:
        print("HIT %s:%d %s" % (name, lineno, cat))
    if hits:
        print("STATUS=FAIL")
        return 1
    print("STATUS=PASS")
    print("NEW_INTRODUCED_HITS=0")
    return 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(selftest())
    sys.exit(scan())
