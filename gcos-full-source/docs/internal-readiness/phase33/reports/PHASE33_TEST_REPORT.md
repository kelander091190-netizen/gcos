# PHASE33 测试报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
纪律: 只报告真实执行的命令与结果；SKIP 不计 PASS；未跑的不写 PASS；禁止改断言制造 PASS。

## 1. 门禁总表（集成后实测）

| 检查 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 全量 typecheck（集成后） | `pnpm typecheck` | exit 0，6 项目 Done | 终端实测 2026-12-13 14:02/14:07 |
| 全量 typecheck（格式化后复核） | `pnpm typecheck` | exit 0 | 终端实测 14:07 |
| 本阶段文件格式 | `prettier --check` × 64 文件 | 64 OK / 0 BAD | 终端实测 14:07 |
| API 全量测试 | `pnpm --filter @gcos/api test` | 168 files passed / 17 skipped；**1203 passed / 196 skipped / 0 failed**；exit 0 | 终端实测 14:05 |
| Web 全量测试（最终） | `pnpm --filter @gcos/web test` | 11 files / **121 passed / 0 failed**；exit 0 | 最终复跑 `evidence/F_WEB_TEST_FINAL_121_20261213.log`（22:21:12） |
| Web typecheck | `pnpm --filter @gcos/web typecheck` | exit 0 | E 组报告 |
| Web lint | `pnpm --filter @gcos/web lint` | 0 errors / 27 既有 warnings | E 组报告 |

基线对比：Phase32 API 156 files/1121 passed → Phase33 168 files/1203 passed（净增 12 文件/82 测试）；Web 103 → 121 passed。

**Web 断言修复附注（如实）**：集成阶段 prettier 将源码双引号规范为单引号，导致 E 组 2 条白盒文本断言一度失败（F 组实测 119 passed / 2 failed，原始日志 `evidence/F_WEB_TEST_REAL_RUN_20261213.log` 保留为历史事实）。E 组将断言改为语义稳健的正则（容忍引号/空白/嵌套泛型），未删除断言或放宽业务校验，经真实复跑（含一次 120/1 捕获后修正）最终 121/0 PASS（`evidence/F_WEB_TEST_FINAL_121_20261213.log`）。被测业务语义始终正确，非产品缺陷。审计 D5 据此由 PASS_WITH_GAPS 上调 PASS（见 F_INDEPENDENT_AUDIT §9.4）。

## 2. 支付核心测试（A 组，任务书 14.1）
`pnpm --filter @gcos/api exec vitest run src/payment-intake/payment-core-phase33.test.ts` → 16 passed；`... run src/payment-intake` → 13 文件 84 passed / 0 failed。
覆盖：创建支付、幂等重复/冲突、成功/失败事件、Webhook 字段校验失败、重复 Webhook、迟到不覆盖终态、金额/币种不一致、fact.to 唯一出口、超时不直接重付、非法转换、支付↔订单状态一致性。冻结 PAY-SM SHA256 前后未变。

## 3. Provider 测试（B 组）
`pnpm --filter @gcos/api exec vitest run src/providers` → 5 文件 26/26 passed（原 8 + 新增 18：能力声明 4、Mock/Sandbox 7、错误映射 3、Webhook 安全 4）。既有 8 项断言零改动。能力全 PENDING_PROVIDER_CONFIRMATION，LIVE 拒绝逻辑保留，Mock 产物 authoritative:false。

## 4. 费用与对账测试（C 组）
- `pnpm --filter @gcos/api exec vitest run src/fees` → 3 files / 23 passed（fee-policy 14 / fee-snapshot.adapter 6 / buyer-refund-list.contract 3）。
- `... run src/financial-ledger/observation/reconciliation-difference.test.ts` → 5 passed。
- 兼容回归 `... run src/unified/unified-domain.test.ts src/refund/tests/refund-controller.test.ts src/financial-ledger/observation` → 7 files / 41 passed。
- 费用引擎 BigInt 整数运算、HALF_UP、无硬编码费率、版本化快照、SHA-256 幂等键均实测覆盖。

## 5. 订阅测试（D 组）
`pnpm --filter @gcos/api exec vitest run src/unified` → 4 files passed / 1 skipped；50 passed / 8 skipped。其中 subscription-lifecycle 11 passed、unified-domain 15 passed（原 5 态断言全过）、unified-persistence 20 passed、unified-postgres.integration 8 skipped（无隔离 PG，由 F 组集成后补跑，见 §7）。续费双层幂等、升级/降级权益差异、降级回收均已覆盖。

## 6. 隔离 PG16 迁移与安全验证（F 组，真实执行）
`scripts/phase33_isolated_verify.sh`，隔离库 `gcos_full_mig_verify_009`（容器 gcos-phase33-migverify-pg16）：
- 首轮：54 迁移全部 Up 成功；SCRIPT_RC=0；**PASS=29 / FAIL=0**（`evidence/F_PG16_ISOLATED_FULL_VERIFY_20261213T140222Z.log`）。
- 最终轮（含 0052+0053）：55 迁移全部 Up 成功；SCRIPT_RC=0；**PASS=42 / FAIL=0 / MIG_FAIL=0**（UTC 14:08:44→14:09:37，`evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`）。
- 0053 专项 13 项全过：4 放宽 CHECK + billing_period_key/applied_renewal_keys 列 + event_key UNIQUE(tenant_id,event_key) + FORCE RLS×2 + 新态/新事件写入 + event_key 重放被拒 + 跨租户 0 行 + Down(fail-closed)/Re-Up/终态 Down。
- FORCE RLS（tenant/store/product/fee_snapshot/subscription）= t；gcos_app BYPASSRLS=false；gcos_app 仅 SELECT+INSERT 无 UPDATE/DELETE。
- 双 GUC fail-closed（无 GUC / 仅 scope / 仅 actor 均 0 行，双 GUC=1 行）；跨租户 A↔B 均 0 行；0052 Up→Down→ReUp→final Down 幂等全通过；scratch 库 DROP 归零。
- 原始日志：`evidence/F_PG16_ISOLATED_FULL_VERIFY_20261213T140222Z.log`、`F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`、`F_PG16_FULL_DOWN_CHAIN_20261213T140351Z.log`。
- 全量反向 Down 链 45 成功 / 9 失败（8 个历史迁移因跨表 FK/函数依赖严格逆序不可解，0015 down 主动 fail-closed）——非本阶段引入，历史迁移禁改写，全库回滚走 GCOS_RECOVERY pg_dump；0052 自身回滚已验证通过。

## 7. 集成后补跑（F 组最终审计触发）
- D 组 skipped 的 8 项 PG 集成负向测试：F 组以隔离 PG16 补跑 S2/S3/S4/S10（跨租户/未授权/RLS 负向）；受 0043 缺表等历史阻断的如实标 BLOCKED，不改断言。结果见 F 组最终审计回传与 evidence/。
- S5 真实 Provider HMAC 验签 = BLOCKED_EXTERNAL（禁真实资金），如实验证为 Mock/Sandbox 层。

## 8. 未运行 / 保留（禁止记为 PASS）
- 真实 Provider / 真实资金扣款退款分账结算提现：未授权，未测试。
- 生产数据库迁移 / 生产 cutover / 云部署：未授权，未测试。
- 完整浏览器 E2E 商业链路：受隔离服务编排与 fixture 限制，见 PHASE33_E2E_EVIDENCE.md 如实判定。
- 全库 prettier format:check：历史 4655 文件因 Prettier 版本差异 warn（连未改动文件也 warn），非本阶段回归；本阶段 64 改动文件已单独校验 64/64 PASS。
