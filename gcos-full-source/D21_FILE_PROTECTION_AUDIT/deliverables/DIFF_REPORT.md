# D-21 防复发保护实施 — 差异报告

**任务编号**：`GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001`
**授权性质**：LIMITED CONTROLLED FILE-INTEGRITY PROTECTION IMPLEMENTATION（创始人书面批准）
**报告性质**：只记录本次实施造成的变化；未改动的文件逐一列出证据。

---

## 1. 决策内容差异：零

| 对象 | 实施前 | 实施后 | 差异 |
|---|---|---|---|
| 主文件字节 | 58,125 | 58,125 | **0** |
| 主文件行数 | 727 | 727 | **0** |
| 主文件 SHA-256 | `F6967638E7899C9C17547C5E77F997AC` ＋ `14862190F384C6D743DA704603D05D7D` | 同左 | **逐字节相同** |
| 清单 SHA-256 | `6093462D9EB2BFB652361AE1A76ACF43` ＋ `35721CD1EE082F8E3A46D88ADCE6F897` | 同左 | **逐字节相同** |

**证据**：`recovery/main_before_20261130_175241.md` 与现行主文件逐字节比对一致；`recovery/manifest_before_20261130_175241.csv` 与现行清单逐字节比对一致。候选 DL-01 由工作副本重算，结果与既有 DL-01 相同，因此候选清单与正式清单内容相同——**没有借发布之机改动任何决策内容或登记值**。

**发布动作虽然执行了文件替换，但替换的是内容完全相同的字节**。这是为了验证"受控发布 + 发布后复核 + 恢复"整条链路，而不是为了改变决策。

---

## 2. 唯一的文件属性变化

| 属性 | 实施前 | 实施后 |
|---|---|---|
| 主文件 `IsReadOnly` | **False** | **True** |
| 主文件 `Attributes` | `Archive` | `Archive + ReadOnly` |
| 审计记录 | PROTECT：`readonly_before=False readonly_after=True attrs=33` | — |

**明确声明**：Windows 只读属性**不是安全边界**，不能阻止高权限进程、持有写句柄的程序或绕过属性检查的写入。它只是本流程中的一道提示性防护；真正的防线是 P2 写前 SHA-256 门禁、P3 结构检查与 P4 受控发布。

---

## 3. 新增文件（全部在独立保护目录内）

根目录：`GCOS_WORKSPACE_20261127/D21_FILE_PROTECTION_AUDIT/`

| 类别 | 文件 | 说明 |
|---|---|---|
| 脚本 | `gcos_d21_integrity.py` | 唯一新增执行脚本；含 protect / preflight / prepare-work / check / prepare-candidate / publish / restore / audit |
| 工作副本 | `work/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md` | 与主文件逐字节相同的独立副本 |
| 恢复证据 | `recovery/main_before_20261130_175241.md` | 发布前原主文件副本，**恢复演练后仍保留** |
| 恢复证据 | `recovery/manifest_before_20261130_175241.csv` | 发布前原清单副本，**恢复演练后仍保留** |
| 审计 | `audit/INTEGRITY_AUDIT.ndjson` | 首条 PROTECT 记录（只写一次） |
| 审计 | `audit/AUDIT_0001..0015_*.json` | 15 条不可变审计记录 |
| 审计 | `audit/probe_175135.txt` | 追加能力探针（非审计记录，内容仅两行文本） |
| 负面测试 | `tests/corrupt_175215.md` | 写前 SHA 门禁 FAIL-Closed 测试副本 |
| 负面测试 | `tests/damaged_175215.md` | 结构检查失败与发布阻断测试副本 |
| 负面测试 | `tests/corrupt_preflight.md` | 首次尝试留下的空壳副本（写入即被环境锁定，未参与测试） |
| 交付 | `deliverables/FILE_LIST.csv` | 本次实施文件清单 |
| 交付 | `deliverables/SHA256.csv` | 本次实施 SHA-256 清单 |
| 交付 | `deliverables/DIFF_REPORT.md` | 本文件 |
| 交付 | `deliverables/ACCEPTANCE_REPORT.md` | 验收报告 |

**根目录说明文档**：`README_PROTECTION_FLOW.md`（流程、命令与边界）。

---

## 4. 未改动的文件（逐类核验）

| 对象 | 核验方式 | 结果 |
|---|---|---|
| D-21 决策内容（D-21～D-24 四节） | 主文件哈希与实施前逐字节相同 | **未改** |
| D-22 / D-23 / D-24 | 同上（同一文件，零 diff） | **未改** |
| Rev3 / Rev4 / Rev5 | 清单 IN-* 20 份哈希复核 | **20/20 未改** |
| ERRATA-01 / ERRATA-02 / SECTION-234 ERRATA-01 | 清单 DL-08 / DL-10 / DL-12 哈希复核 | **未改** |
| 历史快照与备份 | 未写入 `<BACKUP_ROOT>` 任何既有目录；仅新增快照 | **未改、未删** |
| editor_sdk / Prettier / 插件 / 系统设置 | 未读写配置、未执行任何修改命令 | **未改** |
| Windows 全局审计 | 未启用 | **未改** |
| 数据库 / SQL / Migration / 凭证 / 源码 | 未连接、未执行 | **未触碰** |
| `GCOS_LOCK_KEY` / 创始人签署栏 | 结构检查确认仍为空白 | **未填写、未签署** |

---

## 5. 一处需要声明的脚本变更

发布成功后，我发现 `restore` 原实现用 `os.replace` 直接把恢复副本移动到目标位置，会**消耗掉证据副本**。为使"原主文件能够恢复"可重复验证，我在恢复演练**之前**修改了脚本：改为先复制到目标目录临时文件，再原子替换目标；恢复副本因此保留。

- 该变更只影响 `gcos_d21_integrity.py`，**不影响决策包、清单或任何授权外文件**。
- `SHA256.csv` 登记的是**最终版脚本**的哈希。
- 审计记录中没有单独一条"脚本变更"记录，因为审计字段设计用于文件保护操作；此事在本报告中显式披露，不静默处理。

---

## 6. 差异结论

**决策内容零变化；唯一属性变化是主档只读；其余全部是新增的保护/审计/测试/交付文件。**
