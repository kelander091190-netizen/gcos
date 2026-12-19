# -*- coding: utf-8 -*-
"""D-21 决策包文件完整性保护：写前门禁 / 写后结构检查 / 受控发布 / 恢复 / 审计。

授权：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001
边界：只处理主文件、DL-01（仅经受控发布）、本脚本新增的工作副本/候选/恢复/审计文件。
      不连库、不执行 SQL、不修改任何 ERRATA/Rev3/Rev4/Rev5、不改编辑器/插件/系统配置。

判据口径：所有预期文本/结构均从实际文件（reference）派生，不凭记忆手写长串。
"""
import argparse, csv, datetime, hashlib, json, os, re, shutil, stat, sys

TASK = "GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001"
ROOT = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.join(os.path.dirname(ROOT),
                   "docs", "recovery", "post-zip-history",
                   "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001")
MAIN = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
MANIFEST = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")
WORK = os.path.join(ROOT, "work", os.path.basename(MAIN))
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
          check_result="", publish_result="", recovery_result="", note=""):
    rec = {
        "task_id": TASK,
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


def check_structure(target, reference):
    """返回 (ok, [(name, pass, detail), ...])；预期全部从 reference 派生。"""
    tb = open(target, "rb").read()
    rb = open(reference, "rb").read()
    t = tb.decode("utf-8")
    r = rb.decode("utf-8")
    tl, rl = t.splitlines(), r.splitlines()
    out = []

    def add(name, ok, detail=""):
        out.append((name, bool(ok), detail))

    add("SHA-256 与参照一致", sha_bytes(tb) == sha_bytes(rb))
    add("字节数与参照一致", len(tb) == len(rb), f"{len(tb)}/{len(rb)}")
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
    p = sub.add_parser("audit")
    a = ap.parse_args()

    if a.cmd == "protect": return do_protect()
    if a.cmd == "preflight": return preflight(a.main, MANIFEST, record=True)
    if a.cmd == "prepare-work": return do_prepare_work()
    if a.cmd == "check": return do_check(a.file, a.reference)
    if a.cmd == "prepare-candidate": return do_prepare_candidate()
    if a.cmd == "publish": return do_publish(a.work, a.confirm)
    if a.cmd == "restore": return do_restore(a.confirm)
    if a.cmd == "audit":
        adir = os.path.dirname(AUDIT)
        files = [f for f in os.listdir(adir) if f.startswith("AUDIT_")] if os.path.exists(adir) else []
        legacy = 1 if os.path.exists(AUDIT) else 0
        print("AUDIT RECORDS", len(files) + legacy, "(immutable files", len(files), "+ legacy log", legacy, ")")
        return EXIT_OK
    return EXIT_STOP


if __name__ == "__main__":
    sys.exit(main())
