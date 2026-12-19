# D-21 保护脚本扩展完整差异报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 对比对象

| 角色 | 路径 | 字节数 | SHA-256 |
|---|---|---:|---|
| 修改前 | <AUTHORITY_WORKSPACE>\D21_FILE_PROTECTION_AUDIT\tests\gcos_d21_integrity_before_transition_20261130.py | 17144 | DB6AE88845B310D14CE1F24A2C656BC35EF606C2D4B6F300050D606287F13E58 |
| 修改后 | <AUTHORITY_WORKSPACE>\D21_FILE_PROTECTION_AUDIT\gcos_d21_integrity.py | 32245 | 4F28AA225407010344CAC6DAA2593D5750EEF73CAAA08C4BA60FC2A1179A7369 |

修改前 SHA 与 `TRANSITION_BASELINE_BEFORE.json` 登记值一致：True。

## 2. 差异摘要

- 新增行：320
- 删除行：8
- 新增 `transition-baseline` 子命令，支持 `--work` 与 `--confirm`。
- `check_structure` 新增默认参数 `require_identity=True`；普通 `check`/`publish` 语义不变，只有显式受控转换以 `False` 调用，并仍执行全部结构检查。
- 新增 `validate_transition_diff`：仅接受 §2.2.3 OF-2 与 §2.5 OF-3 两处指定差异，且工作副本必须逐字节等于本次批准草案。
- 新增候选生成、旧基线恢复副本、发布前二次门禁、发布后 SHA/DL-01/只读/差异/结构复核。
- 审计函数新增可选 `task_id`，历史审计格式字段未删减。
- 修复 `print_details` 对二元组的兼容问题；该问题发生在候选演练阶段，未触及主档。

## 3. 完整 unified diff

```diff
--- gcos_d21_integrity.py (before)
+++ gcos_d21_integrity.py (after)
@@ -2,14 +2,18 @@
 """D-21 决策包文件完整性保护：写前门禁 / 写后结构检查 / 受控发布 / 恢复 / 审计。
 
 授权：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001
+      GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001
 边界：只处理主文件、DL-01（仅经受控发布）、本脚本新增的工作副本/候选/恢复/审计文件。
       不连库、不执行 SQL、不修改任何 ERRATA/Rev3/Rev4/Rev5、不改编辑器/插件/系统配置。
+      transition-baseline 是显式例外：仅在旧基线门禁、指定两处差异、完整结构检查全部通过后，
+      才允许用 --confirm 发布本次明确批准的 OF-2/OF-3 草案；普通 publish 语义不变。
 
 判据口径：所有预期文本/结构均从实际文件（reference）派生，不凭记忆手写长串。
 """
 import argparse, csv, datetime, hashlib, json, os, re, shutil, stat, sys
 
 TASK = "GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001"
+TRANSITION_TASK = "GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001"
 ROOT = os.path.dirname(os.path.abspath(__file__))
 PKG = os.path.join(os.path.dirname(ROOT),
                    "docs", "recovery", "post-zip-history",
@@ -17,6 +21,9 @@
 MAIN = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
 MANIFEST = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")
 WORK = os.path.join(ROOT, "work", os.path.basename(MAIN))
+APPROVED_WORK = os.path.join(
+    ROOT, "work",
+    "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001_PROPOSED_OF2_OF3.md")
 STAGING = os.path.join(ROOT, "staging")
 RECOVERY = os.path.join(ROOT, "recovery")
 AUDIT = os.path.join(ROOT, "audit", "INTEGRITY_AUDIT.ndjson")
@@ -57,9 +64,10 @@
 
 
 def audit(operation, target_file="", sha_before="", sha_after="",
-          check_result="", publish_result="", recovery_result="", note=""):
+          check_result="", publish_result="", recovery_result="", note="",
+          task_id=None):
     rec = {
-        "task_id": TASK,
+        "task_id": task_id or TASK,
         "at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
         "operation": operation,
         "target_file": target_file,
@@ -103,10 +111,18 @@
     return t[i:j] if 0 <= i < j else ""
 
 
-def check_structure(target, reference):
-    """返回 (ok, [(name, pass, detail), ...])；预期全部从 reference 派生。"""
-    tb = open(target, "rb").read()
-    rb = open(reference, "rb").read()
+def check_structure(target, reference, require_identity=True):
+    """返回 (ok, [(name, pass, detail), ...])；预期全部从 reference 派生。
+
+    require_identity=True（默认，供 check/publish 使用）：SHA/字节/行必须与参照一致。
+    require_identity=False（仅 transition-baseline 使用）：不把"与旧基线同字节"误当结构判据，
+    但 SHA 必须已改变、字节可因两处授权文本而变化、行数仍必须与参照一致；
+    其余全部结构检查（章节、表格、转义、D-22 §3.1、签署栏、GCOS_LOCK_KEY）不降级、不跳过。
+    """
+    with open(target, "rb") as f:
+        tb = f.read()
+    with open(reference, "rb") as f:
+        rb = f.read()
     t = tb.decode("utf-8")
     r = rb.decode("utf-8")
     tl, rl = t.splitlines(), r.splitlines()
@@ -115,8 +131,13 @@
     def add(name, ok, detail=""):
         out.append((name, bool(ok), detail))
 
-    add("SHA-256 与参照一致", sha_bytes(tb) == sha_bytes(rb))
-    add("字节数与参照一致", len(tb) == len(rb), f"{len(tb)}/{len(rb)}")
+    if require_identity:
+        add("SHA-256 与参照一致", sha_bytes(tb) == sha_bytes(rb))
+        add("字节数与参照一致", len(tb) == len(rb), f"{len(tb)}/{len(rb)}")
+    else:
+        add("SHA-256 已相对参照改变（受控转换）", sha_bytes(tb) != sha_bytes(rb),
+            f"{sha_bytes(tb)[:16]}... != {sha_bytes(rb)[:16]}...")
+        add("字节数变化已登记（不设固定值）", len(tb) != len(rb), f"{len(tb)}/{len(rb)}")
     add("行数与参照一致", len(tl) == len(rl), f"{len(tl)}/{len(rl)}")
 
     # 章节锚点：从参照文件实际抽取
@@ -350,6 +371,293 @@
     return EXIT_OK if ok else EXIT_STOP
 
 
+def print_details(details, prefix=""):
+    for item in details:
+        name, passed = item[0], item[1]
+        detail = item[2] if len(item) > 2 else ""
+        print(prefix + ("PASS " if passed else "FAIL ") + name +
+              (" | " + detail if detail else ""))
+    print(prefix + f"SUBTOTAL {sum(1 for item in details if item[1])}/{len(details)}")
+
+
+def read_lines(path):
+    with open(path, encoding="utf-8") as f:
+        return f.read().splitlines()
+
+
+def one_heading_index(lines, pattern):
+    found = [i for i, line in enumerate(lines) if re.match(pattern, line)]
+    return found[0] if len(found) == 1 else None
+
+
+def section_bounds(lines, start_pattern, end_pattern=None):
+    s = one_heading_index(lines, start_pattern)
+    if s is None:
+        return None
+    if end_pattern is None:
+        return s, len(lines)
+    ends = [i for i, line in enumerate(lines[s + 1:], s + 1)
+            if re.match(end_pattern, line)]
+    return (s, ends[0]) if ends else None
+
+
+def validate_transition_diff(old=MAIN, work=APPROVED_WORK, approved=APPROVED_WORK):
+    """只允许 OF-2/OF-3 两处指定差异；判据从章节锚点与实际批准草案派生。"""
+    out = []
+
+    def add(name, ok, detail=""):
+        out.append((name, bool(ok), detail))
+
+    for label, p in (("旧主档", old), ("工作副本", work), ("批准草案", approved)):
+        add(f"{label}存在", os.path.exists(p))
+    if not all(os.path.exists(p) for p in (old, work, approved)):
+        return False, out
+
+    add("工作副本与批准草案逐字节一致", sha(work) == sha(approved),
+        f"{sha(work)[:16]}... / {sha(approved)[:16]}...")
+    ol, wl, al = read_lines(old), read_lines(work), read_lines(approved)
+    add("旧主档/工作副本/批准草案行数一致",
+        len(ol) == len(wl) == len(al), f"{len(ol)}/{len(wl)}/{len(al)}")
+    if not (len(ol) == len(wl) == len(al)):
+        return False, out
+
+    b223 = section_bounds(ol, r"^#### 2\.2\.3 ", r"^### 2\.3 ")
+    b25 = section_bounds(ol, r"^### 2\.5 ", r"^### 2\.6 ")
+    add("§2.2.3 与 §2.5 章节锚点可唯一定位", bool(b223 and b25))
+    if not (b223 and b25):
+        return False, out
+
+    of2 = [i for i in range(b223[0], b223[1])
+           if ol[i].startswith("| 崩溃转储 / 页面文件 |")]
+    of3 = [i for i in range(b25[0], b25[1])
+           if re.match(r"^3\. \*\*①的代价是", ol[i])]
+    add("OF-2 锚点唯一", len(of2) == 1, str([i + 1 for i in of2]))
+    add("OF-3 锚点唯一", len(of3) == 1, str([i + 1 for i in of3]))
+    if not (len(of2) == 1 and len(of3) == 1):
+        return False, out
+
+    o2, o3 = of2[0], of3[0]
+    diffs = [i for i, (x, y) in enumerate(zip(ol, wl)) if x != y]
+    allowed = {o2, o3}
+    add("差异行数恰好为 2", len(diffs) == 2, str([i + 1 for i in diffs]))
+    add("差异位置恰好为 OF-2 与 OF-3", set(diffs) == allowed,
+        f"diff={[i + 1 for i in diffs]} allowed={sorted(i + 1 for i in allowed)}")
+    add("两处新行逐字等于批准草案", all(wl[i] == al[i] for i in allowed))
+    add("两处旧行与批准草案不同", all(ol[i] != al[i] for i in allowed))
+
+    add("OF-2 旧行未列休眠文件", "休眠文件" not in ol[o2])
+    add("OF-2 新行列入休眠文件", "休眠文件" in wl[o2])
+    add("OF-2 表格列数未变", wl[o2].count("|") == ol[o2].count("|"))
+    for token in ("静态检查", "操作系统层残留", "页面文件", "休眠文件", "崩溃转储", "无法消除"):
+        add(f"OF-3 新行包含“{token}”", token in wl[o3])
+
+    forbidden = [
+        ("§2.6 四种裁决选项", r"^### 2\.6 ", r"^### 2\.7 "),
+        ("§2.7 安全影响汇总", r"^### 2\.7 ", r"^### 2\.8 "),
+        ("§2.8 依赖条件", r"^### 2\.8 ", r"^### 2\.9 "),
+        ("§2.9 拒绝后的后果", r"^### 2\.9 ", r"^### 2\.10 "),
+        ("§2.10 签署栏", r"^### 2\.10 ", None),
+    ]
+    for label, sp, ep in forbidden:
+        bounds = section_bounds(ol, sp, ep)
+        add(f"{label}逐行未变", bool(bounds) and ol[bounds[0]:bounds[1]] == wl[bounds[0]:bounds[1]])
+
+    risk_key = ("R-42", "R-43", "R-44")
+    add("风险编号与等级相关行未变",
+        [l for l in ol if any(k in l for k in risk_key)] ==
+        [l for l in wl if any(k in l for k in risk_key)])
+    return all(ok for _, ok, _ in out), out
+
+
+def exclusive_copy(src, dst):
+    os.makedirs(os.path.dirname(dst), exist_ok=True)
+    with open(src, "rb") as a, open(dst, "xb") as b:
+        shutil.copyfileobj(a, b)
+    return sha(src) == sha(dst)
+
+
+def build_transition_candidate(candidate_dir):
+    """生成候选主文件与候选 DL-01；只改 DL-01 的 sha256/bytes 两格。"""
+    os.makedirs(candidate_dir, exist_ok=False)
+    cand_main = os.path.join(candidate_dir, "candidate_main.md")
+    cand_man = os.path.join(candidate_dir, "candidate_SHA256.csv")
+    if not exclusive_copy(APPROVED_WORK, cand_main):
+        return None, None, [("候选主文件复制一致", False)]
+
+    hdr, byid, rows = read_manifest(MANIFEST)
+    if "DL-01" not in byid or "sha256" not in hdr or "bytes" not in hdr:
+        return None, None, [("清单 DL-01/sha256/bytes 字段可定位", False)]
+    sidx, bidx, aidx = hdr.index("sha256"), hdr.index("bytes"), hdr.index("artifact_id")
+    cand_rows = [list(r) for r in rows]
+    updated = False
+    for r in cand_rows:
+        if r[aidx] == "DL-01":
+            previous = list(r)
+            r[sidx] = sha(cand_main)
+            r[bidx] = str(os.path.getsize(cand_main))
+            updated = all(previous[k] == r[k] for k in range(len(previous)) if k not in (sidx, bidx))
+    with open(cand_man, "x", encoding="utf-8-sig", newline="") as f:
+        csv.writer(f, lineterminator="\r\n").writerows(cand_rows)
+
+    ch, cb, _ = read_manifest(cand_man)
+    csha, cbytes = dl01_of(cb, ch)
+    pair_ok = csha == sha(cand_main) and cbytes == str(os.path.getsize(cand_main))
+    other_rows = all(r == cb.get(r[aidx]) for r in rows[1:] if r[aidx] != "DL-01")
+    old_dl = byid["DL-01"]
+    new_dl = cb["DL-01"]
+    dl01_scope_ok = all(old_dl[k] == new_dl[k] for k in range(len(old_dl)) if k not in (sidx, bidx)) and updated
+    details = [
+        ("候选文件存在", os.path.exists(cand_main) and os.path.exists(cand_man)),
+        ("候选 DL-01 与候选主文件匹配", pair_ok, f"{csha} / {os.path.getsize(cand_main)}"),
+        ("非 DL-01 行逐格未变", other_rows),
+        ("DL-01 仅 sha256/bytes 改变", dl01_scope_ok),
+    ]
+    return cand_main, cand_man, details
+
+
+def do_transition_baseline(work=APPROVED_WORK, confirm=False):
+    """显式受控基线转换：旧门禁 -> 指定 diff -> 完整结构 -> 候选 -> 可选发布。"""
+    tt = TRANSITION_TASK
+    for label, p in (("主档", MAIN), ("正式清单", MANIFEST), ("批准草案", APPROVED_WORK)):
+        if not os.path.exists(p):
+            print(f"STOP: {label}缺失，未做任何修改：{p}")
+            return EXIT_STOP
+    if not os.path.exists(work):
+        print(f"STOP: 指定工作副本缺失，未做任何修改：{work}")
+        return EXIT_STOP
+
+    if preflight(MAIN, MANIFEST, record=True) != EXIT_OK:
+        print("STOP: 旧基线写前门禁失败，未做基线转换")
+        return EXIT_STOP
+
+    v_ok, v_details = validate_transition_diff(MAIN, work, APPROVED_WORK)
+    audit("TRANSITION_DIFF_CHECK", work, sha_before=sha(MAIN), sha_after=sha(work),
+          check_result="PASS" if v_ok else "FAIL",
+          note="allowed=OF-2(§2.2.3)+OF-3(§2.5)",
+          task_id=tt)
+    print("TRANSITION DIFF CHECK")
+    print_details(v_details, "  ")
+    if not v_ok:
+        print("STOP: 差异不在本次授权的两处指定位置，未生成候选")
+        return EXIT_STOP
+
+    s_ok, s_details = check_structure(work, MAIN, require_identity=False)
+    audit("TRANSITION_STRUCTURE_CHECK", work, sha_before=sha(MAIN), sha_after=sha(work),
+          check_result="PASS" if s_ok else "FAIL",
+          note="identity=False only for SHA/bytes; all structural checks retained",
+          task_id=tt)
+    print("TRANSITION STRUCTURE CHECK")
+    print_details(s_details, "  ")
+    if not s_ok:
+        print("STOP: 受控结构检查失败，未生成候选")
+        return EXIT_STOP
+
+    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
+    candidate_dir = os.path.join(STAGING, "transition_" + stamp)
+    try:
+        cand_main, cand_man, c_details = build_transition_candidate(candidate_dir)
+    except Exception as e:
+        print("STOP: 候选生成中断：" + type(e).__name__ + "，未发布")
+        return EXIT_STOP
+    print("TRANSITION CANDIDATE VERIFY")
+    print_details(c_details, "  ")
+    cand_ok = bool(cand_main and cand_man and all(p for _, p, *_ in c_details))
+    audit("TRANSITION_CANDIDATE_VERIFY", cand_main or candidate_dir,
+          sha_before=sha(MAIN), sha_after=sha(cand_main) if cand_main and os.path.exists(cand_main) else "",
+          check_result="PASS" if cand_ok else "FAIL",
+          note=f"candidate_dir={candidate_dir}",
+          task_id=tt)
+    if not cand_ok:
+        print("STOP: 候选清单验证失败，未发布")
+        return EXIT_STOP
+
+    if not confirm:
+        audit("TRANSITION_CANDIDATE_READY", cand_main, sha_before=sha(MAIN),
+              sha_after=sha(cand_main), publish_result="NOT_ATTEMPTED",
+              note=f"candidate_dir={candidate_dir}; 需显式 --confirm",
+              task_id=tt)
+        print(f"CANDIDATE READY — NOT PUBLISHED; dir={candidate_dir}")
+        return EXIT_STOP
+
+    # 发布前二次门禁：防止候选生成期间主档/工作副本被外部改写。
+    if preflight(MAIN, MANIFEST, record=True) != EXIT_OK:
+        print("STOP: 发布前二次旧基线门禁失败，未发布；不自动重试")
+        return EXIT_STOP
+    v2_ok, v2_details = validate_transition_diff(MAIN, cand_main, APPROVED_WORK)
+    if not v2_ok or sha(cand_main) != sha(work):
+        audit("TRANSITION_PREPUBLISH_RECHECK", cand_main, sha_before=sha(MAIN),
+              sha_after=sha(cand_main), check_result="FAIL",
+              note="候选/工作副本在生成后发生变化或不合授权差异", task_id=tt)
+        print_details(v2_details, "  ")
+        print("STOP: 发布前复核失败，未发布；不自动重试")
+        return EXIT_STOP
+    audit("TRANSITION_PREPUBLISH_RECHECK", cand_main, sha_before=sha(MAIN),
+          sha_after=sha(cand_main), check_result="PASS",
+          note=f"candidate_sha={sha(cand_main)}", task_id=tt)
+
+    before_sha = sha(MAIN)
+    rec_stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
+    back_main = os.path.join(RECOVERY, f"main_before_transition_{rec_stamp}.md")
+    back_man = os.path.join(RECOVERY, f"manifest_before_transition_{rec_stamp}.csv")
+    try:
+        b1 = exclusive_copy(MAIN, back_main)
+        b2 = exclusive_copy(MANIFEST, back_man)
+    except Exception:
+        audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
+              recovery_result="FAIL", note="恢复副本独占创建失败，未发布", task_id=tt)
+        print("STOP: 恢复副本独占创建失败，未发布")
+        return EXIT_STOP
+    if not (b1 and b2):
+        audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
+              recovery_result="FAIL", note="恢复副本 SHA 校验失败，未发布", task_id=tt)
+        print("STOP: 恢复副本 SHA 校验失败，未发布")
+        return EXIT_STOP
+    audit("TRANSITION_RECOVERY_SAVED", back_main, sha_before=before_sha,
+          sha_after=sha(back_main), recovery_result="PASS",
+          note=f"manifest_backup={os.path.basename(back_man)}", task_id=tt)
+
+    try:
+        set_readonly(MAIN, False)
+        os.replace(cand_main, MAIN)
+        os.replace(cand_man, MANIFEST)
+    except Exception as e:
+        try:
+            set_readonly(MAIN, True)
+        except Exception:
+            pass
+        audit("TRANSITION_PUBLISH", MAIN, sha_before=before_sha, sha_after=sha(MAIN),
+              publish_result="FAIL", note="发布中断，现场保留，不自动重试：" + type(e).__name__,
+              task_id=tt)
+        print("STOP: 发布中断，现场保留，不自动重试")
+        return EXIT_STOP
+
+    after_sha = sha(MAIN)
+    hdr, byid, _ = read_manifest(MANIFEST)
+    msha, mbytes = dl01_of(byid, hdr)
+    set_readonly(MAIN, True)
+    post_ok = (after_sha == msha and str(os.path.getsize(MAIN)) == mbytes and
+               is_readonly(MAIN))
+    p_ok, p_details = validate_transition_diff(back_main, MAIN, APPROVED_WORK)
+    s2_ok, s2_details = check_structure(MAIN, back_main, require_identity=False)
+    final_ok = post_ok and p_ok and s2_ok
+    audit("TRANSITION_POST_VERIFY", MAIN, sha_before=before_sha, sha_after=after_sha,
+          check_result="PASS" if final_ok else "FAIL",
+          publish_result="PASS" if final_ok else "FAIL",
+          note=f"DL-01={msha}; bytes={mbytes}; readonly={is_readonly(MAIN)}; "
+               f"diff_ok={p_ok}; structure_ok={s2_ok}; recovery={os.path.basename(back_main)}",
+          task_id=tt)
+    print("TRANSITION POST VERIFY")
+    print("  PASS" if final_ok else "  FAIL", f"SHA={after_sha}", f"DL-01={msha}",
+          f"bytes={mbytes}", f"readonly={is_readonly(MAIN)}")
+    print_details(p_details, "  ")
+    print_details(s2_details, "  ")
+    if not final_ok:
+        print("STOP: 发布后核验失败；现场保留，不自动重试")
+        return EXIT_STOP
+    print("PUBLISH PASS — CONTROLLED BASELINE TRANSITION")
+    return EXIT_OK
+
+
 def do_protect():
     before = is_readonly(MAIN)
     set_readonly(MAIN, True)
@@ -378,6 +686,9 @@
     p.add_argument("--confirm", action="store_true")
     p = sub.add_parser("restore")
     p.add_argument("--confirm", action="store_true")
+    p = sub.add_parser("transition-baseline")
+    p.add_argument("--work", default=APPROVED_WORK)
+    p.add_argument("--confirm", action="store_true")
     p = sub.add_parser("audit")
     a = ap.parse_args()
 
@@ -388,6 +699,7 @@
     if a.cmd == "prepare-candidate": return do_prepare_candidate()
     if a.cmd == "publish": return do_publish(a.work, a.confirm)
     if a.cmd == "restore": return do_restore(a.confirm)
+    if a.cmd == "transition-baseline": return do_transition_baseline(a.work, a.confirm)
     if a.cmd == "audit":
         adir = os.path.dirname(AUDIT)
         files = [f for f in os.listdir(adir) if f.startswith("AUDIT_")] if os.path.exists(adir) else []

```
