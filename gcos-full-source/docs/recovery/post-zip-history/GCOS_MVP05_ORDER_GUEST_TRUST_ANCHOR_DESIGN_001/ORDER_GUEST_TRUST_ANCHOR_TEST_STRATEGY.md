# Order Guest Principal Trust Anchor Test Strategy

**任务编号：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-001`  
**文档性质：** 未来实施阶段的测试策略设计  
**本任务状态：** `TEST STRATEGY DESIGN ONLY — NO TEST EXECUTION AGAINST DATABASE`  
**日期：** 2026-12-01

---

## 1. 证据等级定义

| 等级 | 含义 | 可否作为运行态验收 |
|---|---|---|
| `DESIGN-STATIC` | 设计文档内部一致性检查、源码路径引用核对 | 否 |
| `REAL-PURE` | 纯函数/领域逻辑真实执行，无外部依赖 | 否，仅逻辑证据 |
| `FAKE-POOL` | 内存 Fake Pool 模拟 SQL 调用顺序 | 否 |
| `REAL-HTTP` | Nest TestingModule + listen(0) 的真实路由/Guard 链 | 部分，证明 HTTP 接线 |
| `RUNTIME-DB` | 真实 PostgreSQL 连接、事务、目录、ACL、并发 | 是 |
| `RUNTIME-REDIS` | 真实 Redis 限流行为 | 是 |
| `RUNTIME-E2E` | 真实 DB + HTTP + 受控通知/支付桩 | 是（受控环境） |

当前设计任务产生 `DESIGN-STATIC` 证据；未产生 `RUNTIME-DB` 证据。

---

## 2. 当前任务已执行的静态核验

| ID | 检查项 | 当前结果 |
|---|---|---|
| D-01 | 源码调用链引用路径存在 | PASS（只读调查） |
| D-02 | finalize 签名与 intent 白名单原文核对 | PASS；未改 |
| D-03 | 0006/0013/0014 冻结边界核对 | PASS；未改 |
| D-04 | Buyer Session 唯一身份源核对 | PASS |
| D-05 | 方案 A 与原 DR-001 文字对应 | PASS |
| D-06 | DEFINER 27 函数基线冲突识别 | PASS；列为开放决策 |
| D-07 | 设计前 17 项关键文件 SHA 基线记录 | PASS |
| D-08 | 本目录仅新增设计交付物 | 最终清单校验时确认 |

---

## 3. 未来离线单元测试（REAL-PURE / MOCK）

这些测试在实施阶段新增，当前不存在。

| ID | 场景 | 预期 | 等级 |
|---|---|---|---|
| U-01 | buyer_ref 正则 | 只接受 `guest_<26 Crockford>` | REAL-PURE |
| U-02 | email 规范化 | trim + lowercase 后生成 digest | REAL-PURE |
| U-03 | anchor_digest 规范 JSON | 字段顺序固定、null 显式、结果稳定 | REAL-PURE |
| U-04 | app_user_id 组合 | NULL 合法；与 req.auth 不一致拒绝 | REAL-PURE |
| U-05 | source_channel | 仅 QUOTE_CHECKOUT / PUBLIC_BUYER_ORDER 合法 | REAL-PURE |
| U-06 | create 幂等重放 | 相同 digest 返回原 anchor_id | MOCK |
| U-07 | create 冲突重放 | 不同 digest 映射确定性领域错误 | MOCK |
| U-08 | lookup 输入 | buyer_ref 来自 req.buyer，DTO 无 buyerRef | REAL-PURE |
| U-09 | claim 前置 | 未找到 ACTIVE anchor 时不发验证码 | MOCK |
| U-10 | revoke 状态机 | 只允许 ACTIVE→REVOKED | REAL-PURE |
| U-11 | 错误映射 | 不把 anchor 冲突映射为 500 | MOCK |
| U-12 | 日志脱敏 | 不输出 token/code/email 明文 | REAL-PURE |

---

## 4. Nest HTTP 接线测试（REAL-HTTP）

> 当前不存在；实施阶段必须新增。

| ID | 场景 | 预期 | 等级 |
|---|---|---|---|
| H-01 | 仅 Merchant Cookie 请求 Buyer Checkout | 401，不进入订单服务 | REAL-HTTP |
| H-02 | 仅 Buyer Cookie，无 CSRF | 403 | REAL-HTTP |
| H-03 | Buyer Cookie + 正确 CSRF | `req.buyer.buyerRef` 来自 Cookie | REAL-HTTP |
| H-04 | 已绑定 Buyer Session + 不同 `req.auth.userId` | 401，不创建订单 | REAL-HTTP |
| H-05 | 客户端 DTO 注入 buyerRef/appUserId | ValidationPipe 拒绝 | REAL-HTTP |
| H-06 | 同 checkout key + 同 fingerprint 重放 | 返回首次结果，不新建订单 | REAL-HTTP + MOCK service |
| H-07 | 同 checkout key + 不同 fingerprint | 409 | REAL-HTTP + MOCK service |
| H-08 | legacy public order 无 Buyer Cookie | 按授权结果：无 anchor 或拒绝；不得静默产生可信 anchor | REAL-HTTP |

必须通过 `Test.createTestingModule()` + `app.listen(0)` + 真实 `cookie-parser` 与真实 Guard 组合证明；不得只测 service 方法。

---

## 5. Fake Pool 顺序测试（不得解释为真实并发）

| ID | 场景 | 预期 | 等级 |
|---|---|---|---|
| F-01 | finalize 成功后 anchor create | 同一 client/transaction 调用 | FAKE-POOL |
| F-02 | anchor create 失败 | 抛出后触发 ROLLBACK 路径 | FAKE-POOL |
| F-03 | order_item 失败 | 触发 ROLLBACK，quote consume 不提交 | FAKE-POOL |
| F-04 | bridge 失败 | 触发 ROLLBACK | FAKE-POOL |
| F-05 | checkout_attempt failed | 不写 anchor | FAKE-POOL |
| F-06 | 认领先 lookup anchor 再发码 | 无 anchor 时 notifier 调用次数 0 | FAKE-POOL |

所有 F 类测试名称必须标注 `Fake Pool; not real DB concurrency`。

---

## 6. 真实 PostgreSQL 验收（未来，本任务 NOT RUN）

### 6.1 结构与目录

| ID | 检查 | 预期 |
|---|---|---|
| P-01 | information_schema.columns | 字段类型、可空、默认值与设计一致 |
| P-02 | pg_constraint | PK、唯一键、FK、CHECK 全部存在且 validated |
| P-03 | pg_indexes | buyer_ref + created_at、tenant_id + order_no 索引存在 |
| P-04 | pg_class.relrowsecurity/relforcerowsecurity | 若采用非 RLS 精确键域，均为 false |
| P-05 | pg_policies | 无租户策略；访问由函数控制 |
| P-06 | pg_trigger | 不可变 guard 绑定且非内部触发器 |

### 6.2 函数与权限

| ID | 检查 | 预期 |
|---|---|---|
| P-07 | pg_proc.prosecdef | 三个新函数为 SECURITY DEFINER |
| P-08 | proconfig | `search_path=pg_catalog, public, pg_temp` |
| P-09 | owner | `gcos_s1_owner`（若授权采用） |
| P-10 | ACL | PUBLIC 无 EXECUTE；gcos_app 有且仅有三个函数 EXECUTE |
| P-11 | 表 ACL | gcos_app 对 anchor 表无 SELECT/INSERT/UPDATE/DELETE |
| P-12 | 函数总数 | 经授权后的新基线（原 27 + 3 = 30），旧 27 基线不再适用 |

### 6.3 行为与幂等

| ID | 场景 | 预期 |
|---|---|---|
| P-13 | 同 order 重复 create | 返回同一 anchor_id，不新增行 |
| P-14 | 同 order 不同 buyer_ref | 确定性冲突，不覆盖 |
| P-15 | 同 order 不同 email_digest | 确定性冲突 |
| P-16 | 跨租户 tenant_id 与 app.tenant_id 不一致 | 42501 / TENANT_CONTEXT_MISMATCH |
| P-17 | 不存在的 order_id | 拒绝创建 anchor |
| P-18 | order_no 与 order_id 指向不同订单 | 拒绝创建 anchor |
| P-19 | lookup 错 buyer_ref | 不返回锚点，不泄漏订单是否存在 |
| P-20 | lookup REVOKED anchor | 认领拒绝 |

### 6.4 事务与并发

| ID | 场景 | 预期 |
|---|---|---|
| P-21 | anchor insert 失败 | finalize 的 quote consume 与 customer_order 全部回滚 |
| P-22 | order_item insert 失败 | 全部回滚，无半提交 anchor |
| P-23 | 并发同 checkout key | 仅一个成功，另一个返回首结果或 409 |
| P-24 | 并发同 order 不同 buyer_ref | 仅一个 anchor；冲突不得覆盖 |
| P-25 | 并发认领同 order | 一个 winner，其余冲突；无身份分叉 |
| P-26 | 撤销与认领并发 | REVOKED 后认领失败；不产生新 link |

### 6.5 不可变与 D-13

| ID | 场景 | 预期 |
|---|---|---|
| P-27 | gcos_app 直接 UPDATE 绑定字段 | 权限拒绝 |
| P-28 | owner 直接 UPDATE 绑定字段 | trigger 拒绝 |
| P-29 | DELETE anchor | trigger 拒绝 |
| P-30 | ACTIVE→REVOKED | 成功，写 revoked_at/reason |
| P-31 | 重复 REVOKE | 幂等返回当前状态 |
| P-32 | 认领后 UPDATE created_app_user_id | 拒绝；账户关联通过 identity link 解析 |

---

## 7. 真实 Redis 与端到端

| ID | 场景 | 等级 |
|---|---|---|
| E-01 | 订单/IP 限流真实 Redis 计数与 fail closed | RUNTIME-REDIS |
| E-02 | 验证码 10min / 单码 5 次真实过期行为 | RUNTIME-E2E |
| E-03 | 认领通知器真实投递（需单独授权） | RUNTIME-E2E |
| E-04 | 支付成功后 entitlement 与 anchor 查询一致 | RUNTIME-E2E |
| E-05 | 数字商品下载仍以 order_access + entitlement 为门禁 | RUNTIME-E2E |

这些测试在真实 Provider / 邮件 / 通知器授权前保持 NOT RUN。

---

## 8. 准入/阻断门

实施阶段必须满足：

```text
G-01 迁移文件、SHA 登记、DOWN 顺序经授权并完成
G-02 0016/0017 已合法登记执行，Buyer Session 运行态可用
G-03 DEFINER 函数新基线经授权
G-04 S2/S3/S4 前置接线完成并通过测试
G-05 S5 同事务编排通过 P-21/P-22 回滚测试
G-06 认领链通过 P-19/P-20/P-25
G-07 不可变与无硬删除通过 P-27..P-32
G-08 独立复核通过；不得由实施者自行宣告 S1/S5 PASS
```

任一 G 未满足，状态只能是 `BLOCKED` 或 `PARTIAL`，不得进入商业发布。

---

## 9. 当前任务测试结论

```text
DESIGN STATIC CHECKS: 8 / 8 PASS（详细以最终静态核验日志为准）
OFFLINE IMPLEMENTATION TESTS: NOT APPLICABLE（本任务禁止修改源码）
REAL DATABASE: NOT RUN
REAL REDIS: NOT RUN
REAL EMAIL / PAYMENT: NOT RUN
IMPLEMENTATION ACCEPTANCE: NOT CLAIMED
```

完成后停止，等待创始人审查与实施授权。
