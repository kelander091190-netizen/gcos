# EVIDENCE INDEX & CROSS-CUTTING RISK — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 初版生成：2026-12-14 21:49；**统一执行修订：2026-12-14**
- 本轮性质：team-lead 亲自统一执行，修正 ChatGPT 审查指出的问题 1/2/3/6；问题 4/5（23 个 B? 行号级实证、六组逐项证据）尚未闭合，见 §5。

## 1. 本阶段产出文件（含本轮修订）

| 文件 | 状态 |
|---|---|
| `UNIFIED_136_BASELINE.md` | 修订版：136/136 对账闭合（本轮实测脚本复核：矩阵 136、基线表格 136，缺失 0、多出 0）；状态分布 52/8/56/1/10/9 与官方口径一致；本轮补入 11 项（STORE-001~008、USAGE-001~003）；SUB-001~004 源码实证纠正；已完成项标 DONE |
| `PARTIAL_56_CLASSIFICATION.md` | 修订版：补入 STORE-006/007（54→56）；汇总表已按逐项表重新点算闭合到 56（A1/B28/B?23/C2+补入2）；SUB 误判纠正 |
| `PARTIAL_56_RECONCILIATION.md` | 本轮新增：56 项唯一 ID 对账，找出缺的 2 项 |
| `IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md` | 本轮新增：8 项全 ID 实证（含 USAGE-001~003） |
| `BLOCKED_ITEMS_REGISTER.md` | 本轮新增：19 项阻断（10 外部阻断暂缓 + 9 创始人授权已批准） |
| `OPS-005_DISASTER_RECOVERY_TASK_CHARTER_DRAFT.md` | 本轮新增：唯一未实现项任务书草案 |
| `GITHUB_SNAPSHOT_INTEGRITY_REPORT.md` | 本轮新增：GitHub 快照补正核验（根级 11 文件补齐 + pyc 清理 + 远端 HEAD 389b378 一致）→ PASS |
| `BACKEND_EVIDENCE.md` | 在途（backend-lead 重新派发，行号级实证） |
| `FRONTEND_EVIDENCE.md` | 在途（frontend-lead，含 STORE-006/007 行号级） |
| `DATABASE_EVIDENCE.md` | 在途（db-lead，表/Repo/Migration/RLS 实证） |
| `SECURITY_EVIDENCE.md` | 在途（security-lead，SEC-001~007/AUTH 项 + 三哈希） |
| `QA_EVIDENCE.md` | 在途（qa-lead，8 项产品级 E2E 实测） |
| `ARCHITECTURE_EVIDENCE.md` | 在途（w3-lead，W3 引擎边界 + 冻结架构） |
| `EVIDENCE_INDEX.md` | 本文件 |

## 2. 权威资料哈希（本阶段开始时记录）

| 文件 | SHA-256 |
|---|---|
| docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_REPORT.md | 92d1fd3a6e495c0f852ab1e6ed7b732db0a0e4dab0b1071470efe4bc0b06cf23 |
| docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md | 8aa3cb6e01fcd6ac1fd28b412d4e5201ad4a9fc7346d6788e8049eacd8354ea0 |
| docs/internal-readiness/phase36-37/FINAL_DELIVERY/02_FINAL_DELIVERY_SUMMARY.md | 43d7dfb4646fbe34cffbb6f5dd3442f302ae33d9f96c66a66f08a86ae371e0f9 |
| docs/internal-readiness/phase36-37/FINAL_DELIVERY/01_GAP_CLOSURE_AND_BLOCKERS.md | 3dd5d4c1e421c9d9d207708c5950449aec0cd58f36532765b5329dba3ee0e5ff |
| docs/unified-completion-input/UNIFIED_COMPLETION_INPUT_MANIFEST.md | 9db98ea386b7106c5501f20469af7925743327fc56210f4e1363d2dd0aa3888a |

## 3. 冻结三哈希（已校验 MATCH）

| 文件 | 基线哈希 | 当前校验 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de | MATCH |
| `apps/api/src/platform/platform.guard.ts` | 1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81 | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9 | MATCH |

## 4. 本轮统一执行的真实动作（可追溯）

1. 脚本解析矩阵 136 行唯一 ID，六状态 = 52/8/50(+6 FIX=56)/7(-6=1)/10/9，与官方口径逐项对账闭合。
2. 找出初判漏收的 2 项：STORE-006 SEO 与搜索、STORE-007 品牌主题，已补入分类报告。
3. 实证 8 项 IMPLEMENTED_NOT_VERIFIED 的完整 ID（含初版漏的 USAGE-001/002/003）。
4. 源码实证推翻初判 SUB-001~004「SaaS 订阅未实现」误判：`apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts,dto.ts}` 存在，8 态状态机 + 9 个 `/merchant/subscription/*` 路由（@Get current/entitlement/events，@Post createTrial/transitions/renewals/plan-change/plan-preview）。
5. 源码实证 USAGE-001~003：`apps/api/src/unified/usage-{metering,controller,repository,service}.ts` 存在。
6. 修正 47 项已完成项的「未分类」标记为 DONE（内部隔离环境已验证，非商业可用）。
7. 基线表格实测补入 11 个缺失 ID（STORE-001~008、USAGE-001~003），脚本复核矩阵 136 ↔ 基线表格 136，缺失 0、多出 0，状态分布 52/8/56/1/10/9。
8. PARTIAL_56_CLASSIFICATION 汇总表按逐项表重新点算，闭合到 56（此前汇总表仍写 54，为 ChatGPT 审查点）。
9. GitHub 交付快照补正：根级 11 文件（此前从未被 git 跟踪）已补提交、7 个误跟踪 pyc 已删除；commit 389b378，远端 ls-remote HEAD 与本地一致；Phase37 矩阵与 Phase20 追踪矩阵经 HTTP 200 + API 复核到位；冻结三哈希 MATCH。详见 GITHUB_SNAPSHOT_INTEGRITY_REPORT.md。

## 5. 尚未闭合项（如实标注，不冒充完成）

| 项 | 状态 | 说明 |
|---|---|---|
| 23 个 B? 的行号级实证 | 未闭合 | 各组 EVIDENCE 文件均未落盘（SECURITY/QA/ARCHITECTURE/BACKEND/DB/FRONTEND_EVIDENCE.md 全部 MISSING） |
| 8 项产品级 E2E 实测 | 未闭合 | qa-lead 已派实际执行，未回报；验收报告中标 `PENDING_VERIFICATION` |
| STORE-006/007 行号级实证 | 未闭合 | 已补入，但源码路径/API/测试待 frontend/w3 补 |
| 六组 EVIDENCE 文件 | MISSING | worker 恢复后未落盘，不可作为已合并证据引用 |

> 说明：本轮不谎称六组已合并、8 项已验证。ChatGPT 审查问题 4/5 需在证据回报后闭合。

## 6. 跨模块依赖与文件冲突风险

| 风险项 | 领域交叉 | 当前状态 |
|---|---|---|
| 订阅/用量/费用统一数据模型 | backend ↔ db ↔ frontend | subscription/usage 源码已实证存在；接线待实证 |
| 财务审批/期间锁定/对账差异 | backend ↔ db ↔ frontend | 待各组实证 |
| 通知队列/偏好/退订 | backend ↔ db ↔ frontend | 真实渠道阻断 |
| 团队邀请/角色分配 | frontend ↔ backend ↔ security | 待各组实证 |
| 文件授权/数字交付 | frontend ↔ backend ↔ security | ClamAV 外部阻断 |
| 运营看板/事故/SLA | frontend ↔ backend ↔ db | 待各组实证 |
| RLS 双 GUC 与跨租户负向 | db ↔ security ↔ qa | 待各组实证 |

## 7. 必须保持冻结的项目

- 冻结三文件（见 §3）；`payment.ts`/`webhook.ts`/`amount.ts`。
- 0006/0013/0014/finalize 签名、intent 白名单、退款语义、`fact.to` 唯一履约出口。
- 默认 InMemory 持久化不得切换为 PostgreSQL（需书面授权）。
- 0052/0053/0054/0055 迁移不得擅自注册权威账本。
- 真实 Provider / 真实资金 / 生产 DB / 生产部署 / 未授权 MFA enforce。

## 8. 阶段边界声明

- 本轮统一执行只读：未修改任何业务源码、Migration、DB、配置；仅修改/新增 `docs/internal-readiness/unified-internal-closure/` 下的报告文件。
- 未执行 Migration Up/Down，未连接生产，未操作真实 Provider 或资金。
- 未把 SKIP 计为 PASS；未把 Mock/Sandbox/内部模拟当作真实商业能力。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 修订版报告提交 ChatGPT 独立审查，审查前不进入代码实施。
