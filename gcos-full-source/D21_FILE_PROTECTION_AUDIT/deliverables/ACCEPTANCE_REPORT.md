# D-21 防复发保护实施 — 验收报告

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001`
**授权**：创始人书面批准，LIMITED CONTROLLED FILE-INTEGRITY PROTECTION IMPLEMENTATION
**最终状态**：

> ## **PASS — D21 ANTI-REWRITE PROTECTION ESTABLISHED**

---

## 1. 逐条验收

| 验收项 | 证据 | 结果 |
|---|---|---|
| 主档只读保护有效 | `PROTECT` 审计：`readonly_before=False → True attrs=33`；PowerShell 复核 `IsReadOnly=True` | **PASS** |
| 写前 SHA 不一致时 Fail-Closed | `tests/corrupt_175215.md`：`PREFLIGHT FAIL`，退出码 **2**；其后清单 SHA 仍为 `6093462D…`，主档仍为 `F6967638…` | **PASS** |
| 工作副本可独立验证 | `work/` 副本与主档逐字节相同；`check` **17/17 PASS**（章节锚点 53 个、表格分隔行 44、空表头表 0、转义与实体计数 0） | **PASS** |
| 未通过结构检查时禁止发布 | `tests/damaged_175215.md`：`STRUCTURE FAIL (12/17)`；`publish --work … --confirm` 输出"禁止发布"，退出码 **2**；主档与清单未变 | **PASS** |
| 发布后 SHA 与 DL-01 一致 | `PUBLISH PASS sha F6967638… readonly True`；发布后主档 SHA = 清单 DL-01 = `F6967638E7899C9C…D05D7D` | **PASS** |
| 原主文件能够恢复 | `RESTORE PASS readonly True`，退出码 0；恢复后 SHA 仍为 `F6967638…`；`recovery/` 两份原件副本**仍完整保留** | **PASS** |
| 所有操作均有审计记录 | **16** 条不可变 `AUDIT_*.json` ＋ 1 条 `INTEGRITY_AUDIT.ndjson`（PROTECT）＝ **17 条**（含收尾整体验收那次 `preflight`）；字段齐备；秘密模式命中 **0** | **PASS** |
| 未触碰禁止范围 | 主文件零 diff；Rev3/4/5 20/20 未变；三份 ERRATA 未变；未改备份/编辑器/插件/系统配置；未启用全局审计；未连库；未填 `GCOS_LOCK_KEY`；未签署 | **PASS** |

---

## 2. P1–P5 实施摘要

| 要求 | 实施 |
|---|---|
| **P1 主档只读** | 已设置；前后属性已审计记录；明确声明只读**不是安全边界**，`README_PROTECTION_FLOW.md` §1 与 §4 两处写明 |
| **P2 写前完整性检查** | `preflight` 从正式清单读取 **DL-01 完整 64 位 SHA**，与主档实际 SHA 及字节数逐位比较；不一致 `exit 2`，不覆盖清单、不接受当前文件为新基线 |
| **P3 写后结构检查** | 17 项：SHA/字节/行数、章节锚点、表格分隔行、空表头表、转义反引号、转义下划线、HTML 实体、§3.1 完整代码跨度可定位/保留/未表格化、签署栏可定位/空白、`GCOS_LOCK_KEY` 参照空白/仍空白/无赋值。**判据全部从 reference 文件派生**（代码跨度由 §3.1 实际行提取；锚点由参照文件抽取；计数与参照比较），未手写长 Markdown 字面串 |
| **P4 受控发布** | 工作副本先过检查 → 保留原主档与原清单副本 → 生成 `staging/candidate_main.md` + `candidate_SHA256.csv` → 验证候选自洽且除 DL-01 外其他行逐格不变 → 显式 `--confirm` 才发布 → 原子替换 → 发布后重算 SHA 并与 DL-01 比对 → 恢复只读。候选清单**不是脚本静默覆盖**，DL-01 只在发布动作中随候选清单替换 |
| **P5 审计** | 独立目录 `D21_FILE_PROTECTION_AUDIT/audit/`，不在 `<BACKUP_ROOT>`；追加式；不含秘密；随既有备份制度纳入 |

---

## 3. 两处必要的环境适配（均已披露）

### 3.1 审计账本改为"每条记录一个不可变文件"

本环境实测：新建文件首次写入后即被外部持有，第二次追加必然 `PermissionError`（与 `backup_log.ndjson`、`2026-11-30.md` 同型）。为不违反"追加式、不得静默覆盖或清理"，采用独占创建的 `AUDIT_NNNN_*.json`，每条记录一个文件；首条 PROTECT 记录保留在 `INTEGRITY_AUDIT.ndjson`。**只新增、不覆盖、不清理**。

### 3.2 发布后修正了 `restore` 实现

原实现用 `os.replace` 直接把恢复副本移动到目标，会消耗证据副本；发布成功后、恢复演练前改为"复制到目标目录临时文件 + 原子替换"，恢复副本因此保留。该变更只影响新增脚本本身；`SHA256.csv` 登记的是最终版脚本哈希。详见 `DIFF_REPORT.md` §5。

---

## 4. 保护能力的边界（不得误读）

1. 只读属性**不是**安全边界，可被高权限进程或持有写句柄的程序绕过。
2. 本流程只在**被遵守时**有效；绕过脚本的外部写入只能由下一次 `preflight` **事后发现**，不能事前阻止。
3. 结构检查能识别"解析—序列化/格式化"类改写，但 SHA-256 比对仍是发现任意内容变化的必要条件。
4. 本次实施**未改变**编辑器、插件、同步工具或系统配置，也**未确认**外部改写根因（取证报告仍为 `MULTIPLE PLAUSIBLE CAUSES — UNRESOLVED`）。因此本保护是**流程性控制**，不是根因修复。

---

## 5. 交付物

- `README_PROTECTION_FLOW.md`
- `deliverables/FILE_LIST.csv`
- `deliverables/SHA256.csv`
- `deliverables/DIFF_REPORT.md`
- `deliverables/ACCEPTANCE_REPORT.md`（本文件）
- `gcos_d21_integrity.py` + `work/` + `recovery/` + `audit/` + `tests/`

---

## 6. 结论

> ## **PASS — D21 ANTI-REWRITE PROTECTION ESTABLISHED**

**本授权仅适用于本任务。** 不构成 D-21～D-24 决策签署权，不构成凭证同步、数据库或应用实施授权。
