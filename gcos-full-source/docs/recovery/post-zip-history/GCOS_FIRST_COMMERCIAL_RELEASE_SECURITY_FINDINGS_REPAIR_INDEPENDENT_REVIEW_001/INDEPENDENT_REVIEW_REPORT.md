# GCOS 安全问题修复第二轮独立复审报告

任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-INDEPENDENT-REVIEW-001`

任务性质：独立、只读、源码与证据复核。

复审对象：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001`

## 1. 最终裁决

```text
FINAL VERDICT: PASS WITH NON-BLOCKING FINDINGS
IR-001 至 IR-015 SOURCE CLOSURE: PASS
OFFLINE TEST RERUN: PASS
REAL DATABASE / REDIS / PAYMENT RUNTIME: NOT RUN / OUT OF SCOPE
COMMERCIAL RELEASE READINESS: BLOCKED
```

裁定理由：15 项 Finding 在当前工作区源码、测试与路由接线中均获得独立证据支持；未发现 IR-001 至 IR-015 的源码级未关闭项。独立重跑 typecheck、定向离线测试和全量离线 API 测试均通过。由于真实 PostgreSQL、真实 Redis、真实支付、生产代理拓扑、高 NAT 阈值和进程热密钥轮换均不在本轮授权或能力范围内，且不得据此声称运行态验证通过，因此裁决为 `PASS WITH NON-BLOCKING FINDINGS`，而不是无条件 `PASS`。

本复审未使用旧 ZIP 覆盖当前工作区，未修改源码、配置或冻结文件，未连接 PostgreSQL/Redis，未执行 SQL、Migration、ALTER ROLE，未读取、修改或轮换凭证，未执行 Credgen resume、T-08、正式凭证发布、真实支付或 Provider 操作，未删除历史备份或证据。

## 2. 复审方法

本复审采用三层证据，且严格区分：

| 层级 | 本轮状态 | 说明 |
|---|---|---|
| 源码静态确认 | PASS | 直接读取当前工作区源码、测试、路由装饰器、guard 与模块接线 |
| 离线测试验证 | PASS | 独立重跑 typecheck、定向测试和全量离线 API 测试；不连接 PostgreSQL/Redis |
| 真实运行态验证 | NOT RUN / OUT OF SCOPE | 真实 DB、Redis、支付、生产代理链和 NAT 场景均未执行 |

复审没有仅依据修复报告的 PASS 结论。修复报告只作为待核对证据之一；关键结论均回到当前源码、测试和原始证据重新取证。

## 3. 基线与变更核对

独立核对结果：

```text
SHA256SUMS_FINAL.txt: MATCH=27 MISMATCH=0
SOURCE_BASELINE_AFTER.json: FILES=114 MATCH=114 MISMATCH=0 MISSING=0
CHANGE SET: BEFORE=113 AFTER=114 ADDED=1 REMOVED=0 MODIFIED=16
```

新增文件：

```text
apps/api/src/common/security-wiring.test.ts
```

修改文件共 16 个，与修复侧 `SOURCE_CHANGE_MANIFEST.txt` 完全一致。当前工作区没有出现修复后基线之外的源码漂移。

## 4. 逐项复审结论摘要

完整逐项证据见 `FINDING_REVALIDATION_MATRIX.csv`。以下为摘要。

| Finding | 复审结论 | 核心证据 |
|---|---|---|
| IR-001 | PASS | `rate-limit-rule.ts:129-166` 每维度独立 bucket；`rate-limit.guard.ts:49-78` 消费全部 bucket，任一超限即 429；`rate-limit.test.ts:165-207` 覆盖 principal/business 轮换无法重置 IP bucket |
| IR-002 | PASS | `rate-limit-rule.ts:49-85` 使用 rightmost-minus-trusted-hops；`main.ts:18` 同一配置写入 Express；`rate-limit.test.ts:73-113` 覆盖伪造最左 XFF、数字 hop 与短链回退 |
| IR-003 | PASS | `order.service.ts:222-237` 在任何 DB 查询前 fail closed；`order.service.ts:325-334,351-360` 写入与返回值绑定真实门禁；`security-wiring.test.ts:225-235,305-323` 验证路由与 service 层 403 且不触 DB |
| IR-004 | PASS | `public-order.controller.ts:75-101` 查询与下载 URL 均有 guard 与 `failClosed=true` 限流；`security-wiring.test.ts:143-165` 断言 7 个路由元数据 |
| IR-005 | PASS | `auth.controller.ts:19-25,67-73` 与 `platform-auth.controller.ts:20-26,48-56` 的 set/clear Cookie 均复用 `sessionCookieSecurity()`；HTTP 测试覆盖四种 Cookie 属性路径 |
| IR-006 | PASS | `session.guard.ts:43-47,65-77` 与 `platform.guard.ts:57-61,80-87` 在无效/吊销/过期会话时清 Cookie；`security-wiring.test.ts:238-302` 独立验证 |
| IR-007 | PASS | `security-wiring.test.ts:98-128,143-165,167-235` 挂载真实控制器并通过 HTTP 请求验证装饰器、Cookie 与生产 pay 403；DB/Redis 被 stub，符合离线边界 |
| IR-008 | PASS（静态源码关闭） | `order.service.test.ts:26-27,50-56,84-100,274-288` 显式设置并恢复 `NODE_ENV` 与 `MOCK_PAYMENT_ENABLED`；DB-gated 用例离线跳过，不声称真实集成通过 |
| IR-009 | PASS | `deployment-environment.ts:20-28,54-63,73-90` 仅 development/dev/local 为 development-like；`deployment-environment.test.ts:93-101` 参数化断言 test/testing 为 unknown |
| IR-010 | PASS | `rate-limit-rule.ts:18-23,115-121,129-166` 保留 IP 独立 bucket 并支持 `dimensionLimits`；阈值未隐式放宽，高 NAT 需显式配置 |
| IR-011 | PASS | `rate-limit-rule.ts:37-47,87-89` 使用 `createHmac` 与必需 `RATE_LIMIT_KEY_SECRET`；`config.ts:25-27` 启动失败；`rate-limit.test.ts:133-144,237-249` 验证不同 secret 和缺失 secret |
| IR-012 | PASS | `rate-limit.test.ts:91-113` 已删除“信任最左 XFF”断言，改为伪造最左值、多 hop 与短链回退测试 |
| IR-013 | PASS | `redis-rate-limit.store.ts:35-50` 异常上抛；`rate-limit.guard.ts:50-66` fail closed；`rate-limit.test.ts:263-298` 以被拒绝的 eval 驱动到 guard 层 503 |
| IR-014 | PASS | `rate-limit-rule.ts:49-56` 解析分支完整；`rate-limit.test.ts:78-89` 覆盖 false/0/off/空白/非法值/true/on/数字 hop |
| IR-015 | PASS | `rate-limit.test.ts:181-207` 对 principal 与 business 轮换保持 IP 固定并断言 429 |

## 5. 路由与限流器接线复核

完整矩阵见 `ROUTE_AND_LIMITER_VERIFICATION.csv`。本轮确认 7 个路由均同时具备：

- 真实控制器 handler；
- `@UseGuards(RateLimitGuard)`；
- `@RateLimit(...)` 元数据；
- `failClosed: true`；
- 与 HMAC key、代理 IP 解析、Redis store 的真实调用链。

其中 buyer-read 两个新增入口为：

```text
public-order-query          10 / 5min  ip+business+endpoint  failClosed=true
public-order-download-url   10 / 5min  ip+business+endpoint  failClosed=true
```

`public-order-create` 已加入 `principal` 维度。`accessToken` 未被用作限流 key 的原始值或摘要输入。

## 6. 独立离线验证结果

```text
TYPECHECK: EXIT_CODE=0
TARGETED TESTS: 52 passed / 52 total, EXIT_CODE=0
FULL OFFLINE API TESTS: 245 passed / 155 skipped / 400 total, EXIT_CODE=0
SHA256SUMS_FINAL: 27 MATCH / 0 MISMATCH
SOURCE BASELINE AFTER: 114 MATCH / 0 MISMATCH / 0 MISSING
```

定向测试组成：

```text
security-wiring.test.ts          9 passed
rate-limit.test.ts              29 passed
deployment-environment.test.ts  14 passed
```

全量离线测试中的 155 个 skipped 项均为 PostgreSQL、MinIO、ClamAV、Redis 或外部服务门槛测试，本复审不计为 PASS。

原始重跑摘要见 `evidence/INDEPENDENT_OFFLINE_TESTS.txt`。

## 7. 非阻断事项

以下事项不推翻 IR-001 至 IR-015 的源码关闭结论，但不能据此声称真实运行态已验证：

1. 真实 PostgreSQL、gcos_app 认证、真实 Redis 与真实支付 Provider 均未运行。
2. 生产 `TRUST_PROXY` 拓扑未验证；运维应显式配置数字 hop，并确认边缘代理覆盖或追加 XFF。
3. 高 NAT 出口阈值未调整；`dimensionLimits.ip` 已提供显式调优入口，但阈值需部署方决策。
4. `RATE_LIMIT_KEY_SECRET` 的缺失/过短 fail closed 与不同 secret 派生不同 key 已验证；进程内热轮换未实现也未测试。重启后使用新 secret 会使旧限流 bucket 自然失效。
5. `order.service.test.ts` case 14 为 DB-gated，离线全量测试中跳过；本轮仅确认源码配置和测试意图。
6. 商业发布状态不因本复审改变：`COMMERCIAL RELEASE READINESS: BLOCKED`。

详细边界见 `REVIEW_LIMITATIONS.md`。

## 8. 交付物索引

```text
INDEPENDENT_REVIEW_REPORT.md
FINDING_REVALIDATION_MATRIX.csv
ROUTE_AND_LIMITER_VERIFICATION.csv
TEST_EVIDENCE_MATRIX.csv
SOURCE_SHA256_MANIFEST.txt
REVIEW_LIMITATIONS.md
SHA256SUMS.txt

evidence/INDEPENDENT_OFFLINE_TESTS.txt
evidence/INDEPENDENT_TYPECHECK.log
```

## 9. 停止条件

本独立复审已完成，立即停止。等待创始人下一阶段授权；不自行开始数据库、Redis、真实支付、Cart、Quote、Checkout 或其他商业业务开发。
