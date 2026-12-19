# Phase32 交易、订单与履约持久化 — 最终交付报告

TASK_ID: `GCOS-PHASE32-TRANSACTION-ORDER-FULFILLMENT-PERSISTENCE-001`
阶段: Phase32 / Transaction, Order & Fulfillment Persistence
执行模式: 1 总控 + 3 并行实施 + 1 独立审计（团队 `gcos-phase32`）
基线: GitHub main `79c9b20dccca3dd3add81db41ea051f86ec42188`（执行前实读确认）
日期: 2026-12-13

## 0. 最终判定（门禁详见 §5）

| 项目 | 判定 |
|---|---|
| Engineering Gate | PASS（真实源码实施完成，测试全绿） |
| Data Integrity Gate | PASS_WITH_GAPS（迁移隔离验证通过；权威账本补登 BLOCKED_AUTH） |
| Security Gate | PASS_WITH_GAPS（三哈希/RLS/幂等通过；生产 cutover 未授权） |
| Payment Association Gate | PASS（复用冻结 PAY-SM + fact.to，评估报告确认既有 0027 桥接充分） |
| Fulfillment Gate | PARTIAL（数字商品交付完整；服务履约 BLOCKED_0043） |
| Refund Gate | PASS_WITH_GAPS（案件管理+额度逻辑通过；真实资金退款 NOT_FOUND/BLOCKED） |
| Frontend Closure Gate | PASS（6 处假数据缺口闭合） |
| Legacy Closure Gate | PARTIAL（Ops 六 Port PG adapter + ADM-006 持久化已实施；权威账本 BLOCKED_AUTH） |
| E2E Gate | BLOCKED（fail-closed 脚本就绪；缺运行期服务编排与 fixture） |
| Regression Gate | PASS（API 1121/Web 103，0 failed） |
| Backup Gate | PASS（CURRENT 纳入文件数/字节为动态总量口径，权威实测值以 `BACKUP_METADATA.json` 为准；keyFiles 44/44 PASS；恢复抽样 35/35 PASS） |
| Delivery Gate | PASS（GitHub 66 文件；6 个交付 commit `636e16c→1ede46c→8ddd3ac→746848c→19fcf08→0e39d6f`，真值修正 `6e40888`、收尾报告 `f3025a4`；修复前 main HEAD=`f3025a4`，本轮审计修复 commit 以 GitHub main 实读为准；远端 Manifest 56/56 自洽） |
| **ENGINEERING_GATE** | **PASS** |
| **PHASE32_FINAL_RESULT** | **PASS_WITH_GAPS** |
| **COMMERCIAL_RELEASE** | **NOT_READY**（独立判定，不随工程门禁变化） |

独立审计结论：qa-audit 独立核验判定 **PASS_WITH_GAPS**，`ENGINEERING_GATE = PASS_WITH_GAPS（有条件）`、`COMMERCIAL_RELEASE = BLOCKED / NOT_READY`。8 项核验（冻结边界/前端闭合/幂等/Ops+ADM-006/测试真实性/E2E/资金边界/PRD 追踪）中 5 PASS + 3 PASS_WITH_GAPS，发现 5 项问题（3 中 2 低），**无造假、无冻结越界、无资金状态虚报**；其中 F-02（证据归档）已由 team-lead 补跑 FINAL_API_TEST.log 消除，详见 `11_INDEPENDENT_AUDIT.md` §7 审计后复核附注。

## 1. 执行前基线核验（真实核验，非采信报告）

- GitHub main 最新 commit `79c9b20d...` 与任务书基线吻合（`investigation/00_BASELINE_VERIFICATION.md`）。
- Phase31 判定 `PASS_WITH_GAPS`，其未闭合项全部并入 Phase32 工作包。
- 冻结三哈希执行前逐字节实算，与 Phase31 证据一致；执行后复核仍未变（见 §6）。
- PRD v2.2 136 项矩阵：`docs/prd-audit/matrix_136.json`（A51/B27/C23/D1/E23/F3/G8），交易域 34 项标记为 IN_SCOPE（`reports/PRD_136_TRACEABILITY_PHASE32.csv`）。
- 隔离库实测：运行库 `gcos_mvp05_rt_down_test`（53 表）缺 `checkout_attempt/quote_line/service_order/refund_request`；迁移验证库 `gcos_full_mig_verify_008`（130 表）有全部交易表。二者状态分叉，不可混用证据。

## 2. 全局调查（阶段 A，695 行证据）

三路并行只读调查，全部落盘：
- `investigation/01_ORDER_DOMAIN.md`（197 行）：订单/Quote/Cart/Checkout/buyer 链路真实源码。
- `investigation/02_PAYMENT_FULFILLMENT_REFUND.md`（230 行）：支付关联/履约/退款/下载授权。
- `investigation/03_DATA_FRONTEND_LEGACY.md`（194 行）：数据表/账本/前端假数据/Phase31 遗留。

核心判断：**Phase32 不是从零建订单系统**。既有实现已相当完整（单事务订单创建、服务端金额快照、Quote 一次性消费、DEFINER finalize、数字交付授权+15 分钟 presign、独立退款/履约状态机、冻结 PAY-SM）。本阶段正确定位是「缺口闭合 + 持久化深化 + 一致性验证」。

设计冻结基线 `design/00_ARCHITECTURE_FREEZE.md`（v1.0 FROZEN）明确：复用矩阵（禁止另建重复表）、四套状态机、权限/租户模型、冻结边界、实施依赖顺序。

## 3. 实施范围与真实变更

### 3.1 WG32-01/02 订单幂等与支付关联（impl-order）
- 修复唯一后端缺口 GAP-LEGACY-01：`POST /public/orders` 新增服务端校验的可选 `idempotencyKey` + 迁移 0051 部分唯一索引 `(tenant,buyer,product,key)` + 同事务 `ON CONFLICT DO NOTHING RETURNING` 原子重放；无 key 路径字节级不变；不使用 x-request-id。新增 5 项幂等单测全 PASS。
- 支付关联 GAP-PAY-01：评估结论——`checkout_attempt.id` 本地桥接 + 0027 `order_settlement_evidence_binding` 已构成显式持久关联，四处适配层 fail-closed；不加冲突的 order_payment_link、不改冻结 PAY-SM/fact.to。`payment_status` 单列投影记为架构约束，不虚报改造。
- 报告：`reports/WG32-01_02_ORDER_PAYMENT.md`。

### 3.2 WG32-05 前端三端闭环（team-lead 亲自接管）
6 处静态假数据缺口全部闭合：
| 页面 | 处理 |
|---|---|
| buyer /orders | 接真实 `GET /buyer/orders` + 四态 |
| buyer /order/[orderNo] | 凭 accessToken 查真实 `POST /public/orders/:orderNo/query` + 真实下载授权 |
| buyer /refunds | 凭单号查真实 `GET /buyer/refunds/:refundId`（后端无列表端点，不伪造） |
| buyer /cart/[cartId] | 接 GET/PATCH/DELETE cart 真实 API + expectedVersion 并发控制 |
| dashboard/fulfillment/[orderNo] | 移除写死状态机/假时间线，改诚实 BLOCKED_0043 态 |
| platform/reconciliation | 修正 title→命中真实 `GET /platform/ledger`，移除静态 GMV/对账批次 |

报告：`reports/WG32-05_FRONTEND.md`。

### 3.3 WG32-06 Phase31 遗留（impl-ops）
- Ops 六 Port：新增 `ops-repository-resolver.ts`（postgres 模式六 adapter 缺一即 fail-closed，无混合/双写）+ `postgres-ops-repositories.ts`（六域真实 PG 适配器）。限制如实：同步 domain service 仍 useExisting InMemory，postgres 权威写走既有 OpsAtomicService。
- ADM-006：新增迁移 0050（三 feature-flag 表 + 2 ops admin 表，全 ENABLE+FORCE RLS + 双 GUC fail-closed + default_enabled 约束 FALSE + append-only + PLATFORM_SRE 最小权限）+ PostgresFeatureFlagRepository + FeatureFlagGate（五维匹配、KILL_SWITCH 仅显式启用）+ 运行时消费点。
- 权威账本：仅技术准备 `reports/LEDGER_REGISTRATION_PREP.md`（7 项前置清单），**未改权威控制文件、未伪造 APPLIED、未连生产**。
- 报告：`reports/WG32-06_LEGACY.md`。

### 3.4 WG32-07 E2E（impl-fe）
- 新增 `scripts/phase32-commerce-e2e.mjs`（1746 行，Edge headless + CDP，fail-closed，5 场景）+ `reports/PHASE32_E2E_PLAN.md`。
- fail-closed 实跑：无服务时 5 场景全 BLOCKED、退出码 1、0 PASS（`evidence/P32_E2E_NOFIXTURE.log`）。

## 4. 数据库迁移

| 编号 | 用途 | 隔离验证 | 权威账本 |
|---|---|---|---|
| 0050_phase32_feature_flag | feature flag 三表 + ops admin 表 | PASS（Up/Down/Re-Up + RLS + 双 GUC + append-only + 跨租户负向） | 未登记（BLOCKED_AUTH） |
| 0051_phase32_order_idempotency | legacy 订单幂等部分唯一索引 | PASS（Up/Down/Re-Up + 幂等 SQL 语义） | 未登记（BLOCKED_AUTH） |

原始证据：`evidence/P32_0050_ISOLATED_MIGRATION.log`（impl-ops，含负向测试）、`evidence/P32_0050_ISOLATED_MIGRATION_LEAD.log`（总控独立复核）。全程隔离库 `gcos_full_mig_verify_008`，最终清理归零，未连生产。

## 5. 测试证据（真实命令与结果）

| 检查 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 全量 typecheck | `pnpm typecheck` | exit 0 | `evidence/FINAL_TYPECHECK.log` |
| API 全量测试 | `pnpm --filter @gcos/api test` | 156 passed / 17 skipped，**0 failed**；1121 tests passed / 196 skipped | `evidence/FINAL_API_TEST.log` |
| Web 全量测试 | `pnpm --filter @gcos/web test` | 10 files / 103 passed | `evidence/FINAL_WEB_TEST.log` |
| 0050 隔离迁移 | psql 隔离库 | Up/Down/Re-Up PASS | `evidence/P32_0050_ISOLATED_MIGRATION*.log` |
| E2E fail-closed | node 脚本无 fixture | 5 BLOCKED / 0 PASS / exit 1 | `evidence/P32_E2E_NOFIXTURE.log` |
| 冻结三哈希 | sha256sum | 全部 UNCHANGED | §6 |

SKIP 未计为 PASS；无改测试断言制造 PASS。

## 6. 冻结边界复核（执行后）

三文件 SHA256 执行前后逐字节一致：
- `apps/api/src/auth/session.guard.ts` = `ae4ce7cd...7034d7de`
- `apps/api/src/platform/platform.guard.ts` = `1f2cf6c2...a2b81`
- `packages/contracts/src/payment-state-machine.ts` = `b2eb4b06...b09b5d9`

未新建 order_payment_link；未改 fact.to 出口、payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单与退款语义；W3 单一引擎零改动。

## 7. 交付与备份

- 源码/报告 SHA256 Manifest：`PHASE32_SOURCE_MANIFEST.sha256`（56 文件，本地自校验 56/56 PASS，0 bad）。执行收尾时实测发现 `WG32-06_LEGACY.md` 报告在清单生成后（19:02→19:07）被合法补充了 typecheck/test 结果，其清单哈希过期（`2339ab...`），已同步为真实内容哈希 `5054a93c...`，清单恢复 56/56 自洽。
- GitHub 交付：目标 `kelander091190-netizen/gcos` main，共 66 文件；GitHub REST `/commits` 实读父链确认（2026-12-13 21:12；Phase31 基线 `79c9b20d` 不计入 Phase32 交付链）：
  - 6 个交付 commit（单亲线性）：`636e16c0e6bf794cd3617edd8b005262f14b543c`（首批 65 文件；父 `79c9b20d`）→ `1ede46c8db48152fcb69ef508a8297389227ed7f`（交付报告；父 `636e16c`）→ `8ddd3acbe28cb1bd025e2cf5575504f7effd79b1`（Manifest 56/56 对齐；父 `1ede46c`）→ `746848c19c238a6aa8cb15704fa0685e644787e2`（交付报告 Manifest 口径收尾；父 `8ddd3ac`）→ `19fcf088146861909ceafae158978ef920e8e73c`（门禁表与交付报告收尾；父 `746848c`）→ `0e39d6f0bfef1bccdf3fa07a3f0c1496fa54abcf`（最终一致性修正；父 `19fcf08`）。
  - 2 个收尾 commit（单亲线性）：`6e40888dc74ec6005636ff6b9a4b86006bc87831`（三交付文件真值修正；父 `0e39d6f`）→ `f3025a436e0f10bb3a9e5e89c522932a77337f9d`（收尾报告新增；父 `6e40888`）。
  - HEAD 稳定表达（禁止把历史 HEAD 写成当前 HEAD）：`19fcf08`/`0e39d6f`/`6e40888` 均为**历史提交**，不再是当前 HEAD；本轮修复前实测 main HEAD = `f3025a4`（2026-12-13 21:12 REST 实读）；本轮一致性审计修复的同步 commit 以 GitHub main 实读为准，不在正文写死新 SHA，避免自引用循环。
  - 远端 `list_commits`/`get_file_contents`/REST 父链读回核验 PASS；远端 Manifest WG32-06 行 = `5054a93c...`，与本地同字节、56/56 自洽。
  - 写入通道偏差（如实）：GitHub MCP `push_files`/`create_or_update_file` 均 403 只读，改用本机已授权 git 通道 `git push`，PUSH EXIT=0，未伪造 SHA。详见 `reports/GITHUB_DELIVERY_REPORT.md`。
- CURRENT 滚动备份：`<BACKUP_ROOT>\CURRENT`（retention=1，滚动无历史栈）。纳入文件数与 `includedBytes` 均为**动态总量口径**（按备份脚本相同排除规则逐文件 `Length` 求和，证据 `MEASURE_CURRENT_TRUTH.ps1`），**权威实测值以 `BACKUP_METADATA.json` 为准**（不在正文硬编码会随报告自身字节变化而失效的数值）。全量备份基线为 969,265,927 bytes；其后每次收尾文件增量同步都会令实测总量高于该基线（差额 = 收尾文件字节增量），基线值不得冒充当前实测值。源/staging hash manifest 各 58,236 行、同字节（19 瞬态文件不在清单内，属正常口径差）；keyFiles **44/44 PASS**（含 10 项 Phase32 关键文件）。证据 `<BACKUP_ROOT>\UPDATE_CURRENT.log`、`BACKUP_METADATA.json`、`MEASURE_CURRENT_TRUTH.ps1`。
  - **统计口径说明**：`includedBytes` = CURRENT 中所有纳入文件 `Length` 之和（动态总量口径，UPDATE_CURRENT.ps1 第 304/314 行），非抽象基线；`excludedFiles/excludedBytes`（17,479 / 6,480,594,596）为全量备份时对**源目录**的排除统计，CURRENT 内不含被排除文件故实测为 0，属口径差异、非错误。`lastUpdatedAt` 反映最近一次 CURRENT 同步的真实时刻。
- 恢复抽样：`RESTORE_VERIFY.ps1` 实测 **35/35 PASS**（26 项历史样本 + 9 项 Phase32 样本，含三个收尾文件），failCount=0，样本无重复、无跳过，临时目录已清理。证据 `<BACKUP_ROOT>\RESTORE_VERIFICATION.json`/`.tsv`。
- 独立审计：`reports/11_INDEPENDENT_AUDIT.md`。
- 最终门禁全表（已填充真实结果）：`reports/GATES_TEMPLATE.md`。

## 8. 未完成事项与阻塞（如实，禁止记为 PASS）

1. **BLOCKED_AUTH** — 权威 V2 账本补登 0050/0043/0044/0046-0049：需独立书面授权 + 7 项前置清单。本阶段未伪造 APPLIED。
2. **BLOCKED** — 0043/0044/0046-0049 历史 DB 执行状态裁决；运行库缺 checkout_attempt/quote_line/service_order/refund_request 表，buyer/checkout 与服务履约运行态跑不通。
3. **BLOCKED** — 浏览器 E2E 完整 5 场景：缺运行期服务编排与隔离 fixture；已交付 fail-closed 脚本与 BLOCKED 证据。
4. **PARTIAL** — Ops 六 Port 同步 domain service 仍 useExisting InMemory；postgres 权威路径未接真实运行态 e2e。
5. **BLOCKED** — 真实 Provider / 真实资金退款 / 生产 cutover / 权威账本 APPLIED / 生产 MFA enforce：均未授权、未执行。
6. **NOT_FOUND** — 买家退款列表端点、三方对账差异端点、FEATURE_FLAG_CHANGE 专用幂等 operation。

## 9. 合约与审计边界

GCOS 仍不做 MoR、不托管本金、不建钱包、不二清；生产 DB/Provider/真实资金/真实身份/云部署/商业 MFA enforce 均未授权。支付成功不等于商户已收到款项；退款批准不等于 Provider 已退款或款项到账。
