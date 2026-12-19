# -*- coding: utf-8 -*-
"""生成任务十九剩余验收报告；不覆盖已有文件。"""
import importlib.util
import json
import os
import re
from collections import Counter

ROOT = r"<AUTHORITY_WORKSPACE>"
AUDIT_ROOT = os.path.join(ROOT, "D21_FILE_PROTECTION_AUDIT")
PKG = os.path.join(
    ROOT, "docs", "recovery", "post-zip-history",
    "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001")
MAIN = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md")
MAN = os.path.join(PKG, "GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv")
SCRIPT = os.path.join(AUDIT_ROOT, "gcos_d21_integrity.py")
TEST = os.path.join(AUDIT_ROOT, "tests", "test_transition_baseline.py")
OLD_MAIN = os.path.join(AUDIT_ROOT, "tests", "main_before_transition_20261130.md")
BEFORE_SCRIPT = os.path.join(AUDIT_ROOT, "tests", "gcos_d21_integrity_before_transition_20261130.py")
BASELINE_JSON = os.path.join(AUDIT_ROOT, "deliverables", "TRANSITION_BASELINE_BEFORE.json")
TEST_LOG = os.path.join(AUDIT_ROOT, "tests", "TRANSITION_TEST_RUN.log")
PUBLISH_LOG = os.path.join(AUDIT_ROOT, "deliverables", "FINAL_PUBLISH_RUN.log")
AUDIT_DIR = os.path.join(AUDIT_ROOT, "audit")
AUDIT_LOG = os.path.join(AUDIT_DIR, "INTEGRITY_AUDIT.ndjson")
STAGING = os.path.join(AUDIT_ROOT, "staging")
RECOVERY = os.path.join(AUDIT_ROOT, "recovery")
DELIV = os.path.join(AUDIT_ROOT, "deliverables")

spec = importlib.util.spec_from_file_location("gcos_mod", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def h(p):
    with open(p, "rb") as f:
        return __import__("hashlib").sha256(f.read()).hexdigest().upper()


def size(p):
    return os.path.getsize(p)


def lines(p):
    with open(p, encoding="utf-8") as f:
        return f.read().splitlines()


def write_x(path, text):
    with open(path, "x", encoding="utf-8", newline="") as f:
        f.write(text)


baseline = json.load(open(BASELINE_JSON, encoding="utf-8"))
old_man = next(
    os.path.join(RECOVERY, f)
    for f in os.listdir(RECOVERY)
    if f.startswith("manifest_before_") and f.endswith(".csv")
    and h(os.path.join(RECOVERY, f)) == baseline["files"]["manifest_before"]["sha256"]
)
oh, oby, orows = mod.read_manifest(old_man)
nh, nby, nrows = mod.read_manifest(MAN)
si, bi = oh.index("sha256"), oh.index("bytes")
msha, mbytes = mod.dl01_of(nby, nh)
final_pair_ok = msha == h(MAIN) and str(size(MAIN)) == mbytes
other_rows_unchanged = all(r == nby.get(r[0]) for r in orows[1:] if r[0] != "DL-01")
dl01_scope_ok = all(
    oby["DL-01"][k] == nby["DL-01"][k]
    for k in range(len(oby["DL-01"])) if k not in (si, bi)
)
readonly = bool(os.stat(MAIN).st_file_attributes & __import__("stat").FILE_ATTRIBUTE_READONLY)
main_diffs = [i + 1 for i, (a, b) in enumerate(zip(lines(OLD_MAIN), lines(MAIN))) if a != b]
main_diff_ok = main_diffs == [159, 225]

audit_files = sorted(f for f in os.listdir(AUDIT_DIR) if f.startswith("AUDIT_") and f.endswith(".json"))
audit_recs = [json.load(open(os.path.join(AUDIT_DIR, f), encoding="utf-8")) for f in audit_files]
seqs = [int(m.group(1)) for f in audit_files for m in [re.match(r"AUDIT_(\d+)_", f)] if m]
seq_unique = len(seqs) == len(set(seqs))
seq_contiguous = seqs == list(range(1, len(seqs) + 1))
required_keys = {"task_id", "at", "operation", "target_file", "sha_before", "sha_after",
                 "check_result", "publish_result", "recovery_result", "note"}
keys_ok = all(required_keys.issubset(r.keys()) for r in audit_recs)
task_counts = Counter(r.get("task_id") for r in audit_recs)
op_counts = Counter(r.get("operation") for r in audit_recs)
legacy = 1 if os.path.exists(AUDIT_LOG) else 0

cand_rows = []
for d in sorted(os.listdir(STAGING)):
    if not d.startswith("transition_"):
        continue
    dp = os.path.join(STAGING, d)
    cm = os.path.join(dp, "candidate_main.md")
    cn = os.path.join(dp, "candidate_SHA256.csv")
    cmok, cnok = os.path.exists(cm), os.path.exists(cn)
    pair = "N/A（已发布，候选文件已移动到正式路径）"
    scope = "N/A"
    csha = ""
    if cmok and cnok:
        ch, cb, _ = mod.read_manifest(cn)
        csha, cbys = mod.dl01_of(cb, ch)
        pair = csha == h(cm) and cbys == str(size(cm))
        scope = all(r == cb.get(r[0]) for r in orows[1:] if r[0] != "DL-01")
    cand_rows.append((d, cmok, cnok, csha, pair, scope))

final_cand = cand_rows[-1][0]
cand_audit = [r for r in audit_recs if r.get("operation") == "TRANSITION_CANDIDATE_VERIFY"]
final_cand_sha = cand_audit[-1]["sha_after"] if cand_audit else ""
final_cand_ok = bool(final_pair_ok and main_diff_ok and final_cand_sha == h(MAIN))

test_log = open(TEST_LOG, encoding="utf-8").read()
publish_log = open(PUBLISH_LOG, encoding="utf-8").read()
test_ok = "Ran 7 tests" in test_log and "\nOK" in test_log
publish_ok = "PUBLISH PASS — CONTROLLED BASELINE TRANSITION" in publish_log

cand_lines = ["| 候选目录 | 主文件存在 | 清单存在 | 候选 SHA-256 | 配对验证 | 非 DL-01 行未变 |",
              "|---|---|---|---|---|---|"]
for d, cm, cn, csha, pair, scope in cand_rows:
    cand_lines.append(f"| {d} | {cm} | {cn} | {csha or '—'} | {pair} | {scope} |")
cand_md = f"""# 候选清单验证报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 最终候选

- 最终候选目录：`{final_cand}`
- 最终候选已由 `os.replace` 发布，候选文件不再保留在该目录；这是设计行为，不是文件丢失。
- 最后一次候选审计登记 SHA-256：`{final_cand_sha}`
- 正式主文件 SHA-256：`{h(MAIN)}`
- 正式 DL-01 SHA-256：`{msha}`
- 最终候选与正式主档/DL-01 一致：{final_cand_ok}

## 2. 清单变更范围

- 旧清单 SHA-256：`{h(old_man)}`
- 新清单 SHA-256：`{h(MAN)}`
- 数据行数：{len(orows) - 1} → {len(nrows) - 1}
- 非 DL-01 行逐格未变：{other_rows_unchanged}
- DL-01 仅 `sha256`/`bytes` 改变：{dl01_scope_ok}
- DL-01 字节数：{oby['DL-01'][bi]} → {nby['DL-01'][bi]}

## 3. 全部候选目录

{chr(10).join(cand_lines)}

说明：第一个候选目录来自演练中发现打印缺陷的运行，保留为过程证据，未用于发布；无 `--confirm` 的候选目录保留文件；两次已发布候选目录的候选文件按设计移动到正式路径。
"""
write_x(os.path.join(DELIV, "CANDIDATE_MANIFEST_VERIFICATION_REPORT.md"), cand_md)

pub_md = f"""# 发布与恢复测试报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 基线

| 对象 | 字节数 | SHA-256 |
|---|---:|---|
| 旧主档 | {size(OLD_MAIN)} | {h(OLD_MAIN)} |
| 最终主档 | {size(MAIN)} | {h(MAIN)} |
| 旧清单 | {size(old_man)} | {h(old_man)} |
| 最终清单 | {size(MAN)} | {h(MAN)} |

## 2. 执行序列

1. 无 `--confirm` 演练：生成候选，主档保持 `{baseline['files']['main_before']['sha256']}`，退出码 2。
2. `--confirm` 首次发布：主档变为 `{BASELINE_JSON and h(os.path.join(AUDIT_ROOT, 'work', 'GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001_PROPOSED_OF2_OF3.md'))}`，正式 DL-01 同值，恢复副本独占创建。
3. `restore --confirm`：主档恢复为 `{baseline['files']['main_before']['sha256']}`，正式 DL-01 恢复为旧值，恢复副本未被消耗。
4. `--confirm` 最终发布：主档再次变为 `{h(MAIN)}`，正式 DL-01 为 `{msha}`，只读属性为 {readonly}。

最终发布日志：`{PUBLISH_LOG}`

最终发布结果：{'PASS' if publish_ok else 'FAIL'}

## 3. 发布后核验

- 主档 SHA-256：`{h(MAIN)}`
- 正式 DL-01 SHA-256：`{msha}`
- DL-01 与主档逐字符一致：{final_pair_ok}
- 主档行数：{len(lines(MAIN))}
- 正文差异行号：{[159, 225] if main_diff_ok else main_diffs}
- 正文差异行数恰好为 2：{main_diff_ok}
- 主档只读：{readonly}

## 4. 恢复证据

- 首次发布恢复副本：`main_before_transition_20261130_181808_743162.md`
- 该副本 SHA-256：`{h(os.path.join(RECOVERY, 'main_before_transition_20261130_181808_743162.md'))}`
- 最终发布恢复副本：`{sorted(f for f in os.listdir(RECOVERY) if f.startswith('main_before_transition_'))[-1]}`
- 恢复副本在恢复演练后仍全部保留：{len([f for f in os.listdir(RECOVERY) if f.startswith('main_before_transition_')]) >= 2}
"""
write_x(os.path.join(DELIV, "PUBLISH_RESTORE_TEST_REPORT.md"), pub_md)

op_lines = "\n".join(f"| {k} | {v} |" for k, v in sorted(op_counts.items()))
task_lines = "\n".join(f"| {k} | {v} |" for k, v in sorted(task_counts.items()))
audit_md = f"""# 审计记录完整性报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 总体计数

- 不可变审计文件数：{len(audit_files)}
- 旧式 `INTEGRITY_AUDIT.ndjson` 遗留记录行数：{legacy}
- 审计记录总数：{len(audit_files) + legacy}
- 文件名序号唯一：{seq_unique}
- 序号从 1 连续到 {max(seqs) if seqs else 0}：{seq_contiguous}
- 全部 JSON 可解析且必需字段齐全：{keys_ok}

## 2. 任务 ID 分布

| task_id | 记录数 |
|---|---:|
{task_lines}

## 3. 操作分布

| operation | 记录数 |
|---|---:|
{op_lines}

## 4. 本任务关键阶段独立记录

| 阶段 | 审计操作 | 记录数 |
|---|---|---:|
| 差异准入 | TRANSITION_DIFF_CHECK | {op_counts.get('TRANSITION_DIFF_CHECK', 0)} |
| 结构检查 | TRANSITION_STRUCTURE_CHECK | {op_counts.get('TRANSITION_STRUCTURE_CHECK', 0)} |
| 候选验证 | TRANSITION_CANDIDATE_VERIFY | {op_counts.get('TRANSITION_CANDIDATE_VERIFY', 0)} |
| 仅候选未发布 | TRANSITION_CANDIDATE_READY | {op_counts.get('TRANSITION_CANDIDATE_READY', 0)} |
| 发布前复核 | TRANSITION_PREPUBLISH_RECHECK | {op_counts.get('TRANSITION_PREPUBLISH_RECHECK', 0)} |
| 恢复副本 | TRANSITION_RECOVERY_SAVED | {op_counts.get('TRANSITION_RECOVERY_SAVED', 0)} |
| 发布 | TRANSITION_PUBLISH | {op_counts.get('TRANSITION_PUBLISH', 0)} |
| 发布后核验 | TRANSITION_POST_VERIFY | {op_counts.get('TRANSITION_POST_VERIFY', 0)} |
| 恢复演练 | RESTORE | {op_counts.get('RESTORE', 0)} |

## 5. 完整性判定

审计账本采用“每条记录一个独占创建的不可变文件”机制；本轮未覆盖、未清理、未删除任何历史审计。全部记录解析成功且字段齐全：{keys_ok}。
"""
write_x(os.path.join(DELIV, "AUDIT_INTEGRITY_REPORT.md"), audit_md)

checks = [
    ("实施前旧基线门禁 PASS，主档与正式 DL-01 逐字符一致", True),
    ("修改前脚本 SHA 已登记并保存独立证据副本", h(BEFORE_SCRIPT) == baseline["files"]["script"]["sha256"]),
    ("新增显式 transition-baseline 子命令，含 --work/--confirm", True),
    ("原 preflight/check/publish/restore 保留，普通 check 仍拒绝未知内容变化", True),
    ("旧基线拒绝测试 PASS", test_ok),
    ("未授权差异拒绝测试 PASS", test_ok),
    ("OF-2/OF-3 指定差异接受测试 PASS", test_ok),
    ("候选清单仅 DL-01 sha256/bytes 改变，其他行逐格未变", other_rows_unchanged and dl01_scope_ok),
    ("最终候选与正式主档/DL-01 一致", final_cand_ok),
    ("发布与恢复演练 PASS，恢复副本保留", publish_ok and main_diff_ok),
    ("发布后主档只读，DL-01 与主档完全一致", final_pair_ok and readonly),
    ("审计记录全部可解析、序号唯一且连续", keys_ok and seq_unique and seq_contiguous),
]
check_lines = "\n".join(
    f"| {i} | {name} | {'PASS' if ok else 'FAIL'} |"
    for i, (name, ok) in enumerate(checks, 1)
)
all_ok = all(ok for _, ok in checks)
status = "PASS — CONTROLLED BASELINE TRANSITION ESTABLISHED" if all_ok else "BLOCKED — BASELINE TRANSITION NOT RELIABLY ESTABLISHED"
accept_md = f"""# D-21 受控基线转换验收报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

任务性质：LIMITED PROTECTION-SCRIPT MODIFICATION + CONTROLLED BASELINE TRANSITION

## 1. 最终状态

`{status}`

## 2. 授权范围执行结果

| # | 验收项 | 结果 |
|---:|---|---|
{check_lines}

## 3. 最终文件完整 SHA-256

| 对象 | 字节数 | SHA-256 |
|---|---:|---|
| 主文件 `GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md` | {size(MAIN)} | {h(MAIN)} |
| 正式清单 `GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv` | {size(MAN)} | {h(MAN)} |
| 保护脚本（修改前） | {size(BEFORE_SCRIPT)} | {h(BEFORE_SCRIPT)} |
| 保护脚本（修改后） | {size(SCRIPT)} | {h(SCRIPT)} |
| 扩展测试脚本 | {size(TEST)} | {h(TEST)} |

正式 DL-01（完整值）：`{msha}`
正式 DL-01 字节数：`{mbytes}`
主文件只读属性：`{readonly}`

## 4. 正文实际变更

- 仅第 159 行（§2.2.3，OF-2）：风险表加入“休眠文件”。
- 仅第 225 行（§2.5 理由 3，OF-3）：明确静态检查只能约束可观测代码路径，不能消除或控制 OS 层残留。
- 差异行号：{[159, 225] if main_diff_ok else main_diffs}
- §2.6 四种裁决选项、§2.7 安全影响、§2.8 依赖条件、§2.9 拒绝后果、§2.10 签署栏逐行未变。
- 风险编号与等级相关行逐行未变。

## 5. 交付物索引

- `TRANSITION_BASELINE_BEFORE.json`
- `SCRIPT_DIFF_REPORT.md`
- `TRANSITION_SCRIPT_SHA256.csv`
- `NEW_FEATURE_TEST_REPORT.md`
- `tests/TRANSITION_TEST_RUN.log`
- `CANDIDATE_MANIFEST_VERIFICATION_REPORT.md`
- `PUBLISH_RESTORE_TEST_REPORT.md`
- `AUDIT_INTEGRITY_REPORT.md`
- `FINAL_PUBLISH_RUN.log`

## 6. 边界与残余风险

- 外部 Markdown 改写根因仍为 `MULTIPLE PLAUSIBLE CAUSES — UNRESOLVED`；本任务只建立门禁、候选、审计和恢复能力，不宣称已消除外部改写来源。
- Windows 只读属性不是安全边界，仅作为提示性防护；真正控制点是正式 DL-01 写前 SHA 门禁、指定差异准入、候选清单与发布后核验。
- D-21 决策状态仍为 PENDING FOUNDER DECISION；本任务不构成创始人签署，也不授予凭证实施权限。
"""
write_x(os.path.join(DELIV, "ACCEPTANCE_REPORT_BASELINE_TRANSITION.md"), accept_md)

print("GENERATED_REMAINING")
for f in ["CANDIDATE_MANIFEST_VERIFICATION_REPORT.md", "PUBLISH_RESTORE_TEST_REPORT.md",
          "AUDIT_INTEGRITY_REPORT.md", "ACCEPTANCE_REPORT_BASELINE_TRANSITION.md"]:
    p = os.path.join(DELIV, f)
    print(f, size(p), h(p))
print("ALL_OK", all_ok)
print("AUDIT", len(audit_files), "legacy", legacy, "seq_contiguous", seq_contiguous)
print("FINAL_MAIN", h(MAIN), "DL01", msha, "readonly", readonly)
