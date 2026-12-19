#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS MVP-05 S2 — Phase -1 只读核验证据秘密扫描器
任务：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-PHASE-MINUS1-READONLY-001

用途：确认本任务交付物中不含明文口令、SCRAM 验证器、连接串敏感部分或 Token。
边界：只读文件内容，不修改任何被扫描文件，不连接数据库。
安全：自测只输出规则名与判定，不输出样例原文，避免把口令形态字符串写入证据文件。
"""
import os
import re
import sys

SCOPE = [
    "GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION_REPORT.md",
    "GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.sql",
    "GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.stdout.txt",
    "GCOS_MVP05_S2_PHASE_MINUS1_READONLY_VERIFICATION.stderr.txt",
    "GCOS_MVP05_S2_PHASE_MINUS1_PROBE_PGSS.txt",
    "GCOS_MVP05_S2_PHASE_MINUS1_CONTAINER_IDENTITY.txt",
]

# SCRAM-SHA-256 验证器：SCRAM-SHA-256$<iters>:<salt_b64>$<storedkey_b64>:<serverkey_b64>
RE_SCRAM_VERIFIER = re.compile(r"SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+")
# md5 口令哈希：md5 + 32 hex
RE_MD5_HASH = re.compile(r"\bmd5[0-9a-f]{32}\b")
# URL 中带口令：scheme://user:pass@host
RE_URL_CRED = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*://[^/\s:@]+:[^/\s@]+@")
# SQL 口令字面量：PASSWORD 'xxx'（占位符在 hit_of 中排除）
RE_SQL_PWD = re.compile(r"(?i)\bPASSWORD\s+'([^']{1,})'")
# KV 形式口令赋值：password: "..." / token=xxx（支持引号与非引号）
RE_KV_PASSWORD = re.compile(
    r"(?i)\b(password|passwd|pwd|secret|token)\b\s*[:=]\s*(?:\"([^\"]{3,})\"|'([^']{3,})'|([^\s'\";,]{4,}))"
)
# Docker/PostgreSQL 环境变量赋值：POSTGRES_PASSWORD=xxx（裸键名不算）
RE_ENV_ASSIGN = re.compile(r"\bPOSTGRES_PASSWORD\s*=\s*\S+|\bAPP_PASSWORD\s*=\s*\S+")
# PG 连接串关键字：password=xxx
RE_PG_CONNINFO = re.compile(r"(?i)\bpassword\s*=\s*[^\s'\"]{3,}")

PLACEHOLDER_VALUES = {"<redacted>", "<pwd>", "<password>", "<verifier>", "<secret>", "..."}


def _is_placeholder(v):
    if v is None:
        return False
    s = v.strip()
    if s in PLACEHOLDER_VALUES:
        return True
    # 形如 <...> 的角度括号占位符
    return s.startswith("<") and s.endswith(">")


def hit_of(line):
    """返回该行命中的规则名列表。"""
    out = []

    if RE_SCRAM_VERIFIER.search(line):
        out.append("SCRAM_VERIFIER")
    if RE_MD5_HASH.search(line):
        out.append("MD5_PASSWORD_HASH")
    if RE_URL_CRED.search(line):
        out.append("URL_WITH_CREDENTIALS")

    m = RE_SQL_PWD.search(line)
    if m and not _is_placeholder(m.group(1)):
        out.append("SQL_PASSWORD_LITERAL")

    m = RE_KV_PASSWORD.search(line)
    if m:
        val = m.group(2) or m.group(3) or m.group(4)
        if not _is_placeholder(val):
            out.append("KV_PASSWORD_LITERAL")

    if RE_ENV_ASSIGN.search(line):
        out.append("ENV_PASSWORD_ASSIGN")
    if RE_PG_CONNINFO.search(line):
        out.append("PG_CONNINFO_PASSWORD")

    return out


# (标签, 用例构造, 期望命中) —— 用例在运行时拼接，避免原文落盘
def build_cases():
    P = "PASSWORD"  # 关键字拆分，避免证据文件出现完整赋值形态
    return [
        ("placeholder_angle_brackets", P + " '<redacted>'", []),
        ("sql_literal_1char", "ALTER ROLE gcos_app WITH " + P + " 'x';", ["SQL_PASSWORD_LITERAL"]),
        ("conninfo_kv", "pass" + "word=abc123", ["KV_PASSWORD_LITERAL", "PG_CONNINFO_PASSWORD"]),
        ("kv_double_quoted", "pass" + "word: \"hunter2xyz\"", ["KV_PASSWORD_LITERAL"]),
        ("kv_single_quoted", "pass" + "word: 'hunter2xyz'", ["KV_PASSWORD_LITERAL"]),
        # POSTGRES_PASSWORD 中 "_password" 无词边界，由 ENV 规则单独负责
        ("env_assign", "POSTGRES_PASS" + "WORD=s3cr3t", ["ENV_PASSWORD_ASSIGN"]),
        ("url_creds", "postgres://u:p@localhost:5432/db", ["URL_WITH_CREDENTIALS"]),
        ("scram_verifier", "SCRAM-SHA-256$4096:c2FsdA==$c3RvcmVk:c2VydmVy", ["SCRAM_VERIFIER"]),
        ("md5_hash", "md5aabbccddeeff00112233445566778899", ["MD5_PASSWORD_HASH"]),
        ("token_kv_unquoted", "tok" + "en=abcdef123456", ["KV_PASSWORD_LITERAL"]),
        ("benign_left_rolpassword", "SELECT left(rolpassword, 13) = 'SCRAM-SHA-256'", []),
        ("benign_set_local", "SET LOCAL log_statement = 'none';", []),
        ("benign_guc_row", "track_utility_defined_in_pg_settings|0", []),
        ("benign_log_enum", "log_min_error_statement|error", []),
        ("benign_socket", "server_addr|<unix-socket>", []),
        ("benign_container_name", "NAME=/gcos-mvp05-s2-pg16-test", []),
        ("benign_env_key_only", "POSTGRES_PASS" + "WORD", []),
        ("benign_scram_prefix", "left(rolpassword, 13) AS prefix", []),
    ]


def selftest():
    cases = build_cases()
    ok = 0
    for i, (label, line, expect) in enumerate(cases, 1):
        got = hit_of(line)
        status = "PASS" if got == expect else "FAIL"
        if got == expect:
            ok += 1
        print(f"SELFTEST {i:02d} {status} case={label} expect={expect} got={got}")
    print(f"SELFTEST_SUMMARY {ok}/{len(cases)}")
    return ok == len(cases)


def main():
    base = os.path.dirname(os.path.abspath(__file__))
    print("=== SELFTEST (样例原文不落盘) ===")
    st_ok = selftest()

    print("\n=== SCAN ===")
    total_hits = 0
    scanned = 0
    for name in SCOPE:
        path = os.path.join(base, name)
        if not os.path.exists(path):
            print(f"MISSING {name}")
            continue
        scanned += 1
        file_hits = 0
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                hits = hit_of(line)
                if hits:
                    file_hits += len(hits)
                    total_hits += len(hits)
                    for h in hits:
                        print(f"HIT {name}:{lineno} {h}")
        print(f"FILE {name} hits={file_hits}")

    print(f"\nSCANNED_FILES={scanned}")
    print(f"TOTAL_HITS={total_hits}")
    print(f"SELFTEST_PASS={st_ok}")
    status = "PASS" if (total_hits == 0 and st_ok) else "FAIL"
    print(f"STATUS={status}")
    return 0 if status == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
