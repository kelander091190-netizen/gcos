# PHASE33 E2E 证据报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
纪律: 只报告真实执行；未跑的浏览器场景标 BLOCKED，禁止用截图或 Mock 冒充真实商业支付。

## 1. E2E 证据分层（如实）

Phase33 的端到端验证分为三层，只有真实执行过的层才记 PASS：
1. **领域/API 层**（PASS）：各组单元与集成测试，见 PHASE33_TEST_REPORT.md（API 1203 passed / 0 failed；Web 最终 121 passed / 0 failed）。
2. **数据库/隔离 PG16 层**（PASS）：F 组最终 42 项验证 + 0052/0053 Up/Down/ReUp + RLS/双 GUC/跨租户，见 evidence/ 三份原始日志。
3. **浏览器完整商业链路**（PARTIAL / BLOCKED）：见下文。

## 2. 任务书 14.7 E2E 场景判定

| # | 场景 | 判定 | 证据层级 |
|---|---|---|---|
| 1 | Sandbox 商品订单支付成功 + 唯一履约入口 | PARTIAL | API 层 A 组支付↔订单一致性测试 PASS；冻结 fact.to 唯一出口实测；浏览器链路未跑 |
| 2 | Sandbox 支付失败，订单/支付状态一致 | PARTIAL | A 组 16 断言测试 PASS（失败事件→failed、订单 unpaid）；浏览器链路未跑 |
| 3 | 部分退款 + 全额退款，退款/支付/订单一致 | PARTIAL | C 组退款兼容回归 41 passed + 既有退款领域 10 组测试；真实资金退款 BLOCKED_EXTERNAL |
| 4 | 订阅创建/续费/失败/宽限期/取消 | PARTIAL | D 组 lifecycle 11 + 幂等测试 PASS（INTERNAL_SIMULATION）；PG 持久 8 项 skipped→F 组隔离补跑；真实扣款 BLOCKED |
| 5 | 对账导入/差异发现/复核/关闭 | PARTIAL | C 组三方对账纯函数 + reconciliation-difference 5 passed；差异复核写操作复用既有 gcos_financial_open_reconciliation（OBSERVATION_ONLY，不删差异）；真实 Provider 文件 BLOCKED_EXTERNAL |
| 6 | Worker 故障恢复 + 重复事件防护 | PARTIAL | A 组重复/迟到 Webhook 测试 PASS；F 组 DB 层幂等验证 PASS；Worker 重启全流程浏览器演练未跑 |
| 7 | 商户端与平台端数据一致 | PARTIAL | E 组前端接真实端点 + Web 最终 121 passed / 0 failed；无真实后端服务下的浏览器联调未跑 |
| 8 | 多租户隔离与权限边界 | PARTIAL→PASS(DB层) | F 组隔离 PG16 跨租户负向 0 行泄漏 PASS；API 层跨租户测试由各组覆盖；浏览器层未跑 |

## 3. 浏览器层 BLOCKED 原因（如实）
- 缺运行期服务编排（API 3102 + Web 3000 + 隔离 PG16 同时在线）与隔离 fixture（买家会话、Sandbox 订单、Provider mock 事件注入）。
- Phase32 已交付 fail-closed E2E 脚本 `scripts/phase32-commerce-e2e.mjs`（64465 bytes），Phase33 未新增浏览器 E2E 脚本；历史无 fixture 实跑为 5 BLOCKED / 0 PASS / exit 1。
- 本阶段不伪造浏览器 PASS，不以截图替代接口/DB/测试证据。

## 4. 可复现的已通过链路（真实）
- 隔离 PG16：`scripts/phase33_isolated_verify.sh` → 首轮 PASS=29/FAIL=0（54 迁移），最终轮含 0053 → PASS=42/FAIL=0/MIG_FAIL=0（55 迁移），含 0052/0053 Up/Down/ReUp、FORCE RLS、gcos_app 无 BYPASSRLS、双 GUC fail-closed、跨租户负向、幂等重放。
- API/领域：1203 passed / 0 failed；Web 最终 121 passed / 0 failed（`evidence/F_WEB_TEST_FINAL_121_20261213.log`）；typecheck exit 0。

## 5. 未来完成完整浏览器 E2E 所需（不在本阶段授权）
- 隔离服务编排（API + Web + PG16 + Redis 同时在线）与一次性 fixture。
- Sandbox Provider 事件注入工具（带明确 NOT_LIVE 标注）。
- 真实 Provider/资金链路仍需独立授权，不在本阶段范围。

（F 组集成后补跑的 S2/S3/S4/S10 隔离负向测试结果到达后，更新 §2 第 8 行与 §4。）
