# GCOS-BACKUP-POLICY-004-PERSISTENCE-AND-RECOVERY-001 — 最终交付报告

任务目标：修复 POLICY-004 最后两个落地缺口（项目指令固化、失效 source 配置），恢复可用的正式备份入口，为 Commercial V1 Phase 2 清除 D-5 备份阻断。
执行边界：只读核对 + 修改 AGENTS.md / 备份配置 / 必要测试；不连数据库、不执行 SQL/Migration、不格式化、不删除、不创建新的正式完整备份包。
完成时间：2026-12-04 GMT+8。

---

## 一、AGENTS.md 实际写入

- 写入位置：`GCOS_WORKSPACE_20261127/AGENTS.md` 第 48–68 行，独立章节 `## 雙區域工作與備份制度（GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004）`。
- 写入方式：11 条永久规则完整、逐条落盘（非链接占位）。
- 覆盖规则 1–11：唯一权威工作源、工作区内完成一切开发、普通产出物不建新包、变化文件增量同步 CURRENT、仅代码更新建新包且连续任务合并一次、验证成功后才设 CURRENT、历史不可变且最多 20 份、仅在成功后轮换、临时副本+SHA+完整性+原子替换+失败保留、禁止 ZIP 内开发、禁止每句/每轮/每产出物建包。
- AGENTS.md SHA256：`21d5a75d2fd55ffe1b91c2caa147e6bc82cb98d32211013e7741233e0f25271c`

## 二、6 个失效 source 最终处理结果

原 I 盘路径全部随格式化 LOST。逐项核对 E 盘 / Downloads，只对确认存在且属于备份范围的资源处理，丢失资产不伪造路径、不用相似名冒充。

| source id | 原路径 | 状态 | 处理 |
|---|---|---|---|
| website_oneclick_win_dir | <BACKUP_ROOT>网站_Windows一鍵啟動版 | LOST | 移出 sources，记入 excluded_sources；Downloads 仅 GCOS-Win11一键启动包（名称不同，不冒充） |
| website_oneclick_win_zip | <BACKUP_ROOT>网站_Windows一鍵啟動版.zip | LOST | 同上，无精确同名 ZIP |
| website_mvp_m7_dir | <BACKUP_ROOT>-MVP-M7-完整可用版-端到端44測試全過 | LOST | 移出 sources，无同名目录副本 |
| website_mvp_m7_zip | <BACKUP_ROOT>-MVP-M7-完整可用版-端到端44測試全過.zip | LOST | 移出 sources，无同名 ZIP 副本 |
| website_source_i_zip | <BACKUP_ROOT>网站源码.zip | LOST | 移出 sources；GCOS.zip 等名称不同不冒充 |
| archive_preexisting_unmanaged | <BACKUP_ROOT>/GCOS_产出物分类打包_20261126.zip | EXCLUDED | 同名同 SHA 副本（c8eee09a…2c5b5c2）已由 archive_recovery_control 完整覆盖；不重定向制造重复，记 covered_by_source_id |

- 处理结果：5 项 LOST（不可恢复）+ 1 项 EXCLUDED（可恢复、已被覆盖）。
- 防虚假成功：`sources` 由 52 降至 46，missing 由 6 降为 0；备份系统不会因这些已丢失资源产生虚假成功结果。
- 审计留痕：新增 `excluded_sources`（6 条，含 status / reason / recoverable / 证据）与 `excluded_sources_policy`。备份脚本仅遍历 `sources`，不受影响。

## 三、config.json

- 路径：`GCOS_BACKUP_SYSTEM/config.json`
- SHA256：`4bc4c92854a155a7a697ca8a28fe739252ca50ff49f3475265681296aac8e152`
- 关键字段：`policy_id=GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`、`retention=20`、`sources=46`、`missing=0`、`excluded_sources=6`。
- 修改前原件：`evidence/config.json.bak_POLICY004_20261204_004059`（SHA `ad32eb30…ac4075`）。测试后复核真实 config SHA 未变。

## 四、备份脚本是否修改

- `GCOS_BACKUP_SYSTEM/gcos_backup.py`：**未修改**。
- SHA256：`ffe6d47edabd74708e2cc7e300501f2f6e42dc2cdf683ea2f4c07c62822f1a5e`
- 核验结论：现有脚本已实现 POLICY-004 全部逻辑门禁——code-change 门禁（CODE_CHANGE_DECLARATION_REQUIRED）、CURRENT 指针 fail-closed、update-current 临时副本+SHA+完整性校验+原子替换+失败回滚、验证成功后才设 CURRENT、成功后才 20 份轮换、prune 仅对 PASS 受管备份生效。故无需改脚本，也就不触发“修改脚本必须新建完整备份”的义务。
- 新增测试脚本：`test_policy004_persistence.py`（证据副本在 evidence/，SHA `dea9039c…ce7f3`），属测试工具，不是备份脚本本体。

## 五、POLICY-004 自动化测试（8/8 PASS）

测试脚本用临时目录与模拟失败，不连库、不碰真实 I 盘、不创建正式备份包。可复现：`python GCOS_BACKUP_SYSTEM/test_policy004_persistence.py`。

| 测试 | 结果 | 证据 |
|---|---|---|
| T1 配置路径存在性 | PASS | real sources=46 missing=0 |
| T2 POLICY-004 规则一致性 | PASS | agents_anchors / config / script / gate 全 True |
| T3 普通产出物不创建完整备份 | PASS | 无 --code-change 时 CODE_CHANGE_DECLARATION_REQUIRED，backup_dirs_created=0 |
| T4 变化文件增量更新 CURRENT | PASS | status=PASS，内容 v1→v2，backup_dirs 1→1 |
| T5 CURRENT 更新失败保留原文件 | PASS | 模拟失败后原文件字节一致，verify=PASS |
| T6 完整备份成功后才设为 CURRENT | PASS | verify=PASS 后 current 指向新包，index status=PASS |
| T7 最多保留 20 份有效备份 | PASS | 25→20，保护新包保留，删除 5 份 |
| T8 SHA / ZIP 完整性 | PASS | zip testzip=OK，sha 长度 64 |

- 汇总文件：`evidence/POLICY004_TEST_RESULTS.json`，overall=PASS（8/8）。
- 说明：初版 T7 因测试用例 protect_id 拼写错误（`20262500` vs `20260025`）失败，修正测试用例后全通过；脚本本身未发现问题。

## 六、CURRENT 安全更新测试

- T4：增量更新仅改变化文件，备份包数量不变（1→1），CURRENT 指针内容正确。
- T5：模拟失败（文件未被任何 source 覆盖）后，原 doc.md 字节完全保留、verify=PASS，证明“失败保留原 CURRENT”。
- 机制：临时 staging 目录 → 逐文件 SHA 校验 → os.replace 原子替换 → verify_backup 全包校验 → 成功后 set_current；异常时按备份字节回滚并恢复原 manifest。

## 七、20 份轮换测试

- T7：构造 25 个受管备份（含 PASS meta），调用 prune_delete_managed(retention=20, protect_id=新包) → 剩余 20、受保护包保留、删除 5、index 同步。
- POLICY-004 §6/§8 一致：轮换只在完整备份成功验证后触发，普通产出物更新不触发。

## 八、I 盘容量与文件系统

- 文件系统：NTFS（卷标「文檔」）。
- 容量：总 157.74 GiB，可用 157.64 GiB（已用 99 MB），当前 `<BACKUP_ROOT>` 为空、备份目录 0 个。
- 建议：格式化后可继续作为独立 BACKUP AREA；单次 payload 约 2.6 GiB，20 份轮换约需 53–70 GiB，157 GiB 充足；保持 `backup_root=<BACKUP_ROOT>` 与 `staging_root` 同盘、NTFS、独占备份用途。

## 九、是否具备创建首份正式完整备份的条件

- 判定：**具备（READY）**。
- 依据：I 盘 157.64 GiB 可用且 NTFS；`<BACKUP_ROOT>` 存在；46 个 source 全部有效、missing=0；脚本门禁与 POLICY-004 一致；CURRENT 指针可由首份备份的 set_current 初始化。
- 但按任务边界：本任务只改 AGENTS.md 与 config（脚本未改），按 POLICY-004 §3 与任务第四节，**不创建新的完整备份包**。首份正式完整备份应在首次真实代码变更后、以 `--code-change --code-change-summary` 触发创建。

## 十、最终状态

```text
POLICY_004_AGENTS_MD:        PASS (11 rules, SHA 21d5a75d...0f25271c)
EXCLUDED_SOURCES:            6 (5 LOST + 1 EXCLUDED)
CONFIG_SOURCES:              46 / MISSING 0
CONFIG_SHA256:               4bc4c928...aac8e152
BACKUP_SCRIPT_MODIFIED:      NO (SHA ffe6d47e...22f1a5e)
BACKUP_SCRIPT_POLICY004:     CONSISTENT
POLICY004_TESTS:             8/8 PASS
CURRENT_UPDATE_TEST:         PASS (T4/T5)
RETENTION_20_TEST:           PASS (T7)
I_DRIVE_FILESYSTEM:          NTFS
I_DRIVE_FREE:                157.64 GiB
FORMAL_BACKUP_CREATED:       NO (by task boundary)
FIRST_FORMAL_BACKUP_READY:   YES (after next real code change)
PHASE2_D5_BACKUP_BLOCKER:    CLEARED (capacity + config both ready)
```

完成后停止，未扩大任务范围。
