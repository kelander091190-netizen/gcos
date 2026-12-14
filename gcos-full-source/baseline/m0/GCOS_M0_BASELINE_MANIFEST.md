# GCOS M0-01 · 唯一工程基线清单（Baseline Manifest）

> 本清单是 GCOS M0-01 设计阶段的**唯一权威文件基线**。WorkBuddy（网页版 AI 开发环境）与 Cursor（本地 IDE）**必须遵守同一基线**：任何开发、审查、引用、修改均以本清单列出的文件、版本与 SHA-256 为准。
>
> 生成时点：M0-01 最终冻结前检查（R2.2 之后）。所有 SHA-256 由本清单所列文件**实际内容**计算（`sha256sum`），非虚构。文件缺失或内容异常均如实标注。
>
> **创始人审批决议（有条件冻结）**：创始人已批准将 PRD v2.2、M0-01 文件 01–16、19 与本清单作为唯一设计基线；17/18 号审查报告已从历史原始版本恢复并重算哈希，标为 REVIEW_RECORD（详见 §8）。冻结不代表任何未决事项获批、不代表进入 M1。
>
> **状态定义**：ACTIVE = 有效设计基线，可作为开发依据；ARCHIVED = 历史版本，仅供追溯、不得作为基线；OPEN = 文件存在但内容/决策待确认或有异常，未解决前不作为权威依据；REVIEW_RECORD = 审查/记录性文件，已恢复或归档留痕，但不作为 ACTIVE 工程规格或独立业务需求来源。

---

## 1. PRD 权威版本

| 项 | 内容 |
| --- | --- |
| 唯一主需求基线 | `01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`（183,550 字节） |
| 全文检索版（含表格，非独立基线） | `01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`（235,536 字节） |
| DOCX SHA-256 | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` |
| MD SHA-256 | `33172ba58312f7763b6bd8a715fe7428d36cb184c3e496699793f49d7c183bfc` |
| 权威范围 | 产品需求、业务规则、Requirement ID、优先级、验收标准的**唯一来源**。DOCX 为准，MD 为其抽取检索版；两者需求 ID 集合一致。 |
| 排除项 | `08_ARCHIVE/` 全部旧版/精简稿为 ARCHIVED，不得作为有效需求基线。 |
| 状态 | ACTIVE（PRD）；v2.2 明确覆盖 v2.1，未被覆盖的 v2.1 细节继续有效。 |

---

## 2. M0-01 文件清单（01–19）

| ID | 文件名 | 版本 | 状态 | 字节 | SHA-256 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | `docs/01_PRODUCT_MAP.md` | v2.2-R1 | ACTIVE | 9080 | `7f460fda9e0c89cfce74d8dbbda47d5a3d30ec976369dbf9fdcfd1af6b9e504a` | 产品地图、21 模块 |
| 02 | `docs/02_REQUIREMENT_TRACEABILITY.md` | v2.2-R1 | ACTIVE | 53660 | `bc5a769df100fd95ca3207ec3fcf39cd72f0325bd2d3bb734bc4c4dc717f925f` | 136 条 RTM，P0 100% 追踪 |
| 03 | `docs/03_ARCHITECTURE.md` | v2.2-R2.2 | ACTIVE | 44238 | `db28eede9a7190e889460e73ec3a57aacc3a5d3d687cc35da614ed273559b450` | 系统架构；R2.2 含 §4.1.2 |
| 04 | `docs/04_DATA_MODEL_ERD.md` | v2.2-R1 | ACTIVE（设计级） | 7457 | `b997ddfba705b4a9cb5619996902aa10ff8246e8ef279ca95344ae289c6f9753` | ERD；字段级以 migration 审查为准（OPEN-M0-06）；Connected Account/Settlement 独立实体缺口见 R1 审查 |
| 05 | `docs/05_RBAC_MATRIX.md` | v2.2-R1 | ACTIVE | 6208 | `5d4b91c4b29ec2a91e9c72ad046888d3d3e61f3f214d7bc9b3b5f761b82d6d19` | RBAC 权限矩阵 |
| 06 | `docs/06_STATE_MACHINES.md` | v2.2-R1 | ACTIVE | 8501 | `dc7b95f83ef7493f438ac079cb66f6bea3d3afdebc211ef54372df26abe7a05c` | 六套状态机 |
| 07 | `docs/07_OPENAPI_P0.yaml` | OpenAPI 3.1.0 | ACTIVE（骨架） | 12642 | `ccb6d3031bec831265c8fa01ed77ac8de8906839bfb7acbaf42eb85e4e107a7a` | P0 契约骨架；完整 endpoint/字段/枚举待补（OPEN-M0-02） |
| 08 | `docs/08_PROVIDER_CAPABILITY_MAPPING.md` | v2.2-R1 | ACTIVE | 7406 | `1655974f7da54fa181a69a2ce47b1d1a66961ebe7a939132812440d32c499c08` | 能力映射；B 路径默认 DISABLED，9 字段/证据 OPEN |
| 09 | `docs/09_MONEY_FLOW_B_PATH.md` | v2.2-R1 | ACTIVE | 11824 | `cc9e864367bd6e9976f72bdd8f1cc86fc6b10402845f1aa13c2c0302dcaffcf9` | B 路径资金流；未虚构 endpoint，能力 OPEN |
| 10 | `docs/10_TEST_STRATEGY.md` | v2.2-R1 | ACTIVE | 5513 | `73b81cf8e3c5693bca55fae87b41eada46c48f2c7135530552496d5b50821502` | 测试策略（设计，非执行结果） |
| 11 | `docs/11_P0_BACKLOG.md` | v2.2-R1 | ACTIVE | 4201 | `026e50b972e7d218db2fb4c7139f9c2d882920513ac4cc33c33be05208717855` | P0 六流程切片 K1–K8 |
| 12 | `docs/12_OPEN_DECISIONS.md` | v2.2-R2.2 | ACTIVE | 11985 | `dbe1d346906b54038839a38fa2d8bf1c723b95f0655917e1a8caae9e1a53e348` | EXT/BASE/OPEN 决策登记；R2.2 含 OPEN-M0-09/10 |
| 13 | `docs/13_ARCHITECTURE_DECISIONS.md` | v2.2-R2.2 | ACTIVE | 16133 | `abe6a45daf396acbc9029ac81e96ccefc28f60d125684102cec176790cfb158f` | ADR-001~015 |
| 14 | `docs/14_DATA_AND_EVENT_FLOW.md` | v2.2-R2.2 | ACTIVE | 40225 | `ec6b877698893d424630f42107e116150a17e6d3cdbfbb58162f68738b975014` | 数据与事件流；R2.2 含 §3.10.4/§3.10.5/§7.4 第7条 |
| 15 | `docs/15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md` | v2.2-R2 | ACTIVE | 5236 | `d57b09a3e36a48cbfa3a08fdf4c28c02637afa82612be43983b8f03735ede645` | 环境与部署；五个 Gate；沙箱非生产 |
| 16 | `docs/16_MODULE_PRIORITY_MATRIX.md` | v2.2-R2.2 | ACTIVE | 14549 | `24340d63ca1fdde5dd1beead4504cde15cf635f1ad3ef203d07e294837172969` | 模块优先级；SUB/USAGE 双向追溯 |
| 17 | `docs/17_R2_1_ENGINEERING_REVIEW.md` | R2.1 审查报告（原始正文） | **REVIEW_RECORD（已恢复）** | 11140 | `371abaaa7a651dcd70b5f432a6e61a085588398bff130356a6474742a795a16f` | 依创始人决议从会话历史原始 Write 内容恢复（非凭记忆重建）；哈希已重算并校验通过。不作为 ACTIVE 工程规格 |
| 18 | `docs/18_R2_2_ENGINEERING_REVIEW.md` | R2.2 审查报告（原始正文） | **REVIEW_RECORD（已恢复）** | 13927 | `bd13754de0efec645b668ed4c3e39401a932176a57524fc6654d2f2dbe78fa8b` | 依创始人决议从会话历史原始 Write 内容恢复（非凭记忆重建）；哈希已重算并校验通过。不作为 ACTIVE 工程规格 |
| 19 | `docs/19_M0_FINAL_FREEZE_REVIEW.md` | M0 Final Freeze Review | **REVIEW_RECORD** | 2631 | `303c9f1fc84fbd8eb4ba0d54eb4e682c6d3c7990334c446c2852ee1c023889b5` | 创始人决议：19 标记为 REVIEW_RECORD，不作为独立业务需求来源。当前正文为创始人审批决议文本（覆盖原冻结审查报告），如实记录不虚构 |

**基线清单自身**：`GCOS_M0_BASELINE_MANIFEST.md` —— 本文件哈希在其生成后才能确定，不纳入自引用表；校验时以工作区实际文件为准（`sha256sum GCOS_M0_BASELINE_MANIFEST.md`）。

**缺失文件**：无。01–19 编号文件均存在。17/18 曾出现正文被指令文本覆盖的完整性异常，本轮依创始人决议从会话历史原始版本恢复，并如实记录恢复来源与新哈希；未凭记忆重建、未虚构哈希。17/18/19 均为 REVIEW_RECORD，不纳入 ACTIVE 工程规格。

---

## 3. 旧版本归档规则

1. **归档目录**：`08_ARCHIVE/`（及任何 `*_ARCHIVE` 目录）仅用于历史追溯，其中精简稿与旧版 PRD **不得**作为有效需求基线。
2. **版本演进**：M0-01 文件以 R1 → R2 → R2.1 → R2.2 → Final Freeze 递增；新版本在**原文件内增量修订**并升版号，附录修改说明/对照表。若需保留旧版正文，须显式复制到 `08_ARCHIVE/` 并标注"ARCHIVED + 原 SHA-256 + 归档日期 + 归档原因"。
3. **禁止**：不得删除需求 ID、降低 MUST、修改 PRD 商业规则；不得用 ARCHIVED 文件覆盖 ACTIVE 文件。
4. **ADR 版本**：架构决策以 ADR 编号递增（现 ADR-001~015）；变更既有决策须**新增 ADR** 或明确升版并记录备选与后果，不得静默改写已 Accepted 的 ADR 正文。

---

## 4. WorkBuddy 与 Cursor 必须遵守相同基线的规则

1. **单一事实源**：两者均以本清单 + PRD v2.2 为唯一基线；不得各自维护分叉的需求清单、架构或决策表。
2. **哈希校验**：在开始开发/审查前，两者应按本清单 SHA-256 校验本地文件；哈希不符须停止并报告，不得静默使用不一致版本。
3. **变更同步**：任一端修改基线文件，须同步更新另一端与本清单的哈希、版本、状态；未同步的修改视为无效分叉。
4. **OPEN 一致**：EXT/BASE/OPEN 决策状态在两端一致；fail-closed/disabled 行为不得在一端被放宽。
5. **禁止越界**：两端均不得擅自决定国家/主体/费率/币种/Provider 能力，不得把 MUST 降为 SHOULD，不得启用 Live Payment 或连接真实 Provider，除非创始人书面批准。

---

## 5. 文件修改及 ADR 版本变更规则

1. **修改触发**：任何基线文件修改须先提交 Decision Request（影响模块、数据迁移、用户影响、安全/合规影响）。
2. **版本规则**：小幅澄清/补齐 → 升补丁标识（如 R2.2 → R2.2.1）；结构性变更 → 升小版本（R2.2 → R3）；均须写修改说明与对照表。
3. **ADR 规则**：新增决策用新 ADR 编号；修改已 Accepted 决策须新开 ADR 并在旧 ADR 标注"superseded by ADR-xxx"，不得直接改写历史决策正文。
4. **清单更新**：每次修改后重算 SHA-256、更新本清单对应行（版本/字节/哈希/状态）、更新时间；PRD/Architecture/OpenDecisions 三者任一变更须同步核对另两者一致性。
5. **审批门**：基线冻结后（见 19 报告第 5、7 节），修改须创始人书面批准；未经批准不得改动 ADR-001~015、P0 范围、业务不变量、四币种规则、B 路径禁用默认值、多租户隔离基线。

---

## 6. PRD、Architecture、Open Decisions 三者权威范围

| 文件 | 权威范围 | 不得越界 |
| --- | --- | --- |
| **PRD v2.2**（§1 权威版本） | 需求 ID、业务规则、优先级、验收标准、商业规则的**唯一来源** | 架构/决策文件不得新增、删除、改写 PRD 需求或商业规则；冲突以 PRD 为准并列 OPEN |
| **Architecture（03 + 13 ADR）** | 系统设计、模块划分、依赖、多租户隔离、RLS、Outbox/Inbox、状态机落地、事件语义、能力开关、币种分离等技术决策 | 不得在此决定业务规则、费率、市场、主体、币种取值；不得擅自启用 Provider 能力 |
| **Open Decisions（12）** | 所有未决事项的**唯一登记处**：EXT/BASE/OPEN 编号、责任人、证据、最晚阶段、未决行为、影响 | 不得在其他文件私自"假定已决"或推测补完；决策变更须回到 12 登记并同步 ADR/架构 |

**一致性规则**：三者出现冲突时，业务规则以 PRD 为准、技术决策以 Architecture/ADR 为准、未决状态以 Open Decisions 为准；任何冲突须登记 Decision Request，等待创始人确认，不得自行选择一方。

---

## 7. 校验方法

```bash
cd /workspace
sha256sum -c <<'EOF'
771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd  01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx
33172ba58312f7763b6bd8a715fe7428d36cb184c3e496699793f49d7c183bfc  01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md
db28eede9a7190e889460e73ec3a57aacc3a5d3d687cc35da614ed273559b450  docs/03_ARCHITECTURE.md
dbe1d346906b54038839a38fa2d8bf1c723b95f0655917e1a8caae9e1a53e348  docs/12_OPEN_DECISIONS.md
ec6b877698893d424630f42107e116150a17e6d3cdbfbb58162f68738b975014  docs/14_DATA_AND_EVENT_FLOW.md
24340d63ca1fdde5dd1beead4504cde15cf635f1ad3ef203d07e294837172969  docs/16_MODULE_PRIORITY_MATRIX.md
371abaaa7a651dcd70b5f432a6e61a085588398bff130356a6474742a795a16f  docs/17_R2_1_ENGINEERING_REVIEW.md
bd13754de0efec645b668ed4c3e39401a932176a57524fc6654d2f2dbe78fa8b  docs/18_R2_2_ENGINEERING_REVIEW.md
303c9f1fc84fbd8eb4ba0d54eb4e682c6d3c7990334c446c2852ee1c023889b5  docs/19_M0_FINAL_FREEZE_REVIEW.md
EOF
```

> 上述为示例校验片段；完整 01–19 与 PRD 哈希见第 2 节表格。哈希随文件修改而变，修改后须重算并更新本清单。17/18/19 为 REVIEW_RECORD，其哈希同样纳入校验以防内容再次被意外覆盖。

---

## 8. 创始人审批决议记录（有条件冻结）

> 决议名称：**GCOS M0-01 設計基線有條件凍結**。本节如实记录创始人审批决议，作为冻结状态与后续规则的权威依据。

**8.1 批准事项** — 创始人原则批准以下为 GCOS 后续工程工作的唯一设计基线：

- PRD v2.2；M0-01 文件 **01–16**；M0-01 文件 **19**（REVIEW_RECORD 角色）；本基线清单。
- 批准 R2.2 增量修订：① ConsumerSetVersion 与历史 Backfill 管理；② SECURITY DEFINER 与 RLS 执行上下文约束；③ DownloadGrant／签名 URL／CDN 撤销边界；④ 其他已通过静态一致性检查的 R2/R2.1/R2.2 设计。

**8.2 17/18 号文件处置结果** — 按决议处理规则执行：

| 决议规则 | 执行结果 |
| --- | --- |
| 优先从原始历史版本恢复 | ✅ 已从会话历史原始 Write 内容（`17` 记录 idx=521、`18` 记录 idx=710）逐字恢复，非凭记忆重建 |
| 恢复后重新计算 SHA-256 | ✅ 17=`371abaaa…a16f`、18=`bd13754d…78fa8b`，`sha256sum` 实算并与写入内容逐字节一致 |
| 不得凭记忆重建冒充原始报告 | ✅ 未重建、未虚构；来源为历史记录原始正文 |
| 17/18 不作为 ACTIVE 工程规格 | ✅ 状态设为 REVIEW_RECORD |

**8.3 19 号文件** — 按决议标记为 **REVIEW_RECORD**，不作为独立业务需求来源；当前正文为创始人审批决议文本，已如实记录真实字节与哈希。

**8.4 未决事项处理** — EXT-001~012、BASE-001~008、OPEN-M0-01~10 全部保持原状；本次冻结不代表任何未决事项获批。所有未决支付能力、国家准入、费率、资金分配及 Provider 能力继续 **fail-closed**；Airwallex B 路径维持 capability `DISABLED`、`live_enabled=false`。

**8.5 冻结后修改规则** — 任何改变已冻结需求或架构决策的修改必须：① 提交 Decision Request；② 评估影响范围；③ 新增或升级 ADR；④ 更新相关架构文件及 OPEN_DECISIONS；⑤ 更新 Baseline Manifest 与 SHA-256；⑥ 取得创始人书面批准。WorkBuddy 与 Cursor 必须遵循相同基线。

**8.6 本次不批准事项** — M1 工程初始化、正式数据库建立、真实 Provider 连接、真实支付密钥建立或使用、商户真实资金代收/分配/出款、Live Payment、未经审批的市场准入。

**8.7 后续阶段** — 进入 M0-01 基线管理阶段；后续另行提交 **M1-A 非支付工程底座启动申请**（明确范围、测试门槛、部署环境、安全要求）；**M1-B 支付与资金流工程**须在相关外部决策与 Provider 授权完成后另行审批。

**8.8 最终原则** — 设计文件冻结 ≠ 系统已通过工程验证；工程验证通过 ≠ 已获得支付业务许可。

---

**本清单与 19 号记录共同构成 M0-01 冻结基线。创始人已批准有条件冻结；项目进入 M0-01 基线管理阶段，未获另行批准不进入 M1。**
