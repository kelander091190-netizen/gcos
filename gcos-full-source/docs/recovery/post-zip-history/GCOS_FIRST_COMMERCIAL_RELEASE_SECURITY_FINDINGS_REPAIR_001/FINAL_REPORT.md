# GCOS 安全审查问题定向修复执行报告

任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001`

授权状态：`FOUNDER APPROVED`

## 1. 最终裁决

```text
FINAL VERDICT: PASS — SOURCE REPAIR COMPLETE; OFFLINE VERIFICATION PASS
SOURCE REVIEW FINDINGS: IR-001 至 IR-015 均有明确修复或静态关闭
OFFLINE TEST CONCLUSION: PASS
DATABASE VERIFICATION STATUS: NOT RUN / OUT OF SCOPE
REAL REDIS STATUS: NOT RUN / OUT OF SCOPE
REAL PAYMENT STATUS: NOT RUN / OUT OF SCOPE
COMMERCIAL RELEASE READINESS: BLOCKED
```

本次修复没有连接 PostgreSQL 或 Redis，没有执行 SQL、Migration、ALTER ROLE，没有读取或修改任何凭证/verifier，没有执行 Credgen resume、T-08、正式凭证发布、真实支付或 Provider 操作。没有删除历史备份或证据。

## 2. 修复范围与变更基线

- 以当前工作区 `GCOS_WORKSPACE_20261127` 为唯一源码基准，未使用旧 ZIP 覆盖。
- 修复前源码 SHA-256 基线：`evidence/SOURCE_BASELINE_BEFORE.txt`，113 个文件。
- 修复后源码 SHA-256 基线：`evidence/SOURCE_BASELINE_AFTER.txt`，114 个文件。
- 变更清单：`evidence/SOURCE_CHANGE_MANIFEST.txt`，新增 1、修改 16、删除 0、范围外 0，`SOURCE_CHANGE_SCOPE=PASS`。
- 新增文件：`apps/api/src/common/security-wiring.test.ts`。
- 未改动 Cart、Quote、FeeLine、Ledger、Refund、结算业务、冻结 PRD、架构决策和 ADR。

## 3. 四项创始人决策执行情况

| 决策 | 执行结果 |
|---|---|
| IR-001：各限流维度独立 bucket，任一维度超限即拒绝 | `buildRateLimitKeys()` 为每个维度生成独立 bucket；guard 消费全部 bucket，任一 `allowed=false` 即 429。旧组合 key 已删除。 |
| IR-003：生产环境禁止创建模拟支付订单 | `createOrder()` 在任何 DB 查询前调用 `mockPaymentAllowed()`；非明确 development + `MOCK_PAYMENT_ENABLED=true` 一律 403。`is_mock_payment` 绑定实际门禁结果，不再写死 TRUE。 |
| IR-009：test/testing 不自动获得 development-like 权限 | `DEVELOPMENT_ENVIRONMENTS` 仅保留 `development`、`dev`、`local`；`test`/`testing` 归为 `unknown`，Mock 拒绝、Cookie `secure=true`。 |
| IR-010：保留 IP 独立限流，单独评估阈值，避免共享 NAT 用户误伤 | IP 仍是独立 bucket；新增 `dimensionLimits` 以支持显式分维度阈值。当前阈值未隐式放宽，仍沿用各路由原 `limit`，高 NAT 场景需部署方显式配置。 |

## 4. 逐项修复摘要

- **IR-001**：多维限流从 AND 组合 key 改为每维度独立 bucket，OR 语义。测试覆盖维度轮换无法重置 IP bucket。
- **IR-002**：`resolveClientIp()` 改为 rightmost-minus-trusted-hops；`TRUST_PROXY=true/on` 只表示 1 个可信 hop；短 XFF 链回退直连 socket peer，避免伪造最左值。
- **IR-003**：生产/unknown/preproduction 环境禁止创建模拟支付订单；订单返回值的 `is_mock_payment` 与写入值一致。
- **IR-004**：`public-order-query` 与 `public-order-download-url` 新增 `ip+business+endpoint` 的 `failClosed=true` 限流；`public-order-create` 新增 `principal` 维度。
- **IR-005**：商户与平台 `clearCookie()` 均复用 `sessionCookieSecurity()`。
- **IR-006**：`SessionGuard` 与 `PlatformGuard` 在会话不存在、吊销或过期时主动清理浏览器 Cookie。
- **IR-007**：新增 HTTP 级测试，断言 7 个路由的限流元数据、真实 `Set-Cookie` 属性以及生产环境 pay 路由 403。
- **IR-008**：DB 集成套件显式设置 `NODE_ENV=development` 与 `MOCK_PAYMENT_ENABLED=true`，测试结束后恢复；生产用例恢复原环境并验证不会创建订单。
- **IR-009**：见上表。
- **IR-010**：见上表。
- **IR-011**：限流 key 摘要改为 HMAC-SHA-256；新增必需环境变量 `RATE_LIMIT_KEY_SECRET`，缺失或过短在启动或 guard 层 fail closed。`.env.example` 增加本地占位说明。
- **IR-012**：旧的“信任最左 XFF”断言被替换为伪造最左值与多 hop 测试。
- **IR-013**：新增 `RedisEvalClient.eval` 拒绝后经 `RedisRateLimitStore` 到 `RateLimitGuard` 的 fail-closed 测试。
- **IR-014**：参数化覆盖 `TRUST_PROXY` 的 false/0/off/on/true/空白/负数/小数/数字 hop 分支。
- **IR-015**：新增 email 轮换与 storeSlug 轮换的对抗测试，验证固定 IP bucket 仍会 429。

逐项证据与关闭状态见 `FINDING_CLOSURE_MATRIX.csv`。

## 5. 阈值与共享 NAT 评估

- 五个原有限流入口的 `limit` 与 `windowMs` 未改动：`auth-register 10/1h`、`auth-login 5/15min`、`platform-login 5/15min`、`public-order-create 20/5min`、`public-order-pay 10/5min`。
- 新增两个 buyer-read 入口：`public-order-query 10/5min`、`public-order-download-url 10/5min`。
- 独立 bucket 后，IP bucket 不再与 email/orderNo/slug 组合，共享 NAT 下同一 IP 的用户会共享 IP bucket；这是创始人明确保留的独立限流。高 NAT 出口场景应通过 `dimensionLimits.ip` 显式调高，本轮不擅自改变数值。
- `principal` 维度读取 `email` 或 `buyerEmail` 并规范化；`accessToken` 永不进入限流 key。

## 6. 离线验证结果

```text
TYPECHECK: PASS (exit code 0)
TARGETED TESTS: PASS (52/52)
FULL OFFLINE API TESTS: PASS (245 passed / 155 skipped / 400 total, exit code 0)
STATIC SECURITY CHECK: PASS (PASS 20 / FAIL 0 / NOT RUN 7)
SOURCE CHANGE SCOPE: PASS (out_of_scope=0)
```

测试矩阵见 `TEST_COVERAGE_MATRIX.csv`。全量测试中跳过的 155 项均为 PostgreSQL、MinIO、ClamAV、Redis 或外部服务门槛测试，本轮未运行，不计为 PASS。

## 7. 架构与后续边界

- 真实支付 Provider 尚未接入。修复后生产环境在 Provider 接入并独立授权前无法创建模拟支付订单，这是 IR-003 决策的 fail-closed 结果，不是本轮业务缺陷。
- 生产代理拓扑仍需运维确认：`TRUST_PROXY` 应保持显式数字 hop；本报告不等于真实代理链验证。
- E13 仍 `UNKNOWN / NOT CLOSED`；`gcos_app` 真实认证、Cart PostgreSQL 集成、商业发布状态均未改变。
- 本轮未修复或绕过任何冻结业务模块，未创建 Migration。

## 8. 证据索引

```text
FINAL_REPORT.md
FINDING_CLOSURE_MATRIX.csv
TEST_COVERAGE_MATRIX.csv
SOURCE_CHANGE_MANIFEST.txt
SHA256SUMS_FINAL.txt
SHA256SUMS.txt（备份前初始清单，已被 SHA256SUMS_FINAL.txt 取代）

evidence/SOURCE_BASELINE_BEFORE.txt
evidence/SOURCE_BASELINE_AFTER.txt
evidence/TYPECHECK.log
evidence/TARGETED_TESTS.log
evidence/FULL_API_TESTS.log
evidence/STATIC_SECURITY_CHECK_V2.txt
evidence/STATIC_SECURITY_CHECK.py
evidence/BUILD_SOURCE_BASELINE.py
evidence/BUILD_CHANGE_MANIFEST.py
```

## 9. 强制备份收尾

- 四个 conversation 源目录稳定快照：`I:/.gcos_conv_snap_SECREPAIR_1741`，计数 `1229 / 1 / 19 / 1`，共 1,250 文件、0 skipped。
- 临时配置 `TEMP_CONFIG_SECREPAIR_20261201_1741.json` 只替换四个 conversation 路径与 `staging_root=I:/.s7`；官方 `config.json` 与备份脚本未修改。
- 快照：`<BACKUP_ROOT>/GCOS_BACKUP_20261201_174156`，`NON_DESTRUCTIVE (--no-prune)`。9,367 文件、772,372,988 字节、22 ZIP；SHA 9,367/9,367 PASS；ZIP CRC 22/22 PASS；恢复抽样 12/12 PASS；官方 `verify result=PASS`。
- 备份目录数 135 → 136；删除 0、未 prune、非托管历史 ZIP 原样保留、暂存无残留。
- 发布后追加 `backup_log.ndjson` 抛 `PermissionError`，日志无本轮编号但 `index.json` 有条目；未重试、未改账本。状态为 `BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE`。
- 本备份段、`BACKUP_VERIFICATION.txt` 与最终重算的 `SHA256SUMS.txt` 在快照发布后生成，不在快照内。

## 10. 停止条件

完成源码修复、离线验证、强制备份、证据与 SHA-256 清单后停止。等待创始人下一阶段授权；不自行连接数据库或 Redis，不启动买家交易核心开发。
