# 02_PRD_TRACEABILITY_MATRIX.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda4935b05a58b68177f8ff899f2429ff7
- 唯一权威原始矩阵：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（136 唯一 ID）
- 状态数据源：`../../unified-internal-closure-implementation/FINAL_136_TRANSITIONS.json`
- 独立复核：`I_TEST_PRD.md`（4f136127…）+ `F_QA_AUDIT/01_SEVEN_ITEMS_RECLASSIFICATION_AUDIT.md`（112d8670…）

---

## 1. 状态分布（本轮重审后）

| 状态 | 数量 | 判定门槛 |
|---|---:|---|
| IMPLEMENTED_AND_VERIFIED | 52 | 源码+API+数据源+权限+测试+业务流程证据齐全 |
| IMPLEMENTED_NOT_VERIFIED | 12 | 源码+测试齐，缺产品级/HTTP E2E 或默认运行时未启用 |
| PARTIAL | 52 | 部分能力存在，关键环节缺失 |
| NOT_IMPLEMENTED | 1 | 未发现完整实现 |
| BLOCKED_EXTERNAL | 10 | 需真实外部服务/Provider |
| BLOCKED_AUTH | 9 | 需创始人授权 |
| **合计** | **136** | |

**核对一致性**：QA 独立复核（I_TEST_PRD §4）确认上述分布与 JSON、05 报告、七项复核结论一致。

---

## 2. 判定原则（任务书 14）

**VERIFIED 必须同时具备 6 类证据**：源码 → API → 数据源 → 权限 → 测试 → 业务流程。缺任一关键环节不得判 VERIFIED。

不得凭：
- 页面存在；
- 接口返回 200；
- 单元测试通过；
- Repository PG16 测试通过（≠ 默认运行时启用 ≠ 产品级 E2E）。

---

## 3. 七项状态撤销（本任务前置整改的延续）

此前实施轮将 7 项提升至 VERIFIED，QA 独立复核（112d8670）判定 KEEP_VERIFIED 0/7，全部降级为 IMPLEMENTED_NOT_VERIFIED：

| 项 | 原提升依据 | 撤销理由 |
|---|---|---|
| OPS-003 | PG16 跨池持久化 PASS | 无 HTTP E2E、浏览器 E2E、默认 PG 运行时 |
| SUB-001 | entitlement 领域+PG16 | 产品级裁决闭环缺失 |
| SUB-002 | 状态机/续费+PG16 原子转换 | HTTP 续费/转换 E2E 缺失 |
| SUB-003 | 升降级领域+PG16 陈旧拒绝 | HTTP plan-change/preview E2E 缺失 |
| SUB-004 | PG16 RLS 读写隔离 | 默认 memory 不启用 RLS、HTTP 权限执行 E2E 缺失 |
| USAGE-001 | PG16 UNIQUE 幂等 | POST events → DB 回读 E2E 缺失 |
| USAGE-003 | unpriced bill 领域/PG | HTTP bill → 前端展示 E2E 缺失，真实计价未授权 |

**结论**：不为维持完成率保留不成立的 VERIFIED。当前 52 VERIFIED 为经六类证据齐全项。

---

## 4. 本轮新增发现对 PRD 的影响

| 发现 | 影响项 | 处置 |
|---|---|---|
| Traffic 整体 NOT_IMPLEMENTED，无 TRAFFIC-* 需求编号 | 原 136 矩阵无 Traffic 条目 | **不混入原矩阵**；独立需求追踪待创始人给编号 |
| Social 12 项功能全 NOT_IMPLEMENTED，SOC-1 未授权 | 原 136 矩阵无 Social 条目 | 独立追踪，不制造虚假完成率 |
| 7 项 API 契约错位（前端 404） | 相关平台管理项 | 本轮实施前端路径修复，不改变 PRD 状态（属缺陷修复非新能力） |
| 买家店铺/商品编辑假数据 | 相关商品/店铺项 | 本轮真实 API 接线，状态仍按证据判定 |
| FeeSnapshot PG 接线（默认 memory） | FEE 相关项 | 本轮加 fail-closed mode，不切默认，PRD 状态不变 |
| W3 robots/sitemap 缺失 | W3 SEO 相关项 | 本轮补齐，需测试证据后再评估状态 |

---

## 5. 证据链要求（每项 VERIFIED 的检查清单）

```
PRD 需求 → 前端路由/页面 → API Controller → DTO/Contract → Service
        → Repository → 数据库表/外部 Provider → 测试数据/命令/结果
```

对于 BLOCKED_EXTERNAL / BLOCKED_AUTH 项，即使源码存在，也不得升级状态；必须在阻塞清单中列明具体依赖或授权缺失。

---

## 6. 追踪矩阵完整数据

136 项完整状态与迁移依据见：
`docs/internal-readiness/unified-internal-closure-implementation/FINAL_136_TRANSITIONS.json`

原始 PRD 逐项需求、前端、API、DB、测试字段见：
`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`

---

## 7. 边界声明

- 未修改原 136 项 PRD 口径；Social/Traffic 新增需求未混入。
- 未虚构 VERIFIED；七项不成立的提升已撤销。
- SKIP 不计 PASS；Mock/InMemory/INTERNAL_SIMULATION 不计真实能力。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
