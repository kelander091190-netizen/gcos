#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
S2A_SECRET_SCAN.py
任务: GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-S2A-TECHNICAL-VERIFICATION-001

只读扫描本任务 4 份交付物，判断是否包含"真实秘密"（明文口令 / 可用验证器）。
原则:
  - 只输出 文件:行号:类别，绝不输出命中内容（避免二次泄露）。
  - 占位符（含 < > 包裹、REDACTED、... ）一律判为良性。
  - 判定从严：任何形似真实验证器/哈希/赋值的串，均报 hit。
"""
import os
import re
import sys

FILES = [
    "GCOS_MVP05_S2_S2A_TECHNICAL_VERIFICATION_REPORT.md",
    "S2A_COMMAND_FLOW_SPEC.md",
    "S2A_SECURITY_RISK_MATRIX.md",
    "GCOS_APP_CREDENTIAL_SYNC_IMPLEMENTATION_DRAFT.md",
    "S2A_SOURCE_EVIDENCE_INDEX.txt",
]

# 真实 SCRAM 验证器: SCRAM-SHA-256$<iter>:<salt_b64>$<StoredKey_b64>:<ServerKey_b64>
RE_SCRAM = re.compile(r"SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]{8,}\$[A-Za-z0-9+/=]{8,}:[A-Za-z0-9+/=]{8,}")
RE_MD5 = re.compile(r"\bmd5[0-9a-f]{32}\b")
RE_SQL_PWD = re.compile(r"PASSWORD\s+'([^']*)'")
RE_ENV = re.compile(r"\b(APP_PASSWORD|APP_DB_PASSWORD)\s*=\s*(\S+)")

BENIGN_TOKENS = ("<", ">", "REDACTED", "...", "…", "__", "$APP_PASSWORD", "${APP_PASSWORD}")


def benign(s: str) -> bool:
    if s is None:
        return True
    t = s.strip()
    if t == "":
        return True
    for tok in BENIGN_TOKENS:
        if tok in t:
            return True
    # 纯标识符/变量引用视为良性（如 $ADMIN_USER）
    if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", t) and t.upper() in (
        "NULL", "SCRAM-SHA-256", "MD5", "ON", "OFF",
    ):
        return True
    return False


def main() -> int:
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
                if RE_SCRAM.search(line):
                    hits.append((name, lineno, "REAL_SCRAM_VERIFIER"))
                    continue
                if RE_MD5.search(line):
                    hits.append((name, lineno, "MD5_HASH_LITERAL"))
                    continue
                m = RE_SQL_PWD.search(line)
                if m and not benign(m.group(1)):
                    hits.append((name, lineno, "SQL_PASSWORD_LITERAL"))
                    continue
                m = RE_ENV.search(line)
                if m and not benign(m.group(2)):
                    hits.append((name, lineno, "ENV_SECRET_ASSIGN"))

    print("SCAN_SCOPE=SCOPE-A (this task's new deliverables + source evidence index)")
    print("SCANNED_FILES=%d" % scanned)
    print("TOTAL_HITS=%d" % len(hits))
    for name, lineno, cat in hits:
        print("HIT %s:%d %s" % (name, lineno, cat))
    # 值一律不输出
    if hits:
        print("STATUS=FAIL")
        return 1
    print("STATUS=PASS")
    print("NEW_INTRODUCED_HITS=0")
    return 0


if __name__ == "__main__":
    sys.exit(main())
