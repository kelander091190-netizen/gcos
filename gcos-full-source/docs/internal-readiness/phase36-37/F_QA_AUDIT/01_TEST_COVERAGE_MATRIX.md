# F组 测试覆盖矩阵（初版 / Test Coverage Matrix v0.1）

- DOC_ID: `F_QA_AUDIT/01_TEST_COVERAGE_MATRIX`
- VERSION: `v0.1-BASELINE`（初版，基线盘点；Phase36/37 开发组修复尚未合入）
- GENERATED_AT: `2026-12-13T15:17:28Z`（`2026-12-13T23:17:28+08:00`）
- AUTHORITY_WORKSPACE: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（唯一权威开发源）
- OWNER: `qa-lead`（Independent QA Lead，F组负责人）
- AUDIT_MODE: `READ_ONLY_BASELINE_INVENTORY` + `TEST_PLAN_DEFINITION`
- STATUS: **初版基线建立**. 本版只做静态盘点与测试计划定义；所有测试执行状态一律记为 `NOT_RUN`。

---

## 0. 独立性与硬边界声明（Independent QA Charter）

本组为**独立 QA / 审计组**，不参与任何功能开发。本版及后续所有 F 组报告遵守以下硬边界：

1. **禁止**修改生产源码、历史 Migration、Manifest、任何开发组（A/B/C/D/E）报告。
2. **禁止**删除失败测试、篡改测试结果、把未执行测试写为 PASS。
3. **禁止**把 Mock/内存/内部模拟当真实 Provider、真实持久化或生产环境。
4. **禁止**把隔离环境（gcos_test / gcos_full_mig_verify_* / 各 docker 容器）写成生产环境。
5. **禁止**隐藏失败日志；保留原始日志、失败历史证据与截图。
6. 若必须修改脆弱断言，须证明原断言确实脆弱，并保留修改前后证据与 SHA256。
7. 所有结论必须可追溯到源码、数据库或原始日志的 SHA256。
8. F 组文件所有权仅限：`docs/internal-readiness/phase36-37/F_QA_AUDIT/**`、`apps/api/src/**/__tests__/`、`apps/web/src/__tests__/`、`scripts/phase36-qa-*.sh`。

> 本版未执行任何测试，未连接生产 DB、真实 Provider、真实资金或生产部署。下表中 `历史矩阵判定` 列是**读取历史矩阵的记录**，不是本组复验结论；本组 `F_STATUS` 列统一为 `NOT_RUN`。

---

## 1. 权威基线与关键哈希（Traceability Anchors）

| 对象 | 路径 | SHA-256 |
|---|---|---|
| PRD 136 需求清单（id/title/priority） | `docs/prd-audit/prd_requirements.json` | `3f3e3dbe2ba7e5046f2063651cbab7997f0d8ca4910d91b279dc9fc8f1a603ab` |
| PRD 136 最终追踪矩阵（历史判定来源） | `docs/unified-implementation/final/GCOS_PRD_136_FINAL_TRACEABILITY.csv` | `69cb847827b4549ce7d8d38594c9e5a974d8d0c7975ef56b7c4a5a94d3f912fb` |
| PRD 136 独立核验矩阵（历史） | `docs/unified-implementation/independent-audit/GCOS_PRD_136_INDEPENDENT_VERIFICATION.csv` | `4a2970e2fab9c75d1241e97d61cf007239f4030e9b607d64595d793f8effd1bc` |
| API vitest 配置 | `apps/api/vitest.config.ts` | `629b193ea7bed24baa5333e32110d057bcaad3069387a2815a1364a087f1eec7` |
| Web vitest 配置 | `apps/web/vitest.config.ts` | `7509ac39f8c1ab1c399bc96a59489b796398765414077b7c36e0af2b4c207bd3` |
| Worker vitest 配置 | `apps/worker/vitest.config.ts` | `6e7e444ab2ac4af19fbbf36b891062e92603ded36e0e3009ddaa282e442dfc0e` |
| API package.json | `apps/api/package.json` | `62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e` |
| tsconfig 基线 | `tsconfig.base.json` | `3cab4e45c8d1f30788052c9c4418b91a582f6407029f91646442ae47beb9b502` |

聚合哈希算法：对每个文件按路径排序，依次写入 `UTF-8(路径) || SHA256(文件字节)`，再对拼接流取 SHA-256。聚合哈希用于检测本轮开发组是否改动测试集合，基线值见 §2。

---

## 2. 测试资产盘点（Baseline Inventory，静态清点）

盘点时间 2026-12-13T15:17Z。以下为**存在性清点**，非执行结果。

| 层 | 目录 | 文件数 | 聚合 SHA-256（基线） |
|---|---|---:|---|
| API 单测/集成 | `apps/api/src/**/*.test.ts` | 185 | `e24a305d4319da9d9acd20f2d98e12c25d8d4ae9159ce2a4edd6ec2fa5ead8dd` |
| Web 单测 | `apps/web/src/**/*.test.ts(x)` | 11 | `2d7c2be7d0146519f3e1082c1e1cf61e9acd41b5490cd0f2fc287c2c6ca4872f` |
| Worker 单测 | `apps/worker/src/**/*.test.ts` | 6 | `3e0f02825f1baf57b2201f06424d43ab31a2a8d2bab317ac2d34b9733831f38c` |
| Credgen Python 一致性测试 | `tests/credgen/test_*.py` | 6 | `966878bbefec002bf64027bae71b1f604d168d99287260ee47c84e711e70fa7a` |
| 浏览器 E2E 脚本 | `scripts/*e2e*.mjs` | 3 | `7891bce2802aa97c2088dfe927bc4b03e59a8df4091696ac5b939e22d1852430` |

- Migration 清点：`infrastructure/db/*.sql`（up 60 / down 55；含 ledger/security control 特殊文件）。
- 历史聚合门禁参考（**未经本组本轮复跑，仅作计划基线**）：`docs/unified-implementation/independent-audit/GCOS_TEST_EXECUTION_AUDIT.md` 记载 `pnpm test` 1,444 passed / 171 skipped / 0 failed，API 1024 passed + 171 skipped。该数字属于历史轮次，必须在 #13 由本组独立复跑确认后才可作为 Phase36 证据。
- 历史 Skip 风险清单（15 个测试文件存在 skipped，见 §5）：这些是负向覆盖的重点复核对象。

### 2.1 测试工具链

- Node `v22.23.4`，pnpm `10.28.2`，Python `3.13.14`，Docker `29.9.3`（`postgres:16.6` 镜像可用）。
- 运行中的隔离容器（**均为隔离环境，非生产**）：
  - `gcos-phase33-migverify-pg16`（PG16.6，内部 5432）
  - `gcos-migverify-pg16`（PG16.6，`0.0.0.0:55433->5432`）
  - `gcos-mvp05-s2-pg16-test`（PG16.6，`127.0.0.1:55432->5432`，healthy）
  - `gcos-rt-redis`（Redis 7，`127.0.0.1:16379->6379`）
- 测试 DB 入口为 `TEST_DATABASE_URL`（fail-closed 白名单：`gcos_test`、`gcos_mvp05_s2_test`、`gcos_mvp05_rt_test`、`gcos_phase7_mfa_pg16_rt_001`、`gcos_owner_revoke_audit_003`、`gcos_buyer_rt_006`、`gcos_full_mig_verify_008`），见 `apps/api/src/db/test-db.config.ts`。
- 集成测试闸门：`RUN_DB_TESTS=1 RUN_S3_TESTS=1 RUN_SCAN_TESTS=1`（真实 PG/MinIO/ClamAV；禁止用 mock 冒充）。
- vitest API 配置 `fileParallelism:false`（DB 集成测试共享库，避免 TRUNCATE 互相踩踏）；`AUTH_TOKEN_SIMULATION_DELIVERY=true` 仅在测试态开启，生产/预发/QA 部署禁止设置。

---

## 3. 测试维度 × 覆盖计划（Coverage Dimensions）

Phase36 工程门禁与 Phase37 产品验收需覆盖以下 14 个维度。本版定义执行方式、隔离边界与证据落盘位置；实际执行在 #13 进行。

| # | 维度 | 执行命令/方式（计划） | 环境 | 证据落盘（F_QA_AUDIT/evidence/） | 基线状态 |
|---|---|---|---|---|---|
| D1 | typecheck | `pnpm typecheck` | 本地隔离 | `phase36_typecheck.log` | NOT_RUN |
| D2 | lint | `pnpm lint` + `pnpm format:check` | 本地隔离 | `phase36_lint.log` | NOT_RUN |
| D3 | unit | `pnpm test`（vitest，全 workspace） | 本地隔离 | `phase36_unit.log` | NOT_RUN |
| D4 | API 契约 | contracts 测试 + `phase20-http-contracts.test.ts` + OpenAPI 校验 | 本地隔离 | `phase36_api_contract.log` | NOT_RUN |
| D5 | integration | `RUN_DB_TESTS=1` + `*.integration.test.ts`（PG16 隔离库） | gcos-mvp05-s2-pg16-test 等 | `phase36_integration.log` | NOT_RUN |
| D6 | PG16 迁移 | `scripts/phase33_isolated_verify.sh` 类隔离全迁移 Up/Down/Re-Up | gcos-phase33-migverify-pg16 / 专用 scratch DB | `phase36_pg16_migration.log` | NOT_RUN |
| D7 | RLS | FORCE RLS 断言 + dual-GUC fail-closed + BYPASSRLS 角色审计 | 隔离 PG16 | `phase36_rls.log` | NOT_RUN |
| D8 | 跨租户负向 | tenant A 不可见 tenant B；越权写/读 fail-closed | 隔离 PG16 | `phase36_cross_tenant_negative.log` | NOT_RUN |
| D9 | 权限/RBAC | merchant-role.guard、platform-admin、owner-revoke-grant、invitation 测试 | 本地 + 隔离 PG16 | `phase36_permissions.log` | NOT_RUN |
| D10 | 安全回归 | 静态扫描、webhook 验签、CSRF、rate-limit、security-headers、MFA enforcement、deployment-environment | 本地隔离 | `phase36_security_regression.log` | NOT_RUN |
| D11 | 浏览器 E2E | `scripts/phase30-browser-e2e.mjs` / `phase32-commerce-e2e.mjs` / `phase33-*`；截图落盘 | 隔离 web + PG16 + Redis | `phase36_e2e.log` + `screenshots/` | NOT_RUN |
| D12 | 响应式 | 多视口截图与布局断言（W3/W2 页面） | 隔离 web | `phase36_responsive.log` + `screenshots/` | NOT_RUN |
| D13 | 性能 | 关键 API P95/吞吐、迁移与 E2E 耗时基线 | 隔离环境 | `phase36_performance.log` | NOT_RUN |
| D14 | 备份恢复 | `gcos_backup.py` selftest + CURRENT 更新/恢复演练（只读校验，不新增备份包） | 备份区只读校验 | `phase36_backup_restore.log` | NOT_RUN |

> D6/D7 严禁触碰权威 migration ledger（V2 Phase B = NOT AUTHORIZED）；仅在 scratch DB 执行，`verify-clean` 后无残留。

---

## 4. 需求—测试映射矩阵（PRD 136 项）

映射来源：`prd_requirements.json`（136 项 id/title/priority）与 `GCOS_PRD_136_FINAL_TRACEABILITY.csv`（历史测试证据列/最终判定）。
列说明：
- `历史测试证据`：历史矩阵登记的测试文件/证据（**未经本组复验**；标注“无”者是已识别覆盖缺口）。
- `历史矩阵判定`：历史最终判定字段记录值（非本组结论）。
- `F_STATUS`：本组独立执行状态，初版统一 `NOT_RUN`；#13 复跑后逐项更新为 PASS/FAIL/BLOCKED。

| 需求ID | 模块 | 优先级 | 历史测试证据 | 历史矩阵判定 | 功能 | F_STATUS |
|---|---|---|---|---|---|---|
| AUTH-001 | 身份认证 | P0 | apps/api/src/auth/auth.service.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 邮箱注册与唯一身份 | NOT_RUN |
| AUTH-002 | 身份认证 | P0 | apps/api/src/auth/account-security.service.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 邮箱验证与滥用防护 | NOT_RUN |
| AUTH-003 | 身份认证 | P0 | auth.service.test.ts、session 相关测试 | RETAIN_AND_REGRESS | 登录、会话和登出 | NOT_RUN |
| AUTH-004 | 身份认证 | P0 | apps/api/src/auth/account-security.service.test.ts；mfa-real-flow.runtime.integration.test.ts；phase9-mfa-recovery.static.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 多因素认证 | NOT_RUN |
| AUTH-005 | 身份认证 | P0 | apps/api/src/auth/account-security.service.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 密码重置与账户恢复 | NOT_RUN |
| AUTH-006 | 身份认证 | P0 | merchant controller 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 账户资料与联系方式变更 | NOT_RUN |
| AUTH-007 | 身份认证 | P0 | identity/platform-review.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 账号限制与申诉 | NOT_RUN |
| AUTH-008 | 身份认证 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 数据导出与账户关闭 | NOT_RUN |
| TEN-001 | 多租户团队 | P0 | db/database.module.test、auth 测试 | RETAIN_AND_REGRESS | Tenant 创建 | NOT_RUN |
| TEN-002 | 多租户团队 | P0 | db/database.module.test、auth 测试 | RETAIN_AND_REGRESS | Tenant 上下文解析 | NOT_RUN |
| TEN-003 | 多租户团队 | P0 | platform-admin.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 团队邀请 | NOT_RUN |
| TEN-004 | 多租户团队 | P0 | platform-admin.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 角色分配和撤销 | NOT_RUN |
| TEN-005 | 多租户团队 | P0 | platform 测试 | RETAIN_AND_REGRESS | 组织状态 | NOT_RUN |
| TEN-006 | 多租户团队 | P0 | order-settlement-transaction.test、credgen 安全测试 | RETAIN_AND_REGRESS | 多租户隔离 | NOT_RUN |
| TEN-007 | 多租户团队 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_NOT_PERSISTED | 租户导出与关闭 | NOT_RUN |
| ONB-001 | 商户准入 | P0 | merchant 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商户资料表单 | NOT_RUN |
| ONB-002 | 商户准入 | P0 | platform-review.test.ts、identity 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 平台审核工作流 | NOT_RUN |
| ONB-003 | 商户准入 | P0 | identity/internal-simulation.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | Provider onboarding 独立状态 | NOT_RUN |
| ONB-004 | 商户准入 | P0 | product.service.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商品类别准入 | NOT_RUN |
| ONB-005 | 商户准入 | P1 | platform-review.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 复审与申诉 | NOT_RUN |
| STORE-001 | 店铺建站 | P0 | store 相关测试 | RETAIN_AND_REGRESS | 店铺创建和标识 | NOT_RUN |
| STORE-002 | 店铺建站 | P0 | public-order 测试 | RETAIN_AND_REGRESS | GCOS 子域名 | NOT_RUN |
| STORE-003 | 店铺建站 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 自定义域名 | NOT_RUN |
| STORE-004 | 店铺建站 | P0 | website-api.w2.test.ts、website-w2.service.test.ts | RETAIN_AND_REGRESS | 模板和区块编辑 | NOT_RUN |
| STORE-005 | 店铺建站 | P0 | website 测试 | RETAIN_AND_REGRESS | 页面发布和回滚 | NOT_RUN |
| STORE-006 | 店铺建站 | P1 | website 静态测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | SEO 与搜索 | NOT_RUN |
| STORE-007 | 店铺建站 | P1 | website-api.w2.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 品牌主题 | NOT_RUN |
| STORE-008 | 店铺建站 | P0 | store 相关测试 | RETAIN_AND_REGRESS | 店铺暂停 | NOT_RUN |
| CAT-001 | 商品目录 | P0 | product.service.test.ts | RETAIN_AND_REGRESS | 商品类型与分类 | NOT_RUN |
| CAT-002 | 商品目录 | P0 | product.service.test.ts | RETAIN_AND_REGRESS | 商品草稿与发布 | NOT_RUN |
| CAT-003 | 商品目录 | P0 | product/quote 测试 | RETAIN_AND_REGRESS | 价格与可售范围 | NOT_RUN |
| CAT-004 | 商品目录 | P0 | file 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 数字商品文件关联 | NOT_RUN |
| CAT-005 | 商品目录 | P0 | fulfillment.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 委托服务需求表单 | NOT_RUN |
| CAT-006 | 商品目录 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 委托套餐与加购项 | NOT_RUN |
| CAT-007 | 商品目录 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商品库存与购买限制 | NOT_RUN |
| CAT-008 | 商品目录 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 折扣与优惠码 | NOT_RUN |
| CAT-009 | 商品目录 | P0 | product.service.test.ts | RETAIN_AND_REGRESS | 商品版本与审计 | NOT_RUN |
| BUY-001 | 买家体验 | P0 | buyer 测试、public-order 测试 | RETAIN_AND_REGRESS | 公开店铺浏览 | NOT_RUN |
| BUY-002 | 买家体验 | P0 | buyer 测试、public-order 测试 | RETAIN_AND_REGRESS | 买家账户与订单归属 | NOT_RUN |
| BUY-003 | 买家体验 | P0 | cart 测试 8、buyer-scoped-cart.test | RETAIN_AND_REGRESS | 购物车范围 | NOT_RUN |
| BUY-004 | 买家体验 | P0 | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | RETAIN_AND_REGRESS | 结账前报价 | NOT_RUN |
| BUY-005 | 买家体验 | P0 | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | RETAIN_AND_REGRESS | 强制费用主价展示 | NOT_RUN |
| BUY-006 | 买家体验 | P0 | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | RETAIN_AND_REGRESS | 结账身份、条款与确认 | NOT_RUN |
| BUY-007 | 买家体验 | P0 | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | RETAIN_AND_REGRESS | 订单创建与防重复提交 | NOT_RUN |
| BUY-008 | 买家体验 | P0 | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | RETAIN_AND_REGRESS | 结账异常及过期 | NOT_RUN |
| BUY-009 | 买家体验 | P0 | buyer-order-center.test.ts、buyer-order-page.static.test.ts | RETAIN_AND_REGRESS | 买家订单中心 | NOT_RUN |
| BUY-010 | 买家体验 | P1 | site-i18n.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 本地化显示 | NOT_RUN |
| ORD-001 | 订单履约 | P0 | order.service.test.ts、order-cancel.unit.test.ts | RETAIN_AND_REGRESS | 订单主数据与快照 | NOT_RUN |
| ORD-002 | 订单履约 | P0 | order.service.test.ts、order-cancel.unit.test.ts | RETAIN_AND_REGRESS | 订单与付款状态分离 | NOT_RUN |
| ORD-003 | 订单履约 | P0 | order.service.test.ts、order-cancel.unit.test.ts | RETAIN_AND_REGRESS | 订单状态机 | NOT_RUN |
| ORD-004 | 订单履约 | P0 | order 测试 | RETAIN_AND_REGRESS | 商户工作队列 | NOT_RUN |
| ORD-005 | 订单履约 | P0 | fulfillment.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 委托履约阶段 | NOT_RUN |
| ORD-006 | 订单履约 | P0 | entitlement 测试、order 测试 | RETAIN_AND_REGRESS | 数字交付 | NOT_RUN |
| ORD-007 | 订单履约 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_NOT_PERSISTED | 验收与自动完成 | NOT_RUN |
| ORD-008 | 订单履约 | P0 | order.service.test.ts、order-cancel.unit.test.ts | RETAIN_AND_REGRESS | 取消与过期 | NOT_RUN |
| ORD-009 | 订单履约 | P0 | refund 测试 7 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 退款申请与售后入口 | NOT_RUN |
| ORD-010 | 订单履约 | P1 | dispute/ticket 测试 2+1 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 订单沟通与争议 | NOT_RUN |
| FEE-001 | 费用计价 | P0 | quote 测试、financial-ledger domain.test | RETAIN_AND_REGRESS | 四类收入独立建模 | NOT_RUN |
| FEE-002 | 费用计价 | P0 | quote 测试、financial-ledger domain.test | RETAIN_AND_REGRESS | 买家端平台服务费 | NOT_RUN |
| FEE-003 | 费用计价 | P0 | quote 测试、financial-ledger domain.test | RETAIN_AND_REGRESS | 商户订单抽成 | NOT_RUN |
| FEE-004 | 费用计价 | P0 | quote 测试、financial-ledger domain.test | RETAIN_AND_REGRESS | 计价与精度 | NOT_RUN |
| FEE-005 | 费用计价 | P0 | quote 测试、financial-ledger domain.test | RETAIN_AND_REGRESS | 费率优先级与政策命中 | NOT_RUN |
| FEE-006 | 费用计价 | P0 | refund 测试、posting-services.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 退款、取消与费用冲回 | NOT_RUN |
| FEE-007 | 费用计价 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_INTERNAL_SIMULATION | 费率模拟与审计 | NOT_RUN |
| PAY-001 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | Provider Adapter 标准接口 | NOT_RUN |
| PAY-002 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | Mock Provider | NOT_RUN |
| PAY-003 | 支付 | P0 | deployment-environment.test.ts | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商户支付资格闸门 | NOT_RUN |
| PAY-004 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | Payment Intent 生命周期 | NOT_RUN |
| PAY-005 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | 支付创建幂等与金额校验 | NOT_RUN |
| PAY-006 | 支付 | P0 | contracts webhook types（CANDIDATE） | BASELINE_ONLY_PENDING_IMPLEMENTATION | Webhook 验签与重放保护 | NOT_RUN |
| PAY-007 | 支付 | P0 | web 静态测试 | RETAIN_AND_REGRESS | 买家支付返回页 | NOT_RUN |
| PAY-008 | 支付 | P0 | refund 测试 7、PG16 102/102（历史） | BASELINE_ONLY_PENDING_IMPLEMENTATION | 部分退款与全额退款 | NOT_RUN |
| PAY-009 | 支付 | P1 | dispute-state-machine.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 拒付／争议 | NOT_RUN |
| PAY-010 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | Provider settlement 状态展示 | NOT_RUN |
| PAY-011 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | 付款方式开关 | NOT_RUN |
| PAY-012 | 支付 | P0 | contracts 76/76、payment-intake 测试 | RETAIN_AND_REGRESS | 支付超时与迟到结果 | NOT_RUN |
| PAY-013 | 支付 | P0 | deployment-environment.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 真实 Provider 上线审批 | NOT_RUN |
| PAY-014 | 支付 | P0 | deployment-environment.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 支付密钥和环境隔离 | NOT_RUN |
| FIN-001 | 财务账本 | P0 | financial-ledger tests 7 | RETAIN_AND_REGRESS | 不可变事件账本 | NOT_RUN |
| FIN-002 | 财务账本 | P0 | financial-ledger tests 7 | RETAIN_AND_REGRESS | GCOS 收入确认记录 | NOT_RUN |
| FIN-003 | 财务账本 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_NOT_PERSISTED | 三方对账 | NOT_RUN |
| FIN-004 | 财务账本 | P0 | commercial-platform 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 财务审批与职责分离 | NOT_RUN |
| FIN-005 | 财务账本 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | PARTIAL_DOMAIN_IMPLEMENTED | 财务导出与期间锁定 | NOT_RUN |
| FIN-006 | 财务账本 | P0 | migration static test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 差异工单与升级 | NOT_RUN |
| SUB-001 | 订阅 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 套餐与功能 entitlement | NOT_RUN |
| SUB-002 | 订阅 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 订阅生命周期与账单 | NOT_RUN |
| SUB-003 | 订阅 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 套餐升级／降级／取消 | NOT_RUN |
| SUB-004 | 订阅 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 套餐权限执行 | NOT_RUN |
| USAGE-001 | 资源计量 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 资源事件计量 | NOT_RUN |
| USAGE-002 | 资源计量 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 额度、警告与超额 | NOT_RUN |
| USAGE-003 | 资源计量 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 资源费用账单 | NOT_RUN |
| FILE-001 | 文件存储 | P0 | file 测试 6、scan-queue.test | RETAIN_AND_REGRESS | 私有对象存储 | NOT_RUN |
| FILE-002 | 文件存储 | P0 | file 测试 6、scan-queue.test | RETAIN_AND_REGRESS | 上传授权与预签名 | NOT_RUN |
| FILE-003 | 文件存储 | P0 | scan-queue.test 3 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 隔离区与恶意软件扫描 | NOT_RUN |
| FILE-004 | 文件存储 | P0 | file 测试 6、scan-queue.test | RETAIN_AND_REGRESS | 安全下载授权 | NOT_RUN |
| FILE-005 | 文件存储 | P0 | file 测试 6、scan-queue.test | RETAIN_AND_REGRESS | 文件版本与交付固定 | NOT_RUN |
| FILE-006 | 文件存储 | P1 | 无专门测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 容量与滥用保护 | NOT_RUN |
| FILE-007 | 文件存储 | P0 | file 测试 6、scan-queue.test | RETAIN_AND_REGRESS | 保留、删除与法律保全 | NOT_RUN |
| NOT-001 | 通知 | P0 | notification-outbox.test 3 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 通知模板和渠道 | NOT_RUN |
| NOT-002 | 通知 | P0 | outbox-platform.test 8、outbox-security-static.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 通知队列与送达日志 | NOT_RUN |
| NOT-003 | 通知 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_NOT_PERSISTED | 通知偏好与退订 | NOT_RUN |
| SUP-001 | 客服支持 | P1 | ticket-state-machine.test、platform-admin.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 支持工单 | NOT_RUN |
| SUP-002 | 客服支持 | P0 | ticket-state-machine.test、platform-admin.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 客服角色和受控访问 | NOT_RUN |
| SUP-003 | 客服支持 | P1 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_SCHEMA_GAP | 工单 SLA 与升级 | NOT_RUN |
| CMS-001 | 官网内容 | P1 | site-i18n.test（官网内容） | BASELINE_ONLY_PENDING_IMPLEMENTATION | 官方内容管理 | NOT_RUN |
| CMS-002 | 官网内容 | P1 | site-i18n.test（官网内容） | BASELINE_ONLY_PENDING_IMPLEMENTATION | 多语言内容回退 | NOT_RUN |
| CMS-003 | 官网内容 | P1 | site-i18n.test（官网内容） | BASELINE_ONLY_PENDING_IMPLEMENTATION | 公告与维护页面 | NOT_RUN |
| ADM-001 | 平台管理 | P0 | platform-admin.test.ts | RETAIN_AND_REGRESS | 平台管理权限 | NOT_RUN |
| ADM-002 | 平台管理 | P0 | platform 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商户与账户管理 | NOT_RUN |
| ADM-003 | 平台管理 | P0 | quote 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 国家与费率政策台 | NOT_RUN |
| ADM-004 | 平台管理 | P0 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | Provider Capability 管理 | NOT_RUN |
| ADM-005 | 平台管理 | P1 | platform 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 运营看板和风险队列 | NOT_RUN |
| ADM-006 | 平台管理 | P0 | deployment-environment.test、platform-admin.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 功能开关与紧急关闭 | NOT_RUN |
| ADM-007 | 平台管理 | P0 | platform 测试 | RETAIN_AND_REGRESS | 审计搜索与导出 | NOT_RUN |
| GEO-001 | 地区政策 | P0 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 国家／地区准入对象 | NOT_RUN |
| GEO-002 | 地区政策 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 亚洲优先扩张计划 | NOT_RUN |
| GEO-003 | 地区政策 | P0 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商户准入与市场资格 | NOT_RUN |
| GEO-004 | 地区政策 | P0 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 价格展示与费用披露政策 | NOT_RUN |
| GEO-005 | 地区政策 | P0 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 税费与税务职责 | NOT_RUN |
| GEO-006 | 地区政策 | P1 | site-i18n.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 语言、币种与时间本地化 | NOT_RUN |
| SEC-001 | 安全隐私 | P0 | 安全静态扫描 log | BASELINE_ONLY_PENDING_IMPLEMENTATION | 安全开发生命周期 | NOT_RUN |
| SEC-002 | 安全隐私 | P0 | platform-admin.test、安全测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 认证和授权防护 | NOT_RUN |
| SEC-003 | 安全隐私 | P0 | 安全静态扫描 log | BASELINE_ONLY_PENDING_IMPLEMENTATION | 输入、输出与网络安全 | NOT_RUN |
| SEC-004 | 安全隐私 | P0 | 安全扫描、identity-document-store.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 密钥、加密与敏感资料 | NOT_RUN |
| SEC-005 | 安全隐私 | P0 | platform 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 审计、防篡改与安全监控 | NOT_RUN |
| SEC-006 | 安全隐私 | P0 | identity 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 隐私与数据主体权利 | NOT_RUN |
| SEC-007 | 安全隐私 | P1 | commercial-v1.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 风险管理与滥用防护 | NOT_RUN |
| OPS-001 | 运维可靠性 | P0 | health 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 应用与基础设施监控 | NOT_RUN |
| OPS-002 | 运维可靠性 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | PARTIAL_DOMAIN_IMPLEMENTED | 关键业务告警 | NOT_RUN |
| OPS-003 | 运维可靠性 | P0 | apps/api/src/unified/unified-domain.test.ts (15 passed) | DOMAIN_IMPLEMENTED_NOT_PERSISTED | 事故管理 | NOT_RUN |
| OPS-004 | 运维可靠性 | P0 | gcos_backup.py selftest | BASELINE_ONLY_PENDING_IMPLEMENTATION | 备份和恢复演练 | NOT_RUN |
| OPS-005 | 运维可靠性 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 灾备与服务连续性 | NOT_RUN |
| OPS-006 | 运维可靠性 | P1 | 无 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 容量与成本管理 | NOT_RUN |
| AN-001 | 分析报表 | P1 | commercial-v1.test | BASELINE_ONLY_PENDING_IMPLEMENTATION | 业务事件分析 | NOT_RUN |
| AN-002 | 分析报表 | P1 | merchant 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 商户经营报表 | NOT_RUN |
| AN-003 | 分析报表 | P1 | platform 测试 | BASELINE_ONLY_PENDING_IMPLEMENTATION | 平台运营报表 | NOT_RUN |

---

## 5. 覆盖缺口与负向/异常场景补充清单（Gap & Negative Scenario Backlog）

以下为**初版已识别缺口**，将在 #13 复核并按优先级补充负向测试。补齐不等于实现 PASS；只表示测试覆盖存在。

### 5.1 历史矩阵“无测试证据”的需求（14 项，需重点补测）
AUTH-008、STORE-003、CAT-006、CAT-007、CAT-008、FILE-006、ADM-004、GEO-001、GEO-002、GEO-003、GEO-004、GEO-005、OPS-005、OPS-006。
其中 P0 项：AUTH-008、GEO-001/003/004/005、ADM-004、OPS-004 相关；需向对应开发组确认是否存在源码实现，若无实现则登记为实现缺口而非仅测试缺口。

### 5.2 历史 Skip 风险（15 个文件，负向覆盖重点）
`platform.service.test.ts`(31)、`order.service.test.ts`(32)、`platform-owner-bootstrap.test.ts`(11)、`file.service.test.ts`(15)、`public-website.service.test.ts`(15)、`website.service.test.ts`(13)、`cart.postgres.integration.test.ts`(12)、`buyer-checkout.runtime.integration.test.ts`(4)、`website-w2.service.test.ts`(5)、`clamav-timeout.test.ts`(2)、`mfa-real-flow.runtime.integration.test.ts`(7)、`auth.service.test.ts`(7)、`product.service.test.ts`(4)、`store.service.test.ts`(5)、`merchant.service.test.ts`(8 skipped)。
#13 必须区分：skip 是 DB/外部依赖未开闸（可接受但需 RUN_DB_TESTS 复跑）还是断言被移除（不可接受，须追责并恢复）。

### 5.3 计划补充的负向/异常场景（按维度）
- 跨租户：tenant A 读取/更新/删除 tenant B 资源 → 0 行/拒绝；无 tenant GUC → fail-closed；伪造 tenant_id 声明不生效。
- RLS：FORCE RLS 缺失表清单复核（历史审计指出 `buyer_identity_link`/`ops_ticket`/`ops_dispute` 未 FORCE，`public.identity_entity` MISSING）；gcos_app 无 BYPASSRLS；dual-GUC 单缺一 fail-closed。
- 权限：普通商户调用平台管理员端点 → 403；非 owner 操作 owner-only 端点 → 拒绝；受封禁/未批准身份访问受限资源 → 拒绝。
- 幂等/并发：支付创建/退款/订单提交重复请求 → 单一结果；credgen fencing token 过期写入被拒；并发抢锁仅一成功。
- 财务：金额浮点拒绝、货币精度、append-only 账本 UPDATE/DELETE 被拒、冲回用 reversal/adjustment。
- Provider/Webhook：错误签名、重放 nonce、金额/币种/账户不一致、未知事件类型 containment。
- 文件：未授权下载、越 tenant 对象访问、扫描超时/失败隔离、ClamAV 不可用 fail-closed。
- 异常/边界：过期 quote、超时支付迟到结果、网络中断重试、部分失败回滚、输入校验（超长/注入/非法枚举）。
- 恢复：迁移 Up→Down→Re-Up 幂等；备份恢复后数据读回一致；硬中断后 fencing 恢复。

---

## 6. 基线判定（Baseline Verdict）

```
BASELINE_STATUS: ESTABLISHED
TESTS_EXECUTED_IN_BASELINE: 0
REQUIREMENT_MAPPING_COVERAGE: 136/136 (structural, 14 with no historical test evidence)
TEST_ASSET_INVENTORY: api=185 web=11 worker=6 credgen_py=6 e2e_mjs=3
HISTORICAL_GATE_REFERENCE: NOT_INDEPENDENTLY_VERIFIED_THIS_ROUND
PHASE36_ENGINEERING_GATE_EVIDENCE: NOT_AVAILABLE (pending #13)
PHASE37_PRODUCT_ACCEPTANCE_EVIDENCE: NOT_AVAILABLE (pending #13)
PRODUCTION_EVIDENCE: NOT_AVAILABLE_AND_NOT_AUTHORIZED
```

本版只建立映射与计划，**不构成任何 PASS 结论**。独立测试与审计结论将在 #13（解除 #1 阻塞后）执行并出具 02–08 报告。

---

## 7. 证据与产物清单（Evidence Index）

- 本文件：`docs/internal-readiness/phase36-37/F_QA_AUDIT/01_TEST_COVERAGE_MATRIX.md`
- 证据目录：`docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/`（本版为空；#13 起按 §3 命名落盘原始日志、失败历史、截图）
- 后续报告（待 #13）：`02_TEST_EXECUTION_LOG.md`、`03_DATABASE_AUDIT.md`、`04_SECURITY_AUDIT.md`、`05_BROWSER_E2E_AUDIT.md`、`06_PERFORMANCE_AUDIT.md`、`07_DEFECT_REGISTER.md`、`08_FINAL_INDEPENDENT_AUDIT.md`。

---

*本文件由 qa-lead（Independent QA Lead）生成。所有状态以原始日志与 SHA-256 为准；本版未执行任何测试。*
