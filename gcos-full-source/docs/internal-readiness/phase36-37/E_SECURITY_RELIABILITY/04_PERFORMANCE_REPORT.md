# Phase36 E 组 — 性能基准报告（04_PERFORMANCE_REPORT）

TASK_ID: `GCOS-P36P37-E-SEC-01`
角色: security-lead
日期: 2026-12-13
范围声明: 隔离环境只读基准。**未连接生产 DB、未调 Provider、未做生产部署**。DB 慢查询/真实并发/页面 E2E 需 DB 与浏览器环境，由 qa-lead #13 与 frontend-lead #11 的全链路测试覆盖；本报告聚焦 E 组可独立执行的安全原语与静态配置基准，并给出待测项清单。
证据: `evidence/06_SECURITY_TESTS.log`（84 测试，SHA256 `c5e3808b…75e0fa`）、`evidence/07_CRYPTO_BENCH.log`（SHA256 `2e572e39…698d57`）、`evidence/08_WORKER_TESTS.log`（22 测试，SHA256 `c82f8522…8731d`）。

---

## 0. 结论

1. 安全守卫层性能开销可忽略：9 个安全测试文件 84/84 通过，guard/interceptor 单测耗时 5–15ms 量级（见日志），不构成瓶颈。
2. 加密原语基准（Node v22.23.4，隔离运行）：SHA-256 ≈ 3.5µs/次（~284k ops/s）、AES-256-GCM ≈ 8.8µs/次（~113k ops/s）、randomBytes(32) ≈ 1.7µs/次；scrypt(N=16384) ≈ 50ms/次（~20 ops/s）——**口令哈希是唯一的重量级操作**，符合 scrypt 内存硬的预期，仅用于注册/重置低频路径，不进入每请求热路径。
3. DB Pool 配置 `max:10 / idleTimeoutMillis:30000`，`withTenant` 每次事务 2 次 `set_config` 调用，开销为常数级；无 N+1 证据来自本报告静态审计。
4. 未在本任务执行真实 API E2E/DB 慢查询/大页面并发基准（受硬边界与在途改动限制），列为待测项（§3）。

---

## 1. 实测数据

### 1.1 安全测试执行（隔离）
| 测试文件 | 用例数 | 耗时 |
|---|---|---|
| security-wiring.test.ts | 9 | 287ms |
| merchant-role.guard.test.ts | 14 | 9ms |
| rate-limit.test.ts | 29 | 15ms |
| phase18-step-up.test.ts | 8 | 18ms |
| phase17-p1-security.test.ts | 7 | 6ms |
| database.tenant-context.test.ts | 4 | 5ms |
| csrf.guard.test.ts | 7 | 10ms |
| mfa-policy.test.ts | 3 | 6ms |
| security-headers.test.ts | 3 | 5ms |
| **合计** | **84** | 全通过（0 failed） |

### 1.2 加密原语微基准（隔离，Node v22.23.4）
| 操作 | 样本数 | 平均耗时 | 吞吐 |
|---|---|---|---|
| scrypt(N=16384, keylen=64) | 200 | 50.43 ms | ~20 ops/s |
| SHA-256(32B) hashToken | 100000 | 3.5 µs | ~284k ops/s |
| randomBytes(32) | 100000 | 1.7 µs | ~585k ops/s |
| AES-256-GCM 加密 32B | 50000 | 8.8 µs | ~113k ops/s |
| HMAC-SHA1(TOTP 等价) | 100000 | 3.1 µs | ~322k ops/s |

解读：每请求热路径只触及 SHA-256（会话令牌查找）与可选的 HMAC（TOTP step-up），合计 <10µs；scrypt 仅在凭据写入时触发，可接受。

---

## 2. 静态配置基准

| 组件 | 配置 | 评价 |
|---|---|---|
| DB 连接池 | `max=10, idleTimeout=30s`（database.module.ts:29） | 单 Pod 上限明确；跨 Pod 需按实例数×10 评估总连接 |
| 租户上下文 | `withTenant` 事务 + 2×`set_config(...true)` | 常数开销，事务提交自动失效，无泄漏 |
| Step-up 票据 | 内存 Map + 惰性清理（challenge 时 prune） | 单实例 O(n) 清理；票据量小可接受，多实例不共享（fail-closed） |
| 限流 | Redis Lua 原子 INCR+PEXPIRE | 单次 eval；failClosed 缺失密钥即 503 |
| Worker | Redis `maxRetriesPerRequest:null`, BullMQ | 背压/重启恢复待测（见 05 报告） |

---

## 3. 待测项（需 DB/浏览器环境，交 #11/#13）

1. API 端到端 P95/P99 延迟（登录、商品列表、下单、结算）——qa-lead #13。
2. DB 慢查询：EXPLAIN ANALYZE 高频查询（membership 复查、file_object、订单状态机）——db-lead #8 / qa-lead #13。
3. 页面首屏/W3 编辑器加载与大页面（大量 block）渲染耗时——frontend-lead #11 / w3-lead #10。
4. 并发压力：登录限流边界、step-up 票据并发消费、DB Pool 耗尽行为。
5. Redis 故障注入下 fail-closed 可用性、DB 连接失败恢复、进程重启恢复——见 05 报告待测项。

---

## 4. 边界与证据索引

- 本基准未修改任何测试/断言制造 PASS；84 测试为仓库既有测试的原始运行结果。
- 证据：`evidence/06_SECURITY_TESTS.log`、`evidence/07_CRYPTO_BENCH.log`。
