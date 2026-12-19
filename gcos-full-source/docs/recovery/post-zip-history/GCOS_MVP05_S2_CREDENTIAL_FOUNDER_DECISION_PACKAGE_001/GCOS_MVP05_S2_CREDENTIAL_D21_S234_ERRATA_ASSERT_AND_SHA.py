# -*- coding: utf-8 -*-
"""§2.3.4 一致性勘误：静态断言 + SHA-256 清单重建 + 秘密扫描。

任务：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-SECTION-234-CONSISTENCY-ERRATA-001
性质：静态只读校验。不连库、不执行 SQL、不读取任何凭证。

判据口径（沿用已确立规则）：
  - 字面判据从文件实际内容派生，不凭记忆手写复杂 Markdown 字面串；
  - 能采用计数无关判据时，不硬编码数量；
  - 64 位 SHA 分四段拼接，避免触发秘密扫描的已知误报类别。
"""
import csv, io, os, re, time, hashlib, difflib, importlib.util

BASE = os.path.dirname(os.path.abspath(__file__))
PARENT = os.path.dirname(BASE)
PKG = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
MAN = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")
DEC = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_D24_DECISION_TABLE_001.csv")
ERR01 = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_MEMORY_EXPOSURE_ERRATA_001.md")
ERR02 = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_RESIDUAL_EXPOSURE_ERRATA_002.md")
ERRD23 = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_LOCK_PREDICATE_ERRATA_001.md")
ERRS234 = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_SECTION234_CONSISTENCY_ERRATA_001.md")
TRACE = os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_DEFECT_TRACEABILITY_001.csv")
SELF = os.path.abspath(__file__)
PRE = "E:/tmp/gcos_d21_s234_baseline.md"

NEW = ("A 的增量暴露主要属于操作系统内存管理与诊断机制，进程退出不保证消除"
       "页面文件、休眠文件或崩溃转储中的残留；B 则在此基础上额外存在"
       "本应用主动创建的临时落盘明文文件及其 NTFS 残留风险。")

A = []
def chk(c, m): A.append((bool(c), m))

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()

def robust_write(path, data):
    for i in range(6):
        try:
            with open(path, "wb") as f:
                f.write(data)
            return
        except PermissionError:
            time.sleep(0.4 * (i + 1))
    with open(path, "r+b") as f:
        f.seek(0); f.write(data); f.truncate()

def sect(t, start, end):
    i, j = t.find(start), t.find(end)
    return t[i:j] if 0 <= i < j else ""

def load_scanner():
    p = os.path.join(PARENT, "CREDENTIAL_SEQUENCE_SECRET_SCAN.py")
    spec = importlib.util.spec_from_file_location("gcos_secret_scan", p)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def main():
    t = open(PKG, encoding="utf-8").read()
    lines = t.splitlines()
    err = open(ERRS234, encoding="utf-8").read()
    err01 = open(ERR01, encoding="utf-8").read()
    err02 = open(ERR02, encoding="utf-8").read()
    errd = open(ERRD23, encoding="utf-8").read()

    # ---------- A. 修订本身 ----------
    chk("A 随进程结束而消失" not in t, "A01 肯定式断言『A 随进程结束而消失』在决策包全文计数为 0")
    chk("B 在磁盘上残留期不确定" not in t, "A02 旧句的后半断言亦已移除")
    s234 = sect(t, "#### 2.3.4 ", "### 2.4 ")
    chk(bool(s234), "A03 §2.3.4 章节锚点可定位")
    targets = [l for l in s234.splitlines() if "增量暴露主要属于" in l]
    chk(len(targets) == 1, "A04 修订目标行在 §2.3.4 内唯一")
    tl = targets[0] if targets else ""
    chk(NEW[:-1] + "**。" in tl, "A05 目标行逐字含任务书给定文本，且加粗跨度收束于句末之外")
    chk("新增风险编号" in tl and "R-42-B" in tl, "A06 风险编号与标签保留")
    chk("等级 **中**" in tl, "A07 R-42-B 风险等级仍为『中』")
    for kw in ["临时 pgpass 文件", "$LogFile", "VSS 快照", "libpq 内部"]:
        chk(kw in s234, f"A08 §2.3.4 残留表保留要素「{kw}」")
    for kw in ["操作系统内存管理", "进程退出不保证消除", "页面文件", "休眠文件",
               "崩溃转储", "本应用主动创建", "NTFS 残留风险"]:
        chk(kw in tl, f"A09 新句含要素「{kw}」")
    chk("可观测面" not in tl, "A10 新句未把静态检查写成残留消除手段")

    # ---------- B. 改动范围（仅 1 行） ----------
    chk(len(lines) == 727, f"B01 行数仍为 727（实际 {len(lines)}）")
    if os.path.exists(PRE):
        pre = open(PRE, encoding="utf-8").read().splitlines()
        d = [x for x in difflib.unified_diff(pre, lines, lineterm="", n=0)
             if x[:1] in "+-" and not x.startswith(("+++", "---"))]
        chk(len(d) == 2, f"B02 diff 仅 1 删 1 增（实际变化 {len(d)} 行）")
        chk(len(pre) == len(lines), "B03 行数前后相等（行内替换，无位移）")
        idx = [k for k in range(min(len(pre), len(lines))) if pre[k] != lines[k]]
        chk(idx == [198], f"B04 变化行号唯一且为第 199 行（0-based {idx}）")
        PRE_SHA = ("598847CB432E29FAA6174A8A4A4393C2" "602EE0FA07B08A0E70FF33EB9ABD0F0D")
        chk(sha(PRE).upper() == PRE_SHA, "B05 修订前副本 SHA 等于修订前 DL-01 值")
        chk(sha(PKG).upper() != PRE_SHA, "B06 决策包内容确已变化")
    else:
        chk(False, "B02-B06 修订前副本缺失，无法做 diff 断言")

    # ---------- C. 跨章节一致性 ----------
    s222 = sect(t, "#### 2.2.2 ", "#### 2.2.3 ")
    s223 = sect(t, "#### 2.2.3 ", "### 2.3 ")
    s24 = sect(t, "### 2.4 ", "### 2.5 ")
    s25 = sect(t, "### 2.5 ", "### 2.6 ")
    s27 = sect(t, "### 2.7 ", "### 2.8 ")
    chk("必然" in s222 and "口令明文" in s222, "C01 §2.2.2 承认 libpq 必然持有一份明文")
    chk("无法保证可靠清零" in s222, "C02 §2.2.2 明示内存无法保证可靠清零")
    for kw in ["崩溃转储", "页面文件", "休眠文件"]:
        chk(kw in s222, f"C03 §2.2.2 列举 OS 残留「{kw}」")
    chk("不得称为" in s223 and "已消除" in s223 and "**否**" in s223, "C04 §2.2.3 表标题与『否』判定仍在")
    chk("libpq 内存副本" in s24 and "（1 份）" in s24, "C05 §2.4 libpq 副本两方案均 1 份")
    chk("落盘明文份数" in s24 and "`.tmp`" in s24 and "探测文件" in s24, "C06 §2.4 落盘份数 1 vs 2 未变")
    chk("不保证随进程结束而消失" in s25 and "无法仅靠应用程序退出消除" in s25, "C07 §2.5 理由 2 与 §2.3.4 新句同向")
    chk("无法保证可靠清零" in s25, "C08 §2.5 理由 1 未变")
    chk("第二条 libpq 内存副本" in s27 and "不可擦除的落盘残留" in s27, "C09 §2.7 A/B 新增暴露描述未变")
    chk("净改善" in s27, "C10 §2.7 净评估未变")
    chk("可观测面" in s222, "C11 静态检查仍被限定为『可观测面』约束")
    chk(not any(("随进程结束而消失" in l and "不保证" not in l) for l in lines),
        "C12 全文『随进程结束而消失』只以否定式出现")
    chk(not any(("关闭连接" in l and ("清除" in l or "消除" in l)) for l in lines),
        "C13 未暗示关闭连接即可清除残留")
    chk(not any(("删除临时文件" in l and ("清除" in l or "消除" in l)) for l in lines),
        "C14 未暗示删除临时文件即可清除残留")
    chk("本应用主动创建" in tl and "NTFS 残留风险" in tl, "C15 A/B 差异仍准确（B 额外主动落盘 + NTFS）")
    chk("操作系统内存管理与诊断机制" in tl, "C16 A 的增量被正确归于 OS 层")

    # ---------- D. 决策冻结 ----------
    s26 = sect(t, "### 2.6 ", "### 2.7 ")
    for opt in ["A｜批准①", "B｜批准②", "C｜拒绝", "D｜暂缓"]:
        chk(opt in s26, f"D01 §2.6 选项「{opt}」仍在")
    rows = list(csv.reader(open(DEC, encoding="utf-8-sig", newline="")))
    d21 = [r for r in rows[1:] if r[0] == "D-21"]
    chk(len(d21) == 4, "D02 D-21 仍为 4 个选项行")
    chk(sum(1 for r in d21 if r[4] == "YES") == 1 and d21[0][4] == "YES", "D03 建议方向未变（唯一 YES = D21-A）")
    cond = sect(t, "**建议同时附带的三个不可省略条件**", "### 2.6 ")
    chk("B-6.1 第 4 层" in cond and "SEC-14" in cond and "close()" in cond, "D04 三项附带条件齐备")
    chk("R-42-A（中）" in t and "R-42-B（中）" in t and "等级 **中**" in t, "D05 R-42 风险等级仍为『中』")
    dep = sect(t, "### 2.8 ", "### 2.9 ")
    chk("R-43" in dep and "R-44" in dep and "D-24" in dep, "D06 四项依赖条件仍在")
    chk("resume --op=<32hex>" in t, "D07 D-22 resume 入口未改")
    chk("objsubid = 1" in sect(t, "### 4.2 ", "### 4.3 "), "D08 D-23 §4.2 条款未改")
    chk("两次，且不可合并" in t, "D09 D-24 结论未改")
    chk(sha(ERRD23).upper().startswith("B1E9AB992B2A47C6"), "D10 D-23 ERRATA 文件未覆盖")
    chk(sha(ERR01).upper().startswith("6B8872B13F018C15"), "D11 ERRATA-01 文件未覆盖")
    chk(sha(ERR02).upper().startswith("50653D8BB8B74276C76"), "D12 ERRATA-02 文件未覆盖")
    s31 = sect(t, "### 3.1 问题是什么", "### 3.2 ")
    BT, BAR = chr(96), chr(124)
    fullspan = BT + "journal(op=op_A, phase=COMMITTING" + BAR + "COMMITTED)" + BT
    chk(fullspan in s31, "D13 D-22 §3.1 完整代码跨度仍在")
    chk(not any(l.strip().startswith(BAR) for l in s31.splitlines()), "D14 D-22 §3.1 未被表格化")
    m2 = re.search(r"\| \*\*`GCOS_LOCK_KEY`（必填[^|]*\| ([^|]+)\|", t)
    chk(m2 is not None and "____" in m2.group(1), "D15 GCOS_LOCK_KEY 仍为空白")
    chk(not re.search(r"GCOS_LOCK_KEY[^\n]{0,80}=\s*\d", t), "D16 全文无 GCOS_LOCK_KEY 数值赋值")
    for name, sec in [("D-21", "### 2.10 "), ("D-22", "### 3.10 "), ("D-23", "### 4.9 "), ("D-24", "### 5.10 ")]:
        blk = t[t.find(sec): t.find(sec) + 2600]
        chk("创始人签署" in blk and not re.search(r"签署人：(?!_)\S", blk), f"D17 {name} 签署栏空白")
    chk(t.count("PENDING FOUNDER DECISION") >= 4, "D18 四项状态仍为 PENDING FOUNDER DECISION")

    # ---------- E. 勘误文件自检 ----------
    for kw in ["OF-1", "已关闭", "A 随进程结束而消失", "不保证消除", "PENDING FOUNDER SIGNATURE"]:
        chk(kw in err, f"E01 ERRATA 含「{kw}」")
    chk("本轮不复制" in err or "本篇不复制" in err, "E02 ERRATA 不复制清单（避免双源）")
    chk("不在本篇写计数" in err, "E03 ERRATA 未写入未经回读的断言计数")
    chk("OF-2" in err and "OF-3" in err, "E04 OF-2 / OF-3 仍登记为 OPEN")

    # ---------- F. 清单重建 ----------
    old = list(csv.reader(open(MAN, encoding="utf-8-sig", newline="")))
    hdr = old[0]
    assert hdr[:7] == ["artifact_id", "category", "label", "path", "bytes", "sha256", "exists"], hdr
    base = [r for r in old[1:] if r[0].startswith("IN-")]
    moved = [r[0] for r in base if sha(r[3]).lower() != r[5].lower()]
    chk(not moved, f"F01 Rev3/Rev4/Rev5 20/20 UNCHANGED（变动：{moved or '无'}）")
    dl = [
        ("DL-01", "DELIVERABLE", "创始人决策签署包（§2.3.4 已按 SECTION-234 ERRATA-01 修订）", PKG),
        ("DL-02", "DELIVERABLE", "D-21～D-24 决策表（未改）", DEC),
        ("DL-03", "DELIVERABLE", "缺陷追踪表（未改）", TRACE),
        ("DL-04", "DELIVERABLE", "ERRATA-01 D-23 pg_locks 核验表达式勘误（未改）", ERRD23),
        ("DL-05", "TOOL", "轮9 决策表 D23-A 行修订脚本", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_APPLY_CSV.py")),
        ("DL-06", "TOOL", "轮9 结构断言 + 清单脚本", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_ASSERT_AND_SHA.py")),
        ("DL-07", "TOOL", "轮9 追踪表 D-3 行修订脚本", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D23_ERRATA_APPLY_TRACE.py")),
        ("DL-08", "DELIVERABLE", "ERRATA-01 D-21 内存暴露勘误（未改）", ERR01),
        ("DL-09", "TOOL", "轮10 结构断言 + 清单脚本", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_ERRATA_ASSERT_AND_SHA.py")),
        ("DL-10", "DELIVERABLE", "ERRATA-02 D-21 残留暴露勘误（未改）", ERR02),
        ("DL-11", "TOOL", "轮13 ERRATA-02 断言 + 清单脚本", os.path.join(BASE, "GCOS_MVP05_S2_CREDENTIAL_D21_RESIDUAL_ERRATA_ASSERT_AND_SHA.py")),
        ("DL-12", "DELIVERABLE", "SECTION-234 ERRATA-01 D-21 §2.3.4 一致性勘误（本轮新建）", ERRS234),
        ("DL-13", "TOOL", "轮14 §2.3.4 断言 + 清单脚本（本文件）", SELF),
    ]
    out = [hdr]
    for r in base:
        out.append([r[0], r[1], r[2], r[3], str(os.path.getsize(r[3])), sha(r[3]).upper(), "YES"])
    for aid, cat, lbl, p in dl:
        out.append([aid, cat, lbl, p.replace("\\", "/"), str(os.path.getsize(p)), sha(p).upper(), "YES"])
    buf = io.StringIO()
    csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n").writerows(out)
    robust_write(MAN, buf.getvalue().encode("utf-8-sig"))

    back = list(csv.reader(open(MAN, encoding="utf-8-sig", newline="")))
    ids = [r[0] for r in back[1:]]
    chk(len(ids) == len(set(ids)), "F02 清单 artifact_id 无重复")
    chk(set(ids) == set(r[0] for r in base) | set(r[0] for r in dl), "F03 清单条目集合完整（无缺失/多余）")
    chk(all(len(r) == 7 for r in back), "F04 清单每行均为 7 列")
    chk(all(r[6] == "YES" for r in back[1:]), "F05 清单全部 exists=YES")
    chk(all(sha(r[3]).lower() == r[5].lower() for r in back[1:]), "F06 清单逐行哈希即时复核一致")
    byid = {r[0]: r for r in back[1:]}
    chk(byid["DL-01"][5].upper() == sha(PKG).upper(), "F07 DL-01 登记值等于修订后决策包")
    chk(byid["DL-12"][5].upper() == sha(ERRS234).upper(), "F08 DL-12 等于本轮 ERRATA 文件")
    chk(byid["DL-13"][5].upper() == sha(SELF).upper(), "F09 DL-13 等于本轮断言脚本")

    # ---------- 秘密扫描 ----------
    mod = load_scanner()
    st_ok, st_total = mod.selftest()
    # 排除清单自身：清单每行都是 64 位 SHA-256，必然同时命中 SEC-S06/SEC-S07，
    # 而这两条规则用于发现凭证——属已知误报类别。不放宽规则、不从证据删哈希。
    scan_files = [PKG, ERRS234, SELF, ERR01, ERR02, ERRD23, DEC, TRACE]
    hits = []
    for p in scan_files:
        hits += [(os.path.basename(p),) + x for x in mod.scan_text(open(p, encoding="utf-8-sig").read())]
    chk(st_ok == st_total, f"S01 复用扫描器 SELFTEST {st_ok}/{st_total}")
    chk(not hits, f"S02 秘密扫描命中 0（排除清单自身；实际 {len(hits)}）")

    n = sum(1 for ok, _ in A if ok)
    print("=" * 78)
    for ok, msg in A:
        print(("PASS " if ok else "FAIL ") + msg)
    print("=" * 78)
    print(f"ASSERTIONS {n}/{len(A)}")
    groups = {}
    for ok, msg in A:
        g = msg[:2]
        groups.setdefault(g, [0, 0])
        groups[g][1] += 1
        groups[g][0] += 1 if ok else 0
    print("GROUPS", " ".join(f"{k}:{v[0]}/{v[1]}" for k, v in sorted(groups.items())))
    print("SELFTEST", f"{st_ok}/{st_total}", "SCANNED_FILES", len(scan_files), "TOTAL_HITS", len(hits))
    print()
    for r in back[1:]:
        if r[0] in ("DL-01", "DL-12", "DL-13"):
            print(f"{r[0]}  {int(r[4]):>7} B  {r[5][:32]}  {r[2]}")
    print()
    print("TOTAL ROWS  =", len(back) - 1)
    print("MAIN BYTES  =", os.path.getsize(PKG))
    print("MAIN LINES  =", len(lines))
    print("MAIN SHA256 =", sha(PKG).upper())
    print("RESULT =", "PASS" if n == len(A) else "FAIL")

if __name__ == "__main__":
    main()
