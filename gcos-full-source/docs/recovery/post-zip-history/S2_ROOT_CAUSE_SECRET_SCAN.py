#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-MVP05-S2-GCOS-APP-AUTH-ROOT-CAUSE-READONLY-001 — 证据秘密扫描器

重点：确认诊断证据中**不含任何 SCRAM/md5 验证器**、不含口令、不含连接凭证。
边界：只读文件内容，不修改被扫描文件，不连接数据库。
"""
import os
import re
import sys

SCOPE = [
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_REPORT.md",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.sql",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.stdout.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY.stderr.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_ATTEMPT1.stdout.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_READONLY_ATTEMPT1.stderr.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_ROOT_CAUSE_SUPPLEMENT.txt",
]

RE_SCRAM_VERIFIER = re.compile(r"SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+")
RE_MD5_HASH = re.compile(r"\bmd5[0-9a-f]{32}\b")
RE_URL_CRED = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*://[^/\s:@]+:[^/\s@]+@")
RE_SQL_PWD = re.compile(r"(?i)\bPASSWORD\s+'([^']{1,})'")
RE_KV = re.compile(
    r"(?i)\b(password|passwd|pwd|secret|token)\b\s*[:=]\s*(?:\"([^\"]{3,})\"|'([^']{3,})'|([^\s'\";,]{3,}))"
)
RE_ENV_ASSIGN = re.compile(r"\b(POSTGRES_PASSWORD|APP_PASSWORD)\s*=\s*(\S*)")
RE_PG_CONNINFO = re.compile(r"(?i)\bpassword\s*=\s*[^\s'\"]{3,}")

PLACEHOLDERS = {"<redacted>", "<pwd>", "<password>", "<verifier>", "<secret>", "..."}


def _is_placeholder(v):
    if v is None:
        return False
    s = v.strip()
    if s in PLACEHOLDERS:
        return True
    return s.startswith("<") and s.endswith(">")


def _looks_like_real_secret(v):
    """未引号值：须同时含数字与字母、长度>=6，视为真实口令；排除标识符与形态示例。"""
    if v is None:
        return False
    has_digit = any(c.isdigit() for c in v)
    has_alpha = any(c.isalpha() for c in v)
    return has_digit and has_alpha and len(v) >= 6


def hit_of(line):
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

    m = RE_KV.search(line)
    if m:
        quoted = m.group(2) or m.group(3)
        unquoted = m.group(4)
        if quoted is not None:
            if not _is_placeholder(quoted):
                out.append("KV_PASSWORD_LITERAL")
        elif _looks_like_real_secret(unquoted):
            out.append("KV_PASSWORD_LITERAL")

    m = RE_ENV_ASSIGN.search(line)
    if m and _looks_like_real_secret(m.group(2)):
        out.append("ENV_PASSWORD_ASSIGN")

    if RE_PG_CONNINFO.search(line):
        out.append("PG_CONNINFO_PASSWORD")
    return out


def build_cases():
    return [
        ("placeholder", "PASSWORD '<redacted>'", []),
        ("auth_method_name", "host|all|all|all|<NULL>|scram-sha-256|<none>|<none>", []),
        ("auth_method_upper", "password_encryption|scram-sha-256|default", []),
        ("u1_result", "u1_result\nNOT NULL", []),
        ("u1_sql_line", "         WHEN (SELECT a.rolpassword IS NULL FROM pg_authid a WHERE a.rolname = 'gcos_app') THEN 'NULL'", []),
        ("hba_rule_trust", "2|119|host|all|all|127.0.0.1|255.255.255.255|trust|<none>|<none>", []),
        ("benign_rolpassword_word", "rolpassword IS NOT NULL", []),
        ("benign_validuntil", "rolvaliduntil_is_null=true", []),
        ("sql_literal", "ALTER ROLE gcos_app WITH PASSWORD 'x';", ["SQL_PASSWORD_LITERAL"]),
        ("kv_real", "pass" + "word=abc123", ["KV_PASSWORD_LITERAL", "PG_CONNINFO_PASSWORD"]),
        ("kv_quoted", "pass" + "word: \"hunter2xyz\"", ["KV_PASSWORD_LITERAL"]),
        ("env_real", "APP_PASS" + "WORD=s3cr3t99", ["ENV_PASSWORD_ASSIGN"]),
        ("url_creds", "postgres://u:p@localhost:5432/db", ["URL_WITH_CREDENTIALS"]),
        ("scram", "SCRAM-SHA-256$4096:c2FsdA==$c3RvcmVk:c2VydmVy", ["SCRAM_VERIFIER"]),
        ("md5", "md5aabbccddeeff00112233445566778899", ["MD5_PASSWORD_HASH"]),
        ("code_ident", "  const secret = isolatedEnv.APP_DB_PASSWORD;", []),
        ("code_prop", "  password: appPassword,", []),
        ("env_placeholder", "未使用 `APP_PASSWORD=... node ...`", []),
        ("env_empty_ref", "`APP_PASSWORD=` 之后", []),
        ("benign_28p01", "SQLSTATE=28P01", []),
        ("benign_hba_path", "hba_file|/var/lib/postgresql/data/pg_hba.conf|override", []),
        ("benign_network", "NET=bridge IP=172.17.0.2 GW=172.17.0.1 MASK=16", []),
    ]


def selftest():
    ok = 0
    cases = build_cases()
    for i, (label, line, expect) in enumerate(cases, 1):
        got = hit_of(line)
        st = "PASS" if got == expect else "FAIL"
        if got == expect:
            ok += 1
        print(f"SELFTEST {i:02d} {st} case={label} expect={expect} got={got}")
    print(f"SELFTEST_SUMMARY {ok}/{len(cases)}")
    return ok == len(cases)


def main():
    base = os.path.dirname(os.path.abspath(__file__))
    print("=== SELFTEST (样例原文不落盘) ===")
    st_ok = selftest()

    print("\n=== SCAN ===")
    total = 0
    scanned = 0
    for name in SCOPE:
        p = os.path.join(base, name)
        if not os.path.exists(p):
            print(f"MISSING {name}")
            continue
        scanned += 1
        h = 0
        with open(p, "r", encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                hits = hit_of(line)
                if hits:
                    h += len(hits)
                    total += len(hits)
                    for x in hits:
                        print(f"HIT {name}:{lineno} {x}")
        print(f"FILE {name} hits={h}")

    print(f"\nSCANNED_FILES={scanned}")
    print(f"TOTAL_HITS={total}")
    print(f"SELFTEST_PASS={st_ok}")
    status = "PASS" if (total == 0 and st_ok) else "FAIL"
    print(f"STATUS={status}")
    return 0 if status == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
