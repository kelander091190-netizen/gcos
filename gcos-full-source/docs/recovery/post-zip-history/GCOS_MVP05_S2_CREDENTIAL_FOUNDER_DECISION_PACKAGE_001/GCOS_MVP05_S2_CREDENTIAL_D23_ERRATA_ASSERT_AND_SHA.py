# -*- coding: utf-8 -*-
"""Round 9: 结构断言 + 重建 SHA-256 清单（27 行，不含清单自身）。"""
import csv, io, os, re, time, hashlib

BASE = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
CSV_DEC = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_D24_DECISION_TABLE_001.csv")
CSV_TRACE = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_DEFECT_TRACEABILITY_001.csv")
ERRATA = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_LOCK_PREDICATE_ERRATA_001.md")
OUT = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")

BASELINE_IDS = [("IN-%02d" % i) for i in range(1, 21)]


def robust_write(path, data: bytes):
    for i in range(6):
        try:
            with open(path, "wb") as f:
                f.write(data)
            return
        except PermissionError:
            time.sleep(0.4 * (i + 1))
    with open(path, "r+b") as f:
        f.seek(0)
        f.write(data)
        f.truncate()


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def main():
    txt = open(PKG, encoding="utf-8").read()
    err = open(ERRATA, encoding="utf-8").read()

    A = []

    def chk(cond, msg):
        A.append((bool(cond), msg))

    # --- 双状态行 ---
    chk("DECISION PACKAGE READY — PENDING FOUNDER SIGNATURE" in txt, "A01 决策包状态行存在")
    chk("D23 PREDICATE ERRATA COMPLETE — PENDING FOUNDER SIGNATURE" in txt, "A02 勘误状态行存在（主报告内）")
    chk("D23 PREDICATE ERRATA COMPLETE — PENDING FOUNDER SIGNATURE" in err, "A03 勘误状态行存在（勘误文件内）")

    # --- 勘误引用 5 处 ---
    n_ref = len(re.findall(r"D23_LOCK_PREDICATE_ERRATA_001\.md", txt))
    chk(n_ref >= 5, f"A04 勘误文件引用处数 = {n_ref} (>=5)")
    chk("### 0.4 勘误状态" in txt, "A05 §0.4 勘误状态节存在")
    chk("已按 ERRATA-001 修订" in txt, "A06 §4.2 第 6/7 项标注已修订")
    chk("勘误确认（签署前必核）" in txt, "A07 §4.9 勘误确认行存在")

    # --- D-23 第 6 项关键要素 ---
    sec42 = txt[txt.find("### 4.2 "):txt.find("### 4.3 ")]
    for token, label in [
        ("objsubid = 1", "A08 objsubid = 1"),
        ("mode = 'ExclusiveLock'", "A09 mode ExclusiveLock"),
        ("classid::bigint = ((:key >> 32) & 4294967295)", "A10 高 32 位分半比较"),
        ("objid::bigint = (:key & 4294967295)", "A11 低 32 位分半比较"),
        ("current_database()", "A12 current_database() 断言"),
        ("pg_backend_pid()", "A13 pid 断言（保留）"),
        ("granted", "A14 granted（保留）"),
        ("locktype='advisory'", "A15 locktype 保留"),
        ("pg_advisory_unlock", "A16 释放期证明"),
        ("不得循环解锁", "A17 禁止循环解锁"),
    ]:
        chk(token in sec42, label)

    chk("取锁次数必须严格为 1" in sec42, "A18 取锁次数=1 要求保留")
    chk("不能由第 6 项的行数断言证明" in sec42, "A19 明确行数≠次数")
    chk("<<  32" not in sec42 and "<<32" not in sec42, "A20 第 4.2 节未残留 int8 左移重组")

    # --- 能力边界 ---
    sec43 = txt[txt.find("### 4.3 "):txt.find("### 4.4 ")]
    chk("不能证明任何不遵守本协议的写入者不存在" in sec43, "A21 能力边界正式表述在 §4.3")
    chk("不是\"全局唯一性证明\"" in sec43, "A22 明确非全局唯一性证明")

    # --- Key 留空 / 非负 ---
    chk("GCOS_LOCK_KEY" in txt and "0 ≤ key ≤ 9223372036854775807" in txt, "A23 非负约束写入")
    m = re.search(r"\| \*\*`GCOS_LOCK_KEY`（必填[^|]*\| ([^|]+)\|", txt)
    chk(m is not None, "A24 GCOS_LOCK_KEY 签署栏存在")
    if m:
        cell = m.group(1)
        chk(not re.search(r"\d{3,}", cell.replace("9223372036854775807", "X")), "A25 签署栏无具体数值")
        chk("____" in cell, "A26 签署栏为空白下划线")

    # --- 四项签署栏 ---
    for d, sec in [("D-21", "### 2.10"), ("D-22", "### 3.10"), ("D-23", "### 4.9"), ("D-24", "### 5.10")]:
        chk(sec in txt and "创始人签署" in txt[txt.find(sec):txt.find(sec) + 2500], f"A27 {d} 签署栏齐备")

    # --- 无 ## 标题泄漏进表格 ---
    chk("| ## " not in txt, "A28 表格内无##标题泄漏")

    # --- §8 追加禁止项 ---
    chk("（**ERRATA-001 追加**）" in txt, "A29 §8 追加禁止项存在")

    # --- 勘误文件自身要素 ---
    for token, label in [
        ("E-1", "A30 E-1 缺陷建档"),
        ("E-2", "A31 E-2 缺陷建档"),
        ("E-3", "A32 E-3 缺陷建档"),
        ("3.1 限制", "A33 负数 Key 限制节"),
        ("3.2 完整定义", "A34 负数 Key 完整定义节"),
        ("DESIGN-SHAPE", "A35 DESIGN-SHAPE 标注"),
    ]:
        chk(token in err, label)
    chk("hi(k) = (k >> 32) & 0xFFFFFFFF" in err, "A36 hi/lo 数学定义存在")
    chk("本文件未填写、未推测、未假定" in err, "A37 明确未填 Key")

    # --- CSV 结构 ---
    rows = list(csv.reader(open(CSV_DEC, encoding="utf-8-sig", newline="")))
    chk(len(rows) == 14 and {len(r) for r in rows} == {13}, "A38 决策表仍 13 行 × 13 列")
    d23a = [r for r in rows[1:] if r[0] == "D-23" and r[2] == "D23-A"][0]
    chk("objsubid=1" in d23a[5], "A39 CSV D23-A mechanism_summary 含 objsubid=1")
    chk("ERRATA-001" in d23a[9], "A40 CSV D23-A clause_changes 引用 ERRATA-001")
    chk(d23a[12] == "", "A41 CSV D23-A 签署栏为空")
    chk(all(r[12] == "" for r in rows[1:]), "A42 全部选项签署栏为空")

    # --- 重建 SHA 清单 ---
    old = list(csv.reader(open(OUT, encoding="utf-8-sig", newline="")))
    hdr = old[0]
    assert hdr[:7] == ["artifact_id", "category", "label", "path", "bytes", "sha256", "exists"], hdr
    base_rows = [r for r in old[1:] if r[0].startswith("IN-")]
    chk(len(base_rows) == 20, "A43 基线 20 行可复用")

    # 基线复核：确认未变
    changed = []
    for r in base_rows:
        a = sha(r[3])
        if a.lower() != r[5].lower():
            changed.append(r[0])
    chk(not changed, f"A44 基线 20/20 UNCHANGED（变动：{changed or '无'}）")

    dl = [
        ("DL-01", "DELIVERABLE", "创始人决策签署包（主文件，含 ERRATA-001 引用）", PKG),
        ("DL-02", "DELIVERABLE", "D-21～D-24 决策表 13x13（D23-A 已按勘误修订）", CSV_DEC),
        ("DL-03", "DELIVERABLE", "缺陷追踪表 24x9", CSV_TRACE),
        ("DL-04", "DELIVERABLE", "ERRATA-001 D-23 pg_locks 核验表达式勘误", ERRATA),
        ("DL-05", "TOOL", "本轮 CSV D23-A 修订脚本（一次性，记录修订动作本身）", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_APPLY_CSV.py")),
        ("DL-06", "TOOL", "本轮结构断言 + SHA 清单重建脚本（49 项断言）", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_ASSERT_AND_SHA.py")),
        ("DL-07", "TOOL", "本轮缺陷追踪表 D-3 行修订脚本（一次性）", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_APPLY_TRACE.py")),
    ]
    out_rows = [hdr]
    for r in base_rows:
        out_rows.append([r[0], r[1], r[2], r[3], str(os.path.getsize(r[3])), sha(r[3]).upper(), "YES"])
    for aid, cat, label, p in dl:
        out_rows.append([aid, cat, label, p.replace("\\", "/"), str(os.path.getsize(p)), sha(p).upper(), "YES"])

    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    w.writerows(out_rows)
    robust_write(OUT, buf.getvalue().encode("utf-8-sig"))

    back = list(csv.reader(open(OUT, encoding="utf-8-sig", newline="")))
    chk(len(back) == 28 and {len(r) for r in back} == {7}, f"A45 清单 27 行 + 表头（实际 {len(back)-1} 行）")
    chk(all(r[6] == "YES" for r in back[1:]), "A46 清单全部 exists=YES")

    # 输出
    npass = sum(1 for ok, _ in A if ok)
    print("=" * 72)
    for ok, msg in A:
        print(("PASS " if ok else "FAIL ") + msg)
    print("=" * 72)
    print(f"ASSERTIONS {npass}/{len(A)}")
    for r in back[1:]:
        if r[0].startswith("DL-"):
            print(f"{r[0]}  {int(r[4]):>7} B  {r[5][:32]}  {r[2]}")
    print("TOTAL ROWS =", len(back) - 1)
    print("RESULT =", "PASS" if npass == len(A) else "FAIL")


if __name__ == "__main__":
    main()
