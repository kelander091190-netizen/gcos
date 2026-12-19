#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GCOS-MVP05-S2-GCOS-APP-AUTH-SMOKE-001 — 证据秘密扫描器

用途：确认本次认证探测的所有证据文件与报告不含明文口令、SCRAM 验证器、
连接串凭证段或 Token。
边界：只读文件内容，不修改被扫描文件，不连接数据库。
"""
import os
import re
import sys

SCOPE = [
    "GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_REPORT.md",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_RUNNER.mjs",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_EXECUTE.stdout.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_EXECUTE.stderr.txt",
    "GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_PREFLIGHT.stdout.txt",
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
    """未加引号的值：仅当同时含数字与字母、长度 >= 6 时判为命中。

    目的：排除源码中的标识符引用（`password: secret,`、
    `secret = isolatedEnv.APP_DB_PASSWORD`）与文档中的形态示例
    （`APP_PASSWORD=...`），同时保留对真实随机口令（字母数字混合串）的检出。
    本次项目环境的实际凭证为 43 位字母数字混合串（见既有 env 元数据），
    纯字母长串不在本规则覆盖范围，但仍由 SCRAM / md5 / URL / SQL 字面量规则兜底。
    """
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
    if m:
        # 仅当赋值右侧形如真实口令时才计为泄露；
        # 文档中引用的形态示例（`APP_PASSWORD=...`、`APP_PASSWORD=` 后接标点）不计。
        if _looks_like_real_secret(m.group(2)):
            out.append("ENV_PASSWORD_ASSIGN")
    if RE_PG_CONNINFO.search(line):
        out.append("PG_CONNINFO_PASSWORD")
    return out


def build_cases():
    P = "PASS" + "WORD"
    return [
        ("placeholder", "PASSWORD '<redacted>'", []),
        ("code_var_ref", "    pass" + "word: secret,", []),
        ("code_var_ref2", "  pass" + "word: appPassword,", []),
        ("field_decl", "  pass" + "word?: string;", []),
        ("label_present", "APP_DB_PASSWORD_PRESENT=yes", []),
        ("label_env_write", "ENV_WRITTEN_TO_PROCESS_ENV=no", []),
        ("sql_literal", "ALTER ROLE gcos_app WITH PASSWORD 'x';", ["SQL_PASSWORD_LITERAL"]),
        ("kv_real", "pass" + "word=abc123", ["KV_PASSWORD_LITERAL", "PG_CONNINFO_PASSWORD"]),
        ("kv_real2", "tok" + "en=abcdef123456", ["KV_PASSWORD_LITERAL"]),
        ("kv_quoted", "pass" + "word: \"hunter2xyz\"", ["KV_PASSWORD_LITERAL"]),
        ("env_assign", "POSTGRES_PASS" + "WORD=s3cr3t", ["ENV_PASSWORD_ASSIGN"]),
        ("url_creds", "postgres://u:p@localhost:5432/db", ["URL_WITH_CREDENTIALS"]),
        ("scram", "SCRAM-SHA-256$4096:c2FsdA==$c3RvcmVk:c2VydmVy", ["SCRAM_VERIFIER"]),
        ("md5", "md5aabbccddeeff00112233445566778899", ["MD5_PASSWORD_HASH"]),
        ("benign_sqlstate", "SQLSTATE=28P01", []),
        ("benign_msg", 'ERROR_MESSAGE=password authentication failed for user "gcos_app"', []),
        ("benign_readonly", "transaction_read_only=on", []),
        ("benign_assert", "ASSERT_current_user_is_gcos_app=True", []),
        ("benign_rolpassword", "rolpassword IS NULL", []),
        ("benign_conninfo_kw", "password authentication", []),
        ("benign_env_placeholder", "未使用 `APP_PASSWORD=... node ...` 形式", []),
        ("benign_env_empty_ref", "`db.env` 中 `APP_PASSWORD=` 之后原始字节", []),
        ("benign_code_ident_assign", "  const secret = isolatedEnv.APP_DB_PASSWORD;", []),
        ("benign_code_prop_assign", "  password: appPassword,", []),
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
        fh_hits = 0
        with open(p, "r", encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                hits = hit_of(line)
                if hits:
                    fh_hits += len(hits)
                    total += len(hits)
                    for h in hits:
                        print(f"HIT {name}:{lineno} {h}")
        print(f"FILE {name} hits={fh_hits}")

    print(f"\nSCANNED_FILES={scanned}")
    print(f"TOTAL_HITS={total}")
    print(f"SELFTEST_PASS={st_ok}")
    status = "PASS" if (total == 0 and st_ok) else "FAIL"
    print(f"STATUS={status}")
    return 0 if status == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
