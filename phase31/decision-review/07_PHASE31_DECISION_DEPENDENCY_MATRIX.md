# Phase31 五项决策依赖矩阵（只读）

- 任务性质：**只读核查**。本文件不授权任何源码 / Migration / 配置 / 数据库改动，不执行任何 Migration，不切换运行模式，不更新 `I:\GCOS\CURRENT`。
- 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- Git 基线：`HEAD=2c65f7bc41d21551c1d9fe04b79ce10f044dd532`
- 唯一 PRD：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`，SHA-256 前缀 `771f4cd711d1386…`（已复核匹配）；控制章 0.1–0.6 + 附录 F–N 优先，v2.1 Requirement ID 继续有效（附录 K.2「沿用 v2.1 稳定 ID；v2.2 新增需求分配 V22- 前缀」）。
- 事实输入：`docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md`（第 5 节五项裁决）、`docs/second-unified-implementation/GCOS_MIGRATION_0044_GOVERNANCE_REPORT.md`、`docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md`（12 项均 `PENDING FOUNDER DECISION`）、`docs/unified-completion-input/PRD_REMAINING_MATRIX.csv`（136 项盘点）。
- 前次状态：`01_PHASE31_STATUS.md` 明确 `PHASE31_FINAL_RESULT = NOT_STARTED`；本矩阵仅作启动前依赖分析。

## 1. 五项决策定义与当前状态

| 编号 | 决策主题 | 裁决内容 / 备选 | 当前状态 | 证据来源 |
|---|---|---|---|---|
| **D1** | Migration 0044 是否登记账本 | `0027–0044` 共 18 个 Up 文件整体脱离 V2 账本；0044 单点补登记属错误修复。方案 A（0027+ 补登记通道，推荐）/ B（维持现状 + 缺口清单）/ C（重建 V3，不推荐）。 | **未裁决**（方案 A 待创始人授权） | `GCOS_MIGRATION_0044_GOVERNANCE_REPORT.md` L29–45、L101–124、L151–163 |
| **D2** | Subscription / Incident 前端架构 | 订阅与事故管理前端：恢复旧 UI 归档 vs 按新 UI 体系（W2 单一引擎）重写。 | **未裁决** | 审计综合 L48；`FOUNDER_DECISION_MATRIX.md` L18（全部 PENDING） |
| **D3** | ADM-006 是否建 PostgreSQL 表 | 平台设置 / 功能开关是否新建 PG 表替换 InMemory 仓储，建立统一开关中心。 | **未裁决** | 审计综合 L49；盘点 `ADM-006`（PARTIAL，无统一开关中心） |
| **D4** | memory → PostgreSQL Cutover 条件 | `OPS_PERSISTENCE_MODE=memory`（六个仓储绑定内存），在线 cutover / 商业 enforce 是否授权。 | **未授权**（默认 memory） | 审计综合 L20、L50；`01_PHASE31_STATUS.md` L50 |
| **D5** | 0043 / 0044 / 0046 是否具备执行条件 | 三个 Migration 当前均未在隔离库执行；是否授权执行（另：0046+ 走 V2 需先新增控制文件版本，否则只能「未登记 + 披露」）。 | **未授权** | 审计综合 L34、L51；0044 治理报告 L151–163 |

## 2. 矩阵（行 = 七个子阶段，列 = 五项决策）

单元格图例（统一从「行对列」的依赖方向解读）：

- `BLOCKS`：**硬阻断**。该决策未裁决 / 未授权时，该子阶段**不得启动**（红灯）。它对应第 3 节不得启动清单。
- `DEPENDS_ON`：**软依赖**。架构 / 数据 / 治理层面依赖该决策结果；可在不触碰决策标的的「地基」部分先行准备，但闭环与验收必须等裁决（黄灯）。
- `NEUTRAL`：无实质耦合（绿灯）。

| 子阶段 | D1 0044账本登记 | D2 Sub/Incident前端 | D3 ADM-006建表 | D4 memory→PG cutover | D5 0043/0044/0046执行 |
|---|---|---|---|---|---|
| **31.1 商户账户与入驻** | NEUTRAL | NEUTRAL | NEUTRAL | DEPENDS_ON | DEPENDS_ON |
| **31.2 组织团队成员权限** | NEUTRAL | NEUTRAL | NEUTRAL | DEPENDS_ON | **BLOCKS** |
| **31.3 商户工作台与站点管理** | NEUTRAL | NEUTRAL | NEUTRAL | NEUTRAL | DEPENDS_ON |
| **31.4 商户经营配置与资料** | NEUTRAL | NEUTRAL | NEUTRAL | DEPENDS_ON | DEPENDS_ON |
| **31.5 平台管理中心** | DEPENDS_ON | NEUTRAL | **BLOCKS** | **BLOCKS** | DEPENDS_ON |
| **31.6 生命周期通知审计运营任务** | DEPENDS_ON | **BLOCKS** | NEUTRAL | **BLOCKS** | **BLOCKS** |
| **31.7 全量集成验收** | DEPENDS_ON | DEPENDS_ON | DEPENDS_ON | DEPENDS_ON | DEPENDS_ON |

## 3. 依赖理由（逐单元格）

### 31.1 商户账户与入驻
- D5 `DEPENDS_ON`：入驻主链路用已登记的 `0001 / 0007 / 0026`（身份、审核、KYB），但账户增强与核心持久化表依赖 `0043_phase20_core_persistence_and_buyer_commerce` 在目标库就绪；0043 当前未执行（审计综合 L51），故不得按"已就绪"假设。
- D4 `DEPENDS_ON`：`AUTH-007` 账号限制与申诉、`ONB-005` 复审与申诉的留痕若落在默认内存的 ops 仓储，重启即失（审计综合 L20）；闭环需 D4 裁决。
- D1 / D2 / D3 `NEUTRAL`：账本登记、订阅/事故前端、平台开关表均非入驻主链路标的。

### 31.2 组织团队成员权限
- D5 `BLOCKS`：**0046_phase31_merchant_invitation**（独立邀请表 + append-only 事件表，把邀请从 `ops_idempotency_request` 迁出）与建议的 `0047_phase31_merchant_rbac`（role / permission / role_permission）是团队与 RBAC 闭环的数据前提；任务书明确 0043/0044/0046 执行条件未裁决 → **不得启动**（审计综合 L28–29、L51）。
- D4 `DEPENDS_ON`：`merchant-team.service.ts` 恒写 `actor_role=OWNER`（审计综合 L22）、`loadInvitationEvents(undefined)` 裸 `pool.query` 跨租户扫描（L19），审计留痕与邀请事件依赖 ops 持久化口径。
- D1 / D2 / D3 `NEUTRAL`。

### 31.3 商户工作台与站点管理
- D5 `DEPENDS_ON`：`STORE-001/002/004/005/008` 盘点为 DONE，但工作台与站点前端的写操作角色门修复（`WebsiteController` 仅 SessionGuard，审计综合 L17）及完整闭环仍以 0043 核心持久化在目标库就绪为前提。
- D1 / D2 / D3 / D4 `NEUTRAL`：站点设置走 website settings，非 ADM-006 平台开关；站点发布已落 PG，非 ops 内存写面。
- 说明：31.3 是唯一**无 BLOCKS** 的子阶段，地基层（角色门、假按钮、死链）可在决策冻结前先行，属"不触碰决策标的"的安全修复。

### 31.4 商户经营配置与资料
- D5 `DEPENDS_ON`：`0049_phase31_merchant_operating_config`（tenant_id PK + JSONB + version / updated_by，审计综合 L31）为经营配置表前提；虽 0049 不在 D5 三项之列，但其底座 0043 未执行，需一并裁决。
- D4 `DEPENDS_ON`：配置项若沿用 ops 内存仓储，重启即失（审计综合 L20）；持久化口径待 D4。
- D1 / D2 / D3 `NEUTRAL`：经营配置为商户侧，ADM-006 为平台侧，无耦合。

### 31.5 平台管理中心
- D3 `BLOCKS`：`ADM-006`（功能开关与紧急关闭）在本子阶段内；盘点为 PARTIAL、无统一开关中心，是否新建 PG 表替换 InMemory 未裁决 → **不得启动完整闭环**（审计综合 L49）。
- D4 `BLOCKS`：审计明确"ops 写面默认 memory，平台角色 / 配置 / 审计重启即失"（L20）；`ADM-002` 商户账户管理、`ADM-005` 运营看板与风险队列、`ADM-006` 设置均依赖 ops 仓储，cutover 未授权 → **不得启动**（L50）。
- D1 `DEPENDS_ON`：`ADM-007` 审计搜索与导出及对账 / 账本展示的一致性声明依赖 0044 账本登记治理结论（0044 治理报告 L151–163）；未定则不得对外声称合规。
- D5 `DEPENDS_ON`：平台读面部分已存在，完整闭环依赖 0043 核心持久化就绪。
- D2 `NEUTRAL`：订阅 / 事故前端不在平台管理中心核心标的。

### 31.6 生命周期通知审计运营任务
- D2 `BLOCKS`：`OPS-003`（事故管理，盘点 NOT_IMPLEMENTED）的前端架构——恢复旧 UI 归档 vs 新 UI 体系重写——未裁决 → **不得启动事故管理页面**（审计综合 L48）。
- D4 `BLOCKS`：`NOT-002` 通知队列与送达日志为内存 outbox、重启丢失（审计综合 L10、L20）；通知 / 审计 / 运营任务闭环依赖 D4 cutover 裁决 → **不得启动**。
- D5 `BLOCKS`：`OPS-003` 依赖 `0044_subscription_usage_and_incident` 的 `ops_incident / ops_incident_event` 表（0044 治理报告 L84–88），且建议的 `0048_phase31_ops_task` 为独立运营任务表（审计综合 L30）；0043/0044/0046 执行条件未裁决 → **不得启动**。
- D1 `DEPENDS_ON`：`ops_incident` 的可审计性声明依赖 0044 账本登记治理结论（0044 未启用 RLS 系平台级设计选择，须显式声明，L92）。
- D3 `NEUTRAL`。

### 31.7 全量集成验收
- 五项均 `DEPENDS_ON`：全量 E2E / 数据一致性 / 权限安全 / UI-UX 验收须覆盖前六阶段全部标的。D5 决定迁移是否在隔离库可回放、D4 决定能否验真实 PG 重启恢复、D3 决定平台设置持久化验收口径、D2 决定订阅 / 事故页面验收用例能否冻结、D1 决定账本合规声明能否成立（`01_PHASE31_STATUS.md` L38–45 各 Gate 均 `NOT_RUN_FOR_PHASE31`）。31.7 必须为最后一道门。

## 4. 决策未定前不得启动的子阶段（硬阻断清单）

| 子阶段 | 阻断决策 | 裁决前禁止动作 |
|---|---|---|
| **31.2 组织团队成员权限** | D5 | 不得建邀请表 / RBAC 三表、不得执行 0046/0047、不得写邀请与角色 API |
| **31.5 平台管理中心** | D3 + D4 | 不得建 ADM-006 设置表、不得把 ops 仓储从 memory 切 PG、不得声称设置 / 审计重启可保留 |
| **31.6 生命周期通知审计运营任务** | D2 + D4 + D5 | 不得开工事故管理前端、不得切通知 outbox 持久化、不得执行 0044 建 incident 表 |

其余 31.1 / 31.3 / 31.4 无 `BLOCKS`，但均含 `DEPENDS_ON`，**闭环与验收**仍不得在对应决策裁决前声称完成；仅允许地基层与不触碰决策标的的安全修复先行。31.7 必须在全部决策冻结且前六阶段闭环后启动。

## 5. 启动顺序建议（基于依赖，不基于乐观假设）

```
Gate-0 决策冻结（先决，最底层优先）：
  D5（Migration 执行条件）→ D4（cutover 授权）→ D3（ADM-006 建表）→ D2（前端架构）→ D1（账本登记）
      ↓ 全部裁决后解锁所有 BLOCKS 单元格
批次 A（可与 Gate-0 并行，仅地基，不触碰决策标的）：
  31.3 站点地基：角色门、error/loading/ResourceState/AsyncButton、假按钮与死链修复
      ↓
批次 B（D5 解冻后）：
  31.1 商户账户与入驻 → 31.4 经营配置与资料 → 31.2 组织团队成员权限（需 0046/0047）
      ↓
批次 C（D4 + D3 解冻后）：
  31.5 平台管理中心
      ↓
批次 D（D2 + D1 + D4 + D5 解冻后）：
  31.6 生命周期通知审计运营任务
      ↓
批次 E（前六阶段闭环 + 全部门禁就绪后）：
  31.7 全量集成验收
```

**顺序依据**：D5 是所有数据落库的底座，故最先裁决；D4/D3 决定平台与运营仓储是否可信，故先于 31.5/31.6；D2 决定事故管理前端形态，故先于 31.6；D1 影响对外合规声明，可与 D2 同批但必须在 31.5/31.6/31.7 的验收口径冻结前定案。31.3 无硬阻断，作为唯一可立即启动的工作项前置。

## 6. UNMAPPED 能力（盘点无独立 Requirement ID，不杜撰）

以下 Phase31 必要能力在 136 项盘点中无独立 Requirement ID，按任务纪律写 `UNMAPPED` 并在 `06_PHASE31_PRD_TRACEABILITY_PREPARATION.csv` 的 `gap_note` 说明，不虚构 ID：

| 能力 | 关联子阶段 | 说明 |
|---|---|---|
| 商户细粒度 RBAC 三表（role / permission / role_permission） | 31.2 | `TEN-003/004` 仅 PARTIAL 覆盖；`membership.role` 以 0001 冻结权威，只增不改（审计综合 L29） |
| 邀请事件 append-only 表（从 ops_idempotency_request 迁出） | 31.2 | 建议 0046；无独立 Requirement ID |
| ops_task + append-only 事件表 | 31.6 | 显式不复用 payment 域 `worker_task`（审计综合 L30）；无独立 Requirement ID |
| 商户经营配置表（tenant_id PK + JSONB + version） | 31.4 | 建议 0049；无独立 Requirement ID |
| 统一功能开关 / 紧急关闭中心 | 31.5 | `ADM-006` PARTIAL、无独立 ID；D3 裁决对象 |

## 7. 纪律声明

- 五项决策全部处于 `PENDING / 未授权`；本矩阵推荐顺序**不是已批准结论**，任何实施仍须独立授权。
- 不得把 `PARTIAL / BLOCKED / NOT_IMPLEMENTED / MEMORY / NOOP` 升级为 `DONE / PASS`；PRD 原始状态与 `matrix_136.json` 未修改。
- 不得虚构任何 Airwallex / Provider 能力（附录 L 证据均 `OPEN`）。
- 本轮仅写入本目录两份交付文档；未修改业务源码、Migration、配置、数据库、`I:\GCOS\CURRENT`，未执行 git commit/push。
