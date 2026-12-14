# S1 Test Evidence Matrix

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-INDEPENDENT-REVIEW-001`  
**性质：** 独立只读测试证据审查 + 离线测试复跑；未连接 PostgreSQL / Redis。

## 1. 独立复跑结果

```text
pnpm typecheck
  EXIT_CODE=0 / RESULT=PASS

vitest run --no-cache src/buyer
  Test Files 8 passed (8)
  Tests 42 passed (42)
  EXIT_CODE=0

vitest run --no-cache
  Test Files 27 passed | 11 skipped (38)
  Tests 287 passed | 155 skipped (442)
  EXIT_CODE=0
```

这些数字与 S1 实施报告/日志一致。数字一致仅说明测试套件的规模自洽，不代表覆盖充分或运行态通过。

---

## 2. 证据类型定义

```text
REAL-PURE：真实执行纯函数/OOP 逻辑，无 I/O、无 DB/HTTP。
FAKE-POOL：用记录 SQL 与事务调用的假 Pool 执行服务方法；不证明 DB 语义。
MOCK/DIRECT：vi.fn + 手工 ExecutionContext 或直接 new Controller；不经过 NestJS guard 管道。
STATIC：读取文件内容断言字符串存在；不执行 SQL/HTTP/DB。
RUNTIME-DB：真实数据库连接测试。当前 S1 中为 0。
RUNTIME-HTTP：真实 Nest TestingModule/HTTP guard 管道测试。当前 S1 中为 0。
```

---

## 3. Buyer 测试逐文件分类

| 测试文件 | 用例数 | 类型 | 实际能证明 | 不能证明 |
|---|---:|---|---|---|
| `buyer.ulid.test.ts` | 3 | REAL-PURE | ULID 长度、唯一性、`guest_` 格式 | 无 |
| `buyer-cookie.test.ts` | 3 | REAL-PURE | Response stub 上 Cookie 名称/属性/清除调用 | 浏览器真实 Cookie 行为 |
| `buyer-session.guard.test.ts` | 3 | MOCK/DIRECT | Guard 直接调用时清 `req.auth`、拒绝 Merchant Cookie | Nest guard 管道与顺序 |
| `buyer-csrf.guard.test.ts` | 4 | MOCK/DIRECT | CSRF digest、Origin/Referer、清除 Cookie 逻辑 | 浏览器跨站请求 |
| `buyer-session.service.test.ts` | 12 | FAKE-POOL + 1 REAL-PURE | SQL 字符串、事务调用顺序、摘要存储、撤销/轮换逻辑 | 行锁、约束、隔离级别、真实并发 |
| `buyer-claim.service.test.ts` | 7 | FAKE-POOL | claim 摘要、错误映射、upsert 调用、回滚调用 | 原子限流真实语义、并发认领、唯一约束行为 |
| `buyer-wiring.test.ts` | 4 | MOCK/DIRECT | Controller 直接调用时读取 `req.buyer` / `req.auth.userId`，DTO 不含 buyerRef | `@UseGuards` 实际执行、guard 顺序、HTTP 路由 |
| `buyer-migrations.static.test.ts` | 6 | STATIC | 文件包含 `NOT EXECUTED`、无 DELETE grant、基线 SHA、字符串 `FOR UPDATE`/upsert | SQL 可执行性、约束生效、权限生效 |

合计：`REAL-PURE 7`、`FAKE-POOL 19`、`MOCK/DIRECT 11`、`STATIC 6`、`RUNTIME-DB 0`、`RUNTIME-HTTP 0`。

---

## 4. 授权测试要求覆盖矩阵

| 要求 | 现有证据 | 类型 | 判定 | 缺口 / 关联发现 |
|---|---|---|---|---|
| Buyer 与 Merchant 身份隔离 | `buyer-session.guard.test.ts:55-73`、`:21-38` | MOCK/DIRECT | PARTIAL | 未通过真实 Nest guard 管道；IR-S1-010 |
| 真实 Controller / Guard 接线 | `buyer-wiring.test.ts:51-56,74-104` | MOCK/DIRECT | **NOT COVERED** | 直接 `new BuyerController`；无 `TestingModule`/HTTP；IR-S1-010，P1 |
| Cookie Secure/HttpOnly/SameSite | `buyer-cookie.test.ts:13-47` | REAL-PURE | PASS（stub 级） | 非浏览器实测 |
| CSRF 行为 | `buyer-csrf.guard.test.ts:29-50` | MOCK/DIRECT | PASS（逻辑级） | 非浏览器跨站实测 |
| 并发认领 | 无真实并发；仅 `FOR UPDATE` 静态断言 | STATIC | **NOT COVERED** | 且源码存在 IR-S1-002 并发分叉 |
| 并发撤销 | 无并发测试 | NONE | **NOT COVERED** | revoke 幂等仅串行逻辑可见 |
| 并发轮换 | `buyer-session.service.test.ts:105-125` | FAKE-POOL | **NOT COVERED** | 不证明旧 token 抢占；存在 IR-S1-004 |
| 重放 | `buyer-claim.service.test.ts:182-201` | FAKE-POOL | PARTIAL | used/revoked 路径在 Fake Pool 中验证；无 DB 并发 |
| 过期 | `buyer-session.service.test.ts:50-90`、`buyer-claim.service.test.ts:182-201` | FAKE-POOL | PARTIAL | 依赖预置 rows；无 DB `now()` 语义 |
| 数据库事务回滚 | `buyer-session.service.test.ts:105-125`、`claim.test.ts:166-181` | FAKE-POOL | PARTIAL | 只验证 `ROLLBACK` 调用字符串/计数；无真实约束冲突 |
| 原子限流 | `buyer-migrations.static.test.ts:43-54`、`claim.test.ts:117-131` | STATIC + FAKE-POOL | PARTIAL | 不证明 PostgreSQL `ON CONFLICT` 并发语义；IR-S1-011 |
| 越权访问 / IDOR | 无订单归属校验测试 | NONE | **NOT COVERED** | IR-S1-001 |
| 绑定冲突 | `buyer-claim.service.test.ts:202-220` | FAKE-POOL | PARTIAL | 串行冲突被测试；并发冲突未覆盖；IR-S1-002 |
| 重复 claim 请求 | 无测试 | NONE | **NOT COVERED** | IR-S1-005 |
| D-2 TTL DB 强制 | 无 | STATIC/NONE | NOT COVERED | IR-S1-009 |

---

## 5. 测试证据等级高估

S1 验收矩阵把以下事项标记为 `PASS` 或 `PASS (STATIC)`：

```text
S1_ACCEPTANCE_MATRIX.md:63  轮换同事务 + 旧会话撤销
S1_ACCEPTANCE_MATRIX.md:82  原子限流 upsert
S1_ACCEPTANCE_MATRIX.md:83  FOR UPDATE 行锁
```

对应证据分别只是 Fake Pool 的 `commits/rollbacks` 计数与文件字符串断言。准确表述应为：

```text
源码中存在相应 SQL/调用序列；真实 DB 事务、隔离级别与并发语义 NOT RUN。
```

该证据等级高估本身不否定离线测试通过，但不得据此宣称运行态安全验收。IR-S1-011，P2。

---

## 6. 最终判定

```text
离线测试命令执行: PASS
测试数量与报告一致: PASS
真实 Controller/Guard 接线覆盖: FAIL
并发/DB 事务/原子限流运行态覆盖: FAIL
授权要求的越权与绑定冲突覆盖: FAIL
测试质量总判定: FAIL
```

阻断原因：IR-S1-010（无真实接线测试）；同时现有测试无法发现 IR-S1-001～IR-S1-005 源码缺陷。
