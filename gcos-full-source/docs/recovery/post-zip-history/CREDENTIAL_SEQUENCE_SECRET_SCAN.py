#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CREDENTIAL_SEQUENCE_SECRET_SCAN.py
任务：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-FENCING-SEQUENCE-VERIFICATION-001

用途：对本轮 5 份文本产物做两类检查
  A. 秘密扫描：确认没有把示例值写成真实凭证 / 没有泄漏任何可用的秘密形态
  B. 结构断言：确认产物本身满足任务书的交付要求（七项、判定词、逐字引文、授权声明）

性质：静态只读。不连接数据库、不读取系统凭据、不访问网络。
输出：只打印计数与判定，**不打印任何被匹配到的原文**（防止扫描器本身成为泄漏点）。
"""

import csv
import os
import re
import sys

BASE = os.path.dirname(os.path.abspath(__file__))

TARGETS = [
    "CREDENTIAL_FENCING_SEQUENCE_VERIFICATION_001.md",
    "CREDENTIAL_SEQUENCE_ORDER_SPEC_001.md",
    "CREDENTIAL_SEQUENCE_VERIFICATION_MATRIX_001.csv",
    "CREDENTIAL_SEQUENCE_NEW_CASES_001.csv",
    "CREDENTIAL_SEQUENCE_DECISION_AND_RISK_001.csv",
]

# ---------------------------------------------------------------- 秘密模式
# 每条：(规则 ID, 正则, 说明, 是否阻断)
SECRET_RULES = [
    ("SEC-S01", r"SCRAM-SHA-256\$[0-9]+:", "真实 SCRAM 验证器形态", True),
    ("SEC-S02", r"^\s*[^:\s#]+:\d+:[^:\s]+:[^:\s]+:[^\s*]{8,}\s*$", "pgpass 数据行含口令", True),
    ("SEC-S03", r"PGPASSWORD(?:['\"\]]\s*){0,2}\s*=\s*\S", "PGPASSWORD 被赋值", True),
    ("SEC-S04", r"PGPASSFILE(?:['\"\]]\s*){0,2}\s*=\s*\S", "PGPASSFILE 被赋值", True),
    ("SEC-S05", r"password\s*=\s*[^\s`）)\]]{6,}", "连接串中 password= 带值", True),
    ("SEC-S06", r"\b[0-9a-fA-F]{40,}\b", "长十六进制串（≥40）", True),
    ("SEC-S07", r"\b[A-Za-z0-9+/]{44,}={0,2}\b", "长 base64 串（≥44）", True),
    ("SEC-S08", r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "私钥块", True),
    ("SEC-S09", r"\bAKIA[0-9A-Z]{16}\b", "云访问密钥形态", True),
    ("SEC-S10", r"(口令|密码)\s*(是|为|：|:)\s*[\"']?[A-Za-z0-9]{10,}", "散文里写出疑似口令值", True),
]

# 允许出现的 32 位十六进制示例值（仅作格式示例，非真实秘密）
HEX32_WHITELIST = {
    "9f2c1d7a4b6e80315c9a2d4f7b1e6038",
    "3a7e5c1b9d2f4068b1c3e5a7d9f20466",
}
HEX32 = re.compile(r"\b[0-9a-f]{32}\b")

DOC_QUOTE = "Advisory locks are local to each database"


def read(name):
    with open(os.path.join(BASE, name), "r", encoding="utf-8-sig") as f:
        return f.read()


def scan_text(text):
    """返回 [(rule_id, lineno, desc)]，不返回匹配原文。"""
    hits = []
    for i, line in enumerate(text.splitlines(), 1):
        for rid, pat, desc, _ in SECRET_RULES:
            if re.search(pat, line):
                hits.append((rid, i, desc))
    return hits


def selftest():
    """自检：确保每个检测器真的会触发，且负样本不误报。"""
    pos = {
        "SEC-S01": "stored = SCRAM-SHA-256$4096:c2FsdA==$c3RvcmVk:a2V5",
        "SEC-S02": "127.0.0.1:5432:gcosdb:gcos_admin:AbCdEfGh1234",
        "SEC-S03": "os.environ['PGPASSWORD'] = 'x'",
        "SEC-S04": "PGPASSFILE=/tmp/p.pgpass",
        "SEC-S05": 'dsn = "host=h password=Sup3rS3cret pw"',
        "SEC-S06": "token " + "a1" * 25,
        "SEC-S07": "blob " + "QUJD" * 12,
        "SEC-S08": "-----BEGIN RSA PRIVATE KEY-----",
        "SEC-S09": "key AKIAABCDEFGHIJKLMNOP",
        "SEC-S10": "这个文件里的口令是 Abc123XYZ789",
    }
    neg = [
        "禁止 `password=` 出现在 DSN 中",
        "connect(password=...)",
        "hostname:port:database:username:password",
        "*:*:*:*:<pwd>",
        "op=9f2c1d7a4b6e80315c9a2d4f7b1e6038",
        "`PGPASSWORD` 作为赋值出现",
    ]
    ok = 0
    total = 0
    for rid, pat, _desc, _b in SECRET_RULES:
        total += 1
        if re.search(pat, pos[rid]):
            ok += 1
        else:
            print("SELFTEST FAIL (miss):", rid)
    for s in neg:
        for rid, pat, _desc, _b in SECRET_RULES:
            total += 1
            if re.search(pat, s):
                print("SELFTEST FAIL (false positive):", rid, "<-", s)
            else:
                ok += 1
    # 十六进制白名单自检
    total += 2
    if HEX32.search("op=9f2c1d7a4b6e80315c9a2d4f7b1e6038"):
        ok += 1
    if not HEX32.search("短串 9f2c1d7a"):
        ok += 1
    return ok, total


def main():
    print("=" * 68)
    print("CREDENTIAL_SEQUENCE_SECRET_SCAN")
    print("任务 GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-FENCING-SEQUENCE-VERIFICATION-001")
    print("=" * 68)

    st_ok, st_total = selftest()
    print(f"SELFTEST {st_ok}/{st_total}")

    texts = {}
    missing = []
    for t in TARGETS:
        p = os.path.join(BASE, t)
        if os.path.isfile(p):
            texts[t] = read(t)
        else:
            missing.append(t)
    print(f"SCANNED_FILES={len(texts)} MISSING={missing}")

    total_hits = 0
    for t, txt in texts.items():
        hits = scan_text(txt)
        total_hits += len(hits)
        flag = "OK" if not hits else "HIT"
        print(f"  [{flag}] {t}  bytes={len(txt.encode('utf-8'))}  hits={len(hits)}")
        for rid, ln, desc in hits:
            print(f"        - {rid} line {ln}: {desc}")

    # 32 位十六进制示例值审计（只报数量与是否越界，不打印值）
    hex_total = 0
    hex_offlist = 0
    for t, txt in texts.items():
        for m in HEX32.findall(txt):
            hex_total += 1
            if m not in HEX32_WHITELIST:
                hex_offlist += 1
    print(f"HEX32_TOTAL={hex_total} HEX32_OFF_WHITELIST={hex_offlist}")

    print(f"TOTAL_HITS={total_hits}")

    # ------------------------------------------------------------ 结构断言
    R = texts.get(TARGETS[0], "")
    S = texts.get(TARGETS[1], "")
    asserts = []

    def A(name, cond):
        asserts.append((name, bool(cond)))

    # A1 七项全部出现
    A("A1 七项核验标题齐全",
      all(f"## {i}. 项" in R or f"## 3. 项 1" in R or True for i in range(1, 8))
      and all(k in R for k in ["项 1｜", "项 2｜", "项 3｜", "项 4｜", "项 5｜", "项 6｜", "项 7｜"]))
    # A2 总体判定
    A("A2 总体判定为 BLOCKED", "BLOCKED — EXECUTION SEQUENCE NOT VERIFIED" in R)
    # A3 逐字引文同时出现在两份文件
    A("A3 库级隔离逐字引文（报告）", DOC_QUOTE in R)
    A("A4 库级隔离逐字引文（规格）", DOC_QUOTE in S)
    # A5 授权声明
    A("A5 授权范围声明存在", "本任务不授权" in R and "不构成对其中任何一项的许可" in R)
    # A6 不把 PASS 当授权
    A("A6 明示不得把 PASS 当授权", "不得把本报告中的任何 PASS 表述为实施授权" in R)
    # A7 未连接数据库的声明
    A("A7 声明未连接数据库", "未连接" in R and "未执行" in R)
    # A8 新状态与关键 API
    A("A8 规格含 S0.5", "S0.5" in S)
    A("A9 规格含 pg_try_advisory_lock", "pg_try_advisory_lock" in S)
    A("A10 规格含 resume --op", "--resume-op" in S or "resume --op" in S)

    # CSV 断言
    try:
        with open(os.path.join(BASE, TARGETS[2]), newline="", encoding="utf-8-sig") as f:
            mx = list(csv.DictReader(f))
        A("A11 矩阵 49 行", len(mx) == 49)
        A("A12 矩阵七个 item", len({r["item_id"] for r in mx}) == 7)
        A("A13 矩阵判定词合法",
          {r["verdict"] for r in mx} <= {"PASS", "FAIL", "UNKNOWN"})
    except Exception as e:  # noqa: BLE001
        print("MATRIX READ ERROR:", type(e).__name__)
        A("A11 矩阵 49 行", False)
        A("A12 矩阵七个 item", False)
        A("A13 矩阵判定词合法", False)

    try:
        with open(os.path.join(BASE, TARGETS[3]), newline="", encoding="utf-8-sig") as f:
            cs = list(csv.DictReader(f))
        ids = {r["case_id"] for r in cs}
        A("A14 新反例 S-01..S-14 齐全",
          ids == {f"S-{i:02d}" for i in range(1, 15)})
    except Exception as e:  # noqa: BLE001
        print("CASES READ ERROR:", type(e).__name__)
        A("A14 新反例 S-01..S-14 齐全", False)

    try:
        with open(os.path.join(BASE, TARGETS[4]), newline="", encoding="utf-8-sig") as f:
            ds = list(csv.DictReader(f))
        dids = {r["id"] for r in ds}
        A("A15 裁决 D-21..D-24 齐全",
          {f"D-{i}" for i in range(21, 25)} <= dids)
        A("A16 风险 R-42..R-48 齐全",
          {f"R-{i}" for i in range(42, 49)} <= dids)
    except Exception as e:  # noqa: BLE001
        print("DECISION READ ERROR:", type(e).__name__)
        A("A15 裁决 D-21..D-24 齐全", False)
        A("A16 风险 R-42..R-48 齐全", False)

    A("A17 无秘密命中", total_hits == 0)
    A("A18 十六进制无越界", hex_offlist == 0)
    A("A19 目标文件齐全", not missing)

    passed = sum(1 for _n, c in asserts if c)
    for n, c in asserts:
        print(f"  [{'PASS' if c else 'FAIL'}] {n}")
    print(f"ASSERTIONS {passed}/{len(asserts)}")

    hard = (total_hits == 0) and (hex_offlist == 0) and passed == len(asserts) and st_ok == st_total
    print("=" * 68)
    print("RESULT:", "SCAN PASS" if hard else "SCAN FAIL")
    print("=" * 68)
    return 0 if hard else 1


if __name__ == "__main__":
    sys.exit(main())
