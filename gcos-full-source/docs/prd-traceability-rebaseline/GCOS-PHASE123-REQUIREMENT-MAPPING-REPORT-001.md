# GCOS-PHASE123-REQUIREMENT-MAPPING-REPORT-001

任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL　性质：只读映射

## 0. 三阶段成果回映射总览

| 阶段 | 任务编号 | 覆盖需求 | 本阶段状态推进 | 关键证据 |
|---|---|---|---|---|
| Phase 1 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-1-IMPLEMENTATION-001 | AUTH-001~008, ONB-001~005, SEC-001~007 (20项) | AUTH-001 C→A; AUTH-002/004/005 E→B; AUTH-007/ONB-001/003/005 C→B; ONB-004 C→B(未接线) | 25文件变更; 0030 FILE CREATION ONLY; API 735 PASS; 官方nest build当时受环境ETIMEDOUT阻断(隔离tsc PASS) |
| Phase 2 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001 | ONB-004接线, FIN-003/006, NOT-002/0031, AUTH-004调查, 官方build修复, 0030 PG16 | ONB-004 B→A(服务端接线); FIN-003/006 adapter接线; NOT-002 0031 FILE CREATION; 官方nest build EXIT0; 0030 PG16 Up/Down/Up PASS | 27文件变更; ONB-004 14 tests; 对账5 tests; outbox 13 tests; API 763 PASS |
| Phase 3 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-3-RUNTIME-INTEGRATION-001 | 交易链路13项运行态, ONB-004, FIN-003/006, NOT-002/0031, 浏览器E2E, API干净构建 | ONB-004 A运行态确认; FIN-003/006 Tenant scope运行态(Platform BLOCKED); NOT-002 B→C(API enqueue未完成); rate-limit冷启动bug修复 | 6源码/迁移变更; 专用库gcos_phase3_runtime_integration_001; HTTP+PG16; Edge 6场景; 全量typecheck/lint/test/build PASS |

**映射纪律**：Phase 报告中的"完成"按其原文严格解释——Phase1 官方 build 曾受环境阻断（隔离 tsc PASS 不冒充官方 build）；Phase2 才修复官方 nest build；Phase3 完成从空目录的官方干净构建。不得把 Phase 工作包数量直接加到原 A 类数量。

## 1. Phase 1 成果逐项映射（20 项）

| ID | 原状态 | P1后状态 | 当前状态 | 映射证据 | 是否重复覆盖 |
|---|---|---|---|---|---|
| AUTH-001 | C | A | A | P1: C→A(注册单事务+consent+防枚举) | 无 |
| AUTH-002 | E | B | B | P1: E→B(邮件验证令牌, 真实投递未接) | 无 |
| AUTH-003 | A | B | B | P1: →B(rate-limit+全设备撤销; refresh轮换/闲置超时缺) | 无 |
| AUTH-004 | E | B | B | P1: E→B(TOTP+恢复码, 强制MFA待决策) | Phase2/3再接线或验收(非重复开发) |
| AUTH-005 | E | B | B | P1: E→B(重置令牌, 真实邮件未接) | 无 |
| AUTH-006 | C | C | C | P1: C→C(profile可改, 邮箱变更验证未实现) | 无 |
| AUTH-007 | C | B | B | P1: C→B(锁定+全设备撤销+安全审计) | 无 |
| AUTH-008 | E | E | E | P1: E→E(P1, 法务保留规则待决策) | 无 |
| ONB-001 | C | B | B | P1: C→B(草稿/提交校验+公开敏感分离) | 无 |
| ONB-002 | B | B | B | P1: B→B(8态状态机+append-only, 运行态未验) | 无 |
| ONB-003 | C | B | B | P1: C→B(provider状态对象+双闸门, 真实Provider未接) | 无 |
| ONB-004 | C | B | A | P1: C→B(类别策略4态+fail-closed单测, 未接publish/checkout) | Phase2/3再接线或验收(非重复开发) |
| ONB-005 | C | B | B | P1: C→B(申诉+审核人分离, 运行态未验) | 无 |
| SEC-001 | B | B | B | P1: B→B(缺陷登记册+静态门禁) | 无 |
| SEC-002 | B | B | B | P1: B→B(double-submit CSRF+部分force-MFA, 既有写路径未覆盖) | Phase2/3再接线或验收(非重复开发) |
| SEC-003 | B | B | B | P1: B→B(安全头+静态测试, SSRF/DAST未做) | 无 |
| SEC-004 | B | B | B | P1: B→B(数据目录+禁记断言, 密钥轮换未落地) | 无 |
| SEC-005 | B | B | B | P1: B→B(审计字段完整性+append-only, SIEM未接) | 无 |
| SEC-006 | B | B | B | P1: B→B(数据目录骨架, 导出NOT_SUPPORTED) | 无 |
| SEC-007 | B | B | B | P1: B→B(锁定+滥用骨架, 无独立评分引擎) | 无 |

## 2. Phase 2 成果逐项映射

| ID | 当前状态 | 映射内容 | 证据充分性 |
|---|---|---|---|
| ONB-004 | A | P2: B→A(服务端双闸门接线+14 tests; 运行态留P3) | 充分(Phase3已补运行态) |
| FIN-003 | B | P2: ReconciliationService+read/write adapter接线; 差异工作台前端B | 部分(Platform/API侧仍缺) |
| FIN-006 | B | P2: 开案只走SECURITY DEFINER, 不改历史账本 | 部分(Platform/API侧仍缺) |
| NOT-002 | C | P2: 0031 FILE CREATION ONLY+PG source/relay+13 tests | 部分(Platform/API侧仍缺) |
| ADM-004 | D | P2: capability registry仍无(grep=0), 保持D | 不足(仍是缺口) |
| AUTH-004 | B | P2: 仅只读调查(AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md), 未实施 | 不足(仍是缺口) |

## 3. Phase 3 成果逐项映射（运行态/E2E/构建）

Phase 3 的 8 项完成成果按任务书要求直接映射，不重新列为待实施：

| # | Phase3 成果 | 映射到的 Requirement ID | 证据层级 |
|---|---|---|---|
| 1 | Cart→Quote→Checkout→Order→Fulfillment HTTP+PG16 | BUY-003~008, ORD-001/002/008, FEE-001~005 | 真实HTTP+PG16 |
| 2 | ONB-004 类别闸门 HTTP+PG16 | ONB-004, CAT-001/002 | 真实HTTP+PG16 |
| 3 | Reconciliation Tenant Scope | FIN-003, FIN-006 | PG16(Platform BLOCKED) |
| 4 | Migration 0031 Up/Down/Up | NOT-002(0031部分) | PG16 |
| 5 | Outbox Worker 跨进程 | NOT-002(Worker侧) | 真实PG16独立进程 |
| 6 | Edge 浏览器 E2E 六场景 | AUTH-003, STORE-002, BUY-001, ADM-001 | 真实浏览器 |
| 7 | API 官方干净构建 | 全局工程基线(非单需求) | 空目录nest build EXIT0 |
| 8 | 全量 typecheck/lint/test/build | 全局工程基线 | 全量CI |

## 4. Phase 3 保留的未完成项（不得误标完成）

| 未完成项 | 关联 ID | 当前状态 |
|---|---|---|
| Refund→Order→Entitlement→Ledger 新数据端到端 | PAY-008, FEE-006 | B |
| Reconciliation Platform Scope(缺可登录平台财务角色) | FIN-003, FIN-006 | B |
| API→PG Outbox enqueue(API侧in-memory) | NOT-002 | C |
| restricted 存量交易政策需创始人裁决 | ONB-004(备注) | 保持A但附决策项 |
| ops_outbox_entry 未启用 RLS/FORCE RLS | NOT-002(备注) | C |
| 公开店铺商品类别缺纵深防御过滤 | ONB-004(备注) | 改进项 |
| AUTH-004 强制 MFA 策略待决策 | AUTH-004 | B |
| AUTH-008 数据导出/账户关闭/法定保留 | AUTH-008 | E |
| F35/F36/Registry/SUB/USAGE 未做 | 对应ID | 原状态保持 |
| 真实 Provider/资金/KYC/生产 | PAY-006/013, GEO-001/003/004/005 等 | F/E |

## 5. 重复覆盖与证据不足判定

- **重复覆盖（非重复开发）**：ONB-004 被 Phase1(骨架B)/Phase2(接线A)/Phase3(运行态A确认) 三阶段连续映射，属同一需求的递进证据链，不是三个独立完成项。
- **证据不足**：Phase1 官方 API build 未通过（ETIMEDOUT 环境阻断），不得冒充 Phase1 通过；以 Phase2 修复 + Phase3 干净构建为准。
- **未混淆**：所有隔离 PG16 运行态均标注为隔离环境，未声明生产验证；浏览器 E2E 标注为 Mock 层，非 LTP。