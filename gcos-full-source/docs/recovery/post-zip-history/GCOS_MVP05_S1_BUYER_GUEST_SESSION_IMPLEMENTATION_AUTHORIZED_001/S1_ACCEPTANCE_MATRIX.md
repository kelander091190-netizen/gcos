# S1 Acceptance Matrix

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001`

状态定义：

```text
PASS          离线证据充分，已实际运行并通过。
PASS (STATIC) 静态源码/Migration 证据充分；运行态另行标注。
NOT RUN       未执行，禁止解释为通过。
BLOCKED       需要额外授权或外部依赖，当前不得继续。
```

## 1. S1 源码变更清单

| 项 | 结果 | 证据 |
|---|---|---|
| 13 个 Buyer 运行时文件 | PASS | `S1_IMPLEMENTATION_FINAL_REPORT.md` §2.1 |
| 9 个 Buyer 测试/辅助文件 | PASS | `S1_IMPLEMENTATION_FINAL_REPORT.md` §2.2 |
| 2 个既有源码修改 | PASS | `app.module.ts`、`api-error.ts`，PRE/POST SHA 见报告 §2.3 |
| 冻结基线未意外变更 | PASS | `S1_STATIC_SECURITY_CHECK.log`：UNEXPECTED_FROZEN_CHANGES=0 |

## 2. 新增 Migration 文件清单

| 项 | 结果 | 证据 |
|---|---|---|
| `0016_buyer_session.sql` / down | PASS (STATIC) | 标注 `NOT EXECUTED` |
| `0017_buyer_identity.sql` / down | PASS (STATIC) | 标注 `NOT EXECUTED` |
| 未执行 SQL / Migration | PASS | 本轮无 DB 连接；测试使用 Fake Pool |
| 未修改冻结 Migration 与账本 | PASS | 冻结 SHA 17/17 中未列 0016/0017，原有文件未变 |
| Migration 实际 Up/Down 运行态 | NOT RUN | 需要单独授权 |

## 3. Buyer Principal / Session 数据模型

| 项 | 结果 | 证据 |
|---|---|---|
| Buyer Session 表与摘要字段 | PASS (STATIC) | `0016_buyer_session.sql` |
| `buyer_ref` 服务端派生格式 | PASS | `buyer.ulid.ts`、`buyer.ulid.test.ts` |
| 一个 buyer_ref 最多绑定一个 app_user_id | PASS (STATIC) | `buyer_ref TEXT NOT NULL UNIQUE` |
| 一个 app_user_id 可关联多个 Guest Principal | PASS (STATIC) | `buyer_identity_link_user_idx`，无 app_user_id 唯一约束 |
| 精确键信任域，无 tenant_id / RLS | PASS (STATIC) | 0016/0017 注释与 GRANT 结构 |
| 真实数据库结构验收 | NOT RUN | 未连接数据库 |

## 4. Cookie 与 Guard 安全行为

| 项 | 结果 | 证据 |
|---|---|---|
| `gcos_buyer_session` HttpOnly/Secure/SameSite | PASS | `buyer-cookie.test.ts` |
| `gcos_buyer_csrf` 同源可读且传输安全 | PASS | `buyer-cookie.test.ts` |
| 失效清 Cookie | PASS | `buyer-cookie.test.ts`、`buyer-session.guard.test.ts` |
| Guard 不读取 Merchant Cookie | PASS | `buyer-session.guard.test.ts` |
| Guard 清除 `req.auth` | PASS | `buyer-session.guard.test.ts` |
| CSRF mismatch / 跨源 / 缺失来源 fail closed | PASS | `buyer-csrf.guard.test.ts` |

## 5. 凭证生命周期与边界测试

| 项 | 结果 | 证据 |
|---|---|---|
| 生成与摘要存储 | PASS | `buyer-session.service.test.ts` |
| 明文 token 不落库 | PASS (STATIC) | 仅 `token_hash` / `csrf_hash` 入 SQL |
| 过期、撤销、risk_state 检查 | PASS | `buyer-session.service.test.ts` |
| 绝对过期不延长 | PASS | 服务只更新 `last_seen_at`；`expires_at` 不在 UPDATE grant |
| 轮换同事务 + 旧会话撤销 | PASS | `buyer-session.service.test.ts` Fake Pool 事务断言 |
| 验证码不明文存储/返回 | PASS | `buyer-claim.service.test.ts` |
| 单码 5 次 / 订单 5/h / IP 20/h | PASS | 服务常量 + `buyer-claim.service.test.ts` |
| 真实邮件投递 | NOT RUN | Notifier 默认 fail closed |

## 6. Merchant / Buyer 隔离测试

| 项 | 结果 | 证据 |
|---|---|---|
| `req.buyer` 与 `req.auth` 隔离 | PASS | `buyer-session.guard.test.ts`、`buyer-wiring.test.ts` |
| `/buyer/*` 新路由，不破坏 Merchant 路由 | PASS (STATIC) | `buyer.controller.ts`、`app.module.ts` |
| 认领只取 `app_user.id` | PASS | `buyer-wiring.test.ts` |
| 不使用 `req.auth.tenantId` | PASS (STATIC) | `buyer.controller.ts` |
| `buyer_ref` 不可由客户端 DTO 指定 | PASS | `buyer-wiring.test.ts` |

## 7. 并发、重放、过期、撤销测试

| 项 | 结果 | 证据 |
|---|---|---|
| 原子限流 upsert | PASS (STATIC) | `buyer-migrations.static.test.ts` |
| 认领 `FOR UPDATE` 行锁 | PASS (STATIC) | `buyer-migrations.static.test.ts` |
| 重放：used / revoked claim 拒绝 | PASS | `buyer-claim.service.test.ts` |
| 重放：错误码递增并回滚 | PASS | `buyer-claim.service.test.ts` |
| 过期：会话、验证码、认领请求 | PASS | service tests |
| 撤销：会话终态、无 DELETE | PASS | `buyer-session.service.test.ts` |
| 真实数据库并发压力 | NOT RUN | 未连接 PostgreSQL |

## 8. Typecheck 与定向测试

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm typecheck` | PASS | `S1_TYPECHECK_FINAL.log` |
| Buyer 定向测试 8 files / 42 tests | PASS | `S1_TARGETED_TESTS_FINAL.log` |

## 9. 全量相关测试

| 项 | 结果 | 证据 |
|---|---|---|
| 全量离线 API 测试 287 passed / 155 skipped / 442 total | PASS | `S1_FULL_TESTS_FINAL.log` |
| 无真实 DB/Redis 连接 | PASS | Fake Pool 与测试配置 |
| 11 个 DB/外部依赖文件 skipped | PASS | 全量日志明确列出 |

## 10. 静态安全检查

| 项 | 结果 | 证据 |
|---|---|---|
| 秘密/明文口令/DSN/日志泄露模式 | PASS | `SECRET_OR_LOG_HITS: []` |
| 新建 Pool/Client 或硬编码连接 | PASS | `SECRET_OR_LOG_HITS: []` |
| Migration 禁止项扫描 | PASS | `MIGRATION_FORBIDDEN_HITS: []` |
| 审计表 Down 保留 | PASS | `0016_buyer_session.down.sql` |
| 冻结文件 SHA | PASS | 17 基线，2 预期修改，0 意外修改 |

## 11. 修改前后 SHA-256 清单

| 项 | 结果 | 证据 |
|---|---|---|
| 修改前基线 | PASS | `S1_PRE_IMPLEMENTATION_SHA256.txt` |
| 最终哈希清单 | PASS | `S1_CHANGE_MANIFEST.sha256` |
| Git HEAD 未伪造 | PASS | 基线文件明确 `NO GIT REPOSITORY` |

## 12. 未解决问题与后续依赖

| 项 | 结果 | 说明 |
|---|---|---|
| 真实通知器 | BLOCKED | 当前 `NoopBuyerClaimNotifier` fail closed |
| `RATE_LIMIT_KEY_SECRET` | BLOCKED | 认领 HMAC 与限流依赖该配置；值不得进入本轮产物 |
| Migration 执行 | BLOCKED | 需要创始人单独授权 |
| DB 运行态验收 | NOT RUN | 见 `S1_OPEN_ISSUES.md` |

## 13. 备份验证报告

| 项 | 结果 | 证据 |
|---|---|---|
| P0 非破坏性备份 | PASS | 非破坏性备份已完成；标识、verify、CRC、恢复抽样与审计日志状态见最终答复与工作区记忆 |

---

## 汇总

```text
SOURCE IMPLEMENTATION: COMPLETE
OFFLINE VERIFICATION: PASS
DATABASE RUNTIME VERIFICATION: NOT RUN
REAL CONCURRENCY: NOT RUN
REAL NOTIFIER: NOT RUN
MIGRATION EXECUTION: NOT RUN
S2 AUTHORIZATION: NOT GRANTED
```
