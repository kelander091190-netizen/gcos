# Phase 14 最终任务书（待创始人确认范围后生效）

任务编号：`GCOS-PHASE14-READINESS-GAP-CONSOLIDATION-001`  
建议实施编号：`GCOS-PHASE14-CORE-RELIABILITY-AND-GOVERNANCE-CLOSURE-001`  
创始人状态：`APPROVAL_PENDING`  
执行性质：范围核定完成；实施需另行批准  
基线：`PHASE13_FINAL_REPORT.md` 与 `PHASE14_GAP_CONSOLIDATION_REPORT.md`  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 任务目标

以 Phase 13 `PASS_WITH_GAPS` 为基线，一次性收敛下一阶段真正需要实施的内部可靠性、权限与证据缺口；外部 Provider、法律、KYB/KYC、税务、生产环境依赖单列授权工作流。完成后只允许声明内部就绪程度，不改变 `COMMERCIAL_RELEASE: NOT_READY`。

## 2. 范围

### 2.1 纳入范围

| 优先级 | 工作项 | 缺口 ID | 说明 |
|---|---|---|---|
| P0（内部可靠性） | Ops 写路径、audit/outbox 同事务、Worker fencing/dead-letter/重试 | DAT-02、DAT-04 | 隔离 PG16 真路径验证；不改默认模式 |
| P0（内部可靠性） | 在线 cutover 故障恢复方案与停止条件 | DAT-07 | 只准备与隔离验证，不执行生产切换 |
| P1 | 隔离库控制表与文件级 Ledger 对账 | DAT-05 | 补差异证据，不写生产 |
| P1 | 默认单测 vs 真实集成双 gate 报告 | DAT-06 | skipped 单列原因 |
| P1 | Ops 非 create 幂等边界 | IN-04 | 实现或明确文档化限制 |
| P1 | 平台报表上限与口径治理 | IN-03 | 保持 UTC、按币种、RLS、Mock 标识 |
| P1 | 权限边界 decision-driven 收敛 | SEC-01、DEC-01 | 未裁决不扩权 |
| P1 | 隔离账号、authenticated E2E、视觉基线、运营 SOP | PRD-01、SEC-02、PRD-02、PRD-06 | 仅隔离环境与 Mock 数据 |
| P1 | NOOP/MOCK 标签防回归 | SEC-05 | 防误读真实资金/外发 |
| P1/P2 | W3 高级设计决策与外部能力登记 | DEC-04/05、IN-01/02 | 先决策，后实施；不建第二套引擎 |
| P2 | 架构债与重复产物清单 | IN-05/06、DEC-09 | 只登记，不删除 |
| P0/P2 | 外部依赖问题清单 | EXT-01～EXT-11、DEC-06/07 | 只准备材料，不连接第三方 |

### 2.2 排除范围

- 生产数据库、生产 Migration、云部署、HTTPS/Webhook 生产端点、密钥轮换。
- 任何真实 Provider LIVE 或 Sandbox 调用、真实 Connected Account、真实 KYB/KYC 资料提交。
- 真实支付、退款、Payout、分账、对账、真实资金移动。
- 生产邮件、短信、工单、实名人工复核。
- 商业 `MFA_ENFORCEMENT_MODE=enforce` 切换。
- 修改 PAY-SM、payment.ts/webhook.ts/amount.ts、Checkout、Refund R2、FeeLine、Financial Ledger v1、冻结 Migration、两个冻结 Guard、M0 baseline。
- 删除历史备份、冻结文件或未授权的生成产物副本。
- 用 Mock、隔离 PG16 或内部审核结果升级为真实商业能力声明。

## 3. 优先级与执行顺序

1. **第一优先：证据可信度**  
   `DAT-05` → `DAT-06` → `SEC-05`。先让账本、gate、标签口径可信。
2. **第二优先：内部可靠性**  
   `DAT-02`、`DAT-04`、`IN-04` → `DAT-07` 方案与隔离验证。没有故障恢复证据不得申请 cutover。
3. **第三优先：权限与认证态验收**  
   `DEC-01` → `SEC-01`；`DEC-08` → `PRD-01` → `SEC-02` → `PRD-02`；`PRD-06` 可并行。
4. **第四优先：产品决策与报表口径**  
   `IN-03`、`DEC-04/05`、`IN-01/02`、`DEC-09`。
5. **单列外部路径**  
   `DEC-06/07` → `EXT-01～EXT-11` 的问题清单；实际闭合必须另立授权。

## 4. 可并行任务

| 并行组 | 任务 | 条件 |
|---|---|---|
| A | DAT-05、DAT-06、SEC-05 | 可立即在批准后并行；DAT-02 控制表依赖 DAT-05 结论 |
| B | DAT-02 设计、DAT-04、IN-04 | 与 A 并行准备；实施写操作需隔离窗口 |
| C | PRD-02、PRD-06、IN-03 调研 | 不依赖真实账号，可先行 |
| D | DEC-01/04/05/09 决策文档 | 创始人或产品负责人裁决；不接触外部系统 |
| E | EXT 问题清单整理 | 只文档；不得联系 Provider 或提交资料 |
| 后置 | SEC-02 | 必须等 PRD-01 隔离账号授权 |
| 后置 | DAT-07 cutover 申请 | 必须等 DAT-02/04/05/06 证据齐全 |

## 5. 实施方法

1. 每个缺口建立“现状证据 → 最小变更 → 负向测试 → 验收证据 → 关闭/保留理由”的闭环。
2. 只使用隔离 PG16、Mock Provider、NOOP delivery 与隔离账号；端口与进程按 Phase 13 模式记录启动和停止。
3. 所有新增 SQL 使用独立 Migration 编号并带 down 文件；先在隔离库执行 Up→Down→Up，再做结构与权限验收。
4. 不采用非原子双写；模式切换必须提供回滚、快照、事件 digest 和租户隔离证据。
5. 不重新开发 Phase 1–13 已通过模块；如发现既有 PASS 证据与新结论冲突，停止并提交差异，不擅自改历史结论。
6. 产品/权限/W3 高级能力先形成 Decision Request，未裁决前保持现状 fail-closed。

## 6. Migration、备份与测试要求

### Migration

- 不修改冻结 Migration；新变更独立编号、up/down 成对。
- RLS、FORCE RLS、真实 `tenant_id`、append-only、grants 最小权限逐项静态验收。
- 隔离库控制表若补齐历史差异，必须记录原始快照、apply 日志与最终对账表；不得写生产。

### 备份

- 本任务书与范围核定阶段不建备份。
- 创始人批准实施且确认存在真实代码/Migration/配置变更后，按 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：
  - 执行前 `--code-change --no-prune` 完整备份；
  - 验证 CRC 与 12/12 恢复样本；
  - 完成后收尾备份并更新 CURRENT；
  - 不删除历史备份，不反向覆盖 `I:/GCOS`。

### 测试

- `GATE_UNIT_DEFAULT`：typecheck、lint、format、默认单测、build、baseline、ledger、静态冻结/敏感扫描。
- `GATE_INTEGRATION_ISOLATED`：隔离 PG16、Worker relay、API、Web smoke；Mock/NOOP 标签如实。
- 安全回归 15/15、冻结守卫 2/2、敏感扫描 0 hit、`verify:baseline` 21/21。
- skipped 必须列出依赖与影响，不计入 passed。
- authenticated 浏览器 E2E 未授权时保持 `NOT_TESTED_NO_ISOLATED_CREDENTIALS`。

## 7. 安全与资金边界

- Tenant 只从 `SessionGuard` 派生；不接受客户端 `tenantId`。
- Tenant 写路径用 `withTenant`；读路径保持 RLS 或 SECURITY DEFINER 最小权限函数。
- 商户能力来自 `merchant-permissions.ts` 与 DB membership；未知角色、跨租户、缺失 principal 一律拒绝。
- `SENT` 仅为内部 relay 完成；不得表述为真实邮件/短信/HTTP 外发。
- 七状态分列，不显示余额、可提现、payout_execute；`SETTLEMENT_ELIGIBLE` 不等于 Provider Available。
- GCOS 不做 MoR、不托管本金、不建钱包、不二次清算；支付失败不切换 Provider 或收款主体。
- `permanentDeleteAllowed` 恒 false；导出 token hash 不外泄。

## 8. 授权范围与额外批准

| 项目 | 当前状态 | 需要的额外批准 |
|---|---|---|
| Phase 14 内部实施 | `PENDING_FOUNDER_APPROVAL` | 创始人确认范围与代码变更备份 |
| 隔离账号 | `NOT_AUTHORIZED` | 角色、范围、有效期、验收人 |
| 新 Migration / 模式切换 | `NOT_AUTHORIZED` | 变更窗口、回滚、控制表授权 |
| Authenticated E2E | `NOT_AUTHORIZED` | 隔离账号授权后执行 |
| 真实 Provider / Sandbox | `NOT_AUTHORIZED` | 合同、凭证、合规确认、独立任务 |
| 真实资金 / KYB/KYC / 税务 | `NOT_AUTHORIZED` | 法务/税务/Provider 书面结论 |
| 生产 DB / 部署 | `NOT_AUTHORIZED` | 独立变更授权与回滚 |
| 商业 MFA enforce | `NOT_AUTHORIZED` | DEC-02、投递/恢复/回滚证据 |
| 其他 Provider 深度集成 | `DEFERRED` | DEC-05/06 与资源决策 |

## 9. 完成后距商业试运行的剩余阻塞

即使本任务书范围内全部 PASS，商业试运行仍至少保留以下阻塞：

1. `EXT-01～EXT-05`：Provider 合同、主体准入、数字商品/分账/reserve、Payout/对账与 Sandbox/Webhook 能力确认。
2. `EXT-06`：MoR 责任、跨境资金、KYB、税务、争议退款的法律税务结论。
3. `EXT-07`：生产邮件/短信/工单、实名复核与职责分离运营制度。
4. `EXT-08/09`：生产变更授权与真实资金端到端对账闭环。
5. `EXT-10` / `SEC-03`：商业 MFA enforce 与恢复链路授权验证。
6. `DAT-07`：在线 cutover 故障恢复证据；无此证据不得申请生产切换。
7. `SEC-01` / `SEC-02`：权限边界裁决与 authenticated 浏览器验收。
8. 创始人最终试运行批准，包括范围、地区、主体、商品、资金上限与停止条件。

## 10. 最终交付物

Phase 14 范围核定阶段交付：

- `PHASE14_GAP_CONSOLIDATION_REPORT.md`
- `PHASE14_EXECUTION_PLAN.md`
- `PHASE14_DEPENDENCY_MAP.md`
- `PHASE14_ACCEPTANCE_CRITERIA.md`
- `PHASE14_FINAL_TASK_BOOK.md`
- `PHASE14-EVIDENCE-INDEX.json`

实施获批后另行交付：`PHASE14_FINAL_REPORT.md`、双 gate 报告、缺口关闭矩阵、运行证据、安全证据与备份日志。当前不得预填这些实施后文件。

## 11. 最终声明

```text
PHASE14_SCOPE_CONSOLIDATION: PASS
PHASE14_IMPLEMENTATION: PENDING_FOUNDER_APPROVAL
EXTERNAL_DEPENDENCY_ISOLATION: PASS
COMMERCIAL_RELEASE: NOT_READY
```

本任务书等待创始人确认 Phase 14 实施范围；在确认前不启动代码、数据库、Migration、配置、生产或第三方接入变更。
