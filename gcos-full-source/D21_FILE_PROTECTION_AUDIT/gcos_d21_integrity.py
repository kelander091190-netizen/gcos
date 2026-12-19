# -*- coding: utf-8 -*-
"""D-21 决策包文件完整性保护：写前门禁 / 写后结构检查 / 受控发布 / 恢复 / 审计。

授权：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001
      GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001
边界：只处理主文件、DL-01（仅经受控发布）、本脚本新增的工作副本/候选/恢复/审计文件。
      不连库、不执行 SQL、不修改任何 ERRATA/Rev3/Rev4/Rev5、不改编辑器/插件/系统配置。
      transition-baseline 是显式例外：仅在旧基线门禁、指定两处差异、完整结构检查全部通过后，
      才允许用 --confirm 发布本次明确批准的 OF-2/OF-3 草案；普通 publish 语义不变。

判据口径：所有预期文本/结构均从实际文件（reference）派生，不凭记忆手写长串。
"""
import argparse, csv, datetime, hashlib, json, os, re, shutil, stat, sys

TASK = "GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001"
TRANSITION_TASK = "GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001"
ROOT = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.join(os.path.dirname(ROOT),
                   "docs", "recovery", "post-zip-history",
                   "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001")
MAIN = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
MANIFEST = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")
WORK = os.path.join(ROOT, "work", os.path.basename(MAIN))
APPROVED_WORK = os.path.join(
    ROOT, "work",
    "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001_PROPOSED_OF2_OF3.md")
STAGING = os.path.join(ROOT, "staging")
RECOVERY = os.path.join(ROOT, "recovery")
AUDIT = os.path.join(ROOT, "audit", "INTEGRITY_AUDIT.ndjson")
CAND_MAIN = os.path.join(STAGING, "candidate_main.md")
CAND_MAN = os.path.join(STAGING, "candidate_SHA256.csv")

EXIT_OK, EXIT_FAIL, EXIT_STOP = 0, 1, 2


def sha_bytes(b):
    return hashlib.sha256(b).hexdigest().upper()


def sha(p):
    with open(p, "rb") as f:
        return sha_bytes(f.read())


def attrs(p):
    try:
        return int(os.stat(p).st_file_attributes)
    except Exception:
        return -1


def is_readonly(p):
    try:
        return bool(os.stat(p).st_file_attributes & stat.FILE_ATTRIBUTE_READONLY)
    except Exception:
        return False


def set_readonly(p, ro=True):
    if ro:
        os.chmod(p, stat.S_IREAD)
    else:
        os.chmod(p, stat.S_IWRITE | stat.S_IREAD)


def audit(operation, target_file="", sha_before="", sha_after="",
          check_result="", publish_result="", recovery_result="", note="",
          task_id=None):
    rec = {
        "task_id": task_id or TASK,
        "at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "operation": operation,
        "target_file": target_file,
        "sha_before": sha_before,
        "sha_after": sha_after,
        "check_result": check_result,
        "publish_result": publish_result,
        "recovery_result": recovery_result,
        "note": note,
    }
    # 环境约束（2026-11-30 实测）：新建文件首次写入后即被外部进程持有，
    # 第二次 open(..., "a") 必然 PermissionError（与 backup_log.ndjson 同型）。
    # 因此采用"每条记录一个不可变文件"：只以 'x' 独占创建，绝不覆盖、绝不清理。
    # 这是目录级追加式账本，满足"不得静默覆盖或自动清理历史记录"。
    adir = os.path.dirname(AUDIT)
    os.makedirs(adir, exist_ok=True)
    n = len([f for f in os.listdir(adir) if f.startswith("AUDIT_")]) + 1
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    path = os.path.join(adir, f"AUDIT_{n:04d}_{operation}_{stamp}.json")
    with open(path, "x", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return rec


def read_manifest(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    hdr = rows[0]
    idx = {name: i for i, name in enumerate(hdr)}
    byid = {r[idx["artifact_id"]]: r for r in rows[1:]}
    return hdr, byid, rows


def dl01_of(byid, hdr):
    r = byid["DL-01"]
    return r[hdr.index("sha256")], r[hdr.index("bytes")]


def sect(t, start, end):
    i, j = t.find(start), t.find(end)
    return t[i:j] if 0 <= i < j else ""


def check_structure(target, reference, require_identity=True):
    """返回 (ok, [(name, pass, detail), ...])；预期全部从 reference 派生。

    require_identity=True（默认，供 check/publish 使用）：SHA/字节/行必须与参照一致。
    require_identity=False（仅 transition-baseline 使用）：不把"与旧基线同字节"误当结构判据，
    但 SHA 必须已改变、字节可因两处授权文本而变化、行数仍必须与参照一致；
    其余全部结构检查（章节、表格、转义、D-22 §3.1、签署栏、GCOS_LOCK_KEY）不降级、不跳过。
    """
    with open(target, "rb") as f:
        tb = f.read()
    with open(reference, "rb") as f:
        rb = f.read()
    t = tb.decode("utf-8")
    r = rb.decode("utf-8")
    tl, rl = t.splitlines(), r.splitlines()
    out = []

    def add(name, ok, detail=""):
        out.append((name, bool(ok), detail))

    if require_identity:
        add("SHA-256 与参照一致", sha_bytes(tb) == sha_bytes(rb))
        add("字节数与参照一致", len(tb) == len(rb), f"{len(tb)}/{len(rb)}")
    else:
        add("SHA-256 已相对参照改变（受控转换）", sha_bytes(tb) != sha_bytes(rb),
            f"{sha_bytes(tb)[:16]}... != {sha_bytes(rb)[:16]}...")
        add("字节数变化已登记（不设固定值）", len(tb) != len(rb), f"{len(tb)}/{len(rb)}")
    add("行数与参照一致", len(tl) == len(rl), f"{len(tl)}/{len(rl)}")

    # 章节锚点：从参照文件实际抽取
    anchors = [l for l in rl if re.match(r"^#{3,4} \d", l)]
    missing = [a for a in anchors if a not in tl]
    add("章节锚点齐全", bool(anchors) and not missing, f"参照 {len(anchors)} 个，缺 {len(missing)}")

    # 表格结构：分隔行数量从参照派生
    sep = re.compile(r"^\|\s*[-:| ]+\|\s*$")
    rsep = [l for l in rl if sep.match(l)]
    tsep = [l for l in tl if sep.match(l)]
    add("表格分隔行数量与参照一致", len(rsep) == len(tsep), f"{len(tsep)}/{len(rsep)}")

    empty_hdr = re.compile(r"^\|\s*\|\s*\|\s*\n\|[-: |]+\|\s*$", re.M)
    add("空表头表格数不超过参照", len(empty_hdr.findall(t)) <= len(empty_hdr.findall(r)),
        f"{len(empty_hdr.findall(t))}/{len(empty_hdr.findall(r))}")

    # 转义与实体：计数与参照一致（改写事件的三个特征量）
    BT, BS = chr(96), chr(92)
    for name, needle in [("反斜杠转义反引号", BS + BT), ("反斜杠转义下划线", BS + "_"),
                         ("HTML 实体", "&#x")]:
        add(f"{name}计数与参照一致", t.count(needle) == r.count(needle),
            f"{t.count(needle)}/{r.count(needle)}")

    # D-22 §3.1 完整代码跨度：从参照文件实际抽取，不硬编码
    s31r = sect(r, "### 3.1 问题是什么", "### 3.2 ")
    s31t = sect(t, "### 3.1 问题是什么", "### 3.2 ")
    cand = []
    for line in s31r.splitlines():
        if "COMMITTING" in line and "COMMITTED" in line and BT in line:
            spans = re.findall(BT + "[^" + BT + "]+" + BT, line)
            cand += [s for s in spans if "COMMITTING" in s and "COMMITTED" in s]
    add("D-22 §3.1 参照代码跨度可定位", bool(cand))
    if cand:
        add("D-22 §3.1 完整代码跨度保留", all(s in s31t for s in cand))
        add("D-22 §3.1 未被重新表格化",
            not any(l.strip().startswith("|") for l in s31t.splitlines()))

    # D-21 签署栏：按参照中实际存在的签署节标题定位
    sign_sections = [l for l in rl if re.match(r"^### 2\.10 ", l)]
    if sign_sections:
        sec = sign_sections[0]
        i = t.find(sec)
        blk = t[i:i + 2600] if i >= 0 else ""
        add("D-21 签署栏可定位", i >= 0)
        add("D-21 签署栏空白", "创始人签署" in blk and not re.search(r"签署人：(?!_)\S", blk))
    else:
        add("D-21 签署栏锚点可定位（参照）", False)

    # GCOS_LOCK_KEY：从参照判定空白形态
    blank = re.findall(r"GCOS_LOCK_KEY[^\n]{0,80}?_{2,}", r)
    add("GCOS_LOCK_KEY 参照为空白", bool(blank))
    add("GCOS_LOCK_KEY 仍为空白", bool(blank) and t.count("____") == r.count("____"))
    add("GCOS_LOCK_KEY 无数值赋值", not re.search(r"GCOS_LOCK_KEY[^\n]{0,80}=\s*\d", t))

    return all(ok for _, ok, _ in out), out


def preflight(main=MAIN, manifest=MANIFEST, record=True):
    hdr, byid, _ = read_manifest(manifest)
    expect_sha, expect_bytes = dl01_of(byid, hdr)
    actual = sha(main)
    nbytes = os.path.getsize(main)
    ok = (actual.upper() == expect_sha.upper() and str(nbytes) == expect_bytes)
    if record:
        audit("PREFLIGHT", main, sha_before=actual, sha_after=actual,
              check_result="PASS" if ok else "FAIL",
              note=f"DL-01={expect_sha[:16]}... actual={actual[:16]}... bytes={nbytes}/{expect_bytes}")
    print(f"PREFLIGHT {'PASS' if ok else 'FAIL'} sha={actual[:16]}... DL-01={expect_sha[:16]}...")
    return EXIT_OK if ok else EXIT_STOP


def do_prepare_work():
    rc = preflight(record=True)
    if rc != EXIT_OK:
        print("STOP: 写前门禁失败，未创建工作副本")
        return EXIT_STOP
    os.makedirs(os.path.dirname(WORK), exist_ok=True)
    shutil.copy2(MAIN, WORK)
    ok, details = check_structure(WORK, MAIN)
    audit("PREPARE_WORK", WORK, sha_before=sha(MAIN), sha_after=sha(WORK),
          check_result="PASS" if ok else "FAIL")
    print("WORK", WORK, "SHA", sha(WORK)[:16], "CHECK", ok)
    return EXIT_OK if ok else EXIT_STOP


def do_check(target, reference=MAIN):
    ok, details = check_structure(target, reference)
    audit("CHECK", target, sha_before=sha(reference), sha_after=sha(target),
          check_result="PASS" if ok else "FAIL")
    for name, passed, detail in details:
        print(("PASS " if passed else "FAIL ") + name + (" | " + detail if detail else ""))
    print(f"STRUCTURE {'PASS' if ok else 'FAIL'} ({sum(1 for _,p,_ in details if p)}/{len(details)})")
    return EXIT_OK if ok else EXIT_STOP


def do_prepare_candidate():
    rc = preflight(record=True)
    if rc != EXIT_OK:
        return EXIT_STOP
    ok, details = check_structure(WORK, MAIN)
    audit("PREPARE_CANDIDATE_CHECK", WORK, sha_before=sha(MAIN), sha_after=sha(WORK),
          check_result="PASS" if ok else "FAIL")
    if not ok:
        print("STOP: 工作副本结构检查失败，未生成候选")
        return EXIT_STOP
    os.makedirs(STAGING, exist_ok=True)
    shutil.copy2(WORK, CAND_MAIN)

    hdr, byid, rows = read_manifest(MANIFEST)
    i = hdr.index("sha256"); b = hdr.index("bytes"); a = hdr.index("artifact_id")
    cand_rows = [list(r) for r in rows]
    for r in cand_rows:
        if r[a] == "DL-01":
            r[i] = sha(CAND_MAIN)
            r[b] = str(os.path.getsize(CAND_MAIN))
    with open(CAND_MAN, "w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f, lineterminator="\r\n").writerows(cand_rows)

    # 候选自洽：候选文件 SHA == 候选 DL-01；除 DL-01 外其他行逐格不变
    ch, cb, _ = read_manifest(CAND_MAN)
    csha, cbytes = dl01_of(cb, ch)
    pair_ok = csha == sha(CAND_MAIN) and cbytes == str(os.path.getsize(CAND_MAIN))
    untouched = all(r == cb.get(r[a]) for r in rows[1:] if r[a] != "DL-01")
    audit("CANDIDATE_VERIFY", CAND_MAIN, sha_before=sha(MAIN), sha_after=sha(CAND_MAIN),
          check_result="PASS" if (pair_ok and untouched) else "FAIL",
          note=f"DL-01={csha[:16]}... other_rows_unchanged={untouched}")
    print("CANDIDATE pair_ok", pair_ok, "other_rows_unchanged", untouched)
    return EXIT_OK if (pair_ok and untouched) else EXIT_STOP


def do_publish(work=WORK, confirm=False):
    if not confirm:
        print("STOP: 发布必须显式加 --confirm；未做任何修改")
        return EXIT_STOP
    if preflight(record=True) != EXIT_OK:
        print("STOP: 写前门禁失败，未发布")
        return EXIT_STOP
    ok, details = check_structure(work, MAIN)
    audit("PUBLISH_WORK_CHECK", work, sha_before=sha(MAIN), sha_after=sha(work),
          check_result="PASS" if ok else "FAIL")
    if not ok:
        print("STOP: 工作副本未通过结构检查，禁止发布")
        return EXIT_STOP
    if not (os.path.exists(CAND_MAIN) and os.path.exists(CAND_MAN)):
        print("STOP: 候选文件或候选清单缺失，未发布")
        return EXIT_STOP
    ch, cb, _ = read_manifest(CAND_MAN)
    csha, cbytes = dl01_of(cb, ch)
    if not (sha(CAND_MAIN) == csha and str(os.path.getsize(CAND_MAIN)) == cbytes):
        print("STOP: 候选文件与候选清单不匹配，未发布")
        return EXIT_STOP
    if sha(CAND_MAIN) != sha(work):
        print("STOP: 候选文件与工作副本不一致，未发布")
        return EXIT_STOP

    # 保留原主文件与原清单的可恢复副本（不覆盖已有证据）
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    bak_main = os.path.join(RECOVERY, f"main_before_{stamp}.md")
    bak_man = os.path.join(RECOVERY, f"manifest_before_{stamp}.csv")
    before_sha = sha(MAIN)
    shutil.copy2(MAIN, bak_main)
    shutil.copy2(MANIFEST, bak_man)
    if sha(bak_main) != before_sha:
        print("STOP: 原主文件备份校验失败，未发布")
        return EXIT_STOP

    try:
        set_readonly(MAIN, False)
        os.replace(CAND_MAIN, MAIN)
        os.replace(CAND_MAN, MANIFEST)
    except Exception as e:
        set_readonly(MAIN, True)
        audit("PUBLISH", MAIN, sha_before=before_sha, sha_after=sha(MAIN),
              publish_result="FAIL", recovery_result="现场保留", note="发布中断：" + type(e).__name__)
        print("STOP: 发布中断，现场保留，不自动重试")
        return EXIT_STOP

    after_sha = sha(MAIN)
    hdr, byid, _ = read_manifest(MANIFEST)
    msha, mbytes = dl01_of(byid, hdr)
    post_ok = after_sha == msha and str(os.path.getsize(MAIN)) == mbytes
    ok2, _ = check_structure(MAIN, bak_main)
    set_readonly(MAIN, True)
    audit("PUBLISH", MAIN, sha_before=before_sha, sha_after=after_sha,
          check_result="PASS" if (post_ok and ok2) else "FAIL",
          publish_result="PASS" if (post_ok and ok2) else "FAIL",
          note=f"DL-01={msha[:16]}... readonly={is_readonly(MAIN)} recovery={os.path.basename(bak_main)}")
    print("PUBLISH", "PASS" if (post_ok and ok2) else "FAIL", "sha", after_sha[:16],
          "readonly", is_readonly(MAIN))
    return EXIT_OK if (post_ok and ok2) else EXIT_STOP


def do_restore(confirm=False):
    if not confirm:
        print("STOP: 恢复必须显式加 --confirm；未做任何修改")
        return EXIT_STOP
    cands = sorted(f for f in os.listdir(RECOVERY) if f.startswith("main_before_"))
    if not cands:
        print("STOP: 无可恢复的原主文件副本")
        return EXIT_STOP
    bak_main = os.path.join(RECOVERY, cands[-1])
    stamp = cands[-1].replace("main_before_", "").replace(".md", "")
    bak_man = os.path.join(RECOVERY, f"manifest_before_{stamp}.csv")
    if not os.path.exists(bak_man):
        print("STOP: 对应原清单副本缺失")
        return EXIT_STOP
    before = sha(MAIN)
    # 恢复不得消耗证据副本：先复制到同目录临时文件，再原子替换目标。
    tmp_main = MAIN + ".restore_tmp"
    tmp_man = MANIFEST + ".restore_tmp"
    try:
        set_readonly(MAIN, False)
        shutil.copy2(bak_main, tmp_main)
        shutil.copy2(bak_man, tmp_man)
        os.replace(tmp_main, MAIN)
        os.replace(tmp_man, MANIFEST)
    except Exception as e:
        set_readonly(MAIN, True)
        audit("RESTORE", MAIN, sha_before=before, sha_after=sha(MAIN),
              recovery_result="FAIL", note="恢复中断：" + type(e).__name__)
        print("STOP: 恢复中断，现场保留")
        return EXIT_STOP
    set_readonly(MAIN, True)
    hdr, byid, _ = read_manifest(MANIFEST)
    msha, _ = dl01_of(byid, hdr)
    ok = sha(MAIN) == msha
    audit("RESTORE", MAIN, sha_before=before, sha_after=sha(MAIN),
          check_result="PASS" if ok else "FAIL", recovery_result="PASS" if ok else "FAIL")
    print("RESTORE", "PASS" if ok else "FAIL", "readonly", is_readonly(MAIN))
    return EXIT_OK if ok else EXIT_STOP


def print_details(details, prefix=""):
    for item in details:
        name, passed = item[0], item[1]
        detail = item[2] if len(item) > 2 else ""
        print(prefix + ("PASS " if passed else "FAIL ") + name +
              (" | " + detail if detail else ""))
    print(prefix + f"SUBTOTAL {sum(1 for item in details if item[1])}/{len(details)}")


def read_lines(path):
    with open(path, encoding="utf-8") as f:
        return f.read().splitlines()


def one_heading_index(lines, pattern):
    found = [i for i, line in enumerate(lines) if re.match(pattern, line)]
    return found[0] if len(found) == 1 else None


def section_bounds(lines, start_pattern, end_pattern=None):
    s = one_heading_index(lines, start_pattern)
    if s is None:
        return None
    if end_pattern is None:
        return s, len(lines)
    ends = [i for i, line in enumerate(lines[s + 1:], s + 1)
            if re.match(end_pattern, line)]
    return (s, ends[0]) if ends else None


def validate_transition_diff(old=MAIN, work=APPROVED_WORK, approved=APPROVED_WORK):
    """只允许 OF-2/OF-3 两处指定差异；判据从章节锚点与实际批准草案派生。"""
    out = []

    def add(name, ok, detail=""):
        out.append((name, bool(ok), detail))

    for label, p in (("旧主档", old), ("工作副本", work), ("批准草案", approved)):
        add(f"{label}存在", os.path.exists(p))
    if not all(os.path.exists(p) for p in (old, work, approved)):
        return False, out

    add("工作副本与批准草案逐字节一致", sha(work) == sha(approved),
        f"{sha(work)[:16]}... / {sha(approved)[:16]}...")
    ol, wl, al = read_lines(old), read_lines(work), read_lines(approved)
    add("旧主档/工作副本/批准草案行数一致",
        len(ol) == len(wl) == len(al), f"{len(ol)}/{len(wl)}/{len(al)}")
    if not (len(ol) == len(wl) == len(al)):
        return False, out

    b223 = section_bounds(ol, r"^#### 2\.2\.3 ", r"^### 2\.3 ")
    b25 = section_bounds(ol, r"^### 2\.5 ", r"^### 2\.6 ")
    add("§2.2.3 与 §2.5 章节锚点可唯一定位", bool(b223 and b25))
    if not (b223 and b25):
        return False, out

    of2 = [i for i in range(b223[0], b223[1])
           if ol[i].startswith("| 崩溃转储 / 页面文件 |")]
    of3 = [i for i in range(b25[0], b25[1])
           if re.match(r"^3\. \*\*①的代价是", ol[i])]
    add("OF-2 锚点唯一", len(of2) == 1, str([i + 1 for i in of2]))
    add("OF-3 锚点唯一", len(of3) == 1, str([i + 1 for i in of3]))
    if not (len(of2) == 1 and len(of3) == 1):
        return False, out

    o2, o3 = of2[0], of3[0]
    diffs = [i for i, (x, y) in enumerate(zip(ol, wl)) if x != y]
    allowed = {o2, o3}
    add("差异行数恰好为 2", len(diffs) == 2, str([i + 1 for i in diffs]))
    add("差异位置恰好为 OF-2 与 OF-3", set(diffs) == allowed,
        f"diff={[i + 1 for i in diffs]} allowed={sorted(i + 1 for i in allowed)}")
    add("两处新行逐字等于批准草案", all(wl[i] == al[i] for i in allowed))
    add("两处旧行与批准草案不同", all(ol[i] != al[i] for i in allowed))

    add("OF-2 旧行未列休眠文件", "休眠文件" not in ol[o2])
    add("OF-2 新行列入休眠文件", "休眠文件" in wl[o2])
    add("OF-2 表格列数未变", wl[o2].count("|") == ol[o2].count("|"))
    for token in ("静态检查", "操作系统层残留", "页面文件", "休眠文件", "崩溃转储", "无法消除"):
        add(f"OF-3 新行包含“{token}”", token in wl[o3])

    forbidden = [
        ("§2.6 四种裁决选项", r"^### 2\.6 ", r"^### 2\.7 "),
        ("§2.7 安全影响汇总", r"^### 2\.7 ", r"^### 2\.8 "),
        ("§2.8 依赖条件", r"^### 2\.8 ", r"^### 2\.9 "),
        ("§2.9 拒绝后的后果", r"^### 2\.9 ", r"^### 2\.10 "),
        ("§2.10 签署栏", r"^### 2\.10 ", None),
    ]
    for label, sp, ep in forbidden:
        bounds = section_bounds(ol, sp, ep)
        add(f"{label}逐行未变", bool(bounds) and ol[bounds[0]:bounds[1]] == wl[bounds[0]:bounds[1]])

    risk_key = ("R-42", "R-43", "R-44")
    add("风险编号与等级相关行未变",
        [l for l in ol if any(k in l for k in risk_key)] ==
        [l for l in wl if any(k in l for k in risk_key)])
    return all(ok for _, ok, _ in out), out


def exclusive_copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(src, "rb") as a, open(dst, "xb") as b:
        shutil.copyfileobj(a, b)
    return sha(src) == sha(dst)


def build_transition_candidate(candidate_dir):
    """生成候选主文件与候选 DL-01；只改 DL-01 的 sha256/bytes 两格。"""
    os.makedirs(candidate_dir, exist_ok=False)
    cand_main = os.path.join(candidate_dir, "candidate_main.md")
    cand_man = os.path.join(candidate_dir, "candidate_SHA256.csv")
    if not exclusive_copy(APPROVED_WORK, cand_main):
        return None, None, [("候选主文件复制一致", False)]

    hdr, byid, rows = read_manifest(MANIFEST)
    if "DL-01" not in byid or "sha256" not in hdr or "bytes" not in hdr:
        return None, None, [("清单 DL-01/sha256/bytes 字段可定位", False)]
    sidx, bidx, aidx = hdr.index("sha256"), hdr.index("bytes"), hdr.index("artifact_id")
    cand_rows = [list(r) for r in rows]
    updated = False
    for r in cand_rows:
        if r[aidx] == "DL-01":
            previous = list(r)
            r[sidx] = sha(cand_main)
            r[bidx] = str(os.path.getsize(cand_main))
            updated = all(previous[k] == r[k] for k in range(len(previous)) if k not in (sidx, bidx))
    with open(cand_man, "x", encoding="utf-8-sig", newline="") as f:
        csv.writer(f, lineterminator="\r\n").writerows(cand_rows)

    ch, cb, _ = read_manifest(cand_man)
    csha, cbytes = dl01_of(cb, ch)
    pair_ok = csha == sha(cand_main) and cbytes == str(os.path.getsize(cand_main))
    other_rows = all(r == cb.get(r[aidx]) for r in rows[1:] if r[aidx] != "DL-01")
    old_dl = byid["DL-01"]
    new_dl = cb["DL-01"]
    dl01_scope_ok = all(old_dl[k] == new_dl[k] for k in range(len(old_dl)) if k not in (sidx, bidx)) and updated
    details = [
        ("候选文件存在", os.path.exists(cand_main) and os.path.exists(cand_man)),
        ("候选 DL-01 与候选主文件匹配", pair_ok, f"{csha} / {os.path.getsize(cand_main)}"),
        ("非 DL-01 行逐格未变", other_rows),
        ("DL-01 仅 sha256/bytes 改变", dl01_scope_ok),
    ]
    return cand_main, cand_man, details


def do_transition_baseline(work=APPROVED_WORK, confirm=False):
    """显式受控基线转换：旧门禁 -> 指定 diff -> 完整结构 -> 候选 -> 可选发布。"""
    tt = TRANSITION_TASK
    for label, p in (("主档", MAIN), ("正式清单", MANIFEST), ("批准草案", APPROVED_WORK)):
        if not os.path.exists(p):
            print(f"STOP: {label}缺失，未做任何修改：{p}")
            return EXIT_STOP
    if not os.path.exists(work):
        print(f"STOP: 指定工作副本缺失，未做任何修改：{work}")
        return EXIT_STOP

    if preflight(MAIN, MANIFEST, record=True) != EXIT_OK:
        print("STOP: 旧基线写前门禁失败，未做基线转换")
        return EXIT_STOP

    v_ok, v_details = validate_transition_diff(MAIN, work, APPROVED_WORK)
    audit("TRANSITION_DIFF_CHECK", work, sha_before=sha(MAIN), sha_after=sha(work),
          check_result="PASS" if v_ok else "FAIL",
          note="allowed=OF-2(§2.2.3)+OF-3(§2.5)",
          task_id=tt)
    print("TRANSITION DIFF CHECK")
    print_details(v_details, "  ")
    if not v_ok:
        print("STOP: 差异不在本次授权的两处指定位置，未生成候选")
        return EXIT_STOP

    s_ok, s_details = check_structure(work, MAIN, require_identity=False)
    audit("TRANSITION_STRUCTURE_CHECK", work, sha_before=sha(MAIN), sha_after=sha(work),
          check_result="PASS" if s_ok else "FAIL",
          note="identity=False only for SHA/bytes; all structural checks retained",
          task_id=tt)
    print("TRANSITION STRUCTURE CHECK")
    print_details(s_details, "  ")
    if not s_ok:
        print("STOP: 受控结构检查失败，未生成候选")
        return EXIT_STOP

    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    candidate_dir = os.path.join(STAGING, "transition_" + stamp)
    try:
        cand_main, cand_man, c_details = build_transition_candidate(candidate_dir)
    except Exception as e:
        print("STOP: 候选生成中断：" + type(e).__name__ + "，未发布")
        return EXIT_STOP
    print("TRANSITION CANDIDATE VERIFY")
    print_details(c_details, "  ")
    cand_ok = bool(cand_main and cand_man and all(p for _, p, *_ in c_details))
    audit("TRANSITION_CANDIDATE_VERIFY", cand_main or candidate_dir,
          sha_before=sha(MAIN), sha_after=sha(cand_main) if cand_main and os.path.exists(cand_main) else "",
          check_result="PASS" if cand_ok else "FAIL",
          note=f"candidate_dir={candidate_dir}",
          task_id=tt)
    if not cand_ok:
        print("STOP: 候选清单验证失败，未发布")
        return EXIT_STOP

    if not confirm:
        audit("TRANSITION_CANDIDATE_READY", cand_main, sha_before=sha(MAIN),
              sha_after=sha(cand_main), publish_result="NOT_ATTEMPTED",
              note=f"candidate_dir={candidate_dir}; 需显式 --confirm",
              task_id=tt)
        print(f"CANDIDATE READY — NOT PUBLISHED; dir={candidate_dir}")
        return EXIT_STOP

    # 发布前二次门禁：防止候选生成期间主档/工作副本被外部改写。
    if preflight(MAIN, MANIFEST, record=True) != EXIT_OK:
        print("STOP: 发布前二次旧基线门禁失败，未发布；不自动重试")
        return EXIT_STOP
    v2_ok, v2_details = validate_transition_diff(MAIN, cand_main, APPROVED_WORK)
    if not v2_ok or sha(cand_main) != sha(work):
        audit("TRANSITION_PREPUBLISH_RECHECK", cand_main, sha_before=sha(MAIN),
              sha_after=sha(cand_main), check_result="FAIL",
              note="候选/工作副本在生成后发生变化或不合授权差异", task_id=tt)
        print_details(v2_details, "  ")
        print("STOP: 发布前复核失败，未发布；不自动重试")
        return EXIT_STOP
    audit("TRANSITION_PREPUBLISH_RECHECK", cand_main, sha_before=sha(MAIN),
          sha_after=sha(cand_main), check_result="PASS",
          note=f"candidate_sha={sha(cand_main)}", task_id=tt)

    before_sha = sha(MAIN)
    rec_stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    back_main = os.path.join(RECOVERY, f"main_before_transition_{rec_stamp}.md")
    back_man = os.path.join(RECOVERY, f"manifest_before_transition_{rec_stamp}.csv")
    try:
        b1 = exclusive_copy(MAIN, back_main)
        b2 = exclusive_copy(MANIFEST, back_man)
    except Exception:
        audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
              recovery_result="FAIL", note="恢复副本独占创建失败，未发布", task_id=tt)
        print("STOP: 恢复副本独占创建失败，未发布")
        return EXIT_STOP
    if not (b1 and b2):
        audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
              recovery_result="FAIL", note="恢复副本 SHA 校验失败，未发布", task_id=tt)
        print("STOP: 恢复副本 SHA 校验失败，未发布")
        return EXIT_STOP
    audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
          sha_after=sha(back_main), recovery_result="PASS",
          note=f"manifest_backup={os.path.basename(back_man)}", task_id=tt)

    try:
        set_readonly(MAIN, False)
        os.replace(cand_main, MAIN)
        os.replace(cand_man, MANIFEST)
    except Exception as e:
        try:
            set_readonly(MAIN, True)
        except Exception:
            pass
        audit("TRANSITION_PUBLISH", MAIN, sha_before=before_sha, sha_after=sha(MAIN),
              publish_result="FAIL", note="发布中断，现场保留，不自动重试：" + type(e).__name__,
              task_id=tt)
        print("STOP: 发布中断，现场保留，不自动重试")
        return EXIT_STOP

    after_sha = sha(MAIN)
    hdr, byid, _ = read_manifest(MANIFEST)
    msha, mbytes = dl01_of(byid, hdr)
    set_readonly(MAIN, True)
    post_ok = (after_sha == msha and str(os.path.getsize(MAIN)) == mbytes and
               is_readonly(MAIN))
    p_ok, p_details = validate_transition_diff(back_main, MAIN, APPROVED_WORK)
    s2_ok, s2_details = check_structure(MAIN, back_main, require_identity=False)
    final_ok = post_ok and p_ok and s2_ok
    audit("TRANSITION_POST_VERIFY", MAIN, sha_before=before_sha, sha_after=after_sha,
          check_result="PASS" if final_ok else "FAIL",
          publish_result="PASS" if final_ok else "FAIL",
          note=f"DL-01={msha}; bytes={mbytes}; readonly={is_readonly(MAIN)}; "
               f"diff_ok={p_ok}; structure_ok={s2_ok}; recovery={os.path.basename(back_main)}",
          task_id=tt)
    print("TRANSITION POST VERIFY")
    print("  PASS" if final_ok else "  FAIL", f"SHA={after_sha}", f"DL-01={msha}",
          f"bytes={mbytes}", f"readonly={is_readonly(MAIN)}")
    print_details(p_details, "  ")
    print_details(s2_details, "  ")
    if not final_ok:
        print("STOP: 发布后核验失败；现场保留，不自动重试")
        return EXIT_STOP
    print("PUBLISH PASS — CONTROLLED BASELINE TRANSITION")
    return EXIT_OK


def do_protect():
    before = is_readonly(MAIN)
    set_readonly(MAIN, True)
    after = is_readonly(MAIN)
    audit("PROTECT", MAIN, sha_before=sha(MAIN), sha_after=sha(MAIN),
          check_result="PASS" if after else "FAIL",
          note=f"readonly_before={before} readonly_after={after} attrs={attrs(MAIN)}")
    print("PROTECT readonly", before, "->", after, "attrs", attrs(MAIN))
    return EXIT_OK if after else EXIT_STOP


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("protect")
    p = sub.add_parser("preflight")
    p.add_argument("--main", default=MAIN)
    p = sub.add_parser("prepare-work")
    p = sub.add_parser("check")
    p.add_argument("--file", default=WORK)
    p.add_argument("--reference", default=MAIN)
    p = sub.add_parser("prepare-candidate")
    p = sub.add_parser("publish")
    p.add_argument("--work", default=WORK)
    p.add_argument("--confirm", action="store_true")
    p = sub.add_parser("restore")
    p.add_argument("--confirm", action="store_true")
    p = sub.add_parser("transition-baseline")
    p.add_argument("--work", default=APPROVED_WORK)
    p.add_argument("--confirm", action="store_true")
    p = sub.add_parser("audit")
    a = ap.parse_args()

    if a.cmd == "protect": return do_protect()
    if a.cmd == "preflight": return preflight(a.main, MANIFEST, record=True)
    if a.cmd == "prepare-work": return do_prepare_work()
    if a.cmd == "check": return do_check(a.file, a.reference)
    if a.cmd == "prepare-candidate": return do_prepare_candidate()
    if a.cmd == "publish": return do_publish(a.work, a.confirm)
    if a.cmd == "restore": return do_restore(a.confirm)
    if a.cmd == "transition-baseline": return do_transition_baseline(a.work, a.confirm)
    if a.cmd == "audit":
        adir = os.path.dirname(AUDIT)
        files = [f for f in os.listdir(adir) if f.startswith("AUDIT_")] if os.path.exists(adir) else []
        legacy = 1 if os.path.exists(AUDIT) else 0
        print("AUDIT RECORDS", len(files) + legacy, "(immutable files", len(files), "+ legacy log", legacy, ")")
        return EXIT_OK
    return EXIT_STOP


if __name__ == "__main__":
    sys.exit(main())
