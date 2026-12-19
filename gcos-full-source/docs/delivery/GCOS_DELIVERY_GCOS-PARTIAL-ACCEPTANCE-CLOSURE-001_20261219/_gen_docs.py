# -*- coding: utf-8 -*-
"""生成 GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001 的 7 项交付文档。"""
import csv, os
from collections import Counter

BASE = "<AUTHORITY_WORKSPACE>"
OUT = BASE + "/docs/delivery/GCOS_DELIVERY_GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001_20261219"

with open(OUT + "/01_PARTIAL64_ACCEPTANCE_MATRIX.csv", encoding="utf-8-sig") as f:
    acc = list(csv.DictReader(f))
with open(OUT + "/07_UPDATED_143_MATRIX.csv", encoding="utf-8-sig") as f:
    full = list(csv.DictReader(f))

def group(verdict):
    return [r for r in acc if r["验收结论"] == verdict]

done_rows = [r for r in acc if r["验收后状态"] == "DONE"]
evi_rows = [r for r in group("EVIDENCE_REQUIRED")]
gap_rows = group("PARTIAL_GAP")
ext_rows = group("EXTERNAL_BLOCKED")
pass_rows = group("PASS")
st = Counter(r["当前状态"] for r in full)

api_tail = """Test Files  206 passed | 21 skipped (227)
      Tests  1886 passed | 218 skipped (2104)
   Duration  165.39s"""

web_line = """- 退出码：**0**
```text
 Test Files  21 passed (21)
      Tests  323 passed (323)
   Duration  2.36s
```
- 原始日志：`_work_web_fulltest.log`"""

H = []
H.append("# GCOS PARTIAL 验收收口 — GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001\n")
H.append("- 执行日期：2026-12-19（Asia/Shanghai）")
H.append("- 基线 HEAD：`e1fafa5eae8e54f22cdca98e12771d4d0f7dcf97`（本地=远端 delivery，clean；未改 main、未推送、未强推、未建/并 PR）")
H.append("- 权威工作区：`<AUTHORITY_WORKSPACE>`")
H.append("- 备份：`<BACKUP_ROOT>\\CURRENT`（单份滚动、no-prune）")
H.append("- 验收对象：原始 143 项矩阵中的**全部 64 项 PARTIAL**（ID/描述/验收条件原样保留，未缩减为 56 项，未混入其他分类）\n")
H.append("## 执行原则落地")
H.append("- 未推倒重做任何已有实现；未重复编写相同测试；复用 GAP_TRIAGE_002 事实核验与全量测试结果。")
H.append("- 按内部验收条件判定：内部 Mock/Sandbox 通过不因真实 Provider 未授权而否定（原则 7）；真实资金/生产验证不冒充通过（原则 8）。")
H.append("- 不为提高 DONE 数量降低验收标准；EXTERNAL_BLOCKED 与 PARTIAL_GAP 如实区分。\n")
H.append("## 验收结论总览（唯一主结论）\n")
H.append("| 结论 | 数量 | 处理 |")
H.append("|---|---:|---|")
H.append(f"| PASS | {len(pass_rows)} | 直接转 DONE |")
H.append(f"| EVIDENCE_REQUIRED | {len(evi_rows)} | 复用现有测试/补最小证据，通过后转 DONE |")
H.append(f"| PARTIAL_GAP | {len(gap_rows)} | 保留实现，记录最小补齐范围 |")
H.append(f"| EXTERNAL_BLOCKED | {len(ext_rows)} | 内部能力验收通过，外部阻塞分开记录 |")
H.append(f"| FAIL | 0 | 本轮未发现需修复的明确错误/安全缺陷 |")
H.append(f"| **合计** | **{len(acc)}** | |\n")
H.append(f"**转 DONE 共 {len(done_rows)} 项**：" + "、".join(r["需求ID"] for r in done_rows) + "\n")
open(OUT + "/00_ACCEPTANCE_SUMMARY.md","w",encoding="utf-8").write("\n".join(H))

# 交付2+3：转DONE（PASS 与 EVIDENCE_REQUIRED 分开列）
L = ["# 交付 2/3 — 已通过并应转为 DONE 的需求\n"]
L.append("## 2. PASS（现有实现满足全部内部验收要求，直接转 DONE）\n")
L.append("| ID | 描述 | 验收依据 | 证据 |")
L.append("|---|---|---|---|")
for r in pass_rows:
    L.append(f"| {r['需求ID']} | {r['描述']} | {r['验收依据']} | {r['验收证据']} |")
L.append("\n## 3. EVIDENCE_REQUIRED（实现基本完整，复用/补最小证据后转 DONE）\n")
L.append("| ID | 描述 | 验收依据 | 证据 |")
L.append("|---|---|---|---|")
for r in evi_rows:
    L.append(f"| {r['需求ID']} | {r['描述']} | {r['验收依据']} | {r['验收证据']} |")
L.append("\n> 说明：以上 11 项验收后状态均已在 `07_UPDATED_143_MATRIX.csv` 更新为 DONE，可逐项追溯到代码/接口/测试。")
open(OUT + "/02_TO_DONE_AND_EVIDENCE_CLOSED.md","w",encoding="utf-8").write("\n".join(L))

# 交付4：PARTIAL_GAP 最小补齐范围
G = ["# 交付 4 — 真实功能缺口与最小补齐范围\n"]
G.append(f"共 {len(gap_rows)} 项。均保留已有实现，仅列出最小补齐范围；本轮不推倒重做、不虚标 DONE。\n")
G.append("| ID | 描述 | 缺口性质 | 最小补齐范围 | 可追溯证据 |")
G.append("|---|---|---|---|---|")
for r in gap_rows:
    G.append(f"| {r['需求ID']} | {r['描述']} | {r['验收依据']} | 见验收依据所述缺口 | {r['验收证据']} |")
open(OUT + "/04_PARTIAL_GAPS_MIN_SCOPE.md","w",encoding="utf-8").write("\n".join(G))

# 交付5：EXTERNAL_BLOCKED
E = ["# 交付 5 — 内部通过但外部阻塞的需求及原因\n"]
E.append(f"共 {len(ext_rows)} 项。内部能力已按验收条件验收通过，**不重新开发内部部分**；外部条件（真实 Provider / schema 授权 / DEC 决策）单独记录。\n")
E.append("| ID | 描述 | 外部阻塞类别 | 具体原因 | 内部能力证据 |")
E.append("|---|---|---|---|---|")
for r in ext_rows:
    if r["需决策"].strip().upper() in ("YES","Y","TRUE") or r["需求ID"].startswith("NEW_GAP") or r["需求ID"]=="ORD-005":
        cat = "DEC 决策/数据库授权"
    elif r["外部依赖"].strip().upper() in ("YES","Y","TRUE") or any(k in r["验收依据"] for k in ("Provider","EXT-")):
        cat = "真实 Provider/外部服务"
    else:
        cat = "schema 授权/外部基础设施"
    E.append(f"| {r['需求ID']} | {r['描述']} | {cat} | {r['验收依据']} | {r['验收证据']} |")
open(OUT + "/05_EXTERNAL_BLOCKED.md","w",encoding="utf-8").write("\n".join(E))

# 交付6：测试命令/退出码/结果
T = ["# 交付 6 — 验收测试实际命令、退出码与结果\n"]
T.append("## 6.1 API 全量测试（验收运行证据主体）")
T.append("```bash")
T.append("cd " + BASE)
T.append("pnpm --filter @gcos/api test")
T.append("```")
T.append("- 退出码：**0**")
T.append("```text")
T.append(api_tail)
T.append("```")
T.append("- 原始日志：`_work_api_fulltest.log`")
T.append("- 说明：21 skipped 文件 / 218 skipped 用例均为隔离环境依赖用例（PG16 集成、真实 Provider、runtime 集成等），**不计 PASS**；SKIP/NOT_RUN/BLOCKED 保持原语义。\n")
T.append("## 6.2 Web 端测试")
T.append("```bash")
T.append("cd " + BASE)
T.append("pnpm --filter @gcos/web test")
T.append("```")
T.append(web_line + "\n")
T.append("## 6.3 测试复用与逐项映射")
T.append("- 64 项的 `现有测试` 字段逐条与全量日志的文件级 PASS/SKIP 状态匹配，结果见 `01_PARTIAL64_ACCEPTANCE_MATRIX.csv` 的 `验收证据` 列。")
T.append("- 对 `现有测试=NONE` 的项（SUB/SUSAGE/ADM/SEC/OPS/AN 部分），复用 `unified-domain.test.ts`、`fee-simulation.controller.ts` 等领域的真实测试与源码接线核验，不新写重复测试。")
T.append("- 对 OPS-003：源码核验发现 Controller + InMemory/PG 双 Repository 已完整接线（`unified.module.ts:74-83`），矩阵原 `API/PG 未接线` 描述过时，据此按 EVIDENCE_REQUIRED 补证后转 DONE。")
open(OUT + "/06_TEST_RESULTS.md","w",encoding="utf-8").write("\n".join(T))

# 交付7：更新矩阵状态数量
S = ["# 交付 7 — 更新后的 143 项矩阵及各状态数量\n"]
S.append("完整矩阵：`07_UPDATED_143_MATRIX.csv`（143 行，原 21 列 + 验收结论/验收后状态/验收依据/验收证据 4 列）\n")
S.append("| 状态 | 更新前 | 更新后 | 变化 |")
S.append("|---|---:|---:|---:|")
before = {"DONE":55,"PARTIAL":64,"IMPLEMENTED_UNVERIFIED":5,"BLOCKED_EXTERNAL":8,"BLOCKED_AUTH":9,"NOT_IMPLEMENTED":2}
for k in ["DONE","PARTIAL","IMPLEMENTED_UNVERIFIED","BLOCKED_EXTERNAL","BLOCKED_AUTH","NOT_IMPLEMENTED"]:
    S.append(f"| {k} | {before[k]} | {st[k]} | {st[k]-before[k]:+d} |")
S.append(f"| **合计** | **143** | **{sum(st.values())}** | 0 |")
S.append("\n- 仅 11 项 PARTIAL → DONE；其余 53 项 PARTIAL 中 33 项为 PARTIAL_GAP、20 项为 EXTERNAL_BLOCKED（内部通过、外部阻塞，主状态保留 PARTIAL 以区分内外）。")
S.append("- IMPLEMENTED_UNVERIFIED(5)、BLOCKED_EXTERNAL(8)、BLOCKED_AUTH(9)、NOT_IMPLEMENTED(2) 均不在本任务 64 项范围内，状态不变。")
open(OUT + "/07_UPDATED_MATRIX_COUNTS.md","w",encoding="utf-8").write("\n".join(S))

print("交付文档生成完成:")
for fn in sorted(os.listdir(OUT)):
    if fn.endswith(".md"):
        print("  ", fn)
