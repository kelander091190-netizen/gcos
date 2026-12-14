# P0-A Buyer HTTP Wiring 失败归因报告

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
报告时间：2026-12-05T08:56:00Z  
核验性质：只读失败归因，不修复测试、不修改源码。

---

## 1. 结论

```text
HISTORICAL_FAILURES_DOCUMENTED: 5
HISTORICAL_FAILURES_REPRODUCED_IN_CURRENT_INDEPENDENT_RUN: NO
CURRENT_BUYER_TEST_FILE: 8/8 PASS
CURRENT_FULL_API_SOURCE_SUITE: 535 passed / 159 skipped / 0 failed
P0_A_CALLCHAIN_INTERSECTION: NONE
SOURCE_LEVEL_ATTRIBUTION_TO_P0_A: NOT_SUPPORTED
ENVIRONMENTAL_FLAKINESS_RISK: OPEN
```

实施阶段报告的 5 个 Buyer HTTP wiring 失败已逐项取得名称、错误、堆栈位置与发生条件。当前独立环境下单文件与全量源码套件均通过，历史失败不可复现。Buyer 测试导入闭包与 P0-A 变更文件无交集，且闭包内所有源码与前置备份逐字节一致，因此没有证据支持“P0-A 引入回归”的判断。

但历史失败无法在当前环境中再次触发，根因尚未被证明为纯环境问题。本次将其保留为未解决验收风险，不静默排除。

---

## 2. 历史失败逐项证据

来源：实施阶段完整 API 源码套件原始输出，摘要为：

```text
Test Files  1 failed | 54 passed | 12 skipped (67)
Tests       5 failed | 530 passed | 159 skipped (694)
Start at    2026-12-05T16:36:48
Duration    40.85s
```

### 2.1 does not accept Merchant Cookie as Buyer authentication

```text
AssertionError: expected 500 to be 401
Location: src/buyer/buyer-http-wiring.test.ts:205
Expect:   expect(withMerchantOnly.status).toBe(401)
Received: 500
```

### 2.2 enforces Buyer CSRF even when a Merchant Session is present

```text
AssertionError: expected 500 to be 403
Location: src/buyer/buyer-http-wiring.test.ts:223
Expect:   expect(response.status).toBe(403)
Received: 500
```

### 2.3 rejects a Buyer Session already bound to a different formal account

```text
AssertionError: expected 500 to be 401
Location: src/buyer/buyer-http-wiring.test.ts:247
Expect:   expect(response.status).toBe(401)
Received: 500
```

### 2.4 requires both Buyer Cookie and formal account auth for identity links

```text
AssertionError: expected 500 to be 401
Location: src/buyer/buyer-http-wiring.test.ts:255
Expect:   expect(buyerOnly.status).toBe(401)
Received: 500
```

### 2.5 POST /buyer/orders requires Buyer Session and CSRF

```text
AssertionError: expected 500 to be 401
Location: src/buyer/buyer-http-wiring.test.ts:276
Expect:   expect(anonymous.status).toBe(401)
Received: 500
```

---

## 3. 历史 Nest 异常日志

原始输出同时记录了如下异常：

```text
BUYER_SESSION_INVALID: Invalid buyer credential
  at buyer.errors.ts:37
  at buyer-session.guard.ts:28

BUYER_CSRF_INVALID: Buyer CSRF check failed
  at buyer.errors.ts:37
  at buyer-csrf.guard.ts:46

BUYER_SESSION_INVALID: Buyer principal is bound to a different account
  at buyer.errors.ts:37
  at buyer.controller.ts:255

UnauthorizedException: merchant authentication required
  at StubSessionGuard.canActivate (buyer-http-wiring.test.ts:46)
```

异常本身符合测试预期的 401/403 语义，但 HTTP 响应被观察为 500。该差异发生在 Nest HTTP 异常处理/响应映射层，不在 P0-A 修改的退款 UNKNOWN 恢复链路内。

---

## 4. 当前独立重跑结果

### 4.1 单文件重跑

命令：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" --filter @gcos/api exec vitest run \
  src/buyer/buyer-http-wiring.test.ts \
  --exclude "dist/**" \
  --exclude "dist_pre_final_20261204/**" \
  --reporter verbose
```

结果：

```text
Test Files  1 passed (1)
Tests       8 passed (8)
Duration    1.46s
```

8 项测试全部通过，包括上述 5 个历史失败项。

### 4.2 全量 API 源码套件重跑

```text
Test Files  55 passed | 12 skipped (67)
Tests       535 passed | 159 skipped (694)
Duration    38.06s
```

未出现 Buyer HTTP wiring 失败。

---

## 5. 源码与调用链归因

### 5.1 文件哈希

| 文件 | 当前与备份一致 |
|---|---:|
| `apps/api/src/buyer/buyer-http-wiring.test.ts` | YES |
| `apps/api/src/buyer/buyer.controller.ts` | YES |
| `apps/api/src/buyer/buyer-session.guard.ts` | YES |
| `apps/api/src/buyer/buyer-csrf.guard.ts` | YES |
| `apps/api/src/common/rate-limit/rate-limit.guard.ts` | YES |

对应 SHA-256：

```text
buyer-http-wiring.test.ts    c239a1913ed77bee5b69fce3eec9d2e2dcbea19a934caf14ec396a33a7cb5f07
buyer.controller.ts          a5402a61793ab33eb940997bf654cad0ed604b82baadedf8c01894609bfbc02a
buyer-session.guard.ts       b210353087b6933d98116773b89a32462b4da2f093fd7f54836f578425a94f18
buyer-csrf.guard.ts          1e4b9b227358e6e58f5d7fc00866e9eada8fa4e73d6606c4c4542fc026e8010e
rate-limit.guard.ts          7aba238962263d46f4abc04391f03c8cafbd949b32c597823e6f0b2381236616
```

### 5.2 导入闭包

从 `buyer-http-wiring.test.ts` 递归解析相对 import，得到 44 个相关源码文件。核验结果：

```text
reachable_source_files: 44
intersection_with_p0a_changed_files: 0
changed_vs_backup: 0
missing_in_backup: 0
```

P0-A 修改的 10 个文件全部位于 `refund` 域，Buyer 测试不导入 `refund.service.ts`、`refund.module.ts`、`order-binding` 或新增 evidence adapter。

---

## 6. 归因判定

### 6.1 可以确认

- 5 个历史失败名称、错误与发生位置明确。
- 失败表现为 500 而非预期 401/403。
- P0-A 未修改 Buyer 测试或其导入闭包内任何源码。
- 当前独立环境下失败不可复现。
- 当前源码基线完整 API 套件通过。

### 6.2 不能确认

- 历史 500 响应的最终根因。
- 是否与特定并发、测试执行顺序、Nest 应用生命周期或环境状态相关。
- 未来在其他环境是否再次出现。

### 6.3 最终归因

```text
P0_A_REGRESSION: NOT_SUPPORTED_BY_AVAILABLE_EVIDENCE
EXISTING_OR_ENVIRONMENT_RELATED_FAILURE: MOST_LIKELY_BUT_NOT_FINAL_ROOT_CAUSED
UNRESOLVED_ACCEPTANCE_RISK: YES
```

不将历史失败静默忽略，也不将其归因为 P0-A。建议后续单独授权进行 flaky test 根因调查与 Nest 异常映射复现。

---

## 7. 本次限制声明

本次未修改 Buyer 源码或测试，未添加日志，未改变测试执行配置，未连接数据库或 Provider。所有结论来自历史原始输出、当前哈希比对、导入闭包分析与独立重跑。
