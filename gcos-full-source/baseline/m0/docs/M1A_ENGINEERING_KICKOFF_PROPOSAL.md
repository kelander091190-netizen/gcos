# GCOS M1-A · 非支付工程底座启动申请（Engineering Kickoff Proposal）

> 状态：**PROPOSAL（待创始人书面批准）· v2 第二輪工程審查修訂**。本文件是独立启动申请，**未修改任何已冻结基线文件**；未获批准不得进入正式编码、不得建立业务数据库 migration、不得部署系统、不得连接真实 Provider。
>
> 基线：GCOS PRD v2.2、`GCOS_M0_BASELINE_MANIFEST.md`、docs/01–16；docs/17/18/19 仅为 REVIEW_RECORD，不作工程规格或需求来源。
>
> Engineer 角色：资深系统架构师 / 技术负责人 / 工程交付负责人。版本：M1-A-PROPOSAL-v2（创建时点：创始人批准 M0-01 有条件冻结之后；本轮为第二轮工程审查修订）。
>
> **本轮修订纪律**：只修正本 Proposal 与配套 Acceptance Matrix；不修改 PRD v2.2、Manifest、docs/01–16、docs/19；发现冻结基线内部矛盾只提 Decision Request（见 §20），不自行修改。

---

## 0. 本轮（第二輪）修订清单

| 项 | 修订内容 | 落点 |
| --- | --- | --- |
| 一 | P0 ID 统计矛盾：重新抽取、逐条核对、解释 102 vs 98，如实标注 FAIL/PASS | §3 |
| 二 | M1-A 工程实作边界：每个模块拆 A（必须实作）/B（仅接口扩展点）/C（明确延后）三层，列允许代码/表/API/禁止/ReqID/验收 | §19 |
| 三 | 数据库环境分级：Local/CI/Staging/Production 四级；migration 六要素；不可逆操作补偿 | §7 |
| 四 | RLS 安全验收补强：保留 T-R01~R12，新增 T-R13~T-R18，四层权限区分 | §8 |
| 五 | Outbox/Inbox 实际验收补强：6 故障场景 × 7 维度表；不宣称 Exactly Once | §9 |
| 六 | 验收矩阵补齐 11 字段、验收条件客观化 | 配套 Acceptance Matrix |
| 七 | 文件一致性检查 + 冻结基线矛盾只提 Decision Request | §20 + 交付报告 |

---

## 1. M1-A 目标与非目标

### 1.1 目标

在**不触碰真实资金**的前提下，建立可运行、可测试、可验收的**非支付工程底座**，使后续 M2–M8 的 P0 垂直切片可在同一底座上增量交付。具体：

1. 建立 Git 基线锁定与分支策略，确保 WorkBuddy 与 Cursor 遵守同一冻结基线。
2. 建立 Next.js 前端骨架、NestJS **唯一业务 API** 骨架、Worker 骨架（仅结构与机制，不建业务页面、不实现业务规则）。
3. 建立 PostgreSQL（dev/migration）、Redis+BullMQ（dev）环境；实现多租户上下文、RBAC、RLS、Outbox/Inbox/Consumer Receipt **基础机制**。
4. 建立 Mock Provider Adapter（A 路径，**无真实资金、不可伪装真实 Provider**）与基本文件服务 + DownloadGrant 五项校验骨架。
5. 建立 CI、单元/整合/安全测试、日志/错误/监控、备份恢复测试、Docker 开发环境与非生产部署流程。

### 1.2 非目标（本阶段明确不做）

- **不实现** K2–K8 的业务功能流程（商户准入审核、建店上架、结账、支付、费率、退款、交付、对账的业务逻辑）——属 M2–M8，且多依赖 EXT/BASE 决策。
- **不连接** 真实 Airwallex 或其他真实支付 Provider；**不启用** Live Payment；**不建立/使用**真实 API Key/Client Secret/Webhook Secret。
- **不实作**未批准的 Connected Account、平台分账、退款/拨款/资金冻结能力；B 路径全部 capability `DISABLED`、`live_enabled=false`。
- **不决定**国家准入、商户主体、费率、税务、币种、结算规则（全部 EXT/OPEN 保持 fail-closed）。
- **不建**正式生产数据库、不部署正式系统、不把沙箱/开发环境宣称为生产。
- **不修改**已冻结的 PRD/ADR/Architecture/Open Decisions/Manifest。

---

---

## 2. M0-01 基线核对结果

> 执行方式：按 Manifest §7 对全部文件（含 PRD DOCX/MD 与 01–19）以 Python `hashlib` 逐文件实算 SHA-256 与字节数，并与 Manifest §1/§2 表列值比对；Git 状态与版本标识另行核对。

| 核对项 | 结果 | 证据 |
| --- | --- | --- |
| 工作区文件存在性 | **PASS** | 01–19 编号文件各 1 份，无缺失；M1A 文件启动前不存在 |
| 完整 SHA-256 校验（19 份 + PRD 2 份） | **PASS** | 表格 19 条全部 OK、MISMATCH=0、MISSING=0；PRD DOCX/MD 均 OK |
| 版本标识一致性 | **PASS** | 03/12/14/16 均 `v2.2-R2.2`，与 Manifest 相符 |
| Git 工作区未提交修改 | **N/A（如实记录）** | 当前工作区非 Git 仓库，无"未提交修改"可查；**Git 初始化本身列为 M1-A 任务 #1**，不视为基线冲突 |
| 哈希不符 / 文件缺失 / 版本分叉 / 基线冲突 | **无** | 全部通过；未发现需停止报告的情形 |

---

## 3. P0 Requirement ID 统计核对与工程任务对照

> 本轮重新抽取，不采信原 §3 的手工填报数量。数据源：`docs/02_REQUIREMENT_TRACEABILITY.md`（RTM）、`docs/11_P0_BACKLOG.md`（K 切片冻结基线）、`docs/M1A_ACCEPTANCE_MATRIX.md` §3 附录、本 Proposal 修订前 §3 原始分组表。优先级一律以 RTM 为准；**未改变任何 Requirement ID、优先级或 PRD 需求**。

### 3.1 权威抽取结果

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| P0 原始 ID 总数（RTM 权威） | **102** | RTM 解析 136 行：P0=102、P1=34；RTM §1 亦声明 102 |
| 分组数量与合计（按 ID 前缀） | **102** | ADM6/AUTH7/BUY9/CAT6/FEE6/FILE6/FIN5/GEO4/NOT2/ONB4/OPS4/ORD8/PAY13/SEC6/STORE5/SUB3/SUP1/TEN6/USAGE1 = 102 |
| 已分类数量（验收矩阵 §3 附录） | **102** | 附录逐条列出 102 行，与 RTM P0 集合完全一致 |
| 未分类数量（验收矩阵附录） | **0** | 无 |
| 重复数量（验收矩阵附录） | **0** | 无重复 ID |
| 遗漏数量（验收矩阵附录） | **0** | 无遗漏 |
| 修订前 Proposal §3「数量」列声明合计 | **98** | 9 行填报值之和，与 102 差 4——本轮核心矛盾 |

### 3.2 102 与 98 差异原因（逐条重算，不预设净差异）

> **上一轮报告曾写「净少算 1」，经本轮逐条重算为错误**。本轮重新读取修订前 §3 原始分组表、RTM（02）、docs/11，逐行核对，以原始文件为准得出下列结论。

**逐行核算表**（原始填报值 vs 按原文 ID 表达式实际展开值，差异 = 填报 − 实际）：

| 切片 | 原文 ID 表达式 | 填报值 | 字面展开ID数 | 其中P0 | 差异(填报−字面) | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | AUTH-001~007、TEN-001~006、SEC-002 | 13 | 14 | 14 | **−1** | 填报名少 1 |
| K2 | ONB-001~004、GEO-003/004/005、ADM-001/002/006/007 | 10 | 11 | 11 | **−1** | 填报名少 1 |
| K3 | STORE-001/002/004/005/008、CAT-001~005/009、FILE-001~005/007 | 17 | 17 | 17 | 0 | 一致 |
| K4 | BUY-001~009、FEE-001~006 | 15 | 15 | 15 | 0 | 一致 |
| K5 | PAY-001~014（13 条 P0）、FIN 部分 | 13 | 14 | 13 | **−1** | 字面 14 含 PAY-009(P1)；「FIN 部分」无具体 ID 未展开 |
| K6 | ORD-001~006/008/009、NOT-001/002、SUP-002、FILE-004/005 | 11 | 13 | 13 | **−2** | 填报名少 2 |
| K7 | SEC-001/003~006、OPS-001~004 | 10 | 9 | 9 | **+1** | 填报名多 1 |
| K8 | FIN-001~004/006 | 5 | 5 | 5 | 0 | 一致 |
| 支撑性 | SUB-001/002/004、USAGE-001 | 4 | 4 | 4 | 0 | 一致 |
| **合计** | — | **98** | **102** | **101** | **−4（字面）/ −3（P0口径）** | — |

**对用户指出的四项核算**：K1 −1、K2 −1、K6 −2、K7 +1，四项净差异 = (−1)+(−1)+(−2)+(+1) = **−3**。**用户正确**；上一轮的 −1 是错误陈述，本轮更正。

**完整净差异结论（分口径，不合并）**：
- **字面口径**（K5 按 PAY-001~014 全 14 个）：九行净差异 = 98 − 102 = **−4**。四项为 −3，加上 K5 的 −1 得 −4。
- **P0 口径**（K5 按原文注明「13 条 P0」，排除 PAY-009 这个 P1）：九行净差异 = 98 − 101 = **−3**。此时四项 −3 恰等于全表净差异，因 K5 按其自我声明视为准确。

两种口径都指向「填报名小于实际列出值」，差别仅在 K5 是否计入。用户关注的四项 −3 在 P0 口径下即为全表净差异。

**98 → 102 完整数学核算链**（逐步可复现）：

```
起点：修订前 §3 九行填报值之和                       =  98
  + 9 行填报误差修正（字面口径 +4；P0 口径 +3）      → 102（字面）/ 101（P0）
  − 非 P0 项 PAY-009（仅字面口径需减）               → 101（P0 行次）
  − 跨行重复列示 FILE-004、FILE-005（各被列 2 次）  →  99（表格唯一 P0 覆盖）
  + 完全漏列 P0：ADM-003、ADM-004、GEO-001（3 条）  → 102（= RTM 权威 P0 总数）
```

等式验证：98 + 4 − 1 − 2 + 3 = **102** ✓（字面口径）；98 + 3 − 2 + 3 = **102** ✓（P0 口径，PAY-009 未计入故无需减 1，但 K5 字面 14 与 P0 13 的 1 已通过填报值 13 抵消——两种路径均收敛到 102）。

**ADM-003/004、GEO-001 漏列与数量格差异的关系（两者独立，非同一错误）**：
1. **数量格差异**是「已列入表达式的 ID，其数量格填报数写错」——K1/K2/K5/K6/K7 五行，属**算术填报错误**。
2. **三条漏列**是「该 ID 根本没有出现在任何行的表达式中」——ADM-003/004、GEO-001 属**覆盖遗漏错误**，与数量格无关。
3. 两者**相加**才构成 98 与 102 的全部落差：若只修正数量格（+3/+4）而不补漏列，得到 101/102 的「表格行次」，去重后仅 99，仍缺 3 条；必须再补回 3 条漏列才等于 102。因此不能把漏列归因于数量格算错，也不能用改数量掩盖漏列。

**本轮处理方式**：不用改数字凑 102。用 RTM 权威 102 条为全集，逐条核对「ID / 优先级 / RTM 行号 / docs/11 位置 / 矩阵任务 / 主归属」（见核验报告），完整列出（§3.5）；对冻结基线 `docs/11` 内部的未分配与重复，提出 Decision Request（§20），不自行改动。

### 3.3 特别核查项结论

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| PAY-001~014 为何标 13 条 | **准确**。PAY-001~014 是连续 ID 范围表示，其中 `PAY-009` 经 PRD §0.3 覆盖矩阵降级为 **P1**（RTM：PAY-009=P1），故 P0 为 001–008、010–014 共 **13 条**。不存在错误。 | RTM PAY-008/010=P0，PAY-009=P1 |
| AUTH-001007 连续 ID 表示 | **写作错误，含义准确**。原表「AUTH-001~007」是范围表示（7 条 P0，RTM 全为 P0），应规范写作 `AUTH-001~007`，不得写成 `AUTH-001007`（会被误读为单一 ID）。 | RTM AUTH-001~007 全 P0，AUTH-008=P1 |
| SEC-003006 等 ID 表示 | **写作错误**。SEC 全部 6 条 P0 为 `SEC-001~006`（RTM 全 P0）。原表 K7 写「SEC-001/003~006」、K1 写 SEC-002，是为拆分主归属，但易误读。规范写作 `SEC-001~006`。 | RTM SEC-001~006 全 P0 |
| 跨切片重复 | **存在，属冻结基线 docs/11 内部问题**：6 条在 K 切片表重复归属——FILE-004/005（K3/K6）、FIN-003（K5/K8）、PAY-013/014（K5/K8）、SEC-002（K1/K7）。 | docs/11 §2 |
| 支撑性需求重复计算 | **未重复计算，但存在归属缺口**：SUB-001/002/004、USAGE-001 在修订前 §3 归「支撑性」行（4 条），在验收矩阵附录各出现 1 次；但在冻结基线 docs/11 的 K1–K8 中**未分配**主归属。 | docs/11 §2、验收矩阵 §3 |

### 3.4 判定（如实标注，不宣称 100%）

- **RTM 追踪维度：PASS 102/102**。RTM 权威 102 条 P0，10 字段无空缺；验收矩阵附录 102 条全覆盖，已分类 102、未分类 0、重复 0、遗漏 0。
- **修订前 Proposal §3 分组表：FAIL**。声明合计 98，遗漏 3 条 P0（ADM-003/004、GEO-001），多行数量格填报错误。本轮已用 §3.1–§3.6 的逐条核对替代原手工数量，不再以 98 作为任何结论依据。
- **K 切片主归属维度（冻结基线 docs/11）：FAIL，不自行修复**。8 条 P0 未分配主归属（ADM-003、ADM-004、GEO-001、STORE-005、SUB-001、SUB-002、SUB-004、USAGE-001），6 条跨切片重复。因 docs/11 属冻结基线，本轮只提 Decision Request（§20），未决前相关需求的主归属保持 OPEN，不影响 P0 优先级本身。

### 3.5 完整 102 条 ID 核对表

> 说明：`RTM10字段`=该 P0 在 RTM 的 10 个追踪字段是否齐全；`11§2归属`=冻结基线 docs/11 的 K 切片；`Proposal§3归属`=修订前 §3 表归类；`矩阵附录`=验收矩阵 §3 是否列出；`核对结论` PASS=RTM/附录一致，WARN=归属口径提示，FAIL=需处理项。本表不改变任何优先级。

| # | Requirement ID | 优先级 | 模块 | RTM10字段 | 11§2归属 | Proposal§3归属 | 矩阵附录 | 核对结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ADM-001 | P0 | 平台管理 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 2 | ADM-002 | P0 | 平台管理 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 3 | ADM-003 | P0 | 平台管理 | PASS | 未分配 | 未列入 | 列出 | FAIL-K切片未归属;FAIL-§3遗漏 |
| 4 | ADM-004 | P0 | 平台管理 | PASS | 未分配 | 未列入 | 列出 | FAIL-K切片未归属;FAIL-§3遗漏 |
| 5 | ADM-006 | P0 | 平台管理 | PASS | K7 | K2 商户准入 | 列出 | PASS |
| 6 | ADM-007 | P0 | 平台管理 | PASS | K7 | K2 商户准入 | 列出 | PASS |
| 7 | AUTH-001 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 8 | AUTH-002 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 9 | AUTH-003 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 10 | AUTH-004 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 11 | AUTH-005 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 12 | AUTH-006 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 13 | AUTH-007 | P0 | 身份与账户 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 14 | BUY-001 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 15 | BUY-002 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 16 | BUY-003 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 17 | BUY-004 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 18 | BUY-005 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 19 | BUY-006 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 20 | BUY-007 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 21 | BUY-008 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 22 | BUY-009 | P0 | 买家结账 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 23 | CAT-001 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 24 | CAT-002 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 25 | CAT-003 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 26 | CAT-004 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 27 | CAT-005 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 28 | CAT-009 | P0 | 商品与目录 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 29 | FEE-001 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 30 | FEE-002 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 31 | FEE-003 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 32 | FEE-004 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 33 | FEE-005 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 34 | FEE-006 | P0 | 费用与费率 | PASS | K4 | K4 买家结账 | 列出 | PASS |
| 35 | FILE-001 | P0 | 文件与交付存储 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 36 | FILE-002 | P0 | 文件与交付存储 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 37 | FILE-003 | P0 | 文件与交付存储 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 38 | FILE-004 | P0 | 文件与交付存储 | PASS | K3/K6 | K3 建店上架/K6 交付/Trust | 列出 | WARN-跨切片重复;WARN-§3重复列示 |
| 39 | FILE-005 | P0 | 文件与交付存储 | PASS | K3/K6 | K3 建店上架/K6 交付/Trust | 列出 | WARN-跨切片重复;WARN-§3重复列示 |
| 40 | FILE-007 | P0 | 文件与交付存储 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 41 | FIN-001 | P0 | 财务与对账 | PASS | K5 | K8 退款/对账 | 列出 | PASS |
| 42 | FIN-002 | P0 | 财务与对账 | PASS | K5 | K8 退款/对账 | 列出 | PASS |
| 43 | FIN-003 | P0 | 财务与对账 | PASS | K5/K8 | K8 退款/对账 | 列出 | WARN-跨切片重复 |
| 44 | FIN-004 | P0 | 财务与对账 | PASS | K5 | K8 退款/对账 | 列出 | PASS |
| 45 | FIN-006 | P0 | 财务与对账 | PASS | K5 | K8 退款/对账 | 列出 | PASS |
| 46 | GEO-001 | P0 | 全球市场准入 | PASS | 未分配 | 未列入 | 列出 | FAIL-K切片未归属;FAIL-§3遗漏 |
| 47 | GEO-003 | P0 | 全球市场准入 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 48 | GEO-004 | P0 | 全球市场准入 | PASS | K7 | K2 商户准入 | 列出 | PASS |
| 49 | GEO-005 | P0 | 全球市场准入 | PASS | K7 | K2 商户准入 | 列出 | PASS |
| 50 | NOT-001 | P0 | 通知 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 51 | NOT-002 | P0 | 通知 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 52 | ONB-001 | P0 | 商户准入 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 53 | ONB-002 | P0 | 商户准入 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 54 | ONB-003 | P0 | 商户准入 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 55 | ONB-004 | P0 | 商户准入 | PASS | K2 | K2 商户准入 | 列出 | PASS |
| 56 | OPS-001 | P0 | 运维与可观测 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 57 | OPS-002 | P0 | 运维与可观测 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 58 | OPS-003 | P0 | 运维与可观测 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 59 | OPS-004 | P0 | 运维与可观测 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 60 | ORD-001 | P0 | 订单与履约 | PASS | K4 | K6 交付/Trust | 列出 | PASS |
| 61 | ORD-002 | P0 | 订单与履约 | PASS | K4 | K6 交付/Trust | 列出 | PASS |
| 62 | ORD-003 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 63 | ORD-004 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 64 | ORD-005 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 65 | ORD-006 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 66 | ORD-008 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 67 | ORD-009 | P0 | 订单与履约 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 68 | PAY-001 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 69 | PAY-002 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 70 | PAY-003 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 71 | PAY-004 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 72 | PAY-005 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 73 | PAY-006 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 74 | PAY-007 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 75 | PAY-008 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 76 | PAY-010 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 77 | PAY-011 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 78 | PAY-012 | P0 | 支付与Provider | PASS | K5 | K5 Mock 支付/费率 | 列出 | PASS |
| 79 | PAY-013 | P0 | 支付与Provider | PASS | K5/K8 | K5 Mock 支付/费率 | 列出 | WARN-跨切片重复 |
| 80 | PAY-014 | P0 | 支付与Provider | PASS | K5/K8 | K5 Mock 支付/费率 | 列出 | WARN-跨切片重复 |
| 81 | SEC-001 | P0 | 安全与隐私 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 82 | SEC-002 | P0 | 安全与隐私 | PASS | K1/K7 | K1 身份与多租户 | 列出 | WARN-跨切片重复 |
| 83 | SEC-003 | P0 | 安全与隐私 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 84 | SEC-004 | P0 | 安全与隐私 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 85 | SEC-005 | P0 | 安全与隐私 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 86 | SEC-006 | P0 | 安全与隐私 | PASS | K7 | K7 运维/安全 | 列出 | PASS |
| 87 | STORE-001 | P0 | 店铺与建站 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 88 | STORE-002 | P0 | 店铺与建站 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 89 | STORE-004 | P0 | 店铺与建站 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 90 | STORE-005 | P0 | 店铺与建站 | PASS | 未分配 | K3 建店上架 | 列出 | FAIL-K切片未归属 |
| 91 | STORE-008 | P0 | 店铺与建站 | PASS | K3 | K3 建店上架 | 列出 | PASS |
| 92 | SUB-001 | P0 | SaaS订阅 | PASS | 未分配 | 支撑性 | 列出 | FAIL-K切片未归属 |
| 93 | SUB-002 | P0 | SaaS订阅 | PASS | 未分配 | 支撑性 | 列出 | FAIL-K切片未归属 |
| 94 | SUB-004 | P0 | SaaS订阅 | PASS | 未分配 | 支撑性 | 列出 | FAIL-K切片未归属 |
| 95 | SUP-002 | P0 | 客服支持 | PASS | K6 | K6 交付/Trust | 列出 | PASS |
| 96 | TEN-001 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 97 | TEN-002 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 98 | TEN-003 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 99 | TEN-004 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 100 | TEN-005 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 101 | TEN-006 | P0 | 多租户与团队 | PASS | K1 | K1 身份与多租户 | 列出 | PASS |
| 102 | USAGE-001 | P0 | 资源计量 | PASS | 未分配 | 支撑性 | 列出 | FAIL-K切片未归属 |

---

## 4. 模块依赖关系

承接 03 §3（冻结）：分层单向、无环。`identity → tenant → (onboarding/geo/admin) → (store/fee) → (catalog/checkout) → order → (payment/delivery) → file/finance`；横切模块（notification/support/subscription/usage/cms/security/ops/analytics/capability）被各模块调用，不反向依赖业务模块。

**M1-A 实现子集**（仅底座与 K1，均在依赖链上游或横切，不引入下游业务依赖）：

```
identity → tenant → [RBAC/RLS]   ← K1 底座（M1-A 实现）
         │
         ├─ capability registry（独立开关，默认 DISABLED）← ADR-007
         ├─ outbox/inbox/receipt（横切机制）← ADR-003/014
         ├─ file service（独立资产域，五项校验）← ADR-015
         ├─ mock-provider-adapter（策略模式，A 路径）← 不依赖 file/delivery/ledger
         └─ security/ops（横切）← 日志/错误/监控/备份
下游（不在 M1-A）：onboarding → store/fee → catalog/checkout → order → payment/delivery → finance
```

**不变量核验**（延续冻结基线）：Payment 不依赖 File/Delivery、不写 Ledger、不放行 Delivery；交付权威链 `Payment(E-04)→Order(E-09)→Delivery(E-10)→File`；无循环依赖。M1-A 不改动这些约束。

---

---

## 5. 建议的专案目录结构

> 单仓库（monorepo）+ pnpm workspace；仅骨架目录，标志 M1-A 将创建的结构（**本阶段不创建业务代码**）。

```
gcos/
├─ pnpm-workspace.yaml
├─ package.json                      # 根：脚本、lint 配置
├─ .gitignore                        # 禁止提交 .env / 密钥 / 凭证
├─ docs/                             # 已冻结基线（只读，哈希锁定）
├─ apps/
│  ├─ web/                           # Next.js：官方站/Storefront/Merchant/Admin（仅 IA 骨架）
│  │  └─ src/app/  src/components/  src/lib/api-client/
│  └─ api/                           # NestJS 唯一业务 API
│     └─ src/
│        ├─ main.ts  app.module.ts
│        ├─ common/                   # 错误响应/幂等/分页/审计钩子/tenant context
│        ├─ modules/                  # 21 领域模块（M1-A 建 identity/tenant/admin 骨架）
│        │  ├─ identity/ tenant/ admin/ file/ subscription/ ...
│        ├─ infrastructure/
│        │  ├─ db/                    # TypeORM/Prisma + RLS policy + migrations/
│        │  ├─ outbox/ inbox/ receipt/
│        │  ├─ provider-adapter/      # interface + mock/（无 real/）
│        │  └─ object-storage/        # 私有/MinIO(dev) + tenant 路径
│        └─ config/                   # 仅从 Secret Manager/环境变量注入，无明文
├─ workers/                          # Worker：outbox-relay/inbox-dedup/file-scanner/notifier...
├─ packages/
│  ├─ contracts/                     # 由 OpenAPI 生成的 TS 类型（契约先行）
│  ├─ shared/                        # 纯函数/金额 Decimal/ULID/常量
│  └─ eslint-config/ tsconfig/
├─ tests/
│  ├─ unit/ integration/ e2e/ security/ contract/
│  └─ fixtures/                      # 合成数据，租户 A/B 夹具
├─ migrations/                       # 版本化 SQL（dev 环境执行，禁生产）
├─ docker/                           # docker-compose.dev.yml（PG/Redis/MinIO）+ Dockerfile
├─ .github/workflows/ci.yml          # G-CI：typecheck/lint/unit/integration/contract/secret scan
└─ scripts/                          # verify-baseline.sh（Manifest 哈希校验）
```

---

---

## 6. 技术选型及选型理由

> 承接 03 §5（工程起点，非已确认决策）。具体云厂商/主体/结算币种为 EXT 决策，不在本阶段决定。

| 层 | 选型 | 理由 | 基线依据 |
| --- | --- | --- | --- |
| 前端 | Next.js + TypeScript + Tailwind | SSR 店铺 SEO + 固定模板；与参考包结构一致 | 03 §5 |
| 后端 | Node.js + TypeScript + **NestJS** | 唯一业务 API；模块化契合 21 领域模块 | 03 §5、ADR-001 |
| 数据库 | PostgreSQL 16（RLS/JSONB/ULID CHAR(26)） | 事务、不可变账本、i18n JSONB、PITR | 03 §5、ADR-002/008 |
| 缓存/队列 | Redis + BullMQ | 队列/缓存/限流，**非事实源** | 03 §5、ADR-005；通道选型 OPEN-M0-07 |
| 对象存储 | S3 兼容私有存储 + 版本控制/对象锁 | 文件安全矩阵、扫描隔离 | 03 §5；dev 用 MinIO，能力 OPEN-M0-10 |
| 契约 | OpenAPI 3.1 + 代码生成 | 契约先行，26 operationId 骨架已校验可解析 | 07（OPEN-M0-02 待补全） |
| 部署 | Docker Compose（local/dev/staging）+ 容器化 | 环境隔离、非生产部署、Gate 门禁 | 15 §1/§4；沙箱非生产 ADR-011 |
| 金额 | 整数 minor units 或 Decimal；禁用 IEEE-754 | 财务正确性 | 03 §6、AGENTS.md |

---

---

## 7. 数据库环境分级与 migration 实施计划

### 7.1 环境分级（明确四级，不混淆）

| 级别 | 环境 | M1-A 是否允许 | 数据与审批要求 |
| --- | --- | --- | --- |
| 1 | Local Dev Database | **允许** | 开发者本机 Docker Compose(PG)；仅合成/匿名数据；无需额外审批 |
| 2 | CI Test Database | **允许** | 临时 Testcontainer/PG；每次构建重建；仅测试数据；测试后销毁 |
| 3 | Non-production Staging | **条件允许，M1-A 不部署** | 须书面审批环境清单、网络隔离、账号权限、数据来源与保留期；不得含真实客户资金/密钥；M1-A 只建立配置骨架，执行部署属后续阶段 |
| 4 | Production Database | **M1-A 禁止** | 生产实例属 G-LIVE 及其 Gate 之后；未经批准不得建库、连接或写入 |

> M1-A 实际只会创建并操作级别 1、2 的数据库；级别 3 仅建配置骨架；级别 4 完全不触碰。任何「沙箱冒充生产」均禁止（ADR-011）。

### 7.2 Migration 必备六要素

每个 migration 文件必须同时具备以下六项，缺一不得合入：

1. **版本号**：全局递增、唯一（如 `0007_tenant_rls.sql`），与 Git 提交绑定。
2. **checksum**：文件内容 SHA-256，记入迁移台账；`verify` 阶段比对，漂移即阻断。
3. **执行前置条件**：目标环境级别、当前 schema 版本、依赖 migration、所需角色权限、备份快照已生成。
4. **执行结果验证**：预期对象数/行数、约束与 RLS policy 断言、可重复执行的幂等检查；失败即回滚事务。
5. **回滚可行性分析**：逐项标注可逆/不可逆；可逆项提供 down 脚本；不可逆项禁止「假设可直接反向」。
6. **不可逆操作的向前修复或补偿方案**：如丢列/改类型/数据回填不可逆，提供 forward-fix migration 或数据补偿脚本，并在变更单写明触发条件与人工审批。

### 7.3 M1-A 范围内表与不建表

- **允许建表**（仅底座与 K1，字段以 migration 审查为准，OPEN-M0-06）：identity（User/Session/MFAFactor）、tenant（Tenant/Membership/Invitation）、RBAC 关联表、审计基础表、Outbox/Inbox/ConsumerReceipt、UsageEvent（USAGE-001 不可变扩展点，仅表结构）、File metadata + DownloadGrant、CapabilitySwitch（默认 disabled）。
- **不建表**：支付/退款/ledger 核心表、结算/payout 表——资金事实属后续且依赖 EXT 决策；M1-A 只保留 Outbox 事件结构，不实现资金事实表。
- **RLS**：所有含 tenant_id 表（含分区子表）在 migration 中 `ENABLE + FORCE ROW LEVEL SECURITY`（见 §8）。
- **备份恢复**：仅级别 1 演练 `pg_dump`/PITR 恢复，作为 G-STA 前置能力验证，不宣称生产级。

---

## 8. 多租户 RLS 实施及测试计划

> 承接 03 §4.1/§4.1.2/§18、ADR-002/013、冻结前检查 CHECK-02。**四层权限必须区分，不得互相替代**：①RLS（数据库行级防护）；②应用程序身份认证（session/token 有效性）；③RBAC（应用层授权裁决）；④数据库角色权限（SUPERUSER/BYPASSRLS/最小权限）。`app.tenant_id` **不是**不可伪造的安全凭证——它由服务端在认证后从可信任身份上下文解析并 `SET LOCAL`，客户端传入一律不采信；它只是 RLS policy 的输入，真实边界是「服务端解析 + RLS + RBAC + 最小角色」共同构成。

**实施约束**（保留原文 1–6）：

1. 应用数据库角色**非 SUPERUSER、非 BYPASSRLS**；migration/运维高权限角色独立且审计。
2. 所有含 tenant_id 表（含分区子表）逐表 `ENABLE + FORCE ROW LEVEL SECURITY`。
3. tenant context 在**服务端可信任路径**建立：认证后从服务端身份上下文解析，`SET LOCAL app.tenant_id`；禁止客户端传入 tenant_id 直接用于授权；上下文缺失/非法默认拒绝（0 行）。
4. RBAC（应用层授权）与 RLS（数据库防护）**双层并存**，应用层 Repository 强制注入 tenant scope。
5. 管理员跨租户走受控 `SECURITY DEFINER` 路径：函数拥有者非 superuser、无 BYPASSRLS、三角色分离、固定 `search_path`、禁通用 SQL/任意表/任意条件、DB 端校验租户范围+授权有效期+操作原因、maker-checker 不同人、撤销后旧连接/旧任务失效；不放宽 RLS。
6. `app.tenant_id` 不是抵御应用入侵的唯一安全边界。

**M1 必测安全测试**：保留 T-R01~T-R12（原表不变），本轮补充 T-R13~T-R18：

| 编号 | 测试 | 期望 |
| --- | --- | --- |
| T-R01 | 无 tenant context 查询 | 返回 0 行 |
| T-R02 | 跨租户读/写/改/删（租户 A 访问 B） | 全部拒绝（404/403，不泄露存在性） |
| T-R03 | 跨租户导出/下载（含签名 URL） | 拒绝 |
| T-R04 | 连接池 transaction context 残留 | 无残留（下一个请求不继承前一租户 context） |
| T-R05 | 客户端伪造 tenant_id 传入 | 不生效，以服务端身份为准 |
| T-R06 | 应用角色权限探测 | 非 SUPERUSER/非 BYPASSRLS |
| T-R07 | FORCE RLS 对表所有者是否生效 | 生效（含分区子表） |
| T-R08 | 过期管理员授权继续使用 | 拒绝（每次调用复查，不缓存） |
| T-R09 | 未授权管理员跨租户 | 拒绝并审计 |
| T-R10 | SECURITY DEFINER 搜索路径劫持 | 固定 search_path 下不可劫持 |
| T-R11 | IDOR 矩阵（资源 ID 越权遍历） | 全部拒绝 |
| T-R12 | Maker-checker 同一操作者 | 拒绝（须不同人） |
| **T-R13** | 新交易、既有交易、连接池重用的 tenant context 隔离 | 三类会话各自返回仅本租户行；跨请求/跨连接零残留；事务内 SET LOCAL 在提交后失效 |
| **T-R14** | SQL Injection 注入 tenant context | 通过参数拼接/报文注入 `app.tenant_id` 或 policy 条件无效；返回 0 行或拒绝，不越权、不泄露 schema |
| **T-R15** | SECURITY DEFINER 呼叫权限与执行上下文 | 仅授权角色可 CALL；执行者身份为函数 owner（非调用者）；owner 无 BYPASSRLS；超出授权租户范围返回拒绝并写审计 |
| **T-R16** | 分区子表 RLS | 逐分区继承 policy；直查分区名与经父表查询结果一致；新增分区自动套用 RLS（否则阻断） |
| **T-R17** | 数据库角色最小权限 | 应用角色仅具必要 CRUD/EXECUTE；无 DDL、无跨 schema、无 pg_catalog 越权读；权限清单与最小集逐项比对通过 |
| **T-R18** | 高权限授权撤销与稽核 | 撤销后旧会话/旧任务/缓存授权立即失效；撤销动作留 actor/时间/原因；审计日志 append-only 可追溯 |

> 未实际执行 T-R01~R18 不得声称通过；文件审查/静态检查/AI 自评不算实际安全测试。

---

## 9. Outbox / Inbox / Receipt 实施及测试计划

> 承接 14 §3、ADR-003/012/014、冻结前检查 CHECK-01。**投递语义为 At-least-once，明确不宣称 Exactly-once**：业务正确性依赖幂等与 Consumer Receipt，而非「不重复投递」。

**实施约束**（保留原文 1–6）：

1. **PostgreSQL 是业务事实唯一来源**；Redis 不得成为业务状态/事件/去重的唯一事实源（ADR-005）。
2. **At-least-once** 投递，**不得宣称 Exactly-once**。
3. 业务状态写入 + Outbox 事件写入在**同一 DB 事务**提交；`published_at` 仅在消息通道持久化 ACK 后更新。
4. Consumer 在**同一 DB 事务**内完成：Inbox 去重 + 业务状态更新 + 下一个 Outbox 写入 + Consumer Receipt 写入。
5. 遵循 **ConsumerSetVersion**：事件产生时固化适用消费者集合版本；新增 Consumer 不要求历史事件重消费；历史补处理走独立 Backfill（范围/原因/权限/审计/幂等）。
6. 通道选型（OPEN-M0-07/08/09）未决前，以 **PostgreSQL outbox 轮询**为权威路径；Redis/BullMQ 仅可选加速，不宣称生产级可靠。

### 9.1 六类故障场景 × 七维度验收表

| # | 故障场景 | 故障注入方式 | 预期资料库状态 | 预期事件状态 | Consumer Receipt 状态 | 重试策略 | 允许重复业务执行 | 测试证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Relay 已发布但尚未写 `published_at` 时崩溃 | 在通道 ACK 后、更新 published_at 前 kill Relay | Outbox 行仍 `published_at=NULL`，业务状态已提交 | 通道已存在该事件（at-least-once 可见） | 无（尚未消费） | 重扫未发布 Outbox 行重新投递；以 event_id 幂等 | 通道可重复投递；Consumer 侧幂等保证业务只执行一次 | 故障注入日志 + Outbox 快照 + 通道消息计数 |
| 2 | `published_at` 更新后通道资料丢失 | 更新 published_at 后清空测试通道 | 业务与 Outbox 均已提交、published_at 非空 | 通道缺该事件 | 无 | 不自动补发；靠 Gap Detection 发现序号缺口 → Backfill 从 Outbox 重放（original_event_id 不变） | 允许一次补发；重复由 Inbox 去重 | Gap 告警日志 + Backfill 审计 + Inbox 去重计数 |
| 3 | Consumer 提交交易前崩溃 | 在消费事务 COMMIT 前 kill Worker | 业务状态未变、Inbox 无记录 | 事件仍投递中/待重投 | 未写 | 重投后重新消费；事务含 Inbox+业务+Receipt 原子提交 | 未提交故无业务执行；重投后仅执行一次 | 事务回滚日志 + DB 状态快照 |
| 4 | Consumer 提交交易后、ACK 前崩溃 | 在 COMMIT 后、ACK 前 kill Worker | 业务状态已变、Inbox 已记、Receipt 已写 | 事件待重投（未 ACK） | 已写（completed） | 重投后 Inbox 命中已处理 → 直接 ACK，不重做业务 | **不得重复执行业务**（幂等/Receipt 命中即跳过） | Inbox 命中日志 + Receipt 记录 + 业务状态未二次变更断言 |
| 5 | 重复事件 + 不同版本 ConsumerSet | 注入同一 event_id 多次 + 混合 v1/v2 ConsumerSet 事件 | 业务状态按首次事件；v2 新消费者不回补 v1 历史（除 Backfill） | 重复事件在通道多份 | 首份 completed；重复命中 | Inbox 按 event_id 去重；ConsumerSetVersion 不符则跳过（不重消费历史） | 不得重复；版本不符明确跳过并记录 | 去重计数 + 版本跳过审计 + Backfill 范围记录 |
| 6 | Gap Detection 与安全 Replay | 人为删除/跳过一事件序号，再触发 Replay | 业务缺口感知、无错误写入 | 缺口事件经 Backfill 重放，event_id 不变 | Replay 命中后按幂等更新 Receipt | Gap 检测告警 → 受控 Backfill（范围/原因/权限/审计）；Replay 幂等 | 允许补放；重复由 Inbox/Receipt 吸收，业务不重复 | Gap 告警 + Replay 审计链 + 幂等断言 |

> 全部场景为**设计与用例要求**，须实际执行并留存上列证据；未实测不得标注通过，不得宣称 Exactly-once。

---

## 10. Mock Provider Adapter 边界

**允许（M1-A）**：

- 定义 Provider Adapter 接口（策略模式）与 **Mock 实现**（A 路径），供后续 payment/checkout 通过接口调用。
- Mock 返回合成成功/失败/超时/Webhook 事件，用于 K4/K5 契约与幂等测试。
- Capability Registry 中注册 A=Mock 能力条目；**B 路径所有 capability 默认 `DISABLED`、`live_enabled=false`**。

**禁止（M1-A 及后续未批准时）**：

- 不得连接真实 Airwallex/其他 Provider；不得使用真实 API Key/Secret/Webhook Secret。
- 不得把 Mock 伪装成真实 Provider（响应需明确标识 `provider_mode: mock`）。
- 不得实现未批准的 Connected Account、分账、退款、拨款、资金冻结；不得虚构 endpoint/字段/国家覆盖/资金流（冻结基线禁令）。
- 不得实际收取、保管、分配、出款商户资金。

---

---

## 11. CI/CD 及部署计划

> 承接 15 §4 与 G-CI~G-PROD Gate。M1-A 只落地到 **Dev** 部署与 G-CI/G-DEV 本地执行，**不触碰 G-LIVE/G-PROD**。

- **G-CI（PR→Dev）**：typecheck/lint/unit/integration/contract 全过；Secret 扫描 0 命中；关键分支覆盖率达标；基线哈希校验（`verify-baseline.sh`）通过 → 否则阻断合入。
- **G-DEV（Dev→Staging 准备）**：自动化冒烟 + IDOR/租户隔离测试通过 → 否则阻断晋级。M1-A 建立该门禁的脚本与用例，但不执行 Staging 部署（属后续）。
- **环境**：local/dev（Docker Compose：PG/Redis/MinIO） + staging 配置骨架；**沙箱仅开发/测试/本地预览，不作生产**（ADR-011）。
- **密钥**：仅占位符/开发密钥从 Secret Manager 或环境变量注入；源码/Git/日志/文档/AI 对话**零真实密钥**。
- **未通过 Gate 的项**：消息通道故障注入（G-STA）因 OPEN-M0-07 未决，M1-A 不宣称通过，持续 OPEN。

---

---

## 12. 测试矩阵与验收标准

> 承接 10_TEST_STRATEGY（设计，非执行结果）。**文件审查/静态检查/AI 自评 ≠ 实际安全测试通过**。

| 层级 | 范围（M1-A） | 工具建议 | 验收条件 |
| --- | --- | --- | --- |
| 单元 | 金额 Decimal/ULID/状态机 reducer/幂等函数 | Vitest/Jest | 覆盖关键分支；无浮点金额 |
| 整合 | DB+RLS 隔离、Outbox 事务、幂等、Mock Adapter | Testcontainers(PG) | T-R01~R12 全过；事务边界可复现 |
| 契约 | OpenAPI 26 operationId 请求/响应校验 | contract test | 与 07 骨架一致；漂移阻断 |
| 安全 | IDOR/跨租户/伪造 tenant/DEFINER 权限/密钥扫描 | 自动化 + 渗透用例 | 12 项 RLS 测试 + Secret 扫描 0 命中 |
| 可靠性 | 重复事件/崩溃恢复/DLQ/Replay/Gap | 故障注入脚本 | 关键事件不丢、幂等成立；未实测不宣称通过 |
| E2E（后续） | 完整业务流程 | — | 属 M2–M8，M1-A 不执行 |

**DoD**：实际测试命令与输出、diff、变更清单、migration、未完成项、rollback 步骤、人工验收签字；**未执行测试不得标记 Done**。

---

---

## 13. 安全风险与未决事项

| 风险 | 等级 | 说明 | 缓解 |
| --- | --- | --- | --- |
| 跨租户数据泄露 | **高** | RLS 配置错误或 tenant context 伪造 | §8 双层防护 + T-R01~R12 实测 + 非 BYPASSRLS |
| 事件丢失/重复执行 | **高** | Outbox/Consumer 事务边界或崩溃窗口 | §9 单事务 + Receipt + 故障注入实测 |
| 密钥泄露 | **高** | 真实密钥误入源码/日志/Git | 仅占位符 + Secret 扫描 + ADR-011 |
| 文件越权下载/无法撤销 | **中高** | 签名 URL/CDN 撤销边界（OPEN-M0-10） | 五项校验 + 保守假设（不宣称即时撤销/存储端限次） |
| Mock 伪装真实 Provider | **中** | 资金事实被污染 | 强制 `provider_mode: mock` 标识；B 路径 disabled |
| 消息通道可靠性未证 | **中** | OPEN-M0-07/08/09 未决 | PG outbox 轮询权威路径；不宣称生产级；持续 OPEN |
| 契约不完整导致臆测 | **中** | OPEN-M0-02（07 为骨架） | 仅按 26 operationId 骨架；缺字段列 OPEN，不推测业务规则 |
| P0.5/P1 范围蔓延 | **低中** | 底座实现夹带非 P0 功能 | §3 对照 + ADR-010 + 功能开关默认关闭 |

**未决事项（全部保持 OPEN，本次不决定）**：EXT-001~012、BASE-001~008、OPEN-M0-01~10；详见 12_OPEN_DECISIONS.md。所有未决支付/国家/费率/资金/Provider 能力 fail-closed。

---

---

## 14. M1-A 分阶段里程碑

> 里程碑为**建议排期**（待批准），每个里程碑都是一个垂直可验收增量；未获批不启动。

| 阶段 | 名称 | 主要任务 | 依赖 |
| --- | --- | --- | --- |
| S0 | 基线与仓库 | Git 初始化/分支策略/基线校验脚本/目录骨架 | 基线核对 PASS（已完成） |
| S1 | 工程骨架 | Next.js/NestJS/Worker 骨架、唯一 API 边界、CI 基线 | S0 |
| S2 | 数据与租户 | PG dev/migration、RLS、RBAC、tenant context、K1 身份基础 | S1；BASE-008(ULID) |
| S3 | 可靠性机制 | Outbox/Inbox/Receipt、ConsumerSetVersion、Backfill、幂等 | S2；OPEN-M0-07/08/09（以 PG 轮询先行） |
| S4 | 文件与能力 | 文件服务骨架、DownloadGrant 五项校验、Capability 开关、Mock Adapter | S2/S3；OPEN-M0-10 |
| S5 | 质量门禁 | 测试矩阵落地、12 项 RLS 安全测试、G-CI/G-DEV、日志监控、备份恢复演练 | S1–S4 |

---

---

## 15. 每个里程碑的交付物

| 阶段 | 交付物 |
| --- | --- |
| S0 | Git 仓库与分支策略文档、`verify-baseline.sh`（Manifest 哈希校验）、monorepo 目录骨架、`.gitignore` |
| S1 | 三端骨架可启动（Next.js/NestJS/Worker）、唯一 API 边界说明、CI 配置（G-CI）、健康检查 `healthLive/healthReady` |
| S2 | PG dev + migrations（identity/tenant/RBAC/审计）、RLS policies（逐表 FORCE）、tenant context 中间件、K1 基础端点（auth/tenants）、T-R01~R12 用例脚本 |
| S3 | Outbox/Inbox/ConsumerReceipt 表与机制、Relay/Dedup Worker、幂等与故障注入测试、ConsumerSetVersion 登记、Backfill 流程 |
| S4 | 文件服务 + DownloadGrant 五项校验、Object Storage(dev MinIO)租户路径、CapabilityRegistry（默认 disabled）、Mock Adapter（含 `provider_mode: mock`） |
| S5 | 完整测试矩阵报告（实际命令+输出）、安全测试报告、G-CI/G-DEV 门禁、日志/错误/监控、dev 备份恢复演练报告、M1-A 验收总结 |

---

---

## 16. 回滚及故障恢复方案

- **代码**：Git 分支 + tag 回滚；每次合入可回滚到上一绿构建。
- **数据库**：migration 带 down/补偿脚本；dev 用 `pg_dump` 快照；RLS policy 变更可撤销重建；**财务相关表本阶段不建**，无资金数据回滚风险。
- **事件**：Outbox 未发布行可重扫；Inbox/Receipt 保留期内可安全重放（original_event_id 不变）；DLQ 隔离不污染主流程。
- **环境**：Docker Compose 可重建；无生产数据。
- **失败升级**：任一安全测试（§8）失败或跨租户隔离被突破 → **停止该里程碑并上报创始人**，不得带病晋级。

---

---

## 17. 尚需创始人批准的事项

1. **书面批准 M1-A 工程初始化**（本提案）。
2. 确认 §14 里程碑排期与 §15 交付物范围。
3. 确认 S0 Git 初始化与仓库托管位置（本地/远端、分支命名）。
4. 确认 dev 基础设施选型落地（PostgreSQL/Redis/MinIO 用 Docker Compose；云厂商仍 OPEN-M0-01）。
5. 确认 §12 测试门槛（覆盖率阈值、安全测试准入）作为 G-CI/G-DEV 硬性门禁。
6. 知悉：消息通道（OPEN-M0-07/08/09）与对象存储能力（OPEN-M0-10）未决，相关"生产级可靠性/即时撤销"能力在 M1-A **不宣称达成**。

---

---

## 18. 明确列出哪些工作不得进入 M1-A

| 不得进入 M1-A | 原因 | 归属 |
| --- | --- | --- |
| K2–K8 业务功能流程（准入审核/建店/结账/支付/费率/退款/交付/对账逻辑） | 属 M2–M8 垂直切片，多依赖 EXT/BASE 决策 | M2–M8 |
| 真实 Provider 连接 / Airwallex B 路径启用 | 绝对禁令；capability DISABLED、live_enabled=false | 未批准前永久禁止 |
| 真实支付密钥/Client Secret/Webhook Secret | 绝对禁令；_KEY 不得进任何环境（沙箱出现即泄露） | 未批准前永久禁止 |
| Connected Account / 平台分账 / 退款拨款 / 资金冻结能力 | 未获 Provider 授权与 EXT 决策 | M1-B / 未批准禁止 |
| 真实资金收款/保管/分配/出款、Live Payment | 绝对禁令 | 未批准前永久禁止 |
| 国家准入/主体/费率/税务/币种/结算规则决策 | EXT/OPEN 未决，fail-closed | 创始人决策 |
| P0.5/P1/P2 功能（自订域名、高级 Schema、按比例计费、超额计费、CMS/AN、优惠券等） | 范围纪律，不擅自提升 | 首笔交易后 |
| 正式生产数据库 / 正式部署 / 沙箱冒充生产 | ADR-011；生产属 G-LIVE 之后 | 后续阶段 |
| 修改已冻结基线文件（PRD/ADR/Architecture/OpenDecisions/Manifest） | 冻结修改规则须 Decision Request + 书面批准 | 未批准禁止 |
| 虚构 Provider endpoint/字段/国家/资金流；仅靠口头约定补 OpenAPI 业务规则 | 冻结基线禁令；OPEN-M0-02 未决 | 禁止 |

---

---

## 19. M1-A 工程实作三层边界（A / B / C）

> 每个 M1-A 模块按三层拆分：**A 本阶段必须实作**、**B 本阶段只建接口/扩展点**、**C 明确延后**。「建立骨架」不等于可自行完成后续业务流程；B 层接口不得被调用产生真实业务副作用，C 层不得进入 M1-A 代码。每个模块列出允许代码/资料表/API/禁止项/ReqID/验收条件。

| 模块 | A 必须实作（允许代码） | B 仅接口/扩展点 | C 明确延后（禁止） | 允许资料表 | 允许 API（骨架） | 对应 Requirement ID | 验收条件 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 身份与账户 | 注册/验证/登录/登出/MFA 基础流程、session 撤销、审计钩子 | 风控冻结/申诉的业务裁决接口 | 隐私数据导出/注销完整流程（P1） | User,Session,MFAFactor | auth 基础端点（按 07 骨架） | AUTH-001~007 | T-AUTH 用例过；重复邮箱不建重复身份；撤销 session 不可访问 |
| 多租户与团队 | tenant 解析、membership、邀请、RBAC 裁决、tenant context 服务端建立 | OrgStatus 状态机扩展点 | Tenant 关闭前结算检查（P1） | Tenant,Membership,Invitation,OrgStatus | tenants 基础端点 | TEN-001~006 | T-R13/T-R05；客户端 tenant_id 不生效；跨租户全拒绝 |
| RLS/安全底座 | 逐表 ENABLE+FORCE RLS、非 BYPASSRLS 角色、DEFINER 受控路径、审计 | Capability 授权扩展点 | 全自动风险评分（P1） | （RBAC 关联表、审计表） | 无对外业务 API | SEC-001~006 | T-R01~R18 全过（实测）；角色最小权限 |
| 可靠性机制 | Outbox/Inbox/ConsumerReceipt 表 + Relay/Dedup Worker + 幂等 + ConsumerSetVersion + Backfill 流程 | 消息通道适配器接口（PG 轮询为权威） | 生产级消息通道可靠性（未决） | Outbox,Inbox,ConsumerReceipt | 无对外业务 API | （横切，支撑 K4/K5/K8） | §9.1 六场景实测通过；不宣称 Exactly-once |
| 文件与交付授权 | File metadata(RLS)、私有对象存储(dev MinIO)租户路径、DownloadGrant 五项校验、不可变 UsageEvent 表 | 对象存储能力接口（OPEN-M0-10） | 签名 URL 即时撤销/存储端限次（保守假设不宣称） | File metadata,DownloadGrant,UsageEvent | 文件元数据/grant 骨架端点 | FILE-001~005/007, SUB-004, USAGE-001 | T-FILE-01~06；五项校验全过；不宣称即时撤销 |
| Capability 与 Mock Provider | CapabilityRegistry（默认 disabled）、Provider Adapter 接口 + Mock 实现（`provider_mode: mock`） | B 路径能力条目（登记不启用） | 真实 Provider 连接、B 路径启用、真实密钥 | CapabilitySwitch | 无对外资金 API | PAY（底座部分）, ADM-004 | T-MOCK-01~04；B 全 disabled、live_enabled=false；Mock 不伪装真实 |
| CI/CD 与可观测 | G-CI/G-DEV 门禁、日志/错误/监控、dev 备份恢复演练 | 覆盖率阈值配置扩展点 | 生产部署/G-LIVE/G-PROD | （无业务表） | healthLive/healthReady | OPS-001~004（底座部分） | G-CI 全绿；Secret 0 命中；备份恢复演练成功（dev） |

**禁止把 B/C 层当 A 层实作**：例如 Capability 接口不得被 Mock 之外的实现调用产生真实资金副作用；文件骨架不得实现完整交付业务流程；订阅/计量只建不可变事件扩展点，不实现计费（SUB-003、USAGE-002/003 为 P1，排除）。

---

## 20. Decision Request（冻结基线矛盾，只提不改）

> 以下矛盾位于已冻结基线 `docs/11_P0_BACKLOG.md` 内部；本轮**不修改**该文件，仅提交决策请求，未决前保持 fail-closed，且不改变任何 P0 优先级。

**DR-M1A-001 — K 切片主归属缺口与重复**
- 事项：docs/11 §2 中 8 条 P0 未分配主归属（ADM-003、ADM-004、GEO-001、STORE-005、SUB-001、SUB-002、SUB-004、USAGE-001）；6 条跨切片重复（FILE-004/005、FIN-003、PAY-013/014、SEC-002）。
- 影响：影响工程排期归属，不影响 P0 优先级本身；未决时上述需求不指派 M1-A 后的具体切片，保持 OPEN。
- 请求：创始人裁定每条的唯一主归属切片，或授权在后续版本修订 docs/11。
- 状态：**OPEN，未决不改**。

**DR-M1A-002 — 修订前 Proposal §3 数量口径（本轮已自修，报备）**
- 事项：修订前 §3 手工「数量」列合计 98、遗漏 3 条 P0、多行填报误差。
- 处理：本 Proposal 非冻结基线，已在 §3 用 RTM 权威 102 条逐条核对替代，不改任何 Requirement ID/优先级。
- 状态：**已在本文件内修正，报备知悉**（无需修改基线）。

---

**结论**：本提案仅为 M1-A 启动申请，**未获批准前不初始化工程、不建库、不连 Provider、不用真实密钥、不启用 Live Payment**。等待创始人审阅与书面批准。
